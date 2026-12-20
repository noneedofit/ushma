"""How often does the alert ladder cry wolf, and what does it miss?

SIMULATED RESULTS, NOT CLINICAL EVIDENCE. No real baby was measured. Every
number depends on the assumptions below, and several of them are guesses.

Replays made-up nights through the REAL rules imported from src/ladder.py, in
the same way as alerts.py: on every skin-contact reading and on a 5-minute
sweep, with the same look-back limits, adding each alert to the history.

    python tools/alert_study.py            # full study, writes alert_study_results.md
    python tools/alert_study.py --quick    # small run to check that it works

The seed is fixed, so the same version gives the same numbers on any machine.
"""
import argparse
import math
import os
import random
import sys
from bisect import bisect_left
from collections import Counter
from dataclasses import dataclass, replace
from datetime import datetime, timedelta, timezone
from multiprocessing import Pool
from pathlib import Path
from statistics import median, quantiles

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "src"))
from ladder import ASHA_BELOW, COACH_VALID, LEVELS, REAL, REFERRAL_BELOW, Alert, Reading, decide  # noqa: E402

SEED = 20261220
# STUDY_OLD_RULES=1 replays the rules as they were before the "No reading since
# coaching" fix of 20 December 2026. An environment variable reaches the worker processes.
OLD_RULES = os.environ.get("STUDY_OLD_RULES") == "1"
VERSION = ("before" if OLD_RULES else "after") + " the \"No reading since coaching\" fix of 20 December 2026"
T0 = datetime(2026, 12, 20, 13, 30, tzinfo=timezone.utc)  # 19:00 IST
NIGHT = 12 * 60  # minutes
SWEEP = 5

# ---- Assumptions. SOURCE = published figure. GUESS = nobody has checked it. ----

# SOURCE: DS18B20 datasheet, DC characteristics: error limit ±0.5°C from -10 to +85°C,
# and 0.0625°C steps at 12 bits. Its typical error curve (Figure 17) draws ±3-sigma
# lines, so the limit is treated as 3 sigma. That reading of it is a GUESS.
OFFSET_LIMIT = 0.5
OFFSET_SD = OFFSET_LIMIT / 3
STEP = 0.0625
# GUESS: reading-to-reading noise from movement and contact. 0.02 is about what
# the project's simulator uses; a probe taped to a real baby is likely to be worse.
NOISE = (0.02, 0.05, 0.10, 0.20)
INTERVALS = (1, 5, 10)
# SOURCE for the limits: WHO normal range, 36.5-37.5°C. GUESS: the spread inside it.
BASE_MEAN, BASE_SD, BASE_MIN, BASE_MAX = 36.9, 0.2, 36.6, 37.3
HEALTHY_FLOOR = 36.5
# Daily rhythm. GUESS, guided by a study of 17 preterm babies whose average stayed
# within 36.8-37.0°C (Pediatric Research, pr2001106). Plus a GUESS for the roughly
# 90-minute skin rhythm mentioned in Scientific Reports 2024, s41598-024-60718-y.
DAILY_AMPLITUDE = (0.05, 0.15)
SHORT_AMPLITUDE, SHORT_PERIOD = (0.03, 0.10), (60, 120)
# Harmless dips: (average per night, depth °C, minutes falling, holding, recovering).
# GUESS, except that the bath is guided by a trial in 76 preterm babies where sponge
# bathing lowered the mean from 97.1 to 96.3°F (0.44°C), back by 30 min (PMC11439445).
NAPPY = (3.0, (0.1, 0.5), (3, 6), (1, 4), (10, 20))
BATH = (0.1, (0.3, 0.9), (5, 12), (0, 5), (25, 50))
LOOSE = (1.0, (0.5, 3.0), (0, 1), (2, 15), (1, 3))  # probe reads low, baby is fine
NO_CONTACT = (0.5, (0, 0), (0, 0), (5, 30), (0, 0))  # contact:false, so ignored
# GUESS: on a cold night the nappy and bath dips are this much deeper.
COLD_DIP = 1.3
# Truly cooling babies. GUESS: both rates, and how far below the limit they settle.
# Nobody warms the baby, so this is the worst case.
RATES = {"slow (0.5°C/h)": 0.5, "fast (2°C/h)": 2.0}
SETTLES = {"just below (0.2°C)": 0.2, "well below (1°C)": 1.0}
# The right alert has to come within this many minutes of truly crossing the limit,
# before or after. An alert from hours earlier is luck, and one from hours later is too late.
ALERT_WITHIN = 60


