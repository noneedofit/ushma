# Work split: 3 computers, independent pieces

The build is split into three tracks. Each one owns its own folder and its own AWS resources. They meet only at the **shared contract** below, and every track can run on fake data until the others are ready.

## Shared contract (agree on this first, then don't change it)
- **AWS:** one team account, region `ap-south-1`. Name every resource with the prefix `ushma-`.
- **Repo:** one GitHub repo with folders `device/` (PC1), `backend/` (PC2), `web/` (PC3), `docs/`. Each person commits only to their own folder.
- **MQTT topic:** `ushma/readings/{babyId}`
  - Payload: `{"babyId":"B01","tempC":35.8,"ts":"2026-12-20T21:04:00Z","contact":true,"battery":87}`
- **DynamoDB tables:**
  - `ushma-babies`: PK `babyId`. Fields: name, weightKg, district, lat, lon, familyPhone, ashaName, ashaPhone.
  - `ushma-readings`: PK `babyId`, SK `ts`. Fields: tempC, contact, battery.
  - `ushma-alerts`: PK `babyId`, SK `ts`. Fields: level (`coach` | `asha` | `referral`), reason, tempC, coldNight (bool), status (`open` | `acked`).
  - `ushma-nights`: PK `district`, SK `date`. Fields: minTempC, coldNight (bool).
- **API (PC2 builds, PC3 uses):**
  - `GET /babies` → list with latest reading and open alerts
  - `GET /babies/{id}` → readings for the last 24 h + alerts
  - `POST /alerts/{babyId}/{ts}/ack`
- **Fake data:** `docs/seed.json` with 15 fictional babies across real North Indian districts (PC2 writes it first; everyone uses it).

## PC1: Device and data in (`device/`)
**Goal:** temperature readings reach AWS.
1. Create an IoT Core thing with certificates and a policy for `ushma/readings/*`.
2. **Simulator first:** a Python script that publishes readings for 15 babies over MQTT, with a mode that "cools" one baby (steady drop toward 34.5°C). This unblocks everyone.
3. **Real hardware:** ESP32 + DS18B20 (or MAX30205) publishes the same payload over Wi-Fi, with a `contact` check (reading plausibly near skin temperature).
4. **IoT rule:** a Lambda that writes each message to `ushma-readings`.
5. **Demo prop:** probe in warm water → move it to cold water so the drop shows live.
**Done when:** the simulator and the ESP32 both put rows in `ushma-readings`.

## PC2: Brain and alerts (`backend/`)
**Goal:** decide when a baby is at risk and tell the right person.
1. Write `docs/seed.json` and load it into `ushma-babies`.
2. **Nightly forecast job:** EventBridge schedule → Lambda pulls the Open-Meteo minimum temperature for each district → writes `ushma-nights` (cold night = min ≤ 8°C).
3. **Alert Lambda:** triggered by new readings (DynamoDB stream) and runs the ladder.
   - Falling trend over 3+ readings → `coach`.
   - Below 36.0°C, or no rise within 30 min of `coach` → `asha`.
   - Below 35.0°C → `referral`.
   - On cold nights, act one step earlier.
   - Ignore readings with `contact:false`.
4. **Messages:**
   - Polly Hindi audio (coaching and ASHA scripts) saved to S3.
   - SNS SMS to `familyPhone` / `ashaPhone`. Use the team's own phones in the demo.
5. **API Gateway + Lambda** for the 3 endpoints above.
**Done when:** a simulated cooling baby produces the alerts in order and a real phone gets the SMS.

## PC3: Dashboard and story (`web/`, `docs/`)
**Goal:** what judges see.
1. **Amplify web app**, built against the API contract. Use `docs/seed.json` and mock responses until PC2's API is live.
   - **ASHA view:** babies ranked by risk, each with a temperature chart, alert history, and an "acknowledge" button. Show the cold-night badge per district.
   - **Family view:** a simple Hindi screen with the current status and a play button for the Polly coaching audio.
2. **Bedrock summary:** "why this baby is at the top" in 2 plain lines, generated only from the readings and fixed guideline text. Can be one Lambda that PC3 owns.
3. **Docs:** README with an architecture diagram, writeup (problem, stats from `02-ushma-final.md`, AWS used, AI tools disclosed), demo video script and recording.
**Done when:** the dashboard shows live data from PC2's API, and the video and writeup are ready.

## Joining up
1. PC1's simulator → PC2's alerts → PC3's dashboard, end to end.
2. Swap the simulator for the real ESP32.
3. Record the demo (script in `01-README-START-HERE.md`).

## Brief for each person's coding agent
"You are building only the **[PC1 / PC2 / PC3]** part of Ushma. Read `01-README-START-HERE.md`, `02-ushma-final.md` and `06-work-split.md`. Follow the shared contract exactly; don't change table names, topic or API shapes. Use region ap-south-1, the prefix `ushma-`, no secrets in the repo, and fictional data only. Mock the other parts until they exist."
