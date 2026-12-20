"""ushma-ingest-readings: IoT rule -> Lambda -> DynamoDB `ushma-readings`.

The IoT rule `ushma_readings_ingest` selects every message on
`ushma/readings/+` and adds the topic's babyId as `topicBabyId`, so we can
reject a device that publishes another baby's id on its own topic.

Contract payload:
  {"babyId":"B01","tempC":35.8,"ts":"2026-12-20T21:04:00Z","contact":true,"battery":87}

Stored item (PK babyId, SK ts): babyId, ts, tempC, contact, battery.

Contact rule (same as the firmware and simulator/model.py): a reading from
25.0 to 42.0 C is on skin, however fast it fell; outside that the probe is not
on a baby. The device's `contact` can only lower this: a device that says
false (e.g. its probe stopped answering) stays false, and a reading outside
the band is stored as false whatever the device said. contact:false readings
are stored; the alert Lambda (PC2) ignores them and the dashboard shows
"probe off".
"""

import json
import logging
import math
import os
import re
import time
from datetime import datetime, timedelta, timezone
from decimal import Decimal

logger = logging.getLogger()
logger.setLevel(logging.INFO)

TABLE_NAME = os.environ.get("READINGS_TABLE", "ushma-readings")
BABY_ID_RE = re.compile(r"^[A-Za-z0-9_-]{1,32}$")
# A DS18B20 returns -127 (disconnected) or 85 (power-on value) on faults.
# Anything outside this window is a broken probe, not a reading worth storing.
MIN_TEMP_C, MAX_TEMP_C = 0.0, 45.0
SKIN_MIN_C, SKIN_MAX_C = 25.0, 42.0
MAX_FUTURE_MINUTES = 15
TTL_SECONDS = 30 * 86400

_table = None


def _get_table():
    global _table
    if _table is None:
        import boto3

        _table = boto3.resource("dynamodb").Table(TABLE_NAME)
    return _table


class InvalidReading(ValueError):
    pass


def _normalise_ts(value):
    """Return `YYYY-MM-DDTHH:MM:SSZ` in UTC, so the sort key orders correctly
    whatever ISO-8601 variant the device sent."""
    if not isinstance(value, str) or not value:
        raise InvalidReading("ts must be an ISO-8601 string")
    try:
        parsed = datetime.fromisoformat(value.replace("Z", "+00:00"))
    except ValueError as exc:
        raise InvalidReading(f"bad ts {value!r}") from exc
    if parsed.tzinfo is None:
        parsed = parsed.replace(tzinfo=timezone.utc)
    utc = parsed.astimezone(timezone.utc)
    if (
        os.environ.get("ALLOW_FUTURE_TS") != "true"
        and utc > datetime.now(timezone.utc) + timedelta(minutes=MAX_FUTURE_MINUTES)
    ):
        raise InvalidReading(f"ts {value!r} is more than {MAX_FUTURE_MINUTES} min in the future")
    return utc.strftime("%Y-%m-%dT%H:%M:%SZ")


def _is_number(value):
    return isinstance(value, (int, float)) and not isinstance(value, bool) and math.isfinite(value)


def to_item(message):
    """Validate one MQTT payload and return the DynamoDB item."""
    if not isinstance(message, dict):
        raise InvalidReading("payload must be a JSON object")

    baby_id = message.get("babyId")
    if not isinstance(baby_id, str) or not BABY_ID_RE.match(baby_id):
        raise InvalidReading(f"bad babyId {baby_id!r}")
    topic_id = message.get("topicBabyId")
    if topic_id is not None and topic_id != baby_id:
        raise InvalidReading(f"babyId {baby_id} does not match topic {topic_id}")

    temp = message.get("tempC")
    if not _is_number(temp):
        raise InvalidReading("tempC must be a number")
    if not MIN_TEMP_C <= temp <= MAX_TEMP_C:
        raise InvalidReading(f"tempC {temp} outside {MIN_TEMP_C}..{MAX_TEMP_C}")

    contact = message.get("contact", True)
    if not isinstance(contact, bool):
        raise InvalidReading("contact must be true/false")
    contact = contact and SKIN_MIN_C <= temp <= SKIN_MAX_C

    item = {
        "babyId": baby_id,
        "ts": _normalise_ts(message.get("ts")),
        "tempC": Decimal(str(round(float(temp), 2))),
        "contact": contact,
        "ttl": int(time.time()) + TTL_SECONDS,
    }

    battery = message.get("battery")
    if battery is not None:
        if not _is_number(battery):
            raise InvalidReading("battery must be a number")
        item["battery"] = int(max(0, min(100, round(battery))))
    return item


def handler(event, context=None):
    # The IoT rule sends one message per invocation; accept a list too so a
    # test or a backfill can push a batch.
    messages = event if isinstance(event, list) else [event]
    stored, rejected = 0, []
    for message in messages:
        try:
            item = to_item(message)
        except InvalidReading as exc:
            logger.warning("rejected reading: %s | %s", exc, json.dumps(message, default=str))
            rejected.append(str(exc))
            continue
        _get_table().put_item(Item=item)
        stored += 1
    logger.info("stored=%d rejected=%d", stored, len(rejected))
    return {"stored": stored, "rejected": rejected}
