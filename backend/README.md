# Ushma: brain and alerts (PC2)

Owner: PC2. See `docs/06-work-split.md` for the shared contract.

Decides when a baby is at risk and tells the right person. Prototype, not a medical device.

```
ushma-readings ─ stream ─> ushma-alerts ─┬─> SNS: Hindi email (and SMS) to family and ASHA worker
EventBridge, every 5 min ─>              ├─> DynamoDB ushma-alerts
                                         └─> Polly ─> S3: Hindi audio
EventBridge, 17:00 IST ─> ushma-forecast ─> Open-Meteo ─> DynamoDB ushma-nights
PC3 dashboard ─> API Gateway ─> ushma-api ─> DynamoDB

Public demo only, SIMULATED data:
EventBridge, every minute ─> ushma-heartbeat ─> IoT Core ─> PC1's ingest ─> ushma-readings
```

| Path | What it is |
|---|---|
| `template.yaml` | Every AWS resource PC2 owns |
| `src/ladder.py` | The alert rules, with no AWS code |
| `src/alerts.py` | Runs the ladder on each new reading, and every 5 minutes |
| `src/messages.py` | Hindi SMS, email and audio scripts |
| `src/forecast.py` | Nightly forecast job |
| `src/api.py` | The three endpoints |
| `src/heartbeat.py` | **Simulated** readings that keep the public demo alive |
| `scripts/load_babies.py` | Loads `docs/seed.json` into `ushma-babies` |
| `tools/alert_study.py` | Simulated study of false and missed alerts |

## The ladder

| Level | Ordinary night | Cold night (forecast min ≤ 8°C) | Who is told |
|---|---|---|---|
| `coach` | Falls 0.3°C or more over 3+ readings | Over 2+ readings, or 2 readings below 36.5°C | Family |
| `asha` | 2 readings below 36.0°C, or no rise 30 min after `coach` | Same, but 15 min | Family and ASHA worker |
| `referral` | 2 readings below 35.0°C | Same | Family and ASHA worker |

- `contact:false` readings are ignored.
- "No rise" doesn't count if the baby is back at 36.5°C or above.
- If the sensor goes quiet after `coach`, the ASHA worker is told after the same wait, unless the last reading since the `coach` showed the baby warm again.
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

## Simulated heartbeat (public demo only)

**This is made-up data, not monitoring.** All the babies are fictional. Never turn it on for a real baby: it would hide a silent sensor behind a normal temperature.

Without it, the live site freezes whenever the simulator is closed. Once a minute, `ushma-heartbeat` finds each baby whose newest reading is at least 2 minutes old and publishes one healthy reading (36.9 to 37.1°C) to `ushma/readings/{babyId}`, so it takes the same path as a real device. Each baby updates every 2 to 3 minutes. Babies that the simulator or an ESP32 is reporting on are left alone.

Switch it with the stack parameter `HeartbeatEnabled` (`true` or `false`, default `false`). `false` disables the schedule; no code change is needed.

One known side effect in demo mode: starting the simulator can look like a small fall for a healthy baby. In a simulation, about 1 start in 17 gave one of the 14 healthy babies a false `coach`. For filming, start the simulator a few minutes early, or switch the heartbeat off.

## Alert study (simulated, not clinical evidence)

`tools/alert_study.py` asks how often the REAL rules cry wolf and what they miss. It imports the rules unchanged and replays made-up nights the way `alerts.py` does. Results: [`tools/alert_study_results.md`](tools/alert_study_results.md).

The results are for the rules after the 20 December 2026 fix for false "No reading since coaching" alerts. The study was also run on the rules before that fix. Every figure for the live rules came out the same, because the fault showed up in demo mode, and the study uses the REAL rules. Set `STUDY_OLD_RULES=1` to replay the earlier rules.

```powershell
.venv\Scripts\python tools\alert_study.py
```

It takes about a minute on a fast computer, and the seed is fixed. `--quick` does a small check run.

With a reading every 5 minutes and 0.05°C of noise, per baby per 100 twelve-hour nights:

| Night | False `coach` | False `asha` | False `referral` |
|---|---|---|---|
| Normal | 225 | 60 | 24 |
| Cold | 322 | 132 | 24 |

At those settings, 0 to 0.2% of babies that truly fell below 36°C got no `asha` within an hour. For `referral` below 35°C it was 0 to 0.8% when they settled well below the limit, and 8.5 to 9.7% when they settled only 0.2°C below it.

- **The rules cry wolf far too often for real use.** Nearly every healthy baby gets a false alert every night, and more noise makes it worse.
- **Why:** three readings in a row that happen to fall 0.3°C count as cooling, so nappy changes, baths and noise set off `coach`. After that, 30 minutes without a rise becomes `asha`. Every false `referral` came from a loose probe. On cold nights, a probe that reads low also keeps a healthy baby "below 36.5".
- **Missed cases** are mostly babies just below the limit on a probe that reads high. The datasheet allows ±0.5°C.

| Assumption | Where it comes from |
|---|---|
| Each probe is off by a fixed amount, at most ±0.5°C; 0.0625°C steps | [DS18B20 datasheet](https://www.analog.com/media/en/technical-documentation/data-sheets/DS18B20.pdf). Treating ±0.5 as 3 sigma is a **guess**. |
| Healthy babies stay between 36.5 and 37.5°C | WHO normal range. The spread inside it is a **guess**. |
| Daily drift of 0.05 to 0.15°C each way | **Guess**, guided by [a study of 17 preterm babies](https://www.nature.com/articles/pr2001106) |
| A 60 to 120 minute rhythm of 0.03 to 0.10°C | [Reported for skin](https://www.nature.com/articles/s41598-024-60718-y); the size is a **guess** |
| Baths cool by 0.3 to 0.9°C | **Guess**, guided by [a trial in 76 preterm babies](https://pmc.ncbi.nlm.nih.gov/articles/PMC11439445/) (mean fall 0.44°C with sponge bathing) |
| Noise per reading, nappy changes (3 a night), loose probes (1 a night), cold-night effect, cooling speeds | **Guesses** |

One change to consider: use the middle of the last three readings. In the study it cut false `coach` alerts by 15 to 39% and `asha` by 16 to 51%, and delayed `referral` by about 5 minutes. It did nothing for false `referral` alerts. That needs a better way to spot a loose probe. This change has not been made.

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
