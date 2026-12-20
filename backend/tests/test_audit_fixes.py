"""Reproduction & regression tests for backend audit items."""
import io
import math
import sys
import time
from datetime import datetime, timedelta, timezone
from decimal import Decimal
from pathlib import Path

import pytest
from botocore.exceptions import ClientError

import alerts
import api
import common
import ladder
import messages

REPO = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(REPO / "device" / "lambda"))
sys.path.insert(0, str(REPO / "device" / "simulator"))

import ingest_readings  # noqa: E402
import simulate  # noqa: E402

from test_backend import ACK, world  # noqa: F401, E402


# --- backend#1: ack validates ts and returns 404 for unknown baby ---
def test_ack_rejects_bad_ts_and_unknown_baby(world):  # noqa: F811
    for temp in (37.0, 36.8, 36.6, 35.9, 35.8):
        world.read(temp)
    status, _ = world.call(ACK, babyId="B01", ts="z")
    assert status == 400
    status, _ = world.call(ACK, babyId="B01", ts="not-a-timestamp")
    assert status == 400
    # Open alerts must still be intact
    assert len(world.call("GET /babies")[1][0]["openAlerts"]) == 2
    # Unknown baby -> 404
    status, _ = world.call(ACK, babyId="B99", ts="2026-12-20T18:00:00Z")
    assert status == 404


# --- backend#3: conditional alert write before sending notifications ---
def test_conditional_alert_write_skips_duplicate_send(world, monkeypatch):  # noqa: F811
    world.read(35.8)
    world.read(35.7)
    assert world.levels() == ["asha"]
    sent_before = len(world.texts)

    real_put = common.table("alerts").put_item
    calls = []

    def conflict_put(**kwargs):
        calls.append(kwargs)
        assert "ConditionExpression" in kwargs
        raise ClientError(
            {"Error": {"Code": "ConditionalCheckFailedException", "Message": "exists"}},
            "PutItem",
        )

    monkeypatch.setattr(common.table("alerts"), "put_item", conflict_put)
    # Force a fresh evaluate at the same timestamp with an empty alert history
    # so decide() wants to emit again; the conditional put must block it and NOT send SMS.
    real_query = common.query_all
    monkeypatch.setattr(
        alerts,
        "query_all",
        lambda name, **kw: [] if name == "alerts" else real_query(name, **kw),
    )
    baby = common.table("babies").get_item(Key={"babyId": "B01"})["Item"]
    alerts.evaluate(baby, world.clock)
    assert len(calls) == 1
    assert len(world.texts) == sent_before


# --- backend#4: dedupe reads alerts up to max(at, now) ---
def test_delayed_out_of_order_reading_sees_later_alert(world):  # noqa: F811
    # Alert at T0+15m
    world.read(35.8)
    world.read(35.7)
    world.read(35.6)
    assert world.levels() == ["asha"]
    sent_before = len(world.texts)

    # Now insert a delayed reading timestamped 10 min BEFORE world.clock
    earlier = world.clock - timedelta(minutes=10)
    common.table("readings").put_item(
        Item={"babyId": "B01", "ts": common.to_ts(earlier), "tempC": Decimal("35.5"), "contact": True}
    )
    common.table("readings").put_item(
        Item={"babyId": "B01", "ts": common.to_ts(earlier - timedelta(minutes=5)), "tempC": Decimal("35.4"), "contact": True}
    )
    res = world.deliver("B01", common.to_ts(earlier))
    assert res == {"batchItemFailures": []}
    assert world.levels() == ["asha"]
    assert len(world.texts) == sent_before


# --- backend#5: missing tempC or district logs and skips, never raises ---
def test_missing_tempC_or_district_does_not_raise(world):  # noqa: F811
    # Reading missing tempC
    ts = common.to_ts(world.clock + timedelta(minutes=5))
    world.clock += timedelta(minutes=5)
    common.table("readings").put_item(
        Item={"babyId": "B01", "ts": ts, "contact": True}
    )
    assert world.deliver("B01", ts) == {"batchItemFailures": []}

    # Stream record missing babyId/ts
    assert alerts.handler(
        {"Records": [{"dynamodb": {"NewImage": {}, "SequenceNumber": "99"}}]}, None
    ) == {"batchItemFailures": []}

    # Baby missing district
    common.table("babies").put_item(
        Item={"babyId": "B77", "name": "NoDistrict", "dayOfLife": 3, "weightKg": Decimal("2.4")}
    )
    world.clock += timedelta(minutes=5)
    ts2 = common.to_ts(world.clock)
    common.table("readings").put_item(
        Item={"babyId": "B77", "ts": ts2, "tempC": Decimal("35.0"), "contact": True}
    )
    assert world.deliver("B77", ts2) == {"batchItemFailures": []}


