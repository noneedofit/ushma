# Ushma: team brief for Winter Hacks

Submit a repo, a writeup and a demo video under 3 minutes.
Judging: idea & impact · built on AWS (required to win) · design & usability · execution · demo video.

## The idea in 3 lines
Babies born in cold North Indian homes often get dangerously cold at night, between ASHA worker visits.
Devices that beep in the room exist (BEMPU TempWatch), but nobody outside the room finds out.
**Ushma** sends the baby's temperature and the night's cold-wave forecast to the family and the local ASHA worker, so skin-to-skin care starts early and help comes in time.

## Why this can win
- Past winners solved a real problem for a specific person: Suraksha (agentic companion for an ageing parent, 1st), Beacon Night Shift (voice on-call agent, 2nd), CampusEvac (fire-evacuation simulator, 3rd, Best UI).
- High stakes, backed by studies (all numbers and links in `02-ushma-final.md`):
  - death risk up 80% per 1°C drop;
  - 19% of home-born babies hypothermic in a Haryana winter vs 3% in summer;
  - kangaroo care cuts deaths 25% (WHO trial).
- AWS does real work, it fits India's existing ASHA newborn home-visit programme (HBNC), and it gives a clear live demo.

## Variants (pick one, or combine)
| Variant | Core | Effort | Notes |
|---|---|---|---|
| **A. IoT sensor (recommended)** | ESP32 + temperature probe → phone/Wi-Fi → AWS IoT Core → alerts | Medium | Best demo: cool the probe, phones ring |
| B. Sticker + camera | Colour-changing ThermoSpot-style sticker; mother sends a photo; AI reads it | Low–medium | No hardware; photo reading is harder to make reliable |
| C. Voice-only | No sensor; nightly Hindi check-in call + 3 questions (feeding? sleepy? cold belly?) | Low | Easiest fallback if hardware fails |
All three share the same backend: forecast trigger, Hindi voice, ASHA alerts, dashboard.

## Architecture (Variant A)
- **Device:** ESP32 + DS18B20 or MAX30205 probe → MQTT → **AWS IoT Core**.
- **IoT rule:** → **Lambda** stores readings in **DynamoDB** and checks the trend.
- **Nightly job:** **EventBridge** schedule → Lambda pulls the forecast for each baby's district (Open-Meteo) → flags cold nights.
- **Alert ladder:**
  1. Falling trend → **Polly** Hindi voice coaching to the family.
  2. Below 36°C, or no improvement in 30 min → **SNS** SMS/call to the ASHA worker.
  3. Below 35°C → referral advice.
- **ASHA dashboard:** **Amplify** web app with a ranked list of babies and their cold nights; **Bedrock** writes a short plain summary, using fixed WHO/NHM guideline text only.
- **Region:** ap-south-1 (Mumbai). No photos or real patient data.

## Suggested split (see 06-work-split.md for the 3-computer version)
1. **Hardware + IoT Core:** ESP32 sketch, certificates, MQTT topic, IoT rule.
2. **Backend:** Lambdas, DynamoDB tables, EventBridge forecast job, alert ladder, SNS.
3. **Frontend:** Amplify ASHA dashboard + family view; seed 15 fictional babies across real districts.
4. **Story:** Polly Hindi scripts, README with an architecture diagram, writeup, 3-minute video.

## Demo script (3 min)
1. **0:00** The problem, with 2 numbers and a cold North Indian night.
2. **0:30** Show what exists (BEMPU beeps in the room) and the gap.
3. **0:50** Live: the nightly job flags a 3°C night for the baby's district.
4. **1:20** Cool the probe in water → the trend falls → the family phone plays Hindi coaching.
5. **2:00** No improvement → the ASHA phone rings → the dashboard shows the baby at the top.
6. **2:40** Show the AWS architecture on screen + "fits the existing HBNC programme" + close.

## Rules to respect
- **Fresh code only**, written during the event window. Use AWS visibly, and verify student status on AWS Builder Center.
- Say "prototype, not a medical device". Advice comes only from WHO/NHM guidelines.
- **Cite only the numbers in `02-ushma-final.md`.** Don't use unverified figures (no "thousands of deaths", and no UP/Bihar newborn death rates — those weren't found).

## Files in this pack
- `02-ushma-final.md`: the judge-ready version, with verified stats and sources, objections and answers, demo split.
- `03-ushma-full-concept.md`: the longer concept (users, flow, AWS mapping, risks).
- `04-red-team.md`: harsh-judge objections and fixes (written by Gemini; check its numbers before using them).
- `05-other-ideas.md`: backup ideas if we pivot.
- `06-work-split.md`: who builds what on the 3 computers, plus the shared contract (topic, tables, API).

## For your coding agents
Paste this README plus `02-ushma-final.md` as context. Tell the agent: build only your own piece; use AWS region ap-south-1; keep secrets out of the repo; seed fictional data only.
