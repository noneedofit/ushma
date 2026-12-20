"""Fake babies for the Ushma simulator. Pure logic, no AWS, so it is testable.

A healthy baby's skin temperature sits around 36.5-37.3 C with a little noise.
A "cooling" baby drifts down toward a floor (default 34.5 C, as in the work
split). A "warming" baby (skin-to-skin started) climbs back to normal.
A "detached" sensor reads the room, and reports contact:false.
"""

import json
import random
from dataclasses import dataclass, field
from pathlib import Path

# The contact check: a probe on skin reads within this window. Below it, the
# probe is reading the room or a blanket, not the baby. Same rule as firmware.
SKIN_MIN_C, SKIN_MAX_C = 30.0, 42.0

DEFAULT_BABY_IDS = [f"B{n:02d}" for n in range(1, 16)]


def contact_from_temp(temp_c):
    return SKIN_MIN_C <= temp_c <= SKIN_MAX_C


def load_baby_ids(seed_path):
    """Baby ids from docs/seed.json (PC2 writes it). Accepts a list of babies
    or {"babies": [...]}. Falls back to B01..B15 if the file is missing."""
    path = Path(seed_path)
    if not path.is_file():
        return list(DEFAULT_BABY_IDS)
    data = json.loads(path.read_text(encoding="utf-8"))
    babies = data.get("babies", []) if isinstance(data, dict) else data
    ids = [b["babyId"] for b in babies if isinstance(b, dict) and b.get("babyId")]
    return ids or list(DEFAULT_BABY_IDS)


@dataclass
class Baby:
    baby_id: str
    rng: random.Random
    mode: str = "normal"  # normal | cooling | warming | detached
    cool_rate: float = 0.15  # C per reading while cooling
    cool_floor: float = 34.5
    warm_rate: float = 0.1  # C per reading while warming
    room_temp: float = 16.0
    baseline: float = field(default=0.0)
    temp: float = field(default=0.0)
    battery: float = field(default=0.0)

    def __post_init__(self):
        if not self.baseline:
            self.baseline = round(self.rng.uniform(36.6, 37.1), 2)
        if not self.temp:
            self.temp = self.baseline
        if not self.battery:
            self.battery = self.rng.uniform(70, 100)

    def step(self):
        """Advance one reading and return (tempC, contact)."""
        noise = self.rng.gauss(0, 0.04)
        if self.mode == "cooling":
            self.temp = max(self.cool_floor, self.temp - self.cool_rate + noise)
        elif self.mode == "warming":
            self.temp = min(self.baseline, self.temp + self.warm_rate + noise)
            if self.temp >= self.baseline - 0.05:
                self.mode = "normal"
        elif self.mode == "detached":
            reading = self.room_temp + self.rng.gauss(0, 0.3)
            self.battery = max(0.0, self.battery - 0.05)
            return round(reading, 2), False
        else:
            # Mean-revert toward baseline so a normal baby never drifts.
            self.temp += (self.baseline - self.temp) * 0.3 + noise
        self.battery = max(0.0, self.battery - 0.05)
        return round(self.temp, 2), contact_from_temp(self.temp)

    def reading(self, ts):
        temp_c, contact = self.step()
        return {
            "babyId": self.baby_id,
            "tempC": temp_c,
            "ts": ts,
            "contact": contact,
            "battery": int(round(self.battery)),
        }


def make_babies(ids, seed=None, **kwargs):
    rng = random.Random(seed)
    return {bid: Baby(bid, random.Random(rng.random()), **kwargs) for bid in ids}
