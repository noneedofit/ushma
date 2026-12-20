# USHMA (ऊष्मा)

Newborn warmth monitoring and escalation between ASHA home visits, built on AWS for the WeMakeDevs × AWS Builder Center Winter Hacks hackathon.

USHMA connects a newborn skin-temperature sensor and nightly district cold-wave forecasts to the family (via Hindi alerts through Amazon SNS linking to a Hindi voice-guided web page) and to the local ASHA worker (via the same alerts and a phone-first dashboard), so skin-to-skin care starts early and escalation happens before hypothermia becomes life-threatening.

> **Prototype notice & Real vs. Simulated:** USHMA is a hackathon prototype, not a medical device. **Live preview:** [main.d1h52l5n9hml5m.amplifyapp.com](https://main.d1h52l5n9hml5m.amplifyapp.com) runs on AWS Amplify and reads the live AWS API. Tap **See an alert (demo)** at the bottom, then drag the baby's temperature down or press **Play the night** to see who gets told and when. **See the ASHA's screen** then replays it on the dashboard. Both run in the browser on sample data. **Real code in this repo:** ESP32 + DS18B20 firmware, 15-baby Python simulator, AWS IoT Core provisioning, SAM backend on `main` (4 Lambdas, 4 DynamoDB tables, EventBridge, Open-Meteo, SNS Hindi alerts (email live, SMS built and awaiting AWS activation), Polly `Kajal` → S3, HTTP API), and 102 `pytest`/`moto` unit tests (50 backend, 52 device). **Simulated:** all 15 babies are fictional, and automated IVR voice calls are not built yet.

---

## The problem

Newborns lose body heat rapidly in unheated homes during North Indian winters:

- In a Nepal study of 23,240 newborns, mortality risk rose **80% for every 1°C drop** in body temperature and was **6 times higher below 35°C** ([Mullany et al., 2010](https://hsrc.himmelfarb.gwu.edu/sphhs_global_facpubs/1464)).
- In Indian community cohorts, **19% of home-born babies in a Haryana study were hypothermic in winter vs. 3% in summer**, and **21.5% in winter (17% overall) in Gadchiroli, Maharashtra** ([via Mullany, 2010](https://pmc.ncbi.nlm.nih.gov/articles/PMC4546825); studies use different cut-offs).
- Kangaroo Mother Care (skin-to-skin warmth) reduced mortality in small babies by **25%** in the WHO trial ([NEJM, 2021](https://pmc.ncbi.nlm.nih.gov/articles/PMC8108485/)) and by about one-third in the Cochrane review (**RR 0.67**, [PubMed](https://pubmed.ncbi.nlm.nih.gov/27552521/)).
- India already has about **10 lakh ASHA workers** visiting newborns on **days 3, 7, 14, 21, 28, and 42** under the Home-Based Newborn Care (HBNC) programme ([MoHFW HBNC](https://hbnc-hbyc.mohfw.gov.in/about)).

Existing low-cost monitors—such as the **BEMPU TempWatch** (~$33; increased home KMC to 3.7 vs. 2.0 h/day at week 4 in a [Gujarat trial](https://pmc.ncbi.nlm.nih.gov/articles/PMC10020158/), 67.8% sensitivity in an [independent Ghana check](https://www.ncbi.nlm.nih.gov/pmc/articles/PMC10597509/)) and **ThermoSpot** stickers (88% sensitivity, 97% specificity below 35°C in a Delhi slum, [Green et al., 2006](https://pubmed.ncbi.nlm.nih.gov/16410256/))—only alert whoever is in the room. Nobody outside the room knows when a baby cools on the nights between HBNC visits.

USHMA takes the reading out of the room and links it to the district's overnight forecast and the ASHA worker's existing visits.

---

## How it works

### Architecture

All AWS resources run in **Mumbai (`ap-south-1`)** with the prefix `ushma-`.

```mermaid
flowchart LR
    subgraph Device["Device / Simulator"]
        ESP["ESP32 + DS18B20\n(or device/simulator/simulate.py)"]
    end

    subgraph AWS["AWS (ap-south-1)"]
        IOT["AWS IoT Core\nushma/readings/{babyId}"]
        INGEST["Lambda\nushma-ingest-readings"]
        DDB_R[("DynamoDB\nushma-readings\n(Stream)")]
        DDB_B[("DynamoDB\nushma-babies")]
        DDB_N[("DynamoDB\nushma-nights")]
        DDB_A[("DynamoDB\nushma-alerts")]
        EB_F["EventBridge\n17:00 IST daily"]
        EB_S["EventBridge\nevery 5 min"]
        FORE["Lambda\nushma-forecast"]
        ALERTS["Lambda\nushma-alerts"]
        POLLY["Amazon Polly\nKajal hi-IN neural"]
        S3[("Amazon S3\nushma-audio-*")]
        SNS["Amazon SNS\nHindi email alerts (SMS built)"]
        APIGW["API Gateway\nHTTP API (ushma-api)"]
        API["Lambda\nushma-api"]
        AMP["AWS Amplify\nReact + Vite Web App"]
    end

    OM["Open-Meteo\nHourly Forecast API"]
    FAM["Family Phone\nHindi alert + Voice Guide"]
    ASHA["ASHA Worker\nHindi alert + Phone Dashboard"]

    ESP -- "MQTT over TLS" --> IOT
    IOT -- "Rule ushma_readings_ingest" --> INGEST
    INGEST --> DDB_R

    EB_F --> FORE
    FORE -- "Fetch 18:00-09:00 IST low" --> OM
    DDB_B -- "Read districts" --> FORE
    FORE --> DDB_N

    DDB_R -- "DynamoDB Stream (INSERT)" --> ALERTS
    EB_S --> ALERTS
    ALERTS --> DDB_B
    ALERTS --> DDB_N
    ALERTS --> DDB_A
    ALERTS --> POLLY
    ALERTS -- "Put MP3 clips (5-min sweep)" --> S3
    ALERTS --> SNS

    SNS --> FAM
    SNS --> ASHA
    S3 -- "Public audioUrl (via Family Guide)" --> AMP

    AMP --> APIGW --> API
    API --> DDB_B
    API --> DDB_R
    API --> DDB_N
    API --> DDB_A
    AMP --> ASHA
    AMP --> FAM
```

### Alert ladder (`backend/src/ladder.py`)

| Level | Ordinary night | Cold night (forecast min <= 8.0°C) | Action |
|---|---|---|---|
| `coach` | Drops >= 0.3°C over 3+ readings | Drops >= 0.3°C over 2+ readings, or 2 readings < 36.5°C | Plain Hindi alert to family via SNS (skin-to-skin, cap, blanket, breastfeed) with a link to the family page (`#/family/<babyId>`) where the matching pre-generated Polly Hindi MP3 plays from S3 |
| `asha` | 2 readings < 36.0°C, or no rise 30 min after `coach` | Same, with 15 min wait | Hindi alert to family and ASHA worker; baby moves to top of ASHA dashboard |
| `referral` | 2 readings < 35.0°C | Same | Urgent Hindi referral alert (call 108) to family and ASHA worker |

- Readings with `contact: false` (probe off skin, outside 30–42°C) are stored for visibility but ignored by the alert ladder.
- A 5-minute EventBridge sweep catches sensors that go quiet after `coach`, escalating to the ASHA worker after the same wait window.
- Readings queued offline for more than 60 minutes are stored as history without firing stale alarms.
- All Hindi alert texts and Polly audio scripts are fixed text based on WHO/NHM warm-chain guidance; no LLM generates medical advice.

### Why AWS & services used in the code

Newborn cold-wave risk is seasonal and bursty, and infant telemetry belongs in India. Running serverless in **Mumbai (`ap-south-1`)** keeps data in-country, stays near-zero cost outside winter while scaling on cold-wave nights (on-demand DynamoDB, Lambda, EventBridge), enforces mutual-TLS device auth via IoT Core X.509 certificates, and provides managed Hindi neural speech (Polly `Kajal`) and transactional SMS (SNS).

| Service | Resource(s) | Role |
|---|---|---|
| **AWS IoT Core** | Things `ushma-sim` & `ushma-esp32`, policy `ushma-device-policy`, X.509 certs, topic `ushma/readings/+`, rule `ushma_readings_ingest` | Authenticates devices over MQTT/TLS, extracts `topic(3) AS topicBabyId`, and routes payloads to `ushma-ingest-readings` |
| **AWS Lambda** | `ushma-ingest-readings`, `ushma-forecast`, `ushma-alerts`, `ushma-api` | Validates readings, fetches nightly forecasts, runs the alert ladder, serves the dashboard API |
| **Amazon DynamoDB** | `ushma-babies`, `ushma-readings` (with Streams), `ushma-alerts`, `ushma-nights` | On-demand storage for baby metadata, time-series readings, alerts, and district cold-night flags |
| **Amazon EventBridge** | `ushma-nightly-forecast` (17:00 IST), `ushma-alert-sweep` (every 5 min) | Triggers nightly Open-Meteo forecast checks and periodic quiet-sensor sweeps |
| **Amazon SNS** | `sns:Publish` to an email topic, plus direct SMS | Delivers the Hindi alert text and family-page link to subscribed family and ASHA emails today; the SMS path is built and switches on once AWS activates SMS for the account |
| **Amazon Polly** | Neural voice `Kajal` (`hi-IN`) | Synthesizes fixed WHO/NHM Hindi coaching and referral MP3 clips |
| **Amazon S3** | `ushma-audio-<account>` | Hosts generic public Hindi MP3 clips with CORS enabled for the family page |
| **Amazon API Gateway** | HTTP API `ushma-api` (`GET /babies`, `GET /babies/{id}`, `POST /alerts/{babyId}/{ts}/ack`) | Exposes CORS-enabled JSON endpoints to the web app (phone numbers stripped) |
| **AWS Amplify** | `amplify.yml` (`web/dist`) | Builds and hosts the phone-first React + Vite dashboard and family guide |
| **AWS SAM / CloudFormation, IAM, CloudWatch** | `backend/template.yaml` (backend stack), `device/infra/setup_iot.py` (IoT + ingest), `amplify.yml` (web), scoped IAM policies, Lambda logs | Automated provisioning, least-privilege permissions (including explicit `Deny` on SNS topics), and logs |

---

## Repo map and team roles

The project is split into three independent tracks meeting at a shared contract ([docs/06-work-split.md](docs/06-work-split.md)):

| Track | Folder | Owner | Responsibilities |
|---|---|---|---|
| **PC1: Device** | `device/` | Device & IoT | ESP32 + DS18B20 Arduino firmware (`firmware/ushma_esp32/`), 15-baby Python simulator (`simulator/`), IoT Core provisioning (`infra/setup_iot.py`), ingestion Lambda (`lambda/ingest_readings.py`), and `pytest` suite (`tests/`). |
| **PC2: Backend** | `backend/` | Cloud & Alerts | SAM template (`template.yaml`), alert ladder (`src/ladder.py`, `src/alerts.py`), nightly Open-Meteo forecast (`src/forecast.py`), Hindi SNS + Polly/S3 messages (`src/messages.py`), HTTP API (`src/api.py`), seed loader (`scripts/load_babies.py`), and `pytest` suite (`tests/`). |
| **PC3: Dashboard** | `web/`, `docs/` | Frontend & Docs | Phone-first React + Vite ASHA dashboard (`AshaList` with per-ASHA and **All ASHAs** views, `BabyDetail`, `TempChart`, EN/हिन्दी toggle, bilingual referral slip), `FamilyPage` Hindi voice guide, `amplify.yml`, and docs. |

---

## How to run each part

### 1. Device & simulator (`device/`, PC1)

```bash
cd device
python3 -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
pytest -q tests

# Local test without AWS
python simulator/simulate.py --transport stdout --rounds 3

# Provision AWS IoT Core, rule, and ingest Lambda in ap-south-1
python infra/setup_iot.py

# Stream 15 fictional babies to IoT Core and cool B01
python simulator/simulate.py --cool B01
```

For real hardware (ESP32 + DS18B20 on GPIO 4 with 4.7 kΩ pull-up to 3V3, 2.4 GHz Wi-Fi), install **esp32 by Espressif** plus **PubSubClient**, **OneWire**, and **DallasTemperature** in Arduino IDE, generate `secrets.h` with `python infra/make_firmware_secrets.py --wifi-ssid "<SSID>" --baby-id B01` (with `USHMA_WIFI_PASSWORD` set), and flash `device/firmware/ushma_esp32/ushma_esp32.ino`.

### 2. Backend (`backend/`, PC2)

Requires Python 3.12+, AWS CLI, and AWS SAM CLI configured for `ap-south-1`. (The backend is merged into `main` via PR #1, so these commands run directly from `main`.)

```bash
cd backend
# Run unit tests (no AWS account required)
python3 -m venv .venv
source .venv/bin/activate
pip install -r requirements-dev.txt
pytest -q

# Deploy with AWS SAM to ap-south-1 (DemoMode=true shortens waits for live demos)
sam deploy --parameter-overrides DemoMode=true
```

If `device/infra/setup_iot.py` already created `ushma-readings`, pass its stream ARN:

```bash
STREAM=$(aws dynamodb describe-table --region ap-south-1 --table-name ushma-readings --query Table.LatestStreamArn --output text)
sam deploy --parameter-overrides DemoMode=true ReadingsStreamArn=$STREAM
```

Then confirm the demo email subscriptions (each phone taps "Confirm subscription"), load the 15 fictional babies, and prime the audio and forecast:

```bash
python3 scripts/load_babies.py --baby B01 --family-phone +91XXXXXXXXXX --asha-phone +91XXXXXXXXXX
aws lambda invoke --region ap-south-1 --function-name ushma-alerts /tmp/alerts.json
aws lambda invoke --region ap-south-1 --function-name ushma-forecast /tmp/forecast.json
```

### 3. Dashboard (`web/`, PC3)

```bash
cd web
npm install

# Requires Node 22+ (per amplify.yml). Live preview: https://main.d1h52l5n9hml5m.amplifyapp.com
# Run locally with built-in demo data ("Cool B01" in footer; browser speechSynthesis fallback instead of Polly)
npm run dev

# Or point to the deployed API Gateway URL
VITE_API_URL=https://<api-id>.execute-api.ap-south-1.amazonaws.com npm run dev
```

Build for production (used by `amplify.yml` on AWS Amplify):

```bash
npm run build
```

---

## Limits and disclosures

- **Not a medical device:** USHMA is a prototype for demonstration. Any clinical use would require hardware calibration, clinical validation, and CDSCO approval (or integration with an already-approved sensor).
- **Simulated inputs:** Data is fictional (15 babies across 12 northern Indian districts in `docs/seed.json` and `web/src/data/seed.json`). Readings come from the simulator through AWS IoT Core. Nothing has been used on a newborn.
- **Data handling & auth in the prototype:** The prototype HTTP API has no authentication yet (so phone numbers are omitted from all API responses), and ASHA visit notes and danger-sign checkboxes are stored only in browser `localStorage`.
- **Skin vs. armpit temperature:** The probe reads skin temperature, while the WHO cut-offs we use (36.5, 36.0, 35.0 °C) are defined for armpit readings. The two can differ by about 0.5–1.0 °C ([RCH Melbourne guideline](https://www.rch.org.au/rchcpg/hospital_clinical_guideline_index/Thermoregulation_for_neonates_and_infants/)), so a real device would need calibrating against armpit readings, and the family page asks families with a thermometer to check under the arm as well.
- **SMS activation:** AWS holds SMS on new accounts until account verification completes, so the demo delivers the same Hindi alert by SNS email. The SMS code path is built and tested in code. Non-demo babies use `+910000*` placeholder numbers that are skipped in code.
- **AI tools used:** **Claude** and **Gemini** were used during development to assist with architecture planning, red-teaming, writing and testing code across the three tracks, and drafting documentation. No generative AI model runs in the live clinical guidance path—all family and ASHA messages are fixed WHO/NHM warm-chain scripts.

## Next steps

- **Basic-phone-first family channel:** For families using feature phones, automated Hindi voice calls and SMS are the primary channel; the family web page serves as an extra guide for smartphone users.
- **Onboarding at first home visit:** Enrolling a newborn and pairing a temperature probe during the ASHA worker's first HBNC home visit.
- **Login and role-based access:** Adding authentication and role-based scoping so each ASHA sees only her own babies, the block nurse (ANM) sees her supervised ASHAs, and families see only their own child.
- **Graduating off the watch list:** Defining a clear exit workflow for when the probe comes off for good and the baby leaves the watch list (after the first weeks of life or once healthy weight is gained).
