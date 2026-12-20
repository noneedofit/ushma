# Alert study results

**Simulated results, not clinical evidence.** Made by `alert_study.py` with the REAL rules in `src/ladder.py` after the "No reading since coaching" fix of 20 December 2026, and seed 20261220. The assumptions, with their sources and guesses, are listed at the top of that script and summarised in `README.md`.

## False alarms on healthy babies

Alerts per baby per 100 nights, each night 12 hours. 2,000 nights per row, 48,000 in total. ± is the 95% margin from the simulation only.

| Night | Reading every | Noise (SD) | coach | asha | referral | Nights with no alert |
|---|---|---|---|---|---|---|
| Normal | 1 min | 0.02°C | 224 ± 5.1 | 76 ± 3.5 | 41 ± 2.8 | 5% |
| Normal | 1 min | 0.05°C | 220 ± 5.1 | 81 ± 3.7 | 43 ± 2.8 | 4% |
| Normal | 1 min | 0.10°C | 748 ± 5.4 | 244 ± 8.5 | 43 ± 2.8 | 0% |
| Normal | 1 min | 0.20°C | 877 ± 6.1 | 450 ± 10 | 43 ± 2.7 | 0% |
| Normal | 5 min | 0.02°C | 207 ± 4.8 | 53 ± 3.1 | 25 ± 2.2 | 5% |
| Normal | 5 min | 0.05°C | 225 ± 5.2 | 60 ± 3.2 | 24 ± 2.1 | 4% |
| Normal | 5 min | 0.10°C | 450 ± 5.8 | 134 ± 5.2 | 23 ± 2.2 | 0% |
| Normal | 5 min | 0.20°C | 681 ± 5.4 | 267 ± 7.7 | 26 ± 2.1 | 0% |
| Normal | 10 min | 0.02°C | 161 ± 4.5 | 26 ± 2.1 | 5.2 ± 1.0 | 13% |
| Normal | 10 min | 0.05°C | 188 ± 5.1 | 35 ± 2.6 | 5.1 ± 1.0 | 10% |
| Normal | 10 min | 0.10°C | 348 ± 5.9 | 83 ± 4.2 | 4.5 ± 1.0 | 1% |
| Normal | 10 min | 0.20°C | 526 ± 5.6 | 176 ± 6.2 | 5.3 ± 1.0 | 0% |
| Cold | 1 min | 0.02°C | 311 ± 8.2 | 151 ± 8.8 | 39 ± 2.7 | 3% |
| Cold | 1 min | 0.05°C | 330 ± 8.8 | 174 ± 9.8 | 44 ± 2.9 | 2% |
| Cold | 1 min | 0.10°C | 871 ± 4.4 | 324 ± 11 | 43 ± 2.9 | 0% |
| Cold | 1 min | 0.20°C | 966 ± 5.2 | 541 ± 13 | 42 ± 2.7 | 0% |
| Cold | 5 min | 0.02°C | 299 ± 8.1 | 126 ± 8.5 | 27 ± 2.3 | 2% |
| Cold | 5 min | 0.05°C | 322 ± 7.9 | 132 ± 8.4 | 24 ± 2.1 | 2% |
| Cold | 5 min | 0.10°C | 594 ± 6.0 | 205 ± 8.8 | 23 ± 2.0 | 0% |
| Cold | 5 min | 0.20°C | 863 ± 4.8 | 362 ± 11 | 24 ± 2.2 | 0% |
| Cold | 10 min | 0.02°C | 274 ± 8.2 | 105 ± 8.4 | 4.9 ± 1.0 | 4% |
| Cold | 10 min | 0.05°C | 305 ± 7.8 | 112 ± 7.9 | 5.4 ± 1.0 | 2% |
| Cold | 10 min | 0.10°C | 502 ± 6.5 | 159 ± 7.8 | 5.3 ± 1.0 | 0% |
| Cold | 10 min | 0.20°C | 767 ± 5.0 | 284 ± 9.5 | 4.3 ± 0.9 | 0% |

## What causes them

Readings every 5 minutes, noise 0.05°C, with one source removed at a time. 2,000 nights per row.

| Night | Change | coach | asha | referral |
|---|---|---|---|---|
| Normal | Everything included | 225 | 60 | 24 |
| Normal | Perfectly accurate probes | 225 | 56 | 24 |
| Normal | No loose or detached probes | 192 | 22 | 0.0 |
| Normal | No nappy changes or baths | 102 | 37 | 24 |
| Normal | No daily or 90-minute drift | 194 | 51 | 25 |
| Cold | Everything included | 322 | 132 | 24 |
| Cold | Perfectly accurate probes | 282 | 87 | 24 |
| Cold | No loose or detached probes | 280 | 96 | 0.0 |
| Cold | No nappy changes or baths | 182 | 94 | 23 |
| Cold | No daily or 90-minute drift | 285 | 113 | 24 |

