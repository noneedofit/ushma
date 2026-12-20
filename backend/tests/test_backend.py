"""The Lambdas against mocked AWS. Tables are built from template.yaml itself."""
import io
import json
import re
from datetime import datetime, timedelta, timezone
from decimal import Decimal
from pathlib import Path

import boto3
import pytest
from cfnlint.decode import cfn_yaml
from moto import mock_aws

import alerts
import api
import common
import forecast
import load_babies
import messages

FAMILY, ASHA = "+919999900001", "+919999900002"  # only ever used against the mock
START = datetime(2026, 12, 20, 18, 0, tzinfo=timezone.utc)  # 23:30 IST
TEMPLATE = Path(__file__).resolve().parents[1] / "template.yaml"
ACK = "POST /alerts/{babyId}/{ts}/ack"


class FakePolly:
    def __init__(self):
        self.spoken = []

    def synthesize_speech(self, **kwargs):
        self.spoken.append(kwargs)
        return {"AudioStream": io.BytesIO(b"mp3")}


class World:
    """Mocked AWS plus a clock the test controls."""

    def __init__(self):
        self.clock, self.texts, self.polly, self.seq = START, [], FakePolly(), 0
        self.emails = []

    def read(self, temp, baby="B01", contact=True, **gap):
        """Store a reading and hand the Lambda the stream event it would get."""
        self.clock += timedelta(**(gap or {"minutes": 5}))
        ts = common.to_ts(self.clock)
        common.table("readings").put_item(
            Item={"babyId": baby, "ts": ts, "tempC": Decimal(str(temp)), "contact": contact, "battery": 87}
        )
        return self.deliver(baby, ts, contact)

    def deliver(self, baby, ts, contact=True):
        self.seq += 1
        image = {"babyId": {"S": baby}, "ts": {"S": ts}, "contact": {"BOOL": contact}}
        record = {"dynamodb": {"NewImage": image, "SequenceNumber": str(self.seq)}}
        return alerts.handler({"Records": [record]}, None)

    def sweep(self):
        alerts.handler({"source": "aws.events"}, None)

    def levels(self, baby="B01"):
        rows = common.query_all("alerts", KeyConditionExpression=common.Key("babyId").eq(baby))
        return [r["level"] for r in rows]

    def cold_night(self, district="Bahraich"):
        common.table("nights").put_item(
            Item={"district": district, "date": "2026-12-20", "minTempC": Decimal("4.2"), "coldNight": True}
        )

    def audio_files(self):
        listing = boto3.client("s3").list_objects_v2(Bucket="ushma-audio-test")
        return [o["Key"] for o in listing.get("Contents", [])]

    def call(self, route, **params):
        response = api.handler({"routeKey": route, "pathParameters": params}, None)
        return response["statusCode"], json.loads(response["body"])


@pytest.fixture
def world(monkeypatch):
    common.table.cache_clear()
    messages.client.cache_clear()
    with mock_aws():
        template = cfn_yaml.load(str(TEMPLATE))
        dynamodb = boto3.client("dynamodb")
        for resource in template["Resources"].values():
            if resource["Type"] == "AWS::DynamoDB::Table":
                props = json.loads(json.dumps(resource["Properties"]))
                if "StreamSpecification" in props:
                    props["StreamSpecification"]["StreamEnabled"] = True
                dynamodb.create_table(**props)
        boto3.client("s3").create_bucket(
            Bucket="ushma-audio-test",
            CreateBucketConfiguration={"LocationConstraint": "ap-south-1"},
        )
        load_babies.main(["--family-phone", FAMILY, "--asha-phone", ASHA])

        w = World()
        real_client = messages.client

        class Sns:
            def publish(self, **kwargs):
                if "TopicArn" in kwargs:
                    w.emails.append((kwargs["TopicArn"], kwargs["Subject"], kwargs["Message"]))
                    return
                w.texts.append((kwargs["PhoneNumber"], kwargs["Message"]))
                return real_client("sns").publish(**kwargs)

        fakes = {"sns": Sns(), "polly": w.polly}
        monkeypatch.setattr(messages, "client", lambda s: fakes.get(s) or real_client(s))
        for module in (alerts, api, forecast):
            monkeypatch.setattr(module, "now", lambda: w.clock)
        yield w


