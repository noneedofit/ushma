"""ushma-heartbeat: SIMULATED readings that keep the public demo alive.

NOT REAL MONITORING. All the babies are fictional and these temperatures are
random numbers. Once a minute, any baby that has had no reading for 2 minutes
gets one healthy reading, so the demo doesn't freeze when no simulator or
sensor is running. Never turn this on for a real baby: it would hide a silent
sensor behind a normal temperature.

Readings go through IoT Core, the same path as a real device.
"""
import json
import logging
import random
from datetime import timedelta
from functools import lru_cache

import boto3
from boto3.dynamodb.conditions import Key

from common import all_babies, from_ts, now, table, to_ts

log = logging.getLogger()
log.setLevel(logging.INFO)

# Leave a baby alone if the simulator or a sensor is reporting on it.
FRESH = timedelta(minutes=2)
# The ladder coaches on a 0.3°C fall, so the whole range must be narrower than that.
LOW, HIGH = 36.9, 37.1
BATTERY = 100


@lru_cache
def iot():
    region = boto3.session.Session().region_name
    # Named explicitly because older boto3 versions default to the non-ATS endpoint.
    return boto3.client("iot-data", endpoint_url=f"https://data-ats.iot.{region}.amazonaws.com")


def handler(event, context):
    sent, skipped, failed = [], [], []
    for baby in all_babies():
        baby_id = baby["babyId"]
        try:
            if has_fresh_reading(baby_id):
                skipped.append(baby_id)
            else:
                publish(baby_id)
                sent.append(baby_id)
        except Exception:
            log.exception("Heartbeat failed for %s", baby_id)
            failed.append(baby_id)
    log.info(
        "Simulated heartbeat: sent %d, skipped %d, failed %d %s",
        len(sent), len(skipped), len(failed), failed,
    )
    if failed:
        # Shows up as a Lambda error. The retry skips babies that were just sent.
        raise RuntimeError(f"Heartbeat failed for {failed}")
    return {"sent": sent, "skipped": skipped}


def has_fresh_reading(baby_id):
    latest = table("readings").query(
        KeyConditionExpression=Key("babyId").eq(baby_id), ScanIndexForward=False, Limit=1
    )["Items"]
    return bool(latest) and now() - from_ts(latest[0]["ts"]) < FRESH


def publish(baby_id):
    # Exactly the fields a device sends.
    payload = {
        "babyId": baby_id,
        "tempC": round(random.uniform(LOW, HIGH), 2),
        "ts": to_ts(now()),
        "contact": True,
        "battery": BATTERY,
    }
    iot().publish(topic=f"ushma/readings/{baby_id}", qos=1, payload=json.dumps(payload))
