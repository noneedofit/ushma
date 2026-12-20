"""The demo cooling against PC2's real ladder (backend/src/ladder.py, imported,
not copied), through tools/demo_check.py."""

import sys
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "tools"))

import demo_check  # noqa: E402
from ladder import DEMO  # noqa: E402  (demo_check put backend/src on the path)

DEMO_ARGS = ["--cool", "B01"]  # the simulator's defaults are the demo


class Opts:
    max_seconds = 35
    min_gap = 3


@pytest.mark.parametrize("cold", [True, False])
def test_demo_fires_coach_asha_referral_in_turn(cold):
    for seed in range(40):
        args, readings = demo_check.simulate_run(DEMO_ARGS, seed, 25)
        fired = demo_check.run_ladder(readings, cold, DEMO)
        ok, problems, _ = demo_check.check(args, readings, fired, Opts)
        assert ok, f"seed {seed}: {problems}"


def test_spelled_out_command_matches_defaults():
    explicit = ["--cool", "B01", "--cool-after", "1", "--interval", "3",
                "--cool-rate", "0.19", "--cool-start", "36.6"]
    _, a = demo_check.simulate_run(DEMO_ARGS, 11, 25)
    _, b = demo_check.simulate_run(explicit, 11, 25)
    assert a == b


@pytest.mark.parametrize("seed", [1, 2, 3])
def test_a_calm_hour_raises_no_alerts(seed):
    # 1200 rounds x 3 s = 1 hour of 15 babies, nobody cooling (B01 would cool
    # after round 100000), cold night and demo rules: the touchiest setting.
    _, readings = demo_check.simulate_run(["--cool", "B01", "--cool-after", "100000"], seed, 1200)
    assert demo_check.run_ladder(readings, True, DEMO) == []


def test_main_exit_code():
    assert demo_check.main(["--quiet", "--trials", "2", "--", *DEMO_ARGS]) == 0