Which rule raised them, with everything included (alerts per 100 nights):

| Rule | Normal night | Cold night |
|---|---|---|
| coach: Below 36.5°C | 0.0 | 65 |
| coach: fell | 225 | 256 |
| asha: Below 36.0°C | 23 | 20 |
| asha: no reading | 0.1 | 0.8 |
| asha: no rise | 37 | 111 |
| referral: Below 35.0°C | 24 | 24 |

## Babies that truly get cold

The right alert is `asha` or higher below 36°C, and `referral` below 35°C. Missed means none within 60 minutes of truly crossing the limit, before or after. Delay counts from that crossing to the alert being raised, for babies that were not missed; a minus sign means the alert came first. "Any warning first" is the share that got any alert between starting to cool and crossing the limit. Noise 0.05°C, 1,000 babies per row.

| Truly below | Cooling | Settles | Night | Reading every | Missed | Delay: median (middle 90%) | Any warning first |
|---|---|---|---|---|---|---|---|
| 36°C | slow (0.5°C/h) | just below (0.2°C) | Normal | 1 min | 3.3% | -10 min (-52 to 25) | 74% |
| 36°C | slow (0.5°C/h) | just below (0.2°C) | Normal | 5 min | 0.2% | -27 min (-57 to 13) | 99% |
| 36°C | slow (0.5°C/h) | just below (0.2°C) | Normal | 10 min | 0.0% | -29 min (-56 to 12) | 100% |
| 36°C | slow (0.5°C/h) | just below (0.2°C) | Cold | 1 min | 0.0% | -30 min (-57 to 3) | 100% |
| 36°C | slow (0.5°C/h) | just below (0.2°C) | Cold | 5 min | 0.0% | -32 min (-57 to 4) | 100% |
| 36°C | slow (0.5°C/h) | just below (0.2°C) | Cold | 10 min | 0.0% | -32 min (-57 to 9) | 100% |
| 36°C | slow (0.5°C/h) | well below (1°C) | Normal | 1 min | 0.0% | -10 min (-53 to 29) | 75% |
| 36°C | slow (0.5°C/h) | well below (1°C) | Normal | 5 min | 0.0% | -29 min (-56 to 14) | 99% |
| 36°C | slow (0.5°C/h) | well below (1°C) | Normal | 10 min | 0.0% | -30 min (-56 to 13) | 100% |
| 36°C | slow (0.5°C/h) | well below (1°C) | Cold | 1 min | 0.0% | -30 min (-57 to 3) | 100% |
| 36°C | slow (0.5°C/h) | well below (1°C) | Cold | 5 min | 0.0% | -33 min (-57 to 6) | 100% |
| 36°C | slow (0.5°C/h) | well below (1°C) | Cold | 10 min | 0.0% | -32 min (-56 to 8) | 100% |
| 36°C | fast (2°C/h) | just below (0.2°C) | Normal | 1 min | 0.2% | -1 min (-27 to 12) | 90% |
| 36°C | fast (2°C/h) | just below (0.2°C) | Normal | 5 min | 0.0% | 4 min (-21 to 14) | 94% |
| 36°C | fast (2°C/h) | just below (0.2°C) | Normal | 10 min | 0.1% | 11 min (-12 to 23) | 93% |
| 36°C | fast (2°C/h) | just below (0.2°C) | Cold | 1 min | 0.0% | -6 min (-40 to 6) | 91% |
| 36°C | fast (2°C/h) | just below (0.2°C) | Cold | 5 min | 0.0% | -6 min (-32 to 7) | 92% |
| 36°C | fast (2°C/h) | just below (0.2°C) | Cold | 10 min | 0.0% | -1 min (-30 to 13) | 90% |
| 36°C | fast (2°C/h) | well below (1°C) | Normal | 1 min | 0.0% | -1 min (-29 to 9) | 89% |
| 36°C | fast (2°C/h) | well below (1°C) | Normal | 5 min | 0.0% | 4 min (-21 to 14) | 94% |
| 36°C | fast (2°C/h) | well below (1°C) | Normal | 10 min | 0.0% | 11 min (-11 to 21) | 92% |
| 36°C | fast (2°C/h) | well below (1°C) | Cold | 1 min | 0.0% | -6 min (-38 to 6) | 90% |
| 36°C | fast (2°C/h) | well below (1°C) | Cold | 5 min | 0.0% | -6 min (-34 to 6) | 92% |
| 36°C | fast (2°C/h) | well below (1°C) | Cold | 10 min | 0.0% | -1 min (-25 to 13) | 91% |
| 35°C | slow (0.5°C/h) | just below (0.2°C) | Normal | 1 min | 7.2% | -2 min (-40 to 26) | 100% |
| 35°C | slow (0.5°C/h) | just below (0.2°C) | Normal | 5 min | 8.5% | 5 min (-35 to 34) | 100% |
| 35°C | slow (0.5°C/h) | just below (0.2°C) | Normal | 10 min | 13.3% | 13 min (-20 to 43) | 100% |
| 35°C | slow (0.5°C/h) | just below (0.2°C) | Cold | 1 min | 5.4% | -5 min (-45 to 25) | 100% |
| 35°C | slow (0.5°C/h) | just below (0.2°C) | Cold | 5 min | 8.9% | 3 min (-39 to 37) | 100% |
| 35°C | slow (0.5°C/h) | just below (0.2°C) | Cold | 10 min | 12.6% | 11 min (-28 to 40) | 100% |
| 35°C | slow (0.5°C/h) | well below (1°C) | Normal | 1 min | 0.3% | 0 min (-36 to 37) | 100% |
| 35°C | slow (0.5°C/h) | well below (1°C) | Normal | 5 min | 0.7% | 8 min (-32 to 43) | 100% |
| 35°C | slow (0.5°C/h) | well below (1°C) | Normal | 10 min | 1.9% | 15 min (-22 to 46) | 100% |
| 35°C | slow (0.5°C/h) | well below (1°C) | Cold | 1 min | 0.3% | -2 min (-44 to 36) | 100% |
| 35°C | slow (0.5°C/h) | well below (1°C) | Cold | 5 min | 0.8% | 6 min (-35 to 42) | 100% |
| 35°C | slow (0.5°C/h) | well below (1°C) | Cold | 10 min | 2.3% | 16 min (-24 to 49) | 100% |
| 35°C | fast (2°C/h) | just below (0.2°C) | Normal | 1 min | 5.7% | 1 min (-18 to 18) | 99% |
| 35°C | fast (2°C/h) | just below (0.2°C) | Normal | 5 min | 8.5% | 7 min (-9 to 25) | 99% |
| 35°C | fast (2°C/h) | just below (0.2°C) | Normal | 10 min | 12.9% | 14 min (3 to 35) | 100% |
| 35°C | fast (2°C/h) | just below (0.2°C) | Cold | 1 min | 4.9% | 2 min (-13 to 19) | 99% |
| 35°C | fast (2°C/h) | just below (0.2°C) | Cold | 5 min | 9.7% | 7 min (-9 to 28) | 99% |
| 35°C | fast (2°C/h) | just below (0.2°C) | Cold | 10 min | 12.1% | 14 min (2 to 37) | 98% |
| 35°C | fast (2°C/h) | well below (1°C) | Normal | 1 min | 0.0% | 2 min (-14 to 12) | 99% |
| 35°C | fast (2°C/h) | well below (1°C) | Normal | 5 min | 0.0% | 8 min (-6 to 17) | 100% |
| 35°C | fast (2°C/h) | well below (1°C) | Normal | 10 min | 0.0% | 16 min (5 to 26) | 100% |
| 35°C | fast (2°C/h) | well below (1°C) | Cold | 1 min | 0.0% | 2 min (-16 to 11) | 99% |
| 35°C | fast (2°C/h) | well below (1°C) | Cold | 5 min | 0.0% | 8 min (-6 to 17) | 99% |
| 35°C | fast (2°C/h) | well below (1°C) | Cold | 10 min | 0.0% | 16 min (3 to 27) | 99% |

