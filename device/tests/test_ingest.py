from decimal import Decimal

import pytest

import ingest_readings as ing

GOOD = {"babyId": "B01", "tempC": 35.8, "ts": "2026-12-20T21:04:00Z", "contact": True, "battery": 87}


def test_contract_payload_becomes_item():
    assert ing.to_item(GOOD) == {
        "babyId": "B01",
        "ts": "2026-12-20T21:04:00Z",
        "tempC": Decimal("35.8"),
        "contact": True,
        "battery": 87,
    }


@pytest.mark.parametrize("ts", ["2026-12-21T02:34:00+05:30", "2026-12-20T21:04:00.123Z", "2026-12-20T21:04:00"])
def test_ts_normalised_to_utc_z(ts):
    assert ing.to_item({**GOOD, "ts": ts})["ts"] == "2026-12-20T21:04:00Z"


def test_topic_id_matching_is_fine_and_not_stored():
    item = ing.to_item({**GOOD, "topicBabyId": "B01"})
    assert "topicBabyId" not in item


@pytest.mark.parametrize("bad", [
    {"babyId": "B 01"},
    {"babyId": None},
    {"topicBabyId": "B02"},
    {"tempC": "35.8"},
    {"tempC": True},
    {"tempC": -127},
    {"tempC": 85.0},
    {"contact": "yes"},
    {"ts": "yesterday"},
    {"ts": None},
    {"battery": "full"},
])
def test_rejects_bad_payloads(bad):
    with pytest.raises(ing.InvalidReading):
        ing.to_item({**GOOD, **bad})


def test_contact_false_is_stored_and_battery_clamped():
    item = ing.to_item({**GOOD, "tempC": 16.2, "contact": False, "battery": 140})
    assert item["contact"] is False and item["battery"] == 100


def test_handler_writes_good_and_skips_bad(monkeypatch):
    written = []

    class FakeTable:
        def put_item(self, Item):
            written.append(Item)

    monkeypatch.setattr(ing, "_table", FakeTable())
    result = ing.handler([GOOD, {**GOOD, "tempC": -127}])
    assert result["stored"] == 1 and len(result["rejected"]) == 1
    assert written[0]["babyId"] == "B01"
    assert ing.handler(GOOD)["stored"] == 1


# ------------------------------------------------- end to end, shape check
def test_firmware_shaped_message_lands_as_the_backend_reads_it(monkeypatch):
    """The exact bytes the ESP32 sketch's snprintf() makes, plus the field the
    IoT rule adds, through the handler into a (moto) ushma-readings table.
    Then read it back the way backend/src reads it."""
    import json
    import sys
    from pathlib import Path

    import boto3
    from moto import mock_aws

    sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "backend" / "src"))
    from common import from_ts, to_ts  # PC2's own time helpers

    # "{\"babyId\":\"%s\",\"tempC\":%.2f,\"ts\":\"%s\",\"contact\":%s,\"battery\":%d}"
    payload = '{"babyId":"B01","tempC":35.80,"ts":"2026-12-20T21:04:00Z","contact":true,"battery":100}'
    event = {**json.loads(payload), "topicBabyId": "B01"}  # SELECT *, topic(3) AS topicBabyId

    monkeypatch.setenv("AWS_ACCESS_KEY_ID", "testing")
    monkeypatch.setenv("AWS_SECRET_ACCESS_KEY", "testing")
    with mock_aws():
        client = boto3.client("dynamodb", region_name="ap-south-1")
        client.create_table(
            TableName="ushma-readings", BillingMode="PAY_PER_REQUEST",
            AttributeDefinitions=[{"AttributeName": "babyId", "AttributeType": "S"},
                                  {"AttributeName": "ts", "AttributeType": "S"}],
            KeySchema=[{"AttributeName": "babyId", "KeyType": "HASH"},
                       {"AttributeName": "ts", "KeyType": "RANGE"}])
        monkeypatch.setattr(ing, "_table", boto3.resource("dynamodb", region_name="ap-south-1").Table("ushma-readings"))
        assert ing.handler(event) == {"stored": 1, "rejected": []}
        raw = client.get_item(TableName="ushma-readings",
                              Key={"babyId": {"S": "B01"}, "ts": {"S": "2026-12-20T21:04:00Z"}})["Item"]

    # DynamoDB types, as the stream's NewImage carries them to alerts.on_reading
    assert raw == {"babyId": {"S": "B01"}, "ts": {"S": "2026-12-20T21:04:00Z"},
                   "tempC": {"N": "35.8"}, "contact": {"BOOL": True}, "battery": {"N": "100"}}
    # alerts.py: from_ts(r["ts"]), float(r["tempC"]); common.between() compares
    # ts strings made by to_ts(), so ours must be in exactly that format
    assert to_ts(from_ts(raw["ts"]["S"])) == raw["ts"]["S"]
    assert float(raw["tempC"]["N"]) == 35.8
