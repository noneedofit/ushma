"""The simulated heartbeat for the public demo."""
import importlib.util
import json
from datetime import datetime, timedelta, timezone
from decimal import Decimal
from pathlib import Path

import pytest
from cfnlint.decode import cfn_yaml

import common
import heartbeat
from ladder import DEMO, Alert, Reading, decide
from test_backend import TEMPLATE, world  # noqa: F401  (world is a fixture)

INGEST = Path(__file__).resolve().parents[2] / "device" / "lambda" / "ingest_readings.py"


class FakeIot:
    def __init__(self, broken=()):
        self.sent, self.broken = [], broken

    def publish(self, topic, qos, payload):
        if topic.rsplit("/", 1)[1] in self.broken:
            raise RuntimeError("boom")
        self.sent.append((topic, json.loads(payload)))


@pytest.fixture
def iot(world, monkeypatch):  # noqa: F811
    fake = FakeIot()
    monkeypatch.setattr(heartbeat, "iot", lambda: fake)
    monkeypatch.setattr(heartbeat, "now", lambda: world.clock)
    return fake


def store(world, baby, age, contact=True):  # noqa: F811
    common.table("readings").put_item(
        Item={
            "babyId": baby,
            "ts": common.to_ts(world.clock - age),
            "tempC": Decimal("36.8"),
            "contact": contact,
            "battery": 80,
        }
    )


def test_publishes_only_for_stale_babies_and_babies_with_no_readings(world, iot):  # noqa: F811
    store(world, "B01", timedelta(seconds=119))
    store(world, "B02", timedelta(minutes=2))
    store(world, "B03", timedelta(seconds=30), contact=False)  # a sensor is there, just not on skin
    result = heartbeat.handler({}, None)
    assert result["skipped"] == ["B01", "B03"]
    assert result["sent"] == ["B02"] + [f"B{i:02}" for i in range(4, 16)]
    assert [topic for topic, _ in iot.sent] == [f"ushma/readings/{b}" for b in result["sent"]]


def test_payload_is_what_a_device_sends(world, iot):  # noqa: F811
    for _ in range(20):
        heartbeat.handler({}, None)
    for topic, payload in iot.sent:
        assert list(payload) == ["babyId", "tempC", "ts", "contact", "battery"]
        assert topic.endswith("/" + payload["babyId"])
        assert 36.9 <= payload["tempC"] <= 37.1
        assert datetime.strptime(payload["ts"], "%Y-%m-%dT%H:%M:%SZ")
        assert payload["contact"] is True and payload["battery"] == 100


def test_pc1s_ingest_accepts_the_payload(world, iot):  # noqa: F811
    spec = importlib.util.spec_from_file_location("ingest_readings", INGEST)
    ingest = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(ingest)
    heartbeat.handler({}, None)
    # The IoT rule adds topicBabyId from the topic.
    events = [{**payload, "topicBabyId": topic.rsplit("/", 1)[1]} for topic, payload in iot.sent]
    assert ingest.handler(events) == {"stored": 15, "rejected": []}
    stored = common.table("readings").scan()["Items"]
    assert len(stored) == 15 and all(r["contact"] is True for r in stored)
    # Those readings now count as fresh, so the next run leaves every baby alone.
    assert heartbeat.handler({}, None)["sent"] == []


def test_one_failure_does_not_stop_the_rest(world, iot):  # noqa: F811
    iot.broken = {"B01", "B07"}
    with pytest.raises(RuntimeError, match="B01.*B07"):
        heartbeat.handler({}, None)
    assert len(iot.sent) == 13


def test_uses_the_ats_endpoint():
    heartbeat.iot.cache_clear()
    assert heartbeat.iot().meta.endpoint_url == "https://data-ats.iot.ap-south-1.amazonaws.com"


@pytest.mark.parametrize("cold", [False, True])
def test_an_hour_of_heartbeat_raises_no_alerts(cold):
    start = datetime(2026, 12, 20, 18, 0, tzinfo=timezone.utc)
    for seed in range(200):
        heartbeat.random.seed(seed)
        readings, alerts = [], []
        for second in range(0, 3601, 60):
            at = start + timedelta(seconds=second)
            # A reading a minute is twice as often as live, so this is the harder case.
            temp = round(heartbeat.random.uniform(heartbeat.LOW, heartbeat.HIGH), 2)
            readings.append(Reading(at, temp))
            decision = decide(readings, alerts, cold, at, DEMO)
            if decision:
                alerts.append(Alert(at, decision.level, decision.temp))
        assert alerts == []


def test_template_can_switch_it_off_and_limits_what_it_can_do():
    template = json.loads(json.dumps(cfn_yaml.load(str(TEMPLATE))))
    props = template["Resources"]["HeartbeatFunction"]["Properties"]
    schedule = props["Events"]["EveryMinute"]["Properties"]
    assert schedule["State"] == {"Fn::If": ["HeartbeatOn", "ENABLED", "DISABLED"]}
    assert template["Parameters"]["HeartbeatEnabled"]["Default"] == "false"
    statements = [s for p in props["Policies"] for s in p.get("Statement", [])]
    assert [s["Action"] for s in statements] == [["iot:Publish"]]
    assert statements[0]["Resource"]["Fn::Sub"].endswith(":topic/ushma/readings/*")
