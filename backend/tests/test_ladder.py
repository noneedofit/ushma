import random
from datetime import datetime, timedelta, timezone

import pytest

from ladder import DEMO, REAL, Alert, Reading, decide

T0 = datetime(2026, 12, 20, 21, 0, tzinfo=timezone.utc)


def at(minutes):
    return T0 + timedelta(minutes=minutes)


def run(temps, alerts=(), cold=False, every=5, when=None):
    """Readings `every` minutes apart, judged at the last one (or at `when`)."""
    readings = [Reading(at(i * every), t) for i, t in enumerate(temps)]
    moment = at(when) if when is not None else readings[-1].at
    return decide(readings, list(alerts), cold, moment)


def level(*args, **kwargs):
    decision = run(*args, **kwargs)
    return decision and decision.level


def play(temps, seconds, cold, rules):
    """Feed readings one at a time, as the Lambda sees them. Returns the levels."""
    readings, alerts = [], []
    for i, temp in enumerate(temps):
        now = T0 + timedelta(seconds=i * seconds)
        readings.append(Reading(now, temp))
        decision = decide(readings, alerts, cold, now, rules)
        if decision:
            alerts.append(Alert(now, decision.level, decision.temp))
    return [a.level for a in alerts]


def test_steady_warm_baby_is_quiet():
    assert level([36.8, 36.9, 36.8, 36.8]) is None


def test_three_falling_readings_coach():
    assert level([37.0, 36.7]) is None
    assert level([37.0, 36.8, 36.7]) == "coach"


def test_slow_fall_with_repeated_values_still_counts():
    assert level([37.0, 37.0, 36.9, 36.8, 36.8, 36.7]) == "coach"


def test_small_wobble_does_not_coach():
    assert level([36.9, 36.8, 36.7]) is None


def test_a_rise_breaks_the_trend():
    assert level([37.0, 36.7, 36.8, 36.6]) is None


def test_fever_coming_down_does_not_coach():
    assert level([38.5, 38.2, 37.9]) is None


def test_below_36_goes_to_asha():
    assert level([36.1, 35.9, 35.8]) == "asha"


def test_exactly_36_is_not_below():
    assert level([36.0, 36.0]) is None


def test_one_low_reading_is_not_enough():
    assert level([36.8, 36.8, 35.2]) == "coach"  # a fall, but not confirmed below 36
    assert level([36.8, 35.2, 36.8]) is None


def test_a_lone_low_reading_waits_for_confirmation():
    assert level([35.5]) is None
    assert level([35.5, 35.4]) == "asha"


def test_below_35_is_referral():
    assert level([35.1, 34.9]) == "asha"  # referral not confirmed yet
    assert level([35.1, 34.9, 34.8]) == "referral"


def test_no_rise_after_coach_goes_to_asha():
    coach = [Alert(at(0), "coach", 36.3)]
    flat = [36.3] * 7
    assert level(flat[:6], coach) is None  # 25 min
    assert level(flat, coach) == "asha"  # 30 min


def test_rise_or_normal_after_coach_does_not_escalate():
    assert level([36.2, 36.2, 36.2, 36.3, 36.3, 36.4, 36.4], [Alert(at(0), "coach", 36.2)]) is None
    assert level([36.7] * 7, [Alert(at(0), "coach", 36.7)]) is None


def test_silence_after_coach_goes_to_asha_once():
    coach = Alert(at(0), "coach", 36.7)
    decision = run([36.7], [coach], when=31)
    assert (decision.level, decision.reason) == ("asha", "No reading since coaching")
    escalated = [coach, Alert(at(31), "asha", 36.7)]
    assert all(level([36.7], escalated, when=m) is None for m in range(32, 200))


def test_same_level_is_quiet_for_an_hour_then_repeats():
    cold_baby = [35.8] * 30
    sent = [Alert(at(0), "asha", 35.8)]
    assert level(cold_baby[:12], sent) is None  # 55 min
    assert level(cold_baby[:13], sent) == "asha"  # 60 min


def test_higher_level_is_never_held_back():
    assert level([34.9, 34.8], [Alert(at(0), "asha", 35.5)]) == "referral"


def test_lower_level_is_held_back_after_a_higher_one():
    assert level([36.9, 36.7, 36.5], [Alert(at(0), "asha", 35.9)]) is None


def test_cold_night_acts_earlier():
    assert level([37.0, 36.7]) is None
    assert level([37.0, 36.7], cold=True) == "coach"
    assert level([36.4, 36.4]) is None
    assert level([36.4, 36.4], cold=True) == "coach"
    coach = [Alert(at(0), "coach", 36.6)]
    assert level([36.6], coach, when=16) is None
    assert level([36.6], coach, when=16, cold=True) == "asha"


@pytest.mark.parametrize("cold", [False, True])
@pytest.mark.parametrize("seconds", [1, 2, 3])
def test_demo_shows_all_three_levels_in_15_seconds(seconds, cold):
    steps = 15 // seconds
    temps = [round(36.8 - 2.0 * i / steps, 2) for i in range(steps + 1)]  # 36.8 -> 34.8
    assert play(temps, seconds, cold, DEMO) == ["coach", "asha", "referral"]


def pc1_baby(rng, cooling):
    """The temperature model from device/simulator/model.py."""
    baseline = temp = rng.uniform(36.6, 37.1)
    while True:
        noise = rng.gauss(0, 0.04)
        if cooling:
            temp = max(34.5, temp - 0.15 + noise)
        else:
            temp += (baseline - temp) * 0.3 + noise
        yield round(temp, 2)


@pytest.mark.parametrize("cold", [False, True])
@pytest.mark.parametrize("rules", [REAL, DEMO])
def test_pc1_cooling_baby_gets_every_level_in_order(rules, cold):
    for seed in range(50):
        baby = pc1_baby(random.Random(seed), cooling=True)
        assert play([next(baby) for _ in range(20)], 5, cold, rules) == ["coach", "asha", "referral"]


def test_pc1_healthy_babies_stay_quiet():
    """14 healthy babies for 10 minutes, on an ordinary night."""
    for seed in range(14):
        baby = pc1_baby(random.Random(seed), cooling=False)
        temps = [next(baby) for _ in range(120)]
        assert play(temps, 5, False, REAL) == [] and play(temps, 5, False, DEMO) == []