def test_seed_is_15_fictional_babies():
    babies = json.loads(load_babies.SEED.read_text(encoding="utf-8"))
    fields = {
        "babyId", "name", "dayOfLife", "weightKg", "district", "lat", "lon",
        "familyPhone", "ashaName", "ashaPhone",
    }
    assert [b["babyId"] for b in babies] == [f"B{i:02}" for i in range(1, 16)]
    for baby in babies:
        assert set(baby) == fields
        assert 1 <= baby["dayOfLife"] <= 42
        assert baby["familyPhone"].startswith(messages.PLACEHOLDER_PREFIX)
        assert baby["ashaPhone"].startswith(messages.PLACEHOLDER_PREFIX)


def test_cooling_baby_climbs_the_ladder_in_order(world):
    for temp in (36.9, 36.7, 36.5, 36.3, 36.1, 35.9, 35.7, 35.5, 35.3, 35.1, 34.9, 34.7, 34.5):
        world.read(temp)
    assert world.levels() == ["coach", "asha", "referral"]
    assert [phone for phone, _ in world.texts] == [FAMILY, FAMILY, ASHA, FAMILY, ASHA]
    assert all(re.search("[\u0900-\u097f]", text) for _, text in world.texts)
    assert "{" not in "".join(text for _, text in world.texts)
    assert "Aarohi" in world.texts[2][1] and FAMILY in world.texts[2][1]
    link = "https://main.d1h52l5n9hml5m.amplifyapp.com/#/family/B01"
    assert all(text.endswith(link) == (phone == FAMILY) for phone, text in world.texts)


def test_demo_mode_uses_the_five_second_wait(world, monkeypatch):
    for temp in (36.9, 36.7, 36.5, 36.4, 36.4):
        world.read(temp, seconds=3)
    assert world.levels() == ["coach"]
    monkeypatch.setenv("DEMO_MODE", "true")
    world.read(36.4, seconds=3)
    assert world.levels() == ["coach", "asha"]


def test_alert_row_matches_the_contract(world):
    world.cold_night()
    for temp in (36.9, 36.6):
        world.read(temp)
    row = common.table("alerts").scan()["Items"][0]
    assert set(row) == {"babyId", "ts", "level", "reason", "tempC", "coldNight", "status"}
    assert (row["level"], row["coldNight"], row["status"]) == ("coach", True, "open")
    assert row["tempC"] == Decimal("36.6")


def test_readings_without_contact_are_ignored(world):
    for temp in (36.9, 30.0, 29.0, 28.0):
        world.read(temp, contact=temp > 35)
    assert world.levels() == [] and world.texts == []


def test_replayed_event_does_not_alert_twice(world):
    for temp in (35.8, 35.7):
        world.read(temp)
    sent = len(world.texts)
    world.deliver("B01", common.to_ts(world.clock))
    assert world.levels() == ["asha"] and len(world.texts) == sent


def test_old_queued_reading_is_not_acted_on(world):
    old = common.to_ts(world.clock - timedelta(hours=5))
    common.table("readings").put_item(
        Item={"babyId": "B01", "ts": old, "tempC": Decimal("34.0"), "contact": True, "battery": 50}
    )
    world.deliver("B01", old)
    assert world.levels() == []


def test_sweep_tells_asha_when_the_sensor_goes_quiet(world):
    for temp in (37.0, 36.8, 36.7):
        world.read(temp)
    assert world.levels() == ["coach"]
    world.clock += timedelta(minutes=29)
    world.sweep()
    assert world.levels() == ["coach"]
    for _ in range(40):
        world.clock += timedelta(minutes=5)
        world.sweep()
    assert world.levels() == ["coach", "asha"]
    assert world.texts[-1][0] == ASHA


