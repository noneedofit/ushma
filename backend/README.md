# Ushma: brain and alerts (PC2)

Owner: PC2. See `docs/06-work-split.md` for the shared contract.

Decides when a baby is at risk and tells the right person. Prototype, not a medical device.

```
ushma-readings ─ stream ─> ushma-alerts ─┬─> SNS: Hindi email (and SMS) to family and ASHA worker
EventBridge, every 5 min ─>              ├─> DynamoDB ushma-alerts
                                         └─> Polly ─> S3: Hindi audio
EventBridge, 17:00 IST ─> ushma-forecast ─> Open-Meteo ─> DynamoDB ushma-nights
PC3 dashboard ─> API Gateway ─> ushma-api ─> DynamoDB
```

| Path | What it is |
|---|---|
| `template.yaml` | Every AWS resource PC2 owns |
| `src/ladder.py` | The alert rules, with no AWS code |
| `src/alerts.py` | Runs the ladder on each new reading, and every 5 minutes |
| `src/messages.py` | Hindi SMS, email and audio scripts |
| `src/forecast.py` | Nightly forecast job |
| `src/api.py` | The three endpoints |
| `scripts/load_babies.py` | Loads `docs/seed.json` into `ushma-babies` |

## The ladder

| Level | Ordinary night | Cold night (forecast min ≤ 8°C) | Who is told |
|---|---|---|---|
| `coach` | Falls 0.3°C or more over 3+ readings | Over 2+ readings, or 2 readings below 36.5°C | Family |
| `asha` | 2 readings below 36.0°C, or no rise 30 min after `coach` | Same, but 15 min | Family and ASHA worker |
| `referral` | 2 readings below 35.0°C | Same | Family and ASHA worker |

- `contact:false` readings are ignored.
- "No rise" doesn't count if the baby is back at 36.5°C or above.
- If the sensor goes quiet after `coach`, the ASHA worker is told after the same wait.
- Each alert is its own row. The same level isn't repeated for 60 minutes; a higher level always goes out.
- Readings more than 60 minutes old (queued offline) are stored but don't raise alerts.

**Demo mode** (`DemoMode=true`): the 30-minute wait becomes 5 seconds, one reading is enough for `asha` and `referral`, two readings below 36.5°C also count as `coach`, and levels can repeat after 2 minutes. Don't combine it with the simulator's `--step-minutes`.

## Email alerts (while SMS is blocked)

SMS is built, but AWS won't send any until the team account is activated. Until then, the same Hindi text goes out through two Amazon SNS email topics:

| Topic | Gets |
|---|---|
| `ushma-family` | `coach`, `asha` and `referral`, each with a link to the baby's family page |
| `ushma-asha` | `asha` and `referral` |

Only the demo baby sends email (`EMAIL_BABY` in `template.yaml`, set to `B01`). To receive alerts, subscribe an address in the SNS console (Create subscription > protocol Email) and confirm it from the inbox. Addresses are never stored in this repo.

## Deploy

Use AWS CloudShell in the team account, region **Mumbai (ap-south-1)**. It already has SAM and your credentials. Get `backend/` and `docs/` there by cloning the repo or with Actions > Upload file.

1. Deploy, from `backend/`:

   ```bash
   sam deploy --parameter-overrides DemoMode=true
   ```

   The last lines print `ApiUrl`. Send it to PC3. Later deploys keep the previous settings, so pass `DemoMode=false` to turn demo mode off.

   **If PC1 ran `setup_iot.py` first**, `ushma-readings` already exists and this deploy fails. Pass its stream instead:

   ```bash
   STREAM=$(aws dynamodb describe-table --region ap-south-1 --table-name ushma-readings --query Table.LatestStreamArn --output text)
   sam deploy --parameter-overrides DemoMode=true ReadingsStreamArn=$STREAM
   ```

2. Subscribe the demo inboxes (see Email alerts above). Once the account can send SMS, also verify both demo phones: SNS console > Text messaging (SMS) > Sandbox destination phone numbers. New accounts can only text verified numbers, and have a low monthly SMS spend limit.

3. Load the babies, with your team's phones on the baby you'll cool:

   ```bash
   python3 scripts/load_babies.py --baby B01 --family-phone +91XXXXXXXXXX --asha-phone +91XXXXXXXXXX
   ```

   The numbers go in the table only. Every other baby has a placeholder number that is never texted.

4. Make the audio and tonight's forecast now, instead of waiting for the schedules:

   ```bash
   aws lambda invoke --region ap-south-1 --function-name ushma-alerts /tmp/alerts.json
   aws lambda invoke --region ap-south-1 --function-name ushma-forecast /tmp/forecast.json && cat /tmp/forecast.json
   ```

5. Cool the baby with PC1's simulator, from `device/`. `--transport dynamodb` works before IoT Core is set up:

   ```bash
   python simulator/simulate.py --transport dynamodb --cool B01 --cool-after 3
   ```

   `ushma-alerts` should get `coach`, `asha` and `referral`, and both inboxes should get emails (and both phones texts, once SMS works). If not, check the `ushma-alerts` function's CloudWatch logs.

## API (for PC3)

`GET /babies` returns a list, in `babyId` order:

```json
{
  "babyId": "B01", "name": "Aarohi", "dayOfLife": 5, "weightKg": 2.1,
  "district": "Bahraich", "lat": 27.57, "lon": 81.6, "ashaName": "Sunita Devi",
  "coldNight": true, "minTempC": 4.2,
  "audioUrl": "https://ushma-audio-<account>.s3.ap-south-1.amazonaws.com/audio/coach-family-<hash>.mp3",
  "latestReading": {"babyId": "B01", "ts": "2026-12-20T21:04:00Z", "tempC": 36.4, "contact": true, "battery": 87},
  "openAlerts": [
    {"babyId": "B01", "ts": "2026-12-20T21:04:00Z", "level": "coach", "reason": "Fell 0.5°C over 3 readings", "tempC": 36.4, "coldNight": true, "status": "open"}
  ]
}
```

`GET /babies/{id}` returns the same baby fields, with `readings` (last 24 h, oldest first) and `alerts` (open and acked, newest first) in place of `latestReading` and `openAlerts`. Unknown baby: 404.

`POST /alerts/{babyId}/{ts}/ack` acknowledges **every** open alert for that baby up to and including `ts` (URL-encoded). Returns `{"babyId": "B01", "acked": ["<ts>", ...]}`.

- `openAlerts` is newest first. `latestReading` is `null` before the first reading, and `minTempC` is `null` before the first forecast.
- `audioUrl` is the family audio for the newest open alert, or the coaching audio if there is none. It only changes when the level does, so polling won't restart playback.
- Phone numbers are never returned, because the API has no login.

## Tests

No AWS account needed:

```powershell
py -m venv .venv
.venv\Scripts\python -m pip install -r requirements-dev.txt
.venv\Scripts\python -m pytest -q
```
