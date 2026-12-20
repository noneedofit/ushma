# Filming guide

The team films the clips below; PC3 edits them into one video under 3 minutes, following `docs/VIDEO.md`.

## How to film

- Phone held **vertical**, 1080×1920, 30 fps. Clean the lens.
- Quiet room, phone 20–30 cm from the speaker's mouth. Record 2 seconds of silence before you start talking.
- Hold every shot 2 seconds longer at the start and end than you think you need.
- Screen recordings: use the phone's built-in screen recorder, with Do Not Disturb on and battery above 50%.
- Takes: record each clip 2–3 times and keep them all.

## Clips

| # | Clip | Who | What to show | Length |
|---|---|---|---|---|
| 1 | Hook | anyone | Probe going from a warm cup (about 37°C) into a cooler cup (about 30°C, never below 25°C or it reads as "probe off"), close up. Or a face-to-camera opening line. | 5–10 s |
| 2 | The problem | one presenter | Face to camera, one or two lines on why newborns get cold at night in winter (see VIDEO.md voice-over). | 15–20 s |
| 3 | Dashboard calm | screen recording | Open the live link, Sunita Devi's view, tap All ASHAs and back. | 10 s |
| 4 | The escalation | screen recording | PC1 runs the cooling command below. Record until Aarohi's screen turns red (about 30 s). Do not touch anything while it runs. | 30 s |
| 5 | Baby page | screen recording | Tap Aarohi, scroll slowly through the chart and the log, tap Visiting now. | 20 s |
| 6 | Family page | screen recording | Open the family link, switch to हिंदी, tap Listen in Hindi and let it play. | 15 s |
| 7 | Real AWS | phone + second phone | The demo phone receiving the Hindi alert email from Amazon SNS as a notification, filmed by a second phone. Show the Hindi text and the family-page link. Do not call it an SMS. | 10 s |
| 8 | Hardware | PC1 | ESP32 with the probe, wiring visible, reading going in. | 10 s |
| 9 | Team | everyone | Short closing line, all of you in frame. | 5–10 s |

Clips 7 and 8 need the deployed backend; clips 3–6 work on the live link today.

For clip 4, PC1 starts the cooling from a laptop and you film the phone. Wait at least 2½ minutes between takes, or the alerts won't fire again:

```bash
python device/simulator/simulate.py --cool B01
```

Backup if the simulator isn't running: tap **See an alert (demo)** at the bottom of the site, press **Play the night**, then **See the ASHA's screen** once the ASHA's window lights up. It uses sample data in the browser, so we label it "In-browser demo" in the edit.

## Handing over

Put the files in a shared Drive folder named `ushma-video`, named by clip number and take: `04-escalation-take2.mp4`. Send PC3 the link. Do not trim or add filters; send the originals.