# --- backend#6: ttl attribute on newly written readings and alerts ---
def test_ttl_written_on_readings_and_alerts(world):  # noqa: F811
    now_s = int(time.time())
    item = ingest_readings.to_item(
        {"babyId": "B01", "tempC": 36.8, "ts": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")}
    )
    assert "ttl" in item
    assert now_s + 29 * 86400 <= item["ttl"] <= now_s + 31 * 86400

    world.read(35.8)
    world.read(35.7)
    row = common.table("alerts").scan()["Items"][0]
    assert "ttl" in row
    assert isinstance(row["ttl"], (int, Decimal))


def test_simulator_warns_when_rounds_zero_against_aws(capsys, monkeypatch):
    class DummyTransport:
        def send(self, _):
            pass

        def flush(self):
            pass

        def close(self):
            pass

    monkeypatch.setattr(simulate, "make_transport", lambda args: DummyTransport())
    monkeypatch.setattr(simulate, "run_live", lambda *a, **kw: 0)
    simulate.main(["--transport", "dynamodb", "--rounds", "0"])
    err = capsys.readouterr().err.lower()
    assert "warning" in err and "rounds" in err


# --- backend#8: reject future reading timestamps > 15 min ---
def test_reject_future_ts_with_env_override(monkeypatch):
    monkeypatch.delenv("ALLOW_FUTURE_TS", raising=False)
    far_future = (datetime.now(timezone.utc) + timedelta(minutes=20)).strftime("%Y-%m-%dT%H:%M:%SZ")
    with pytest.raises(ingest_readings.InvalidReading):
        ingest_readings.to_item({"babyId": "B01", "tempC": 36.8, "ts": far_future})

    near_future = (datetime.now(timezone.utc) + timedelta(minutes=5)).strftime("%Y-%m-%dT%H:%M:%SZ")
    item = ingest_readings.to_item({"babyId": "B01", "tempC": 36.8, "ts": near_future})
    assert item["babyId"] == "B01"

    monkeypatch.setenv("ALLOW_FUTURE_TS", "true")
    item = ingest_readings.to_item({"babyId": "B01", "tempC": 36.8, "ts": far_future})
    assert item["babyId"] == "B01"


# --- backend#9: _below requires full confirm readings; DEMO still works with simulate.py --cool B01 ---
def test_below_requires_full_confirm():
    t0 = datetime(2026, 12, 20, 21, 0, tzinfo=timezone.utc)
    assert ladder.decide([ladder.Reading(t0, 34.9)], [], False, t0, ladder.REAL) is None
    assert ladder.decide([ladder.Reading(t0, 35.5)], [], False, t0, ladder.REAL) is None
    # Two readings in a row still trigger
    assert (
        ladder.decide(
            [ladder.Reading(t0, 34.9), ladder.Reading(t0 + timedelta(minutes=5), 34.8)],
            [],
            False,
            t0 + timedelta(minutes=5),
            ladder.REAL,
        ).level
        == "referral"
    )


def test_simulate_cool_b01_climbs_demo_ladder():
    args = simulate.parse_args(["--cool", "B01", "--only", "B01", "--rounds", "15", "--seed", "1"])
    babies = simulate.build_babies(args)
    captured = []

    class Capture:
        def send(self, reading):
            captured.append(reading)

        def flush(self):
            pass

        def close(self):
            pass

    t = datetime(2026, 12, 20, 21, 0, tzinfo=timezone.utc)

    def clock():
        return t

    def sleep(s):
        nonlocal t
        t += timedelta(seconds=s)

    simulate.run_live(args, babies, Capture(), t, clock=clock, sleep=sleep)
    readings, alerts_seen = [], []
    for r in captured:
        at = common.from_ts(r["ts"])
        readings.append(ladder.Reading(at, r["tempC"]))
        d = ladder.decide(readings, alerts_seen, False, at, ladder.DEMO)
        if d:
            alerts_seen.append(ladder.Alert(at, d.level, d.temp))
    assert [a.level for a in alerts_seen] == ["coach", "asha", "referral"]


# --- backend#10: _is_number rejects NaN, Infinity, bool ---
@pytest.mark.parametrize("bad", [float("nan"), float("inf"), float("-inf"), True, False, "90"])
def test_is_number_rejects_non_finite_and_bool(bad):
    assert ingest_readings._is_number(bad) is False
    with pytest.raises(ingest_readings.InvalidReading):
        ingest_readings.to_item(
            {
                "babyId": "B01",
                "tempC": 36.8,
                "ts": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
                "battery": bad,
            }
        )


# --- backend#13: messages.py handles missing baby fields without raising ---
def test_messages_missing_baby_fields_do_not_raise(world):  # noqa: F811
    messages.send_sms({"babyId": "B88"}, "asha", 35.5)
    messages.send_sms({"babyId": "B88", "familyPhone": "+919999900001"}, "referral", 34.8)
