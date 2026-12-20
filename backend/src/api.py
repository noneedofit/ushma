"""ushma-api: the three endpoints the dashboard uses.

Phone numbers are left out of every response, because the API has no login.
"""
import json
from datetime import timedelta
from decimal import Decimal
from urllib.parse import unquote

from boto3.dynamodb.conditions import Attr, Key

from common import all_babies, from_ts, get_night, now, query_all, table, to_ts
from messages import family_audio_url

PRIVATE = {"familyPhone", "ashaPhone"}


def handler(event, context):
    params = {k: unquote(v) for k, v in (event.get("pathParameters") or {}).items()}
    route = event["routeKey"]
    if route == "GET /babies":
        return reply(200, list_babies())
    if route == "GET /babies/{id}":
        return get_baby(params["id"])
    if route == "POST /alerts/{babyId}/{ts}/ack":
        return ack(params["babyId"], params["ts"])
    return reply(404, {"error": "Not found"})


def list_babies():
    nights, result = {}, []
    for baby in all_babies():
        district = baby["district"]
        if district not in nights:
            nights[district] = get_night(district, now())
        latest = table("readings").query(
            KeyConditionExpression=Key("babyId").eq(baby["babyId"]), ScanIndexForward=False, Limit=1
        )["Items"]
        open_alerts = find_open(Key("babyId").eq(baby["babyId"]))
        result.append(
            {
                **summary(baby, nights[district], open_alerts),
                "latestReading": latest[0] if latest else None,
                "openAlerts": open_alerts,
            }
        )
    return result


def get_baby(baby_id):
    baby = table("babies").get_item(Key={"babyId": baby_id}).get("Item")
    if not baby:
        return reply(404, {"error": f"No baby {baby_id}"})
    mine = Key("babyId").eq(baby_id)
    day_ago = to_ts(now() - timedelta(hours=24))
    readings = query_all("readings", KeyConditionExpression=mine & Key("ts").gte(day_ago))
    alerts = query_all("alerts", KeyConditionExpression=mine, ScanIndexForward=False)
    open_alerts = [a for a in alerts if a["status"] == "open"]
    night = get_night(baby["district"], now())
    return reply(
        200, {**summary(baby, night, open_alerts), "readings": readings, "alerts": alerts}
    )


def ack(baby_id, ts):
    """Acknowledge every open alert for this baby up to and including ts."""
    if not table("babies").get_item(Key={"babyId": baby_id}).get("Item"):
        return reply(404, {"error": f"No baby {baby_id}"})
    try:
        ts = to_ts(from_ts(ts))
    except ValueError:
        return reply(400, {"error": f"Invalid ts {ts!r}"})
    open_alerts = find_open(Key("babyId").eq(baby_id) & Key("ts").lte(ts))
    for alert in open_alerts:
        table("alerts").update_item(
            Key={"babyId": baby_id, "ts": alert["ts"]},
            UpdateExpression="SET #s = :acked",
            ExpressionAttributeNames={"#s": "status"},
            ExpressionAttributeValues={":acked": "acked"},
        )
    return reply(200, {"babyId": baby_id, "acked": [a["ts"] for a in open_alerts]})


def find_open(key_condition):
    """Open alerts, newest first."""
    return query_all(
        "alerts",
        KeyConditionExpression=key_condition,
        FilterExpression=Attr("status").eq("open"),
        ScanIndexForward=False,
    )


def summary(baby, night, open_alerts):
    """Fields both GET endpoints share. open_alerts must be newest first."""
    return {
        **{k: v for k, v in baby.items() if k not in PRIVATE},
        "coldNight": bool(night and night["coldNight"]),
        "minTempC": night["minTempC"] if night else None,
        "audioUrl": family_audio_url(open_alerts[0]["level"] if open_alerts else "coach"),
    }


def reply(status, body):
    return {
        "statusCode": status,
        "headers": {"Content-Type": "application/json; charset=utf-8"},
        "body": json.dumps(body, default=_number, ensure_ascii=False),
    }


def _number(value):
    if isinstance(value, Decimal):
        return int(value) if value == value.to_integral_value() else float(value)
    raise TypeError(f"Cannot serialise {type(value)}")
