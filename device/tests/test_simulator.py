import json
import random

import ingest_readings as ing
import model
import simulate


def test_normal_baby_stays_healthy():
    baby = model.Baby("B01", random.Random(1))
    temps = [baby.step()[0] for _ in range(200)]
    assert all(36.0 < t < 37.6 for t in temps)


def test_cooling_baby_drops_to_floor_with_contact():
    baby = model.Baby("B03", random.Random(2), mode="cooling")
    readings = [baby.step() for _ in range(40)]
    temps = [t for t, _ in readings]
    assert temps[5] < temps[0]
    assert min(temps) >= 34.5 and temps[-1] < 34.7
    assert all(contact for _, contact in readings)


def test_warming_baby_recovers_and_goes_normal():
    baby = model.Baby("B03", random.Random(3), temp=34.6, mode="warming")
    for _ in range(60):
        baby.step()
    assert baby.mode == "normal" and baby.temp > 36.3


def test_detached_sensor_reports_no_contact():
    baby = model.Baby("B07", random.Random(4), mode="detached")
    temp, contact = baby.step()
    assert contact is False and temp < 25


def test_load_baby_ids(tmp_path):
    assert model.load_baby_ids(tmp_path / "missing.json") == model.DEFAULT_BABY_IDS
    (tmp_path / "a.json").write_text(json.dumps([{"babyId": "X1"}, {"babyId": "X2"}]))
    assert model.load_baby_ids(tmp_path / "a.json") == ["X1", "X2"]
    (tmp_path / "b.json").write_text(json.dumps({"babies": [{"babyId": "Y1"}]}))
    assert model.load_baby_ids(tmp_path / "b.json") == ["Y1"]


def run_sim(capsys, *argv):
    simulate.main(["--transport", "stdout", "--interval", "0", "--seed", "7",
                   "--seed-file", "nope.json", *argv])
    return [json.loads(line) for line in capsys.readouterr().out.splitlines()]


def test_stdout_run_matches_contract_and_passes_ingest(capsys):
    out = run_sim(capsys, "--rounds", "2")
    assert len(out) == 30
    assert {r["babyId"] for r in out} == set(model.DEFAULT_BABY_IDS)
    for r in out:
        assert set(r) == {"babyId", "tempC", "ts", "contact", "battery"}
        ing.to_item(r)  # the Lambda accepts every simulated reading
    # interval 0: rounds land in the same second but must not share a sort key
    b01 = [r["ts"] for r in out if r["babyId"] == "B01"]
    assert len(set(b01)) == 2


def test_cool_scenario_with_fast_clock(capsys):
    out = run_sim(capsys, "--only", "B03", "--rounds", "12", "--cool", "B03",
                  "--cool-after", "2", "--step-minutes", "5")
    temps = [r["tempC"] for r in out]
    assert temps[-1] < temps[1] - 1.0
    ts = [r["ts"] for r in out]
    assert ts == sorted(ts) and len(set(ts)) == 12  # 5 simulated minutes apart


def test_exclude_and_backfill(capsys):
    out = run_sim(capsys, "--exclude", "B01", "--backfill-hours", "1",
                  "--backfill-step-minutes", "10", "--no-live")
    assert len(out) == 6 * 14
    assert "B01" not in {r["babyId"] for r in out}
