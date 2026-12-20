# Ushma: device and data in (PC1)

Owner: PC1. See [docs/06-work-split.md](../docs/06-work-split.md) for the shared contract.

Gets baby temperature readings into AWS. Prototype, not a medical device.

```
ESP32 + DS18B20 ─┐
                 ├─ MQTT/TLS ─> AWS IoT Core ─> rule ushma_readings_ingest ─> Lambda ushma-ingest-readings ─> DynamoDB ushma-readings
simulator.py  ───┘   topic ushma/readings/{babyId}                                                              (stream ─> PC2 alerts)
```

Shared contract (don't change):

- Topic: `ushma/readings/{babyId}`
- Payload: `{"babyId":"B01","tempC":35.8,"ts":"2026-12-20T21:04:00Z","contact":true,"battery":87}`
- Table `ushma-readings`: PK `babyId`, SK `ts`; fields `tempC`, `contact`, `battery`

**Contact rule** (firmware, simulator and ingest Lambda all use it; `tests/test_contact.py` checks they agree): a valid reading from 25.0 to 42.0 °C is on skin, however fast it fell; below 25 °C (the room), above 42 °C, or a probe that stops answering is `contact:false`. The Lambda can only turn `contact` off, never on.

**Signed in to AWS and want it running?** Follow [RUNBOOK.md](RUNBOOK.md).

| Path | What it is |
|---|---|
| `simulator/simulate.py` | Publishes readings for 15 fictional babies; can cool, warm or detach any of them |
| `simulator/model.py` | The fake-baby temperature model |
| `lambda/ingest_readings.py` | IoT rule target: validates a reading, writes it to `ushma-readings` |
| `infra/setup_iot.py` | Creates every AWS resource PC1 owns (safe to rerun) |
| `infra/make_firmware_secrets.py` | Writes `secrets.h` for the ESP32 from the generated certs |
| `infra/teardown_iot.py` | Deletes PC1's resources (keeps the shared table) |
| `firmware/ushma_esp32/` | Arduino sketch for the ESP32 + DS18B20 |
| `tools/demo_check.py` | Replays the simulator through PC2's real alert ladder (`backend/src/ladder.py`), offline |
| `tests/` | pytest; the AWS setup test runs against moto, no account needed |
| `RUNBOOK.md` | Step-by-step for whoever has AWS access |

## 1. Python setup (once)

```powershell
cd device
python -m venv .venv
.venv\Scripts\python -m pip install -r requirements.txt
.venv\Scripts\python -m pytest -q tests
```

## 2. AWS setup

You need credentials for the team account (an IAM user or SSO role that can manage IoT, Lambda, IAM roles and DynamoDB). Without the AWS CLI, put them in `%USERPROFILE%\.aws\credentials`:

```ini
[default]
aws_access_key_id = ...
aws_secret_access_key = ...
```

Then:

```powershell
.venv\Scripts\python infra\setup_iot.py
```

It prints each resource as it goes, writes `config.local.json` and the certificates in `certs\` (both git-ignored), and ends with the IoT endpoint. Everything is in `ap-south-1` and named `ushma-*`. If PC2 already made `ushma-readings`, the script leaves it as it is and tells you whether its stream is on (PC2's alert Lambda needs the stream).

## 3. Simulator

```powershell
# no AWS: print readings
.venv\Scripts\python simulator\simulate.py --transport stdout --rounds 3

# live data: all 15 babies every 3 s to IoT Core, all healthy
.venv\Scripts\python simulator\simulate.py

# THE DEMO: B01 from 36.6 to below 35.0 in about 27 s; coach, asha, referral in turn
.venv\Scripts\python simulator\simulate.py --cool B01

# prove that offline against PC2's ladder (cold night and not, 3 runs each)
.venv\Scripts\python tools\demo_check.py -- --cool B01

# demo arc: B03 cools, then skin-to-skin starts after 12 rounds and it warms back
.venv\Scripts\python simulator\simulate.py --cool B03 --cool-after 3 --warm-after 12

# fast-forward the night: each round is 5 simulated minutes (so PC2's "no rise in 30 min" fires in 6 rounds)
.venv\Scripts\python simulator\simulate.py --cool B03 --cool-after 2 --step-minutes 5

# 24 h of normal history so the dashboard chart has something, then stop
.venv\Scripts\python simulator\simulate.py --backfill-hours 24 --no-live

# the ESP32 plays B01, the simulator plays the rest
.venv\Scripts\python simulator\simulate.py --exclude B01

# a sensor that fell off (contact:false; PC2 ignores these)
.venv\Scripts\python simulator\simulate.py --detach B07
```

Other options: `--only`, `--interval`, `--rounds`, `--cool-rate`, `--cool-floor`, `--seed`. `--transport dynamodb` writes straight to the table, skipping IoT Core, if IoT isn't set up yet. The baby list comes from `docs/seed.json` once PC2 writes it; until then it's B01 to B15.

Check readings arrived: AWS console > DynamoDB > Tables > `ushma-readings` > Explore items. Or AWS console > IoT Core > MQTT test client > subscribe to `ushma/readings/#` to see them live.

## 4. ESP32

Parts: ESP32 dev board, DS18B20 waterproof probe, 4.7 kΩ resistor, USB cable.

| DS18B20 wire | ESP32 |
|---|---|
| red | 3V3 |
| black | GND |
| yellow | GPIO 4, plus 4.7 kΩ from GPIO 4 to 3V3 |

1. Arduino IDE: Boards Manager > install **esp32 by Espressif**. Library Manager > install **PubSubClient**, **OneWire**, **DallasTemperature**.
2. Make the secrets file (after step 2):
   ```powershell
   $env:USHMA_WIFI_PASSWORD = "your-hotspot-password"
   .venv\Scripts\python infra\make_firmware_secrets.py --wifi-ssid "YourHotspot" --baby-id B01
   ```
   The ESP32 only does 2.4 GHz Wi-Fi; a phone hotspot works.
3. Open `firmware/ushma_esp32/ushma_esp32.ino`, board **ESP32 Dev Module**, upload, Serial Monitor at 115200. You should see `sent {"babyId":"B01",...}` every 5 s.

The sketch averages 3 samples per reading and applies the contact rule above. After 3 failed readings in a row (probe unplugged) it sends `contact:false` with the last good temperature, so the dashboard says "probe off" instead of going quiet. It sends nothing until NTP has set the clock (a 1970 timestamp would be ignored downstream), and it queues up to 120 readings while offline, sending them when it reconnects.

No board? [wokwi/](wokwi/README.md) runs this circuit and the firmware's sensing code in a browser, without AWS.

## 5. Demo prop

1. Probe in a cup of warm water (~37 °C, comfortably warm to a finger): readings sit near 37.
2. Move it to a cup of cool water, **25 °C or warmer** (about 30 °C works). Colder than 25 °C and the probe reads as "probe off" by design. The trend falls through 36 and 35.
3. Back into warm water: skin-to-skin worked.

A straight plunge can fall past 36.0 before `coach` gets two readings, so the ladder may start at `asha`. Film the escalation clip with `simulate.py --cool B01`, and the probe for the hardware clip. Keep the simulator running with `--exclude B01` so the dashboard shows all 15 babies.

## Teardown

```powershell
.venv\Scripts\python infra\teardown_iot.py --yes
```
