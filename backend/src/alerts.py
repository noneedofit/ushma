"""ushma-alerts: runs the ladder on every new reading, and every 5 minutes.

The 5-minute sweep matters when a sensor goes quiet after coaching: with no new
reading there is no stream event, but the ASHA worker still has to be told.
"""
import logging
import os
from datetime import timedelta
from decimal import Decimal

from common import all_babies, between, from_ts, get_night, now, query_all, table, to_ts
from ladder import COACH_VALID, DEMO, REAL, Alert, Reading, decide
from messages import ensure_audio, send_sms

log = logging.getLogger()
log.setLevel(logging.INFO)

TOO_OLD = timedelta(minutes=60)  # readings queued offline for longer are history, not alarms


def handler(event, context):
    if "Records" not in event:
        return sweep()
    for record in event["Records"]:
        try:
            on_reading(record["dynamodb"]["NewImage"])
        except Exception:
            log.exception("Failed on a reading; this batch is retried from here")
            return {"batchItemFailures": [{"itemIdentifier": record["dynamodb"]["SequenceNumber"]}]}
    return {"batchItemFailures": []}


def on_reading(image):
    baby_id, ts = image["babyId"]["S"], image["ts"]["S"]
    if image.get("contact", {}).get("BOOL") is False:
        return
    at = from_ts(ts)
    if now() - at > TOO_OLD:
        log.info("%s reading from %s is too old to act on", baby_id, ts)
        return
    baby = table("babies").get_item(Key={"babyId": baby_id}).get("Item")
    if not baby:
        log.warning("Reading for unknown baby %s", baby_id)
        return
    evaluate(baby, at)


def sweep():
    failed = []
    for baby in all_babies():
        try:
            evaluate(baby, now())
        except Exception:
            log.exception("Sweep failed for %s", baby["babyId"])
            failed.append(baby["babyId"])
    ensure_audio()
    if failed:
        raise RuntimeError(f"Sweep failed for {failed}")


def evaluate(baby, at):
    rules = DEMO if os.environ.get("DEMO_MODE") == "true" else REAL
    baby_id = baby["babyId"]
    alerts = [
        Alert(from_ts(a["ts"]), a["level"], float(a["tempC"]))
        for a in query_all(
            "alerts", KeyConditionExpression=between(baby_id, at - COACH_VALID, at), ConsistentRead=True
        )
    ]
    # Go back to the latest coach, so the ladder can see whether the baby warmed up since.
    coached = max((a.at for a in alerts if a.level == "coach"), default=at)
    readings = [
        Reading(from_ts(r["ts"]), float(r["tempC"]))
        for r in query_all(
            "readings",
            KeyConditionExpression=between(baby_id, min(at - rules.window, coached), at),
            ConsistentRead=True,
        )
        if r.get("contact") is not False
    ]
    night = get_night(baby["district"], at)
    cold = bool(night and night["coldNight"])

    decision = decide(readings, alerts, cold, at, rules)
    if not decision:
        return

    log.info("%s -> %s: %s", baby_id, decision.level, decision.reason)
    # Text first, then record. If this crashes in between, the retry sends a
    # second SMS, which is better than an alert that nobody receives.
    send_sms(baby, decision.level, decision.temp)
    table("alerts").put_item(
        Item={
            "babyId": baby_id,
            "ts": to_ts(at),
            "level": decision.level,
            "reason": decision.reason,
            "tempC": Decimal(str(decision.temp)),
            "coldNight": cold,
            "status": "open",
        }
    )
