"""Check the demo cooling against PC2's real alert ladder, offline.

Replays simulator/simulate.py with the flags you give (after `--`) on a fake
clock, so no waiting and no AWS, then feeds every reading, in order, through
backend/src/ladder.py's decide() the way backend/src/alerts.py does:
skin-contact readings in the rules' window up to the reading's ts, this baby's
alerts from the last COACH_VALID, and each alert added to the list as it fires.

  python tools/demo_check.py -- --cool B01 --cool-after 2 --interval 2 --cool-rate 0.12 --cool-start 36.6

Options before `--`:
  --cold true|false|both   which forecast to assume (default both)
  --trials N               runs per forecast, each with a fresh random seed (default 3)
  --rules DEMO|REAL        rule set (default DEMO, what the demo deploy uses)
  --rounds N               rounds to replay if the flags don't say (default 25)
  --quiet                  only the summary lines

Passes when, for every run: the first three alerts for the cooled baby are
coach, asha, referral in that order; referral comes within --max-seconds
(default 35) of the start; the baby ends below 35.0 C; consecutive alerts are
at least --min-gap seconds apart (default 3, the dashboard polls every 3 s);
and no other baby gets any alert.
"""

import argparse
import contextlib
import io
import random
import sys
from datetime import datetime, timedelta, timezone
from pathlib import Path

DEVICE_DIR = Path(__file__).resolve().parent.parent
REPO_DIR = DEVICE_DIR.parent
sys.path.insert(0, str(DEVICE_DIR / "simulator"))
sys.path.insert(0, str(REPO_DIR / "backend" / "src"))

import simulate  # noqa: E402
from ladder import COACH_VALID, DEMO, LEVELS, REAL, Alert, Reading, decide  # noqa: E402

START = datetime(2026, 12, 20, 21, 0, 0, tzinfo=timezone.utc)


class FakeClock:
    def __init__(self, start):
        self.now = start

    def __call__(self):
        return self.now

    def sleep(self, seconds):
        self.now += timedelta(seconds=seconds)


class Collector:
    def __init__(self):
        self.readings = []

    def send(self, reading):
        self.readings.append(reading)

    def flush(self):
        pass

    def close(self):
        pass


def simulate_run(sim_argv, seed, default_rounds):
    """The exact reading sequence simulate.py would send, with timestamps."""
    args = simulate.parse_args([*sim_argv, "--transport", "stdout"])
    args.seed = seed
    if args.rounds == 0:
        args.rounds = default_rounds
    babies = simulate.build_babies(args)
    clock, out = FakeClock(START), Collector()
    with contextlib.redirect_stderr(io.StringIO()):  # the simulator's own progress lines
        simulate.run_live(args, babies, out, now=START, clock=clock, sleep=clock.sleep)
    return args, out.readings


def from_ts(ts):
    return datetime.fromisoformat(ts.replace("Z", "+00:00"))


def run_ladder(readings, cold, rules):
    """Every reading through decide(), like backend/src/alerts.py evaluate()."""
    history, alerts, fired = {}, {}, []
    for r in readings:
        bid, at = r["babyId"], from_ts(r["ts"])
        history.setdefault(bid, []).append(r)
        if r["contact"] is False:
            continue  # alerts.on_reading ignores these
        window = [Reading(from_ts(x["ts"]), float(x["tempC"])) for x in history[bid]
                  if x["contact"] is not False and at - rules.window <= from_ts(x["ts"]) <= at]
        recent = [a for a in alerts.get(bid, []) if at - COACH_VALID <= a.at <= at]
        decision = decide(window, recent, cold, at, rules)
        if decision:
            alerts.setdefault(bid, []).append(Alert(at, decision.level, decision.temp))
            fired.append((r, decision))
    return fired


def check(args, readings, fired, opts):
    """Return (ok, problems, b01 alert list)."""
    target = args.cool[0]
    mine = [(r, d) for r, d in fired if r["babyId"] == target]
    others = [(r, d) for r, d in fired if r["babyId"] != target]
    problems = []
    levels = [d.level for _, d in mine]
    if levels[:3] != LEVELS:
        problems.append(f"{target} alerts were {levels}, expected coach, asha, referral first")
    offsets = [(from_ts(r["ts"]) - START).total_seconds() for r, _ in mine[:3]]
    if len(offsets) == 3 and offsets[2] > opts.max_seconds:
        problems.append(f"referral at {offsets[2]:.0f} s, over {opts.max_seconds} s")
    gaps = [b - a for a, b in zip(offsets, offsets[1:])]
    if any(g < opts.min_gap for g in gaps):
        problems.append(f"alerts only {min(gaps):.0f} s apart (dashboard polls every 3 s)")
    last = [r for r in readings if r["babyId"] == target][-1]
    if last["tempC"] >= 35.0:
        problems.append(f"{target} ended at {last['tempC']} C, not below 35.0")
    if others:
        problems.append("other babies alerted: " + ", ".join(
            f"{r['babyId']} {d.level} at {r['ts']}" for r, d in others))
    return not problems, problems, mine


def print_table(target, readings, mine):
    fired_at = {r["ts"]: d for r, d in mine}
    print(f"  {'t+s':>4}  {'tempC':>6}  contact  alert")
    for r in readings:
        if r["babyId"] != target:
            continue
        d = fired_at.get(r["ts"])
        offset = (from_ts(r["ts"]) - START).total_seconds()
        alert = f"{d.level.upper():8} {d.reason}" if d else ""
        print(f"  {offset:>4.0f}  {r['tempC']:>6.2f}  {str(r['contact']).lower():7}  {alert}")


def main(argv=None):
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(encoding="utf-8")  # the ladder's reasons say "°C"
    argv = sys.argv[1:] if argv is None else argv
    if "--" in argv:
        split = argv.index("--")
        mine, sim_argv = argv[:split], argv[split + 1:]
    else:
        mine, sim_argv = argv, []
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument("--cold", choices=["true", "false", "both"], default="both")
    p.add_argument("--trials", type=int, default=3)
    p.add_argument("--rules", choices=["DEMO", "REAL"], default="DEMO")
    p.add_argument("--rounds", type=int, default=25)
    p.add_argument("--max-seconds", type=float, default=35)
    p.add_argument("--min-gap", type=float, default=3)
    p.add_argument("--quiet", action="store_true")
    opts = p.parse_args(mine)
    if "--cool" not in sim_argv:
        sys.exit("give the simulator flags after --, including --cool B01")

    rules = DEMO if opts.rules == "DEMO" else REAL
    colds = {"true": [True], "false": [False], "both": [True, False]}[opts.cold]
    print("simulate.py " + " ".join(sim_argv))
    failures = 0
    for cold in colds:
        for trial in range(opts.trials):
            seed = random.randrange(1_000_000)
            args, readings = simulate_run(sim_argv, seed, opts.rounds)
            fired = run_ladder(readings, cold, rules)
            ok, problems, alerts = check(args, readings, fired, opts)
            failures += not ok
            when = ", ".join(
                f"{d.level} t+{(from_ts(r['ts']) - START).total_seconds():.0f}s" for r, d in alerts[:3])
            print(f"\n[{'PASS' if ok else 'FAIL'}] cold_night={cold} seed={seed} rules={opts.rules}: {when}")
            for problem in problems:
                print(f"  - {problem}")
            if not opts.quiet and (trial == 0 or not ok):
                print_table(args.cool[0], readings, alerts)
    total = len(colds) * opts.trials
    print(f"\n{total - failures}/{total} runs passed")
    return 1 if failures else 0


if __name__ == "__main__":
    sys.exit(main())