@dataclass(frozen=True)
class Setup:
    noise: float
    every: int
    cold: bool
    offset: bool = True
    dips: bool = True
    loose: bool = True
    drift: bool = True
    smooth: bool = False  # the possible change in the last table, not the live behaviour

    def seed(self):
        """Variants of one setup get the same babies and nights, so they compare fairly."""
        return f"{SEED}/{self.noise}/{self.every}/{self.cold}"


def poisson(rng, mean):
    limit, k, p = math.exp(-mean), 0, rng.random()
    while p > limit:
        k += 1
        p *= rng.random()
    return k


def make_dips(rng, kind, minutes, scale=1.0):
    average, depth, *spans = kind
    return [
        (rng.uniform(0, minutes), scale * rng.uniform(*depth), *(rng.uniform(*s) for s in spans))
        for _ in range(poisson(rng, average * minutes / NIGHT))
    ]


def dip_at(dips, t):
    """How far the deepest dip pulls the temperature down at minute t."""
    low = 0.0
    for start, depth, fall, hold, recover in dips:
        x = t - start
        if x < 0 or x >= fall + hold + recover:
            continue
        if x < fall:
            share = x / fall
        elif x < fall + hold:
            share = 1.0
        else:
            share = 1 - (x - fall - hold) / recover
        low = max(low, depth * share)
    return low


def make_baby(rng, setup):
    """Returns the healthy temperature of one baby as a function of minutes."""
    base = min(BASE_MAX, max(BASE_MIN, rng.gauss(BASE_MEAN, BASE_SD)))
    daily, short = rng.uniform(*DAILY_AMPLITUDE), rng.uniform(*SHORT_AMPLITUDE)
    period = rng.uniform(*SHORT_PERIOD)
    a, b = rng.uniform(0, math.tau), rng.uniform(0, math.tau)
    if not setup.drift:
        return lambda t: base
    return lambda t: max(
        HEALTHY_FLOOR,
        base + daily * math.sin(math.tau * t / 1440 + a) + short * math.sin(math.tau * t / period + b),
    )


def make_readings(rng, setup, truth, minutes):
    """(minute, °C) for each reading with skin contact, as a DS18B20 would give it."""
    offset = min(OFFSET_LIMIT, max(-OFFSET_LIMIT, rng.gauss(0, OFFSET_SD)))
    scale = COLD_DIP if setup.cold else 1.0
    care = make_dips(rng, NAPPY, minutes, scale) + make_dips(rng, BATH, minutes, scale)
    loose = make_dips(rng, LOOSE, minutes)
    gaps = make_dips(rng, NO_CONTACT, minutes)
    if not setup.offset:
        offset = 0.0
    if not setup.dips:
        care = []
    if not setup.loose:
        loose, gaps = [], []
    readings, t = [], rng.uniform(0, setup.every)
    while t < minutes:
        noise = rng.gauss(0, setup.noise)
        if not any(start <= t < start + hold for start, _, _, hold, _ in gaps):
            temp = truth(t) - dip_at(care, t) - dip_at(loose, t) + offset + noise
            readings.append((t, round(round(temp / STEP) * STEP, 2)))
        t += setup.every
    return readings


def moment(minute):
    return T0 + timedelta(seconds=int(minute * 60))


