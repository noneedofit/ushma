"""ushma-forecast: each evening, flags the districts with a cold night ahead."""
import json
import logging
import urllib.parse
import urllib.request
from datetime import date, timedelta
from decimal import Decimal

from common import all_babies, night_date, now, table

log = logging.getLogger()
log.setLevel(logging.INFO)

COLD_AT_OR_BELOW = 8.0
URL = "https://api.open-meteo.com/v1/forecast"


def handler(event, context):
    districts = {b["district"]: (b["lat"], b["lon"]) for b in all_babies()}
    night = night_date(now())
    results, failed = {}, []
    for district, (lat, lon) in sorted(districts.items()):
        try:
            low = night_minimum(fetch(lat, lon), night)
        except Exception:
            log.exception("Forecast failed for %s", district)
            failed.append(district)
            continue
        cold = low <= COLD_AT_OR_BELOW
        table("nights").put_item(
            Item={
                "district": district,
                "date": night,
                "minTempC": Decimal(str(low)),
                "coldNight": cold,
            }
        )
        results[district] = {"minTempC": low, "coldNight": cold}
        log.info("%s night of %s: min %.1f°C, cold=%s", district, night, low, cold)
    if failed:
        # Raising makes Lambda retry the job. Districts already done are rewritten.
        raise RuntimeError(f"No forecast for {failed}")
    return {"date": night, "districts": results}


def fetch(lat, lon):
    query = urllib.parse.urlencode(
        {
            "latitude": lat,
            "longitude": lon,
            "hourly": "temperature_2m",
            "timezone": "Asia/Kolkata",
            "past_days": 1,  # so a run after midnight still covers the whole night
            "forecast_days": 2,
        }
    )
    with urllib.request.urlopen(f"{URL}?{query}", timeout=10) as response:
        return json.load(response)["hourly"]


def night_minimum(hourly, night):
    """Lowest temperature from 18:00 on `night` to 09:00 the next morning, IST."""
    start = f"{night}T18:00"
    end = f"{date.fromisoformat(night) + timedelta(days=1)}T09:00"
    temps = [
        temp
        for hour, temp in zip(hourly["time"], hourly["temperature_2m"])
        if start <= hour <= end and temp is not None
    ]
    if not temps:
        raise ValueError(f"No hourly temperatures for the night of {night}")
    return min(temps)