def test_recovered_baby_that_goes_quiet_is_not_escalated(world, monkeypatch):
    monkeypatch.setenv("DEMO_MODE", "true")
    for temp in (37.22, 36.87, 36.87):
        world.read(temp, seconds=3)
    assert world.levels() == ["coach"]
    for _ in range(200):
        world.read(37.0, seconds=3)
    world.clock += timedelta(seconds=130)  # longer than the demo window
    world.sweep()
    assert world.levels() == ["coach"]


def test_silence_after_coaching_still_escalates_in_demo_mode(world, monkeypatch):
    monkeypatch.setenv("DEMO_MODE", "true")
    for temp in (36.8, 36.2, 36.1):
        world.read(temp, seconds=3)
    assert world.levels() == ["coach"]
    world.clock += timedelta(seconds=130)
    world.sweep()
    assert world.levels() == ["coach", "asha"]


def test_placeholder_phones_are_never_texted(world):
    for temp in (34.8, 34.7):
        world.read(temp, baby="B02")
    assert world.levels("B02") == ["referral"] and world.texts == []


def test_email_carries_the_same_text_for_the_demo_baby_only(world, monkeypatch):
    monkeypatch.setenv("FAMILY_TOPIC", "family-topic")
    monkeypatch.setenv("ASHA_TOPIC", "asha-topic")
    monkeypatch.setenv("EMAIL_BABY", "B01")
    for temp in (34.8, 34.7):
        world.read(temp, baby="B02")
        world.read(temp, baby="B01")
    assert [topic for topic, _, _ in world.emails] == ["family-topic", "asha-topic"]
    assert [body for _, _, body in world.emails] == [text for _, text in world.texts]
    assert [subject for _, subject, _ in world.emails] == ["Ushma: Aarohi is very cold, act now"] * 2


def test_email_subject_is_readable_ascii_and_short():
    levels = ("coach", "asha", "referral")
    for name, shown in (("Aarohi", "Aarohi"), ("आरोही", "B01"), ("A" * 100, "B01"), ("A\nB", "B01")):
        subjects = {messages.email_subject({"babyId": "B01", "name": name}, level) for level in levels}
        assert len(subjects) == 3
        assert all(s.startswith(f"Ushma: {shown} ") and s.isascii() and len(s) < 100 for s in subjects)


def test_asha_audio_does_not_promise_an_sms():
    assert not any("एस एम एस" in text for text in messages.SPEECH.values())


def test_email_works_with_placeholder_phones(world, monkeypatch):
    monkeypatch.setenv("FAMILY_TOPIC", "family-topic")
    monkeypatch.setenv("EMAIL_BABY", "B02")
    for temp in (34.8, 34.7):
        world.read(temp, baby="B02")
    assert len(world.emails) == 1 and world.texts == []


def test_sms_failure_still_records_the_alert(world, monkeypatch):
    def broken(service):
        raise messages.BotoCoreError()

    monkeypatch.setattr(messages, "client", broken)
    assert world.read(35.5) == {"batchItemFailures": []}
    assert world.levels() == ["asha"]


def test_a_crash_is_reported_for_retry(world, monkeypatch):
    def crash(*_):
        raise RuntimeError("boom")

    monkeypatch.setattr(alerts, "evaluate", crash)
    assert world.read(36.9) == {"batchItemFailures": [{"itemIdentifier": "1"}]}


def test_sweep_makes_every_audio_file_once(world):
    world.sweep()
    world.sweep()
    assert len(world.polly.spoken) == len(world.audio_files()) == 5
    assert all(call["LanguageCode"] == "hi-IN" for call in world.polly.spoken)


def test_api_list(world):
    world.cold_night()
    world.sweep()
    for temp in (36.9, 36.6):
        world.read(temp)
    status, babies = world.call("GET /babies")
    assert status == 200 and len(babies) == 15
    first, last = babies[0], babies[14]
    assert first["latestReading"]["tempC"] == 36.6
    assert [a["level"] for a in first["openAlerts"]] == ["coach"]
    assert (first["coldNight"], first["minTempC"], first["dayOfLife"]) == (True, 4.2, 5)
    assert (last["coldNight"], last["minTempC"]) == (False, None)
    assert last["latestReading"] is None and last["openAlerts"] == []
    assert "Phone" not in json.dumps(babies)


