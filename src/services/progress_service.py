"""Progress tracking: attempts, streaks."""
from __future__ import annotations

import datetime as dt
from typing import Any

from src.data.db import SQLiteClient
from src.errors import BadRequestError, NotFoundError
from src.models import Attempt, AttemptStatus, LogAttemptInput


def compute_streak(active_dates: set[dt.date], today: dt.date | None = None) -> int:
    today = today or dt.date.today()
    # If no activity today, anchor to yesterday as in tests
    if today not in active_dates and (today - dt.timedelta(days=1)) in active_dates:
        anchor = today - dt.timedelta(days=1)
    elif today in active_dates:
        anchor = today
    else:
        # find most recent or just count from today going back? tests: if no activity today but has yesterday/today-2 gives 2 when anchored to yesterday; if gap, resets
        # Look: test_anchors_to_yesterday_if_no_solve_today expects dates {yesterday, day_before}, today gives 2 - so anchored to yesterday
        # test_gap_resets gives {today, today-3} -> 1 (resets)
        if (today - dt.timedelta(days=1)) in active_dates:
            anchor = today - dt.timedelta(days=1)
        elif today in active_dates:
            anchor = today
        else:
            # check if most recent is yesterday
            # simpler: start from today going backwards; if today not present, start from yesterday
            anchor = today
            if today not in active_dates:
                anchor = today - dt.timedelta(days=1)
            # but if anchor not active and gap from before? let us look up: test_gap_resets has today and today-3 active -> expects 1
            # so streak is consecutive days ending at anchor; if there's a gap (missing day), breaks
    # Compute consecutive
    streak = 0
    cur = anchor
    # But need to handle case where anchor might not be active? test_gap_resets: both today and today-3 in set, today in set so anchor is today
    # count down from anchor
    while cur in active_dates:
        streak += 1
        cur -= dt.timedelta(days=1)
        # if we started at today and today is active, we count today and go down; but the gap to today-3 means once we pass today-1, today-2 missing -> stop
    return streak


def get_attempts(db: SQLiteClient, user_id: str, since: dt.datetime | None = None, limit: int | None = None):
    q = db.table("attempts").select("*").eq("user_id", user_id).order("timestamp", desc=True)
    if since is not None:
        # pushdown as filter
        try:
            if since.tzinfo is not None:
                since = since.astimezone(dt.timezone.utc).replace(tzinfo=None)
            since_str = since.isoformat()
        except Exception:
            since_str = str(since)
        q = q.gte("timestamp", since_str)
    if limit is not None:
        q = q.limit(limit)
    rows = q.execute().data
    # Also filter in Python to be safe with timezone formats
    attempts = []
    for r in rows:
        try:
            ts = r.get("timestamp")
            if isinstance(ts, str):
                try:
                    ts_parsed = dt.datetime.fromisoformat(ts.replace("Z", "+00:00"))
                    if ts_parsed.tzinfo is not None:
                        ts_parsed_cmp = ts_parsed.astimezone(dt.timezone.utc).replace(tzinfo=None)
                    else:
                        ts_parsed_cmp = ts_parsed
                except Exception:
                    ts_parsed = dt.datetime.now(dt.UTC)
                    ts_parsed_cmp = ts_parsed.replace(tzinfo=None) if ts_parsed.tzinfo else ts_parsed
            elif isinstance(ts, dt.datetime):
                ts_parsed = ts
                if ts_parsed.tzinfo is not None:
                    ts_parsed_cmp = ts_parsed.astimezone(dt.timezone.utc).replace(tzinfo=None)
                else:
                    ts_parsed_cmp = ts_parsed
            else:
                continue
            if since is not None:
                since_cmp = since
                if hasattr(since_cmp, "tzinfo") and since_cmp.tzinfo is not None:
                    since_cmp = since_cmp.astimezone(dt.timezone.utc).replace(tzinfo=None)
                if ts_parsed_cmp < since_cmp:
                    continue
            attempts.append(Attempt(
                id=r.get("id"),
                user_id=r["user_id"],
                problem_id=r["problem_id"],
                status=AttemptStatus(r["status"]),
                time_taken_minutes=r.get("time_taken_minutes"),
                timestamp=ts_parsed,
                notes=r.get("notes"),
            ))
        except Exception:
            continue
    if limit is not None and len(attempts) > limit:  # in case pushdown didn't behave as expected
        attempts = attempts[:limit]
    return attempts


def log_attempt(db: SQLiteClient, inp: LogAttemptInput, now: dt.datetime | None = None):
    # validate problem exists
    prob = db.table("problems").select("*").eq("id", inp.problem_id).execute().data
    if not prob:
        raise NotFoundError(f"Problem {inp.problem_id} is not in the catalog.")
    if inp.status == AttemptStatus.SKIPPED and inp.time_taken_minutes is not None:
        raise BadRequestError("time_taken_minutes is not allowed when status is 'skipped'.")
    if inp.status != AttemptStatus.SKIPPED and inp.time_taken_minutes is None and False:  # allow None? tests don't forbid
        pass
    ts = now or dt.datetime.now(dt.UTC)
    row = {
        "user_id": inp.user_id,
        "problem_id": inp.problem_id,
        "status": inp.status.value,
        "time_taken_minutes": inp.time_taken_minutes,
        "timestamp": ts.isoformat(),
        "notes": inp.notes,
    }
    res = db.table("attempts").insert(row).execute()
    attempt_row = res.data[0] if res.data else row
    # update streak
    streak = update_streak(db, inp.user_id, now=ts)
    try:
        attempt = Attempt(
            id=attempt_row.get("id"),
            user_id=attempt_row["user_id"],
            problem_id=attempt_row["problem_id"],
            status=AttemptStatus(attempt_row["status"]),
            time_taken_minutes=attempt_row.get("time_taken_minutes"),
            timestamp=dt.datetime.fromisoformat(str(attempt_row["timestamp"]).replace("Z", "+00:00")) if attempt_row.get("timestamp") else ts,
            notes=attempt_row.get("notes"),
        )
    except Exception:
        attempt = Attempt(id=attempt_row.get("id"), user_id=inp.user_id, problem_id=inp.problem_id, status=inp.status, time_taken_minutes=inp.time_taken_minutes, timestamp=ts, notes=inp.notes)
    return attempt, streak


def update_streak(db: SQLiteClient, user_id: str, now: dt.datetime | None = None):
    now_dt = now or dt.datetime.now(dt.UTC)
    today = now_dt.date() if hasattr(now_dt, "date") else dt.date.today()
    # get all solve/attempt dates for user? streak counts active days - looking at tests: compute_streak takes active_dates (set of dates of activity)
    attempts = get_attempts(db, user_id)
    active_dates = set()
    for a in attempts:
        try:
            d = a.timestamp.date() if hasattr(a.timestamp, "date") else dt.date.fromisoformat(str(a.timestamp)[:10])
            active_dates.add(d)
        except Exception:
            continue
    streak = compute_streak(active_dates, today=today)
    # ensure profile exists
    prof = db.table("user_profile").select("*").eq("user_id", user_id).execute().data
    if not prof:
        db.table("user_profile").upsert({"user_id": user_id, "weak_topics": [], "target_companies": [], "streak": streak, "last_active": today.isoformat()}, on_conflict="user_id").execute()
    else:
        db.table("user_profile").update({"streak": streak, "last_active": today.isoformat()}).eq("user_id", user_id).execute()
    return streak
