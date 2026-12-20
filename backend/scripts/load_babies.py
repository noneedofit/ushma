"""Load docs/seed.json into ushma-babies.

Give one baby real phone numbers for the demo (they go in the table, not the repo):

    python scripts/load_babies.py --baby B01 --family-phone +91XXXXXXXXXX --asha-phone +91XXXXXXXXXX

Every run resets all babies to the seed, so pass the phones each time.
"""
import argparse
import json
import re
from decimal import Decimal
from pathlib import Path

import boto3

SEED = Path(__file__).resolve().parents[2] / "docs" / "seed.json"


def phone(value):
    if not re.fullmatch(r"\+[1-9]\d{7,14}", value):
        raise argparse.ArgumentTypeError("use the full number with country code, like +91XXXXXXXXXX")
    return value


def main(argv=None):
    parser = argparse.ArgumentParser()
    parser.add_argument("--baby", default="B01", help="baby that gets the real phones")
    parser.add_argument("--family-phone", type=phone)
    parser.add_argument("--asha-phone", type=phone)
    args = parser.parse_args(argv)

    babies = json.loads(SEED.read_text(encoding="utf-8"), parse_float=Decimal)
    if args.baby not in {b["babyId"] for b in babies}:
        parser.error(f"{args.baby} is not in {SEED.name}")

    table = boto3.resource("dynamodb", region_name="ap-south-1").Table("ushma-babies")
    for baby in babies:
        if baby["babyId"] == args.baby:
            baby["familyPhone"] = args.family_phone or baby["familyPhone"]
            baby["ashaPhone"] = args.asha_phone or baby["ashaPhone"]
        table.put_item(Item=baby)
    print(f"Loaded {len(babies)} babies")


if __name__ == "__main__":
    main()