def test_audio_url_is_fixed_and_follows_the_latest_alert(world):
    world.sweep()

    def url():
        return world.call("GET /babies/{id}", id="B01")[1]["audioUrl"]

    before = url()
    assert "coach-family" in before and before == url()
    for temp in (35.8, 35.7):
        world.read(temp)
    after = url()
    assert "asha-family" in after
    prefix = "https://ushma-audio-test.s3.ap-south-1.amazonaws.com/"
    assert {before.removeprefix(prefix), after.removeprefix(prefix)} <= set(world.audio_files())


def test_api_detail_has_only_the_last_24_hours(world):
    world.read(36.9)
    world.clock += timedelta(hours=25)
    world.read(36.8)
    world.read(36.8)
    status, baby = world.call("GET /babies/{id}", id="B01")
    assert status == 200 and [r["tempC"] for r in baby["readings"]] == [36.8, 36.8]
    assert baby["alerts"] == [] and "familyPhone" not in baby
    assert {"coldNight", "minTempC", "dayOfLife", "audioUrl"} <= set(baby)
    assert world.call("GET /babies/{id}", id="B99")[0] == 404


def test_ack_covers_every_open_alert_up_to_ts(world):
    for temp in (37.0, 36.8, 36.6, 35.9, 35.8, 34.9, 34.8):
        world.read(temp)
    _, babies = world.call("GET /babies")
    referral, asha, coach = babies[0]["openAlerts"]
    assert [a["level"] for a in (coach, asha, referral)] == ["coach", "asha", "referral"]

    status, body = world.call(ACK, babyId="B01", ts=asha["ts"].replace(":", "%3A"))
    assert status == 200 and body == {"babyId": "B01", "acked": [asha["ts"], coach["ts"]]}
    still_open = world.call("GET /babies")[1][0]["openAlerts"]
    assert [a["ts"] for a in still_open] == [referral["ts"]]
    assert world.call(ACK, babyId="B01", ts=asha["ts"]) == (200, {"babyId": "B01", "acked": []})


def test_forecast_writes_one_night_per_district(world, monkeypatch):
    def fake_fetch(lat, lon):
        low = 8.0 if float(lat) == 27.57 else 8.1
        return {
            "time": ["2026-12-20T05:00", "2026-12-20T18:00", "2026-12-21T05:00", "2026-12-21T23:00"],
            "temperature_2m": [1.0, 15.0, low, 2.0],  # 1.0 and 2.0 fall outside the night
        }

    monkeypatch.setattr(forecast, "fetch", fake_fetch)
    result = forecast.handler({}, None)
    assert result["date"] == "2026-12-20" and len(result["districts"]) == 12
    assert result["districts"]["Bahraich"] == {"minTempC": 8.0, "coldNight": True}
    assert result["districts"]["Hisar"] == {"minTempC": 8.1, "coldNight": False}
    assert common.get_night("Bahraich", START)["coldNight"] is True


def test_one_failed_district_does_not_lose_the_others(world, monkeypatch):
    def flaky(lat, lon):
        if float(lat) == 31.96:
            raise OSError("timeout")
        return {"time": ["2026-12-21T05:00"], "temperature_2m": [5.0]}

    monkeypatch.setattr(forecast, "fetch", flaky)
    with pytest.raises(RuntimeError, match="Kullu"):
        forecast.handler({}, None)
    assert common.table("nights").scan()["Count"] == 11


def test_after_midnight_still_belongs_to_the_same_night():
    assert common.night_date(datetime(2026, 12, 20, 20, 30, tzinfo=timezone.utc)) == "2026-12-20"  # 02:00 IST
    assert common.night_date(datetime(2026, 12, 21, 7, 0, tzinfo=timezone.utc)) == "2026-12-21"  # 12:30 IST
