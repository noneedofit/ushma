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

| Path | What it is |
|---|---|
| `simulator/simulate.py` | Publishes readings for 15 fictional babies; can cool, warm or detach any of them |
| `simulator/model.py` | The fake-baby temperature model |
| `lambda/ingest_readings.py` | IoT rule target: validates a reading, writes it to `ushma-readings` |
| `infra/setup_iot.py` | Creates every AWS resource PC1 owns (safe to rerun) |
| `infra/make_firmware_secrets.py` | Writes `secrets.h` for the ESP32 from the generated certs |
| `infra/teardown_iot.py` | Deletes PC1's resources (keeps the shared table) |
| `firmware/ushma_esp32/` | Arduino sketch for the ESP32 + DS18B20 |
| `tests/` | pytest; the AWS setup test runs against moto, no account needed |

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

# all babies every 5 s to IoT Core; B03 starts cooling after 6 rounds (30 s)
.venv\Scripts\python simulator\simulate.py --cool B03 --cool-after 6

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

The sketch averages 3 samples per reading, sets `contact` to true only between 30 and 42 °C (a probe in the air reads the room), skips -127 / 85 fault values, and queues up to 120 readings while offline, sending them when it reconnects.

## 5. Demo prop

1. Probe in a cup of warm water (~37 °C, comfortably warm to a finger): readings sit near 37.
2. Move it to a cup of cool water (~33 °C, add ice slowly). The trend falls through 36 and 35 within a minute or two; PC2's ladder fires coach > asha > referral.
3. Back into warm water: skin-to-skin worked.

Practise once to learn how fast your water cools the probe. Keep the simulator running `--exclude B01` so the dashboard shows all 15 babies.

## Teardown

```powershell
.venv\Scripts\python infra\teardown_iot.py --yes
```
