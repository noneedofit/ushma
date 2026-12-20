"""The skin-contact rule, in the simulator, the ingest Lambda and the firmware.

Rule: a valid reading from 25.0 to 42.0 C is on skin, however fast it fell;
below 25 C (the room) or no reading at all means the probe is off.
"""

import random
import re
from pathlib import Path

import pytest

import ingest_readings as ing
import model

FIRMWARE = Path(__file__).resolve().parent.parent / "firmware" / "ushma_esp32" / "ushma_esp32.ino"


def plunge(start, water, readings, keep=0.5):
    """A probe dropped into a cup of water: each reading closes `keep` of the
    gap to the water temperature. keep=0.5 is a fast fall (about 2 C per
    5 s reading at first), faster than any real baby cools."""
    temps, t = [], start
    for _ in range(readings):
        t = water + (t - water) * keep
        temps.append(round(t, 2))
    return temps


def ingest(temp, contact=True, ts="2026-12-20T21:04:00Z"):
    return ing.to_item({"babyId": "B01", "tempC": temp, "ts": ts, "contact": contact, "battery": 90})


# ---------------------------------------------------- cooling stays on skin
@pytest.mark.parametrize("water", [25.0, 28.0, 32.0])
def test_fast_fall_into_cold_water_stays_contact_true(water):
    temps = plunge(37.0, water, 20)
    assert temps[0] - temps[1] > 1.0  # genuinely fast
    assert min(temps) < 35.0  # passes every alert threshold
    assert all(model.contact_from_temp(t) for t in temps)
    assert all(ingest(t)["contact"] is True for t in temps)


def test_simulated_cooling_baby_keeps_contact():
    baby = model.Baby("B01", random.Random(5), mode="cooling", cool_rate=0.5, cool_floor=30.0)
    assert all(baby.step()[1] for _ in range(30))


# ------------------------------------------------------ detached goes false
def test_jump_to_room_temperature_is_contact_false():
    baby = model.Baby("B07", random.Random(6))
    assert baby.step()[1] is True
    baby.mode = "detached"  # probe falls off into a 16 C room
    temp, contact = baby.step()
    assert temp < 20 and contact is False
    # the Lambda agrees, even if a buggy device claims contact
    assert ingest(temp, contact=True)["contact"] is False


def test_device_saying_probe_off_is_kept():
    # Firmware sends contact:false with the last good value when the probe
    # stops answering; the Lambda must not "correct" it back to true.
    assert ingest(36.4, contact=False)["contact"] is False


def test_missing_contact_uses_the_rule():
    item = ing.to_item({"babyId": "B01", "tempC": 16.0, "ts": "2026-12-20T21:04:00Z"})
    assert item["contact"] is False
    item = ing.to_item({"babyId": "B01", "tempC": 36.2, "ts": "2026-12-20T21:04:00Z"})
    assert item["contact"] is True


@pytest.mark.parametrize("temp,expected", [(24.99, False), (25.0, True), (42.0, True), (42.01, False)])
def test_band_edges(temp, expected):
    assert model.contact_from_temp(temp) is expected
    assert ingest(temp)["contact"] is expected


# ------------------------------------------------------- one rule, 3 places
def test_firmware_lambda_and_simulator_share_the_band():
    src = FIRMWARE.read_text(encoding="utf-8")
    fw = {k: float(v) for k, v in re.findall(r"const float (SKIN_M(?:IN|AX)_C) = ([\d.]+);", src)}
    assert fw == {"SKIN_MIN_C": model.SKIN_MIN_C, "SKIN_MAX_C": model.SKIN_MAX_C}
    assert (ing.SKIN_MIN_C, ing.SKIN_MAX_C) == (model.SKIN_MIN_C, model.SKIN_MAX_C)
    # and the firmware reports a dead probe as contact:false instead of going quiet
    assert "r.contact = false;" in src and re.search(r"const int FAULTS_BEFORE_OFF = \d+;", src)
