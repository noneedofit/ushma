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
