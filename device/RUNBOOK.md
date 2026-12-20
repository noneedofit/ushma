# Device runbook (PC1): from zero to live readings

For whoever is signed in to the team's AWS account. Region is always **ap-south-1 (Mumbai)**. Takes about 10 minutes. Commands are PowerShell, run from the repo root unless a step says `cd device`. Prototype, not a medical device; fictional babies only.

What this sets up: `ESP32 or simulator → MQTT topic ushma/readings/{babyId} → IoT rule ushma_readings_ingest → Lambda ushma-ingest-readings → DynamoDB ushma-readings → (PC2) ushma-alerts → SMS + dashboard`.

## 0. One-time tools

- Python 3.11 or newer, and Git.
- AWS CLI v2 (<https://aws.amazon.com/cli/>), for the checks below. `setup_iot.py` itself only needs Python.
- Sign in from this machine yourself, to the **team account 860777520308**: sign in to the console at <https://860777520308.signin.aws.amazon.com/console> first, then `aws login --region ap-south-1` (no keys needed; sign out of any other AWS account in the browser first, or it picks that one). Or `aws configure` with your IAM user's access key, which you type yourself. Never paste keys into chat or files in the repo. If you installed the CLI with the terminal open, open a new terminal so `aws` is found.

```powershell
cd device
python -m venv .venv
.venv\Scripts\python -m pip install -r requirements.txt
.venv\Scripts\python -m pytest -q tests
```

Expected: `49 passed` (or more). No AWS is touched by the tests.

## 1. Check who you are

```powershell
aws sts get-caller-identity
```

Expected: JSON with your `Account` and an `Arn` ending in your IAM user name. If it says `Unable to locate credentials` or `ExpiredToken`, sign in again (step 0) before going on.

## 2. Create the IoT side

```powershell
.venv\Scripts\python infra\setup_iot.py
```

Expected output, in this order (names exact; ids will differ):

```
account 123456789012, region ap-south-1
table ushma-readings: exists (stream on)          <- "created" if PC2 hasn't deployed yet
policy ushma-device-policy: created
thing ushma-sim: created
  cert for ushma-sim: created (abcd123456...)
thing ushma-esp32: created
  cert for ushma-esp32: created (efgh789012...)
root CA: downloaded
role ushma-ingest-lambda-role: created
  waiting for the IAM role to propagate...        <- sometimes; it retries by itself
lambda ushma-ingest-readings: created
rule ushma_readings_ingest: created

wrote device\config.local.json
IoT endpoint: xxxxxxxxxxxxxx-ats.iot.ap-south-1.amazonaws.com
```

It is safe to run again: the second time it says `exists`, `already on disk and active`, `code updated`, `updated`. It writes certificates only to `device\certs\` and `device\config.local.json`, both git-ignored.

It creates exactly: the IoT policy `ushma-device-policy` (connect as `ushma-*`, publish to `ushma/readings/*`); IoT things `ushma-sim` and `ushma-esp32`, one active certificate each; IAM role `ushma-ingest-lambda-role` (Lambda basic logging, plus `dynamodb:PutItem` on `ushma-readings` only); Lambda `ushma-ingest-readings` (Python 3.13, 128 MB); IoT rule `ushma_readings_ingest`; and DynamoDB `ushma-readings` only if it doesn't exist yet.

> If the table says `created` here, PC2's `sam deploy` must pass `ReadingsStreamArn` (see `backend/README.md`, Deploy step 1). If it says `stream OFF`, tell PC2: their alerts Lambda can't see readings.

## 3. Check it worked

```powershell
aws iot list-things --region ap-south-1 --query "things[?starts_with(thingName,'ushma-')].thingName"
```
Expected: `["ushma-esp32", "ushma-sim"]` (any order).

```powershell
aws iot get-topic-rule --region ap-south-1 --rule-name ushma_readings_ingest --query "rule.[sql, ruleDisabled, actions[0].lambda.functionArn]"
```
Expected: `"SELECT *, topic(3) AS topicBabyId FROM 'ushma/readings/+'"`, `false`, and an ARN ending `:function:ushma-ingest-readings`.

```powershell
aws lambda get-function --region ap-south-1 --function-name ushma-ingest-readings --query "Configuration.[State, Handler]"
```
Expected: `["Active", "ingest_readings.handler"]`.

```powershell
aws dynamodb describe-table --region ap-south-1 --table-name ushma-readings --query "Table.[TableStatus, KeySchema[].AttributeName, StreamSpecification.StreamEnabled]"
```
Expected: `"ACTIVE"`, `["babyId", "ts"]`, `true`.

Now one real reading through the whole path (B01 only, 2 readings, nobody cools):

```powershell
.venv\Scripts\python simulator\simulate.py --only B01 --rounds 2
$API = "https://e9ql39uyl6.execute-api.ap-south-1.amazonaws.com"
curl.exe -s "$API/babies/B01"
```

Expected: the simulator prints `connected to ...-ats.iot.ap-south-1.amazonaws.com as ushma-sim-xxxxxx`, and the JSON from `curl` has a `"readings"` list whose last item is a reading from the last minute, like `{"babyId": "B01", "ts": "2026-12-20T21:04:03Z", "tempC": 36.6, "contact": true, "battery": 87}`.

To see only the newest reading: `(Invoke-RestMethod "$API/babies/B01").readings | Select-Object -Last 1`

(The API URL is PC2's `ApiUrl`. If it changes: `aws cloudformation describe-stacks --region ap-south-1 --stack-name ushma-backend --query "Stacks[0].Outputs[?OutputKey=='ApiUrl'].OutputValue" --output text`.)

## 4. Live data for the dashboard

```powershell
.venv\Scripts\python simulator\simulate.py --backfill-hours 24 --no-live
.venv\Scripts\python simulator\simulate.py
```

The first line gives every baby a 24 h chart (about 2,000 messages, runs about a minute). The second sends all 15 babies every 3 s, all healthy (36.8–37.2 °C), until Ctrl+C. **Run only one simulator at a time**: two would both write B01.

If the real ESP32 is playing B01, add `--exclude B01` to the second command.

## 5. The demo cooling (clip 4)

Stop any other simulator first (Ctrl+C), then:

```powershell
.venv\Scripts\python simulator\simulate.py --cool B01
```

That is all: the defaults are the demo. All 15 babies send a reading every 3 s; B01 starts at 36.6 °C and loses 0.19 °C per reading from the second reading on. With the backend in DemoMode, the timing from the first reading is:

| t | B01 | Alert (PC2's DEMO ladder) |
|---|---|---|
| 0 s | 36.6 | none |
| 6 s | about 36.2 | **coach** (2 readings below 36.5) |
| 9–12 s | below 36.0, or no rise | **asha** |
| 24–30 s | below 35.0 | **referral**; dashboard red |

Checked offline with the real ladder code: `.venv\Scripts\python tools\demo_check.py -- --cool B01` gives `6/6 runs passed`; 10,000 runs, cold night and not, all passed. Other babies never alert.

**Between takes:** Ctrl+C once the screen is red. B01 then holds at 34.5 °C, and DEMO rules re-send `referral` (and another SMS) every 2 min while it runs. Then:
1. Wait **at least 2½ minutes** from the last alert. DEMO won't repeat a level within 2 minutes, acknowledged or not, so an earlier take blocks the next one. Tested offline: a take started 60 s after the previous one stopped got no ladder; at 125 s or more, 30 out of 30 did.
2. Clear the red: tap **Visiting now** on Aarohi's page, or `curl.exe -s -X POST "$API/alerts/B01/2099-01-01T00%3A00%3A00Z/ack"` (acks every open B01 alert).
3. Run the demo command again.

Don't add `--step-minutes` with the deployed backend: it fast-forwards timestamps, and the backend works on the real clock.

## 6. The real ESP32 (clip 8)

Wiring and IDE setup: `device/README.md`, section 4. Then:

```powershell
$env:USHMA_WIFI_PASSWORD = "<hotspot password, typed by you>"
.venv\Scripts\python infra\make_firmware_secrets.py --wifi-ssid "<2.4 GHz hotspot name>" --baby-id B01
```

This writes `firmware\ushma_esp32\secrets.h` (git-ignored) with the endpoint, the `ushma-esp32` certificate and key, and the Amazon root CA. Open `firmware\ushma_esp32\ushma_esp32.ino` in the Arduino IDE, board **ESP32 Dev Module**, Upload, Serial Monitor at 115200. Expected: `Wi-Fi: ... ok`, `NTP: syncing ... ok`, `MQTT: connecting ... ok`, then `sent {"babyId":"B01","tempC":...}` every 5 s. Then `curl.exe -s "$API/babies/B01"` shows the probe's readings.

Probe demo: the warm cup at about 37 °C, the cold cup **25 °C or warmer** (about 30 °C works). Below 25 °C the probe reads as "probe off" by design. Plunging straight into cold water can jump past `coach` to `asha`, so film the escalation (clip 4) with the simulator and the probe for clip 8.

## 7. If something fails

| Symptom | Likely cause | Do this |
|---|---|---|
| `No usable AWS credentials` from setup | not signed in on this machine | step 0, then step 1 |
| `AccessDenied` / `not authorized` during setup | IAM user lacks IoT, Lambda, IAM or DynamoDB rights | ask the account owner for those rights; nothing half-made needs cleaning: rerun setup |
| `config.local.json not found` from the simulator | setup not run on this machine | step 2 (certs are per machine) |
| simulator hangs or TLS error on connect | wrong endpoint or a dead certificate | rerun step 2: it replaces a certificate that's gone from AWS |
| simulator connects, but no readings in the API | rule or ingest Lambda | `aws logs tail /aws/lambda/ushma-ingest-readings --region ap-south-1 --since 10m`: `rejected reading: <reason>` says why |
| readings show, no alerts | PC2's stream link or DemoMode off | `aws logs tail /aws/lambda/ushma-alerts --region ap-south-1 --since 10m`; tell PC2 |
| first alert of a take is `asha`, or none | a take less than 2 min after the last | wait 2½ min (step 5) |
| dashboard shows "probe off" | `contact:false`: reading below 25 °C, above 42 °C, or probe not answering | warm the cold cup; check the probe wiring and 4.7 kΩ pull-up |
| ESP32: `MQTT ... failed, state -2` | Wi-Fi up, TLS/endpoint wrong | regenerate `secrets.h` (step 6); check the endpoint |
| ESP32: `clock not set yet` | no internet for NTP | hotspot has data? It retries every 5 s |

To remove everything PC1 made (keeps the shared table): `.venv\Scripts\python infra\teardown_iot.py --yes`.
