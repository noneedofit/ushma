# Ushma: keeping India's newborns warm through winter

*Ushma* (ऊष्मा) means "warmth". One-liner: **the warm chain for every newborn, from the delivery room to the first cold-wave night at home.**

## The problem
- A newborn can't hold its own heat. A cold baby feeds poorly, its blood sugar drops, and the risk of infection and death goes up. Low-birth-weight babies are hit hardest.
- Newborn hypothermia is common even inside Indian public hospitals: a Bengaluru tertiary-hospital quality project worked just to bring admission hypothermia **under 20%** (https://pmc.ncbi.nlm.nih.gov/articles/PMC10337647).
- The fix is known and nearly free: WHO's **warm chain** (dry, skin-to-skin, cap, early breastfeeding, delayed bath, warm transport, temperature checks). Kangaroo care for **8+ hours a day** is the target in the UP at-scale trial (https://www.isrctn.com/pdf/ISRCTN12286667).
- **The gap is not medicine; it's follow-through.** Each link breaks in a different place:
  - **Hospital:** busy nurses miss temperature checks.
  - **Transport:** babies moved in cold vehicles.
  - **Home:** families don't know the danger signs, kangaroo care stops after day one, and North Indian winter nights fall to 2–5°C in unheated homes.
- Verify any further numbers before putting them in the pitch.

## Who it serves (four users, one baby)
| User | Their job | What Ushma gives them |
|---|---|---|
| **Mother and family** | Keep the baby warm at home | Hindi voice coaching, a kangaroo-care rota shared across the family, cold-night alerts, a one-tap "baby feels cold" check |
| **ASHA worker** | Home visits in the first 6 weeks | A daily priority list: which babies are at risk tonight and why |
| **Ward nurse** | Temperature checks in the newborn ward | A ward board showing overdue checks and babies below 36.5°C |
| **District health officer** | Plan for the cold season | A map of at-risk newborns against the cold-wave forecast |

## How it works: the warm chain, end to end
1. **Birth / admission (hospital).** The nurse logs weight and temperature on a tablet. Ushma gives each baby a **warmth risk score**: low birth weight, preterm, home birth, temperature at admission, and the home district's forecast.
2. **Ward.** A board shows overdue checks; a baby below 36.5°C or unchecked for 3 hours alerts the nurse, then the doctor.
3. **Discharge.** The family is enrolled by phone number. Ushma explains the warm chain in Hindi by voice (Polly) and sets up a **kangaroo-care rota** across family members ("Papa 2–4 PM, Dadi 4–6 PM"), with hours logged.
4. **Home, every evening.** A nightly forecast job checks each baby's village. On a cold night the family gets a short voice call: "Tonight will be 4°C. Cap on, skin-to-skin, feed every 2–3 hours, keep the baby away from the angithi."
5. **"Baby feels cold" button / voice reply.** The family answers 3 questions (feeding? sleepy? cold belly?). Danger signs → the ASHA worker and the nearest facility are alerted at once, with the baby's details.
6. **ASHA morning list.** Each ASHA worker gets a ranked list: low-weight babies in the coldest villages, families that skipped kangaroo care, unanswered calls.

**Holistic framing:** one baby record follows the child from the ward to home. Ushma joins the hospital, the family, the ASHA worker and the forecast, which today are four separate worlds.

## AWS: every service has a job
| Need | AWS |
|---|---|
| Nightly cold-wave check per village | **EventBridge** schedule → **Lambda** pulls the forecast (Open-Meteo/IMD) |
| Baby, family, rota and check-in records | **DynamoDB** |
| Hindi voice coaching and calls | **Polly** (Hindi voice) + **Amazon Connect** or SNS for calls/SMS |
| Spoken replies from families | **Transcribe** (Hindi) |
| Risk scoring, plain-language advice, ASHA summaries | **Bedrock** (with a Strands agent for the check-in flow). Advice comes only from a fixed WHO/NHM guideline set, never made up |
| Alerts to ASHA workers and nurses | **SNS** |
| Nurse board, ASHA list, district map | **Amplify** web app; **Location Service** for the map |
| Login per role | **Cognito** |

## What to build (MVP)
1. Nurse form + ward board (overdue checks, below-36.5°C alerts).
2. Family enrolment + kangaroo-care rota with Hindi voice reminders (Polly).
3. Nightly cold-wave job → voice message to families in cold villages.
4. "Baby feels cold" 3-question check → danger sign → ASHA alert.
5. ASHA morning priority list.
Seed data: 10–15 fictional babies across a few real North Indian districts. Real live forecast.

## 3-minute demo
1. **0:00** A cold night in Bahraich, 3°C. "Every winter, newborns in India get dangerously cold. The fix is known. It just doesn't reach home."
2. **0:30** Nurse logs a 2.1 kg baby at 35.9°C → the ward board turns red → nurse alerted.
3. **1:00** Discharge: family enrolled; Hindi voice explains the warm chain; rota set (Papa, Dadi).
4. **1:40** The nightly job runs live: forecast 3°C → the family's phone rings with the Hindi voice warning.
5. **2:10** Mother taps "baby feels cold" → answers "not feeding" → the ASHA worker's phone buzzes with the baby's details.
6. **2:40** ASHA morning list and the district map. Close: "One warm chain, from the ward to the first cold night at home."
Show the AWS flow on screen while it runs (EventBridge → Lambda → Polly → SNS).

## Why it can win
- **Impact:** newborn deaths, a proven but under-delivered fix, a clear Indian winter link.
- **Novel:** winter hackathons do smog and shelters; nobody does newborn warmth.
- **Built on AWS:** eight services, each doing real work.
- **Fits the winners' pattern:** Suraksha (care for an ageing parent) and CampusEvac (who a plan leaves behind).

## Risks and how to handle them
- **Medical claims:** Ushma coordinates and reminds; it does not diagnose. All advice comes from WHO/NHM guidelines; danger signs always route to a health worker.
- **Data:** demo uses fictional babies; no real patient data.
- **Scope:** if time runs short, cut the district map and the nurse board; keep family voice + cold-night alert + ASHA alert.

## Later (pitch only)
- A ₹200 Bluetooth thermometer patch feeding temperatures automatically.
- The same backbone for elderly people in cold waves.
- Plugging into government systems (e.g. RCH portal, ASHA apps).
