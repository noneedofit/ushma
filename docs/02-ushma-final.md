# Ushma: newborn warmth between home visits

## The problem
- Babies born in cold homes lose heat fast, and cold kills: in a Nepal study of 23,240 newborns, the risk of death rose **80% for every 1°C drop** in temperature, and was **6 times higher below 35°C** (Mullany et al. 2010, https://hsrc.himmelfarb.gwu.edu/sphhs_global_facpubs/1464).
- It is common in North Indian winters: **19% of home-born babies in a Haryana study were hypothermic in winter vs 3% in summer**; in Gadchiroli, 17% overall, **21.5% in winter** (via Mullany 2010, https://pmc.ncbi.nlm.nih.gov/articles/PMC4546825). Studies use different cut-offs, so quote each with its source.
- The fix works: kangaroo mother care (skin-to-skin) cut deaths in small babies by **25%** in WHO's trial (NEJM 2021, https://pmc.ncbi.nlm.nih.gov/articles/PMC8108485/) and by about a third in the Cochrane review (RR 0.67, https://pubmed.ncbi.nlm.nih.gov/27552521/).
- India already has the people: about **10 lakh ASHA workers** visit newborns on **days 3, 7, 14, 21, 28 and 42** (HBNC, https://hbnc-hbyc.mohfw.gov.in/about).
- **The gap:** a baby can get dangerously cold on the nights between visits, and nobody outside the room knows.

## What already exists (and what it doesn't do)
| Product | What it does | What it doesn't do |
|---|---|---|
| **BEMPU TempWatch** (Bengaluru, ~$33) | Bracelet beeps when the baby is cold. A Gujarat trial found more home KMC with it (3.7 vs 2.0 h/day at week 4, https://pmc.ncbi.nlm.nih.gov/articles/PMC10020158/). An independent Ghana check found 67.8% sensitivity (https://www.ncbi.nlm.nih.gov/pmc/articles/PMC10597509/). | Only warns whoever is in the room. No record, no ASHA alert, no forecast. |
| **ThermoSpot** sticker | Turns black below 35°C; 88% sensitivity / 97% specificity in a Delhi slum, Jan–Feb 2005 (Green et al.) | Same: the mother sees it, nobody else does. |

**Ushma's job:** take the reading out of the room. Connect the baby's temperature to the cold-wave forecast and to the ASHA worker who can act.

## The product
1. **Sensor:** a small skin-temperature sensor on the baby (prototype: ESP32 + medical-grade temperature probe; later, work with an existing device such as BEMPU instead of building our own).
2. **Phone as the hub:** the sensor sends readings over Bluetooth to the family phone, which forwards them to AWS when it has signal. Readings queue offline.
3. **Cold-wave night mode:** a nightly job checks the forecast for each baby's village. On cold nights it checks readings more often and calls the family in Hindi before the cold sets in.
4. **Alerts with a ladder:** a falling trend → Hindi voice coaching for skin-to-skin; below 36°C or no improvement in 30 min → the ASHA worker is called with the baby's details; below 35°C → referral advice.
5. **ASHA view:** each morning, a list of which babies had cold nights, ranked by risk, feeding into her existing HBNC visits.

## AWS
IoT Core (device data) · EventBridge (nightly forecast job) · Lambda · DynamoDB · Polly (Hindi voice) · SNS / Connect (calls, SMS) · Amplify (ASHA dashboard) · Bedrock (plain-language summaries for the ASHA, from fixed guideline text only).

## Objections a judge will raise, and our answers
- **"BEMPU already exists."** Yes, and it works in the room. We add what it lacks: the link to the health worker and the forecast. We'd rather integrate with it than replace it.
- **"Families have no internet."** Readings queue on the phone and sync when signal returns; alerts also go by SMS and voice call, which work on basic phones.
- **"False alarms."** Alerts use a trend over several readings plus a skin-contact check, not a single reading.
- **"Battery."** Low-power Bluetooth sending every few minutes; target several days per charge (prototype figure to measure, not claim).
- **"It's a medical device."** The prototype is a research demo. A real rollout would need CDSCO approval, or would use an already-approved sensor.
- **"Privacy."** Data stays in the Mumbai AWS region; no photos; only readings and alerts are stored.

## What we demo (honest split)
- **Real:** ESP32 + temperature probe sending live readings to AWS IoT Core; the forecast job; Hindi Polly voice; the SNS alert to a real phone; the ASHA dashboard.
- **Simulated:** the baby (the probe in a cup of water that we cool down), and a list of 15 fictional babies across real districts.
- **Demo moment:** cool the probe → the trend drops → the family phone plays Hindi coaching → 30 seconds later the ASHA phone rings.

## Pitch (plain)
> Babies born in cold homes in North India often get dangerously cold at night, between health-worker visits. Devices exist that beep in the room, but nobody outside it finds out. Ushma sends the baby's temperature, and the night's forecast, to the family and the local ASHA worker, so skin-to-skin care starts early and help comes before the baby is in danger.
