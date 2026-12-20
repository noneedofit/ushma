# Ushma circuit simulation (Wokwi)

The probe circuit running in a browser: an ESP32, a DS18B20 and its 4.7 kΩ pull-up resistor, wired as in the [device README](../README.md).

**Real:** the averaging, the 25-42 °C skin-contact rule, the fault rule and the JSON are the firmware's own code. `build.py` copies them out of `firmware/ushma_esp32/ushma_esp32.ino`.

**Not real:** the chip, the probe and the clock, which starts at a made-up time. It doesn't use Wi-Fi and isn't connected to AWS. Wokwi projects are public, so never paste certificates, keys, endpoints or Wi-Fi passwords into one.

## Run it

1. Open <https://wokwi.com/projects/new/esp32>.
2. Replace `sketch.ino` and `diagram.json` with the files here. Use the arrow beside the file tabs to add `libraries.txt`.
3. Press play and keep the tab in view: a hidden tab runs very slowly. The first reading appears about 5 seconds into the simulation.
4. Click the DS18B20 and move its temperature slider.

Each reading averages several samples, so the first one after a change can land in between.

| Slider | Output | Meaning |
|---|---|---|
| 37.0 | `"tempC":37.00, "contact":true` | warm |
| 35.8 | `"tempC":35.81, "contact":true` | cold: the backend would alert the ASHA |
| 34.5 | `"tempC":34.50, "contact":true` | very cold: the backend would say go to hospital |
| 24.0 | `"tempC":24.00, "contact":false` | probe off the skin |
| 37.0 | `"tempC":37.00, "contact":true` | back on |

We also compiled the complete firmware, Wi-Fi and AWS code included, in Wokwi with the placeholder `secrets.example.h`: it builds and boots. That doesn't test a real AWS connection.

We ran these five steps in Wokwi and got this output. Alerts are decided in the AWS backend, not on the device.

## After changing the firmware

From `device/`, run `python wokwi/build.py`. The tests fail if `sketch.ino` is out of date.
