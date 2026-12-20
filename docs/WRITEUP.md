# USHMA: Newborn Warmth Between Home Visits

## The Problem

Newborns lose body heat rapidly in unheated North Indian homes during winter nights when district temperatures drop below 8°C:

- In a Nepal cohort of 23,240 newborns, mortality risk rose **80% for every 1°C drop** in body temperature and was **6 times higher below 35°C** ([Mullany et al., 2010](https://hsrc.himmelfarb.gwu.edu/sphhs_global_facpubs/1464)).
- In Indian community studies, **19% of home-born babies in Haryana were hypothermic in winter vs. 3% in summer**, and **21.5% in winter (17% overall) in Gadchiroli, Maharashtra** ([via Mullany, 2010](https://pmc.ncbi.nlm.nih.gov/articles/PMC4546825); studies use different cut-offs).
- Kangaroo Mother Care (skin-to-skin warmth) cut deaths in small babies by **25%** in the WHO trial ([NEJM, 2021](https://pmc.ncbi.nlm.nih.gov/articles/PMC8108485/)) and by about one-third in the Cochrane review (RR 0.67, [PubMed](https://pubmed.ncbi.nlm.nih.gov/27552521/)).

India already has roughly **10 lakh (~1 million) ASHA workers** visiting newborns on **days 3, 7, 14, 21, 28, and 42** under Home-Based Newborn Care ([MoHFW HBNC](https://hbnc-hbyc.mohfw.gov.in/about)). Existing monitors—such as the **BEMPU TempWatch** (~$33; raised home KMC to 3.7 vs. 2.0 h/day at week 4 in a [Gujarat trial](https://pmc.ncbi.nlm.nih.gov/articles/PMC10020158/); 67.8% sensitivity in a [Ghana evaluation](https://www.ncbi.nlm.nih.gov/pmc/articles/PMC10597509/)) and **ThermoSpot** stickers (88% sensitivity, 97% specificity below 35°C in a Delhi slum, [Green et al., 2006](https://pubmed.ncbi.nlm.nih.gov/16410256/))—warn whoever is in the room, but nobody outside finds out when a baby cools on a freezing night between visits.

## What USHMA Does

USHMA (ऊष्मा, "warmth") takes the temperature reading out of the room and pairs it with the district's overnight cold-wave forecast. It runs a three-step escalation ladder:

1. **Coach (`coach`):** A drop of 0.3°C or more over 3 readings (or over 2 readings, or two readings below 36.5°C, on a cold night of 8.0°C or below) sends a plain Hindi alert via SNS for immediate skin-to-skin care, cap and blanket, and breastfeeding, with a link to the family page (`https://main.d1h52l5n9hml5m.amplifyapp.com/#/family/<babyId>`) where the matching Polly Hindi coaching MP3 plays from S3.
2. **ASHA alert (`asha`):** Two readings below 36.0°C, or no warming within 30 minutes of coaching (15 minutes on a cold night)—including if the sensor goes quiet—texts both the family and the ASHA worker and moves the baby to the top of the dashboard.
3. **Referral (`referral`):** Two readings below 35.0°C send urgent Hindi referral instructions (call 108) to both family and ASHA, shifting the dashboard to crimson alongside a pre-filled bilingual referral slip.

Readings where the probe is off the skin (`contact: false`, outside 30–42°C) are flagged separately without raising false alarms.

## Built on AWS (`ap-south-1`, Mumbai)

**Why AWS (`ap-south-1`, Mumbai):** Newborn cold-wave monitoring is seasonal, spiky, and health-sensitive. Running serverless in Mumbai keeps infant telemetry in India, costs near-zero in warm months while auto-scaling across districts on cold-wave nights (`PAY_PER_REQUEST` DynamoDB + Lambda + EventBridge), enforces mutual-TLS device auth via IoT Core X.509 certificates, and delivers vernacular Hindi audio (`Polly Kajal`) and alerts (`SNS`) without maintaining telecom or TTS servers. All resources use the `ushma-` prefix in Mumbai (live Amplify UI preview in demo mode: https://main.d1h52l5n9hml5m.amplifyapp.com; connect `VITE_API_URL` for the live API):

- **AWS IoT Core:** Receives MQTT-over-TLS readings (`ushma/readings/{babyId}`) with X.509 device certs from an ESP32 + DS18B20 probe or our 15-baby Python simulator; rule `ushma_readings_ingest` routes payloads to Lambda.
- **AWS Lambda (`ushma-ingest-readings`, `ushma-forecast`, `ushma-alerts`, `ushma-api`):** Validates readings, fetches nightly Open-Meteo forecasts (18:00–09:00 IST low), runs the alert ladder, and serves the API.
- **Amazon DynamoDB:** Four on-demand tables (`ushma-babies`, `ushma-readings` with DynamoDB Streams, `ushma-alerts`, `ushma-nights`). Inserts into `ushma-readings` trigger `ushma-alerts`.
- **Amazon EventBridge:** Runs `ushma-nightly-forecast` at 17:00 IST daily and `ushma-alert-sweep` every 5 minutes to catch quiet sensors and timeouts.
- **Amazon Polly & Amazon S3:** On its 5-minute sweep, `ushma-alerts` calls `Polly:SynthesizeSpeech` with neural voice `Kajal` (`hi-IN`) on fixed WHO/NHM Hindi scripts and uploads the resulting generic MP3s to `ushma-audio-<account>` for public read with CORS.
- **Amazon SNS:** Delivers Hindi alerts with the family-page link. In this demo they arrive by SNS email; SMS is built but waiting on AWS account activation.
- **Amazon API Gateway, AWS SAM & AWS Amplify:** `backend/template.yaml` deploys the HTTP API (`GET /babies`, `GET /babies/{id}`, `POST /alerts/{babyId}/{ts}/ack`), Lambdas, tables, schedules, and S3 bucket via **AWS SAM** with least-privilege **IAM** policies and **CloudWatch** logs; `device/infra/setup_iot.py` provisions IoT Core and `ushma-ingest-readings`; **AWS Amplify** builds and hosts the React + Vite app from `web/` via `amplify.yml`.

## Design and Usability

Built for phone-width screens in English and Hindi (`EN / हिन्दी`), the dashboard opens on one ASHA's own babies (**Sunita Devi**, 2 babies), with an **All ASHAs** view for the block nurse (ANM) supervising several ASHAs. A calm header lists cold-night districts for the active view; when a baby escalates, the top band shifts color (ochre for `ASHA alerted`, crimson for `Referral`) with the temperature, alert time, three-rung ladder, and a one-tap **Visiting now** acknowledgement button. Tapping a baby opens a 36-reading chart against WHO bands and (for alerted babies) the 3-reading drop summary, action log, `After the visit` and `Danger signs` checkboxes, and a copyable bilingual referral slip. The **Family guide** puts a large **Listen in Hindi** button, three illustrated KMC steps, and a **Call 108** button on referral up front.

## Prototype Disclosures & Next Steps

USHMA is a prototype, **not a medical device**. **What is real vs. simulated:** all 15 babies across 12 northern Indian districts are fictional, their readings come from a simulator publishing through AWS IoT Core, and the public Amplify URL reads the live AWS API, with a clearly labelled in-browser demo (**See an alert**) on sample data. The complete ESP32 firmware compiles and boots in the Wokwi simulator with placeholder credentials; it has not yet been verified on a physical board. The device firmware, IoT Core provisioning (`device/`), SAM backend (`backend/` on `main`), and 102 `pytest`/`moto` unit tests (50 backend, 52 device) are real and runnable locally without AWS. Because the prototype API has no login yet, phone numbers are stripped from all API responses. All Hindi guidance is fixed WHO/NHM text—no LLM generates medical advice. **Claude** and **Gemini** assisted with planning, coding, testing, and documentation.

**Next steps:** (1) make automated Hindi voice calls and SMS the primary channel for families on basic phones, keeping the web page as an extra for smartphones; (2) support enrolling a baby and pairing a probe at the ASHA's first home visit; (3) add login and role-based access so each ASHA sees only her babies and families see only their own; and (4) define when the probe comes off for good and the baby leaves the watch list after the first weeks or once weight is gained.
