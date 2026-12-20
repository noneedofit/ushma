"""The Wokwi sketch must match the firmware and hold nothing private."""

import importlib.util
import json
import re
from pathlib import Path

WOKWI = Path(__file__).resolve().parent.parent / "wokwi"
spec = importlib.util.spec_from_file_location("wokwi_build", WOKWI / "build.py")
wokwi_build = importlib.util.module_from_spec(spec)
spec.loader.exec_module(wokwi_build)


def test_sketch_is_built_from_the_current_firmware():
    firmware = wokwi_build.FIRMWARE.read_text(encoding="utf-8")
    assert wokwi_build.SKETCH.read_text(encoding="utf-8") == wokwi_build.build(firmware)


def test_nothing_private_in_the_public_project():
    private = re.compile(r"BEGIN [A-Z ]*(KEY|CERTIFICATE)|amazonaws\.com|WIFI_PASSWORD|AKIA[0-9A-Z]{16}")
    for path in WOKWI.glob("*.*"):
        if path.is_file():
            assert not private.search(path.read_text(encoding="utf-8")), path.name


def test_probe_is_on_the_firmware_pin():
    pin = re.search(r"#define ONE_WIRE_PIN (\d+)", wokwi_build.SKETCH.read_text(encoding="utf-8")).group(1)
    wires = json.loads((WOKWI / "diagram.json").read_text(encoding="utf-8"))["connections"]
    assert any({a, b} == {f"esp:{pin}", "probe:DQ"} for a, b, *_ in wires)
