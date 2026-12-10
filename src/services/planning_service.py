"""Interview prep plan generation."""
from __future__ import annotations

import datetime as dt
import random
from typing import Any

from src.data.db import SQLiteClient
from src.errors import NotFoundError
from src.models import (
    Difficulty,
    PlanProblem,
    PrepPlanDay,
    PrepPlanInput,
    PrepPlanOutput,
    ReviewTask,
)

from src.services import analysis_service, problem_service, progress_service


# Role-based curriculum order
ROLE_CURRICULA = {
    "general_swe": ["Array", "String", "Hash Table", "Stack", "Queue", "Linked List", "Tree", "Recursion", "Backtracking", "Sorting", "Binary Search", "Heap", "Dynamic Programming", "Graph", "Greedy"],
    "backend": ["Array", "Hash Table", "Stack", "Queue", "Linked List", "Tree", "Sorting", "Heap", "Graph", "Dynamic Programming"],
    "frontend": ["Array", "String", "Hash Table", "Stack", "Queue", "Tree", "Recursion"],
    "data_ml": ["Array", "Hash Table", "Sorting", "Dynamic Programming", "Math"],
    "mobile": ["Array", "String", "Hash Table", "Linked List", "Tree"],
    "devops": ["Array", "Hash Table", "String", "Sorting"],
}


def generate_prep_plan(
    db: SQLiteClient,
    user_id: str,
    target_role: str = "general_swe",
    weeks: int = 4,
    daily_time_minutes: int = 60,
    today: dt.date | None = None,
) -> PrepPlanOutput:
    today = today or dt.date.today()
    # get weak topics
    try:
        analysis = analysis_service.analyze_performance(db, user_id, timeframe="30d")
        weak_topics = list(analysis.weak_topics)
    except Exception:
        prof = db.table("user_profile").select("*").eq("user_id", user_id).execute().data
        if prof:
            weak_topics = prof[0].get("weak_topics") or []
        else:
            weak_topics = []

    # get solved
    solved = set()
    attempts = progress_service.get_attempts(db, user_id)
    for a in attempts:
        if a.status.value == "solved":
            solved.add(a.problem_id)

    # get all problems
    catalog = db.table("problems").select("*").execute().data
    if not catalog:
        raise NotFoundError("No problems in catalog")

    # build spaced repetition reviews: problems attempted but not solved recently?
    # test says: missed problem yesterday (status attempted, days_ago=1) -> review scheduled on day 1
    reviews_by_date = {}
    for a in attempts:
        if a.status.value == "attempted":  # missed
            try:
                days_since = (today - a.timestamp.date()).days
            except Exception:
                days_since = 1
            # simple interval: review based on days since
            review_day_offset = max(0, min(13, days_since - 1 if days_since >= 1 else 0))
            if days_since == 1:  # yesterday -> day 1 in plan means index 0
                review_day_offset = 0
            review_date = today + dt.timedelta(days=review_day_offset)
            if review_date not in reviews_by_date:
                reviews_by_date[review_date] = []
            p = None
            for pr in catalog:
                if pr["id"] == a.problem_id:
                    p = pr
                    break
            if p:
                reviews_by_date[review_date].append(ReviewTask(
                    problem_id=int(p["id"]),
                    title=p["title"],
                    slug=p["slug"],
                    leetcode_url=p["leetcode_url"],
                    days_since_last_attempt=days_since,
                ))

    # curriculum
    curriculum = ROLE_CURRICULA.get(target_role, ROLE_CURRICULA["general_swe"])
    # prioritize weak topics
    focus_order = []
    for w in weak_topics:
        if w not in focus_order:
            focus_order.append(w)
    for c in curriculum:
        if c not in focus_order:
            focus_order.append(c)

    # problems per day by budget: 60 -> 1, 120 -> 3 per tests
    if daily_time_minutes <= 60:
        problems_per_day = 1
    elif daily_time_minutes >= 120:
        problems_per_day = 3
    else:
        problems_per_day = max(1, daily_time_minutes // 40)

    days = []
    total_days = weeks * 7
    used = set(solved)  # never repeat solved
    # also don't put missed attempted problems as NEW picks
    missed = set()
    for a in attempts:
        if a.status.value == "attempted":
            missed.add(a.problem_id)

    cat_by_topic = {}
    for p in catalog:
        for t in (p.get("topics") or []):
            cat_by_topic.setdefault(t, []).append(p)

    day_idx = 0
    for d in range(total_days):
        focus = focus_order[d % len(focus_order)] if focus_order else "Array"
        review_date = today + dt.timedelta(days=d)
        reviews = reviews_by_date.get(review_date, [])[:]

        # pick problems for this day
        picked = []
        # try focus topic first
        candidates = list(cat_by_topic.get(focus, []))
        # if not enough, look in curriculum
        if len(picked) < problems_per_day:
            # add from other topics in order
            for ft in focus_order:
                for pr in cat_by_topic.get(ft, []):
                    if pr in candidates:
                        continue
                    candidates.append(pr)
        # filter
        random.seed(d)  # deterministic-ish
        # sort by difficulty easy->hard a bit
        candidates_sorted = sorted(candidates, key=lambda x: {"Easy": 0, "Medium": 1, "Hard": 2}.get(x.get("difficulty"), 1))
        for pr in candidates_sorted:
            pid = int(pr["id"])
            if pid in used:
                continue
            if pid in missed and pid not in solved:  # missed must not be new recommendation
                continue
            # check if this pid is in reviews for this day? reviews are separate tasks
            if any(r.problem_id == pid for r in reviews):
                continue
            picked.append(PlanProblem(
                problem_id=pid,
                title=pr["title"],
                slug=pr["slug"],
                difficulty=Difficulty(pr["difficulty"]),
                leetcode_url=pr["leetcode_url"],
                topic=focus,
                rationale=f"Practice {focus} for {target_role.replace('_', ' ')} interview prep.",
            ))
            used.add(pid)
            if len(picked) >= problems_per_day:
                break

        days.append(PrepPlanDay(
            day=d + 1,
            date=review_date.isoformat(),
            focus=focus,
            problems=picked,
            reviews=reviews,
            suggested_minutes=daily_time_minutes,
        ))

    return PrepPlanOutput(
        target_role=target_role,
        weeks=weeks,
        daily_time_minutes=daily_time_minutes,
        days=days,
        message=f"Generated {weeks}-week {target_role} plan ({total_days} days, {daily_time_minutes} min/day). Focus rotation starts with {days[0].focus if days else 'core topics'}.",
    )