48,000 cooling babies in total.

## One possible change, for the team to decide

Not live, and the rules are not edited: each reading is replaced by the middle one of the last three before the same rules see it. Readings every 5 minutes, the same babies and nights in each pair.

| Night | Noise (SD) | Readings | coach | asha | referral | Missed below 36°C | Missed below 35°C |
|---|---|---|---|---|---|---|---|
| Normal | 0.05°C | As live | 225 | 60 | 24 | 0.0%, median -5 min | 4.4%, median 7 min |
| Normal | 0.05°C | Middle of 3 | 190 | 45 | 24 | 0.0%, median -4 min | 4.8%, median 12 min |
| Normal | 0.10°C | As live | 450 | 134 | 23 | 0.0%, median -10 min | 4.1%, median 8 min |
| Normal | 0.10°C | Middle of 3 | 293 | 65 | 23 | 0.0%, median -6 min | 4.4%, median 12 min |
| Cold | 0.05°C | As live | 322 | 132 | 24 | 0.0%, median -12 min | 4.8%, median 7 min |
| Cold | 0.05°C | Middle of 3 | 273 | 111 | 23 | 0.0%, median -9 min | 5.2%, median 12 min |
| Cold | 0.10°C | As live | 594 | 205 | 23 | 0.0%, median -14 min | 3.8%, median 7 min |
| Cold | 0.10°C | Middle of 3 | 363 | 127 | 23 | 0.0%, median -9 min | 4.1%, median 11 min |
