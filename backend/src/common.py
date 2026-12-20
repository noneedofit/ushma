"""Table access and time helpers shared by the Lambdas."""
from datetime import datetime, timedelta, timezone
from functools import lru_cache

import boto3
from boto3.dynamodb.conditions import Key

IST = timezone(timedelta(hours=5, minutes=30))


@lru_cache
def table(name):
    """name is the part after the prefix: babies, readings, alerts or nights."""
    return boto3.resource("dynamodb").Table(f"ushma-{name}")


def query_all(table_name, **kwargs):
    items = []
    while True:
        page = table(table_name).query(**kwargs)
        items += page["Items"]
        if "LastEvaluatedKey" not in page:
            return items
        kwargs["ExclusiveStartKey"] = page["LastEvaluatedKey"]


def all_babies():
    items, kwargs = [], {}
    while True:
        page = table("babies").scan(**kwargs)
        items += page["Items"]
        if "LastEvaluatedKey" not in page:
            return sorted(items, key=lambda b: b["babyId"])
        kwargs["ExclusiveStartKey"] = page["LastEvaluatedKey"]


def between(baby_id, start, end):
    """Key condition for one baby's rows from start to end, inclusive."""
    return Key("babyId").eq(baby_id) & Key("ts").between(to_ts(start), to_ts(end))


def to_ts(dt):
    return dt.astimezone(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def from_ts(ts):
    dt = datetime.fromisoformat(ts)
    return dt if dt.tzinfo else dt.replace(tzinfo=timezone.utc)


def now():
    return datetime.now(timezone.utc)


def night_date(dt):
    """The IST date a night starts on. 02:00 on the 21st belongs to the 20th."""
    return (dt.astimezone(IST) - timedelta(hours=12)).date().isoformat()


def get_night(district, dt):
    key = {"district": district, "date": night_date(dt)}
    return table("nights").get_item(Key=key).get("Item")
