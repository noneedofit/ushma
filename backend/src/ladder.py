"""The alert ladder: coach -> asha -> referral.

Pure logic with no AWS calls, so every rule can be tested directly.
"""
from dataclasses import dataclass
from datetime import datetime, timedelta

LEVELS = ["coach", "asha", "referral"]

REFERRAL_BELOW = 35.0
ASHA_BELOW = 36.0
NORMAL_FROM = 36.5  # WHO normal range is 36.5-37.5
NORMAL_TO = 37.5
MIN_DROP = 0.3  # a smaller total fall is treated as sensor noise
MIN_RISE = 0.1
COACH_VALID = timedelta(minutes=120)  # how long an unanswered coach can still escalate


@dataclass(frozen=True)
class Rules:
    no_rise: timedelta  # wait after coaching before telling the ASHA worker
    repeat: timedelta  # quiet time before the same level can go out again
    window: timedelta  # how far back readings count
    confirm: int  # readings in a row needed below the ASHA and referral limits
    coach_below_normal: bool  # coach below 36.5 on any night, not just cold ones


REAL = Rules(timedelta(minutes=30), timedelta(minutes=60), timedelta(minutes=60), 2, False)
# Short waits so the whole ladder fits in a live demo. Never for real babies.
DEMO = Rules(timedelta(seconds=5), timedelta(minutes=2), timedelta(minutes=2), 1, True)


@dataclass(frozen=True)
class Reading:
    at: datetime
    temp: float


@dataclass(frozen=True)
class Alert:
    at: datetime
    level: str
    temp: float


@dataclass(frozen=True)
class Decision:
    level: str
    reason: str
    temp: float


def decide(readings, alerts, cold_night, at, rules=REAL):
    """Return the alert to raise at time `at`, or None.

    readings: skin-contact readings only, oldest first, going back to the start of
        the window or to the latest coach alert, whichever is earlier.
    alerts: this baby's recent alerts, in any order.
    """
    history = [r for r in readings if r.at <= at]
    readings = [r for r in history if at - rules.window <= r.at]

    # "On cold nights, act one step earlier": coach on a shorter trend or as soon
    # as the baby is below normal, and wait half as long before telling the ASHA.
    decision = (
        _below(readings, REFERRAL_BELOW, "referral", rules.confirm)
        or _below(readings, ASHA_BELOW, "asha", rules.confirm)
        # Looks past the window, so a baby that warmed up and then went quiet isn't
        # reported as having no reading since coaching.
        or _no_rise(history, alerts, at, rules.no_rise / 2 if cold_night else rules.no_rise)
        or _falling(readings, 2 if cold_night else 3)
        or (_below(readings, NORMAL_FROM, "coach", 2) if cold_night or rules.coach_below_normal else None)
    )
    if not decision:
        return None

    # Stay quiet if the same or a higher level went out recently.
    rank = LEVELS.index(decision.level)
    if any(LEVELS.index(a.level) >= rank and at - a.at < rules.repeat for a in alerts):
        return None
    return decision


def _below(readings, limit, level, confirm):
    """Needs `confirm` readings in a row, so one bad reading can't raise an alarm.

    If there are fewer readings than that in the window, act on what there is.
    """
    last = readings[-confirm:]
    if last and all(r.temp < limit for r in last):
        return Decision(level, f"Below {limit:.1f}°C", last[-1].temp)
    return None


def _no_rise(readings, alerts, at, wait):
    coaches = [a for a in alerts if a.level == "coach" and wait <= at - a.at <= COACH_VALID]
    if not coaches:
        return None
    coach = max(coaches, key=lambda a: a.at)
    if any(a.level != "coach" and a.at > coach.at for a in alerts):
        return None  # already escalated

    since = [r for r in readings if r.at > coach.at]
    if not since:
        return Decision("asha", "No reading since coaching", coach.temp)
    latest = since[-1].temp
    if latest >= NORMAL_FROM or latest >= coach.temp + MIN_RISE - 1e-9:
        return None
    seconds = int((at - coach.at).total_seconds())
    waited = f"{seconds // 60} min" if seconds >= 60 else f"{seconds} s"
    return Decision("asha", f"No rise {waited} after coaching", latest)


def _falling(readings, trend_length):
    """The latest unbroken run of readings that never goes up."""
    if not readings or readings[-1].temp >= NORMAL_TO:
        return None
    run = [readings[-1]]
    for r in reversed(readings[:-1]):
        if r.temp < run[-1].temp:
            break
        run.append(r)
    drop = run[-1].temp - run[0].temp
    if len(run) >= trend_length and drop >= MIN_DROP - 1e-9:
        return Decision("coach", f"Fell {drop:.1f}°C over {len(run)} readings", run[0].temp)
    return None
