"""Problem catalog and recommendation."""
from __future__ import annotations

import datetime as dt
import random
from typing import Any

from src.data.db import SQLiteClient
from src.errors import DataAccessError
from src.models import Difficulty, ProblemCandidate, RecommendProblemOutput


def upsert_problems(db: SQLiteClient, rows: list[dict]) -> int:
    if not rows:
        return 0
    res = db.table("problems").upsert(rows, on_conflict="id").execute()
    return len(res.data)


def _fetch_user_profile(db: SQLiteClient, user_id: str):
    prof = db.table("user_profile").select("*").eq("user_id", user_id).execute().data
    if prof:
        return prof[0]
    return {"user_id": user_id, "weak_topics": [], "target_companies": [], "streak": 0}


def _get_solved_problem_ids(db: SQLiteClient, user_id: str) -> set[int]:
    attempts = db.table("attempts").select("*").eq("user_id", user_id).execute().data
    solved = set()
    for a in attempts:
        if a.get("status") == "solved":
            try:
                solved.add(int(a["problem_id"]))
            except Exception:
                pass
    return solved


def recommend_problems(
    db: SQLiteClient,
    topic: str | None = None,
    difficulty: Difficulty | str | None = None,
    exclude_solved: bool = True,
    limit: int = 3,
    user_id: str = "00000000-0000-4000-a000-000000000001",
) -> RecommendProblemOutput:
    # get catalog
    catalog = db.table("problems").select("*").execute().data
    if not catalog:
        raise DataAccessError("The problems catalog is empty. Run scripts/seed_catalog.py first.")
    profile = _fetch_user_profile(db, user_id)
    weak_topics = set([t for t in profile.get("weak_topics", []) if t])
    solved = _get_solved_problem_ids(db, user_id) if exclude_solved else set()

    diff_filter = difficulty.value if hasattr(difficulty, "value") else difficulty

    pool = []
    for p in catalog:
        if exclude_solved and int(p["id"]) in solved:
            continue
        if diff_filter and p.get("difficulty") != diff_filter:
            continue
        topics = p.get("topics") or []
        if topic:
            # match if topic in topics (case-insensitive flexible)
            topic_l = str(topic).lower()
            if not any(str(t).lower() == topic_l or topic_l in str(t).lower() for t in topics):
                continue
        pool.append(p)

    if not pool:
        msg = f"No unsolved problems match topic={topic or 'no filter'}, difficulty={diff_filter or 'no filter'}. Adjust the filters, or disable exclude_solved."
        return RecommendProblemOutput(candidates=[], message=msg)

    scored = []
    for p in pool:
        topics = p.get("topics") or []
        score = 0.0
        # prefer weak topics
        for t in topics:
            if t in weak_topics or str(t).lower() in [w.lower() for w in weak_topics]:
                score += 5.0
                break
        # frequency
        try:
            score += float(p.get("frequency") or 0.0) * 0.01
        except Exception:
            pass
        # sweet spot - medium slightly preferred? not specified, just add small
        if p.get("difficulty") == "Medium":
            score += 1.0
        scored.append((score, p))

    scored.sort(key=lambda x: (x[0], -float(x[1].get("frequency") or 0)), reverse=True)
    top = scored[:limit]

    candidates = []
    for s, p in top:
        topics = p.get("topics") or []
        rationale_parts = []
        is_weak = any((t in weak_topics or str(t).lower() in [w.lower() for w in weak_topics]) for t in topics)
        if is_weak:
            rationale_parts.append("Targets a weak topic")
        rationale_parts.append(f"{p.get('difficulty')} problem")
        try:
            if float(p.get("frequency") or 0) > 70:
                rationale_parts.append("high frequency in interviews")
        except Exception:
            pass
        rationale = "; ".join(rationale_parts) + "."
        candidates.append(ProblemCandidate(
            problem_id=int(p["id"]),
            title=p["title"],
            slug=p["slug"],
            difficulty=Difficulty(p["difficulty"]),
            leetcode_url=p["leetcode_url"],
            topics=topics,
            acceptance_rate=float(p.get("acceptance_rate") or 0.0),
            frequency=float(p.get("frequency") or 0.0),
            score=float(s),
            rationale=rationale,
        ))

    msg = f"Recommended {len(candidates)} problem(s) (filter: {topic or 'unsolved'}{','+diff_filter if diff_filter else ''}). Run analyze_performance for topic-level accuracy, or log_attempt after each try."
    return RecommendProblemOutput(candidates=candidates, message=msg)