def replay(rng, readings, cold, minutes, smooth=False):
    """Run the live logic over one night. Returns [(minute, Decision)]."""
    start = rng.uniform(0, SWEEP)
    sweeps = [start + i * SWEEP for i in range(int((minutes - start) // SWEEP) + 1)]
    calls = sorted([(t, 0, temp) for t, temp in readings] + [(t, 1, None) for t in sweeps])
    seen, history, raised = [], [], []
    for t, _, temp in calls:
        at = moment(t)
        if temp is not None:
            seen.append(Reading(at, temp))
        # The same look-back as the two queries in alerts.py evaluate().
        recent = [a for a in history if a.at >= at - COACH_VALID]
        coached = max((a.at for a in recent if a.level == "coach"), default=at)
        since = at - REAL.window if OLD_RULES else min(at - REAL.window, coached)
        window = seen[bisect_left(seen, since, key=lambda r: r.at):]
        if smooth:
            window = [
                Reading(r.at, median(x.temp for x in window[max(0, i - 2): i + 1]))
                for i, r in enumerate(window)
            ]
        decision = decide(window, recent, cold, at, REAL)
        if decision:
            history.append(Alert(at, decision.level, decision.temp))
            raised.append((t, decision))
    return raised


def cause(decision):
    for start in ("Fell", "No rise", "No reading"):
        if decision.reason.startswith(start):
            return start.lower()
    return decision.reason


def healthy_night(job):
    setup, i = job
    rng = random.Random(f"{setup.seed()}/healthy/{i}")
    readings = make_readings(rng, setup, make_baby(rng, setup), NIGHT)
    raised = replay(rng, readings, setup.cold, NIGHT, setup.smooth)
    return Counter((d.level, cause(d)) for _, d in raised)


def cooling_night(job):
    """One baby that truly falls below `limit` and stays there. Minutes are from the crossing."""
    setup, limit, rate, margin, i = job
    rng = random.Random(f"{setup.seed()}/cooling/{limit}/{rate}/{margin}/{i}")
    healthy = make_baby(rng, setup)
    onset = rng.uniform(60, 120)
    top = healthy(onset)
    crossing = onset + (top - limit) / rate * 60
    floor = limit - margin

    def truth(t):
        return healthy(t) if t < onset else max(floor, top - rate * (t - onset) / 60)

    minutes = crossing + ALERT_WITHIN + 1
    raised = replay(rng, make_readings(rng, setup, truth, minutes), setup.cold, minutes, setup.smooth)
    needed = LEVELS.index("asha" if limit == ASHA_BELOW else "referral")
    right = [
        t for t, d in raised if LEVELS.index(d.level) >= needed and abs(t - crossing) <= ALERT_WITHIN
    ]
    warned = any(onset <= t <= crossing for t, _ in raised)
    return (right[0] - crossing if right else None), warned


def per_100(total, nights):
    return total / nights * 100


def healthy_table(pool, nights, setups):
    rows = []
    for setup in setups:
        results = pool.map(healthy_night, [(setup, i) for i in range(nights)], chunksize=50)
        counts = {lv: [sum(n for (level, _), n in r.items() if level == lv) for r in results] for lv in LEVELS}
        causes = sum(results, Counter())
        quiet = sum(1 for r in results if not r) / nights * 100
        rows.append((setup, {lv: per_100(sum(c), nights) for lv, c in counts.items()}, counts, quiet, causes))
        print("healthy", setup, {k: round(v, 1) for k, v in rows[-1][1].items()}, flush=True)
    return rows


def margin_of(counts):
    """95% margin on alerts per 100 nights, from the simulation only."""
    n = len(counts)
    mean = sum(counts) / n
    sd = math.sqrt(sum((c - mean) ** 2 for c in counts) / (n - 1))
    return 1.96 * sd / math.sqrt(n) * 100


def number(x):
    return f"{x:.0f}" if x >= 10 else f"{x:.1f}"


def cooling(pool, babies, setup, limit, rate, margin):
    return pool.map(cooling_night, [(setup, limit, rate, margin, i) for i in range(babies)], chunksize=50)


def cooling_cells(pool, babies, *scenario):
    results = cooling(pool, babies, *scenario)
    delays = [d for d, _ in results if d is not None]
    missed = 100 * (babies - len(delays)) / babies
    cuts = quantiles(delays, n=20)
    warned = 100 * sum(w for _, w in results) / babies
    return f"{missed:.1f}% | {median(delays):.0f} min ({cuts[0]:.0f} to {cuts[-1]:.0f}) | {warned:.0f}%"


def report(pool, nights, babies):
    out = []
    say = out.append
    night = {False: "Normal", True: "Cold"}

    grid = [Setup(noise, every, cold) for cold in (False, True) for every in INTERVALS for noise in NOISE]
    say("## False alarms on healthy babies\n")
    say(f"Alerts per baby per 100 nights, each night 12 hours. {nights:,} nights per row, "
        f"{nights * len(grid):,} in total. ± is the 95% margin from the simulation only.\n")
    say("| Night | Reading every | Noise (SD) | coach | asha | referral | Nights with no alert |")
    say("|---|---|---|---|---|---|---|")
    for setup, rate, counts, quiet, _ in healthy_table(pool, nights, grid):
        cells = " | ".join(f"{number(rate[lv])} ± {number(margin_of(counts[lv]))}" for lv in LEVELS)
        say(f"| {night[setup.cold]} | {setup.every} min | {setup.noise:.2f}°C | {cells} | {quiet:.0f}% |")

    say("\n## What causes them\n")
    say(f"Readings every 5 minutes, noise 0.05°C, with one source removed at a time. {nights:,} nights per row.\n")
    say("| Night | Change | coach | asha | referral |")
    say("|---|---|---|---|---|")
    reasons = {}
    for cold in (False, True):
        usual = Setup(0.05, 5, cold)
        variants = {
            "Everything included": usual,
            "Perfectly accurate probes": replace(usual, offset=False),
            "No loose or detached probes": replace(usual, loose=False),
            "No nappy changes or baths": replace(usual, dips=False),
            "No daily or 90-minute drift": replace(usual, drift=False),
        }
        for (label, _), (_, rate, _, _, causes) in zip(
            variants.items(), healthy_table(pool, nights, variants.values())
        ):
            say(f"| {night[cold]} | {label} | " + " | ".join(number(rate[lv]) for lv in LEVELS) + " |")
            if label == "Everything included":
                reasons[cold] = causes
    say("\nWhich rule raised them, with everything included (alerts per 100 nights):\n")
    say("| Rule | Normal night | Cold night |")
    say("|---|---|---|")
    for key in sorted(reasons[False] | reasons[True], key=lambda k: (LEVELS.index(k[0]), k[1])):
        say(f"| {key[0]}: {key[1]} | " + " | ".join(number(per_100(reasons[c][key], nights)) for c in (False, True)) + " |")

    say("\n## Babies that truly get cold\n")
    say(f"The right alert is `asha` or higher below 36°C, and `referral` below 35°C. Missed means none "
        f"within {ALERT_WITHIN} minutes of truly crossing the limit, before or after. Delay counts from that "
        f"crossing to the alert being raised, for babies that were not missed; a minus sign means the alert "
        f"came first. \"Any warning first\" is the share that got any alert between starting to cool and "
        f"crossing the limit. Noise 0.05°C, {babies:,} babies per row.\n")
    say("| Truly below | Cooling | Settles | Night | Reading every | Missed | Delay: median (middle 90%) | Any warning first |")
    say("|---|---|---|---|---|---|---|---|")
    total = 0
    for limit in (ASHA_BELOW, REFERRAL_BELOW):
        for speed, rate in RATES.items():
            for settle, margin in SETTLES.items():
                for cold in (False, True):
                    for every in INTERVALS:
                        cells = cooling_cells(pool, babies, Setup(0.05, every, cold), limit, rate, margin)
                        say(f"| {limit:.0f}°C | {speed} | {settle} | {night[cold]} | {every} min | {cells} |")
                        total += babies
                        print(out[-1].encode("ascii", "replace").decode(), flush=True)
    say(f"\n{total:,} cooling babies in total.")

    say("\n## One possible change, for the team to decide\n")
    say("Not live, and the rules are not edited: each reading is replaced by the middle one of the last three "
        "before the same rules see it. Readings every 5 minutes, the same babies and nights in each pair.\n")
    say("| Night | Noise (SD) | Readings | coach | asha | referral | Missed below 36°C | Missed below 35°C |")
    say("|---|---|---|---|---|---|---|---|")
    for cold in (False, True):
        for noise in (0.05, 0.10):
            for smooth in (False, True):
                setup = Setup(noise, 5, cold, smooth=smooth)
                (_, rate, _, _, _), = healthy_table(pool, nights, [setup])
                missed = []
                for limit in (ASHA_BELOW, REFERRAL_BELOW):
                    runs = [cooling(pool, babies, setup, limit, r, m) for r in RATES.values() for m in SETTLES.values()]
                    delays = [d for run in runs for d, _ in run]
                    found = [d for d in delays if d is not None]
                    missed.append(f"{100 * (1 - len(found) / len(delays)):.1f}%, median {median(found):.0f} min")
                say(f"| {night[cold]} | {noise:.2f}°C | {'Middle of 3' if smooth else 'As live'} | "
                    + " | ".join(number(rate[lv]) for lv in LEVELS) + " | " + " | ".join(missed) + " |")
                print(out[-1].encode("ascii", "replace").decode(), flush=True)
    return "\n".join(out)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--quick", action="store_true", help="few nights, prints only")
    args = parser.parse_args()
    nights, babies = (60, 60) if args.quick else (2000, 1000)
    with Pool(max(1, (os.cpu_count() or 2) - 1)) as pool:
        body = report(pool, nights, babies)
    if args.quick:
        return
    path = Path(__file__).with_name("alert_study_results.md")
    head = (
        "# Alert study results\n\n"
        "**Simulated results, not clinical evidence.** Made by `alert_study.py` with the REAL rules "
        f"in `src/ladder.py` {VERSION}, and seed {SEED}. The assumptions, with their sources and "
        "guesses, are listed at the top of that script and summarised in `README.md`.\n\n"
    )
    path.write_bytes((head + body + "\n").encode("utf-8"))
    print("Wrote", path.name)


if __name__ == "__main__":
    main()
