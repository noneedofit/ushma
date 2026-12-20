# USHMA demo video: final script

About 2:45 in total, and never over 3:00. One story: a baby gets cold at night, and Ushma makes sure someone outside the house knows.

The presenter speaks the voice-over to camera or as a separate recording. Lines in quotes are what's said; say them in your own natural rhythm, and small wording changes are fine. Everything shown is a prototype with fictional babies, and the video says so.

## The script

| Time | What's on screen | What's said | Clip |
|---|---|---|---|
| 0:00–0:12 | The village at night (`#/night`). One warm window glows, then slowly turns blue. | "Tonight, in a village in Bahraich, a five-day-old baby is getting cold. Her family is asleep. Nobody can tell." | V1 |
| 0:12–0:30 | Presenter, face to camera. One number appears beside them: **+80% risk of death for every 1 °C drop**, with the source in small type: *Mullany et al., 2010, Nepal.* | "Newborns can't keep themselves warm. In a study of 23,000 newborns, the risk of death rose 80 percent for every degree they cooled. In north Indian winters, it happens at home, at night, where no one is watching." | P1 |
| 0:30–0:45 | Presenter, face to camera. | "Thermometers and beeping bands only help if someone in the room notices. India already has ten lakh ASHA workers who visit newborns. What's missing is a way to reach them tonight." | P1 |
| 0:45–1:00 | The band: the 3D page (`#/band/record`) if it's ready; otherwise the Wokwi circuit running, then the cloth band on a doll. Label: **Concept design**. | "This is Ushma. A soft band reads the baby's skin temperature all night and sends it to AWS." | B1 or W1 + D1 |
| 1:00–1:35 | The village again, playing **Play the night** in full: coach, then ASHA, then hospital, with the Hindi voice. | "When the baby starts to cool, the family is told first, in Hindi: hold her skin to skin, cover her head, feed her. If she stays cold, her ASHA is alerted. If she gets colder still, the family is told to call 108." | V2 |
| 1:35–1:55 | The ASHA's phone: the live dashboard, Aarohi turning red, her page with the chart, then **Visiting now**. | "The ASHA sees which baby needs her and why, and taps that she's on her way." | S1, S2 |
| 1:55–2:08 | Family page in Hindi, **हिंदी में सुनें** playing. | "Families who can't read get the same advice as a voice, in Hindi." | S3 |
| 2:08–2:28 | Proof it's real: the simulator cooling a baby on a laptop, then a second phone receiving the Hindi alert email from Amazon SNS. Then the ESP32 or the Wokwi circuit printing readings. | "This isn't a mock-up. These readings go through AWS IoT Core and Lambda, and this alert was sent by Amazon SNS just now. And the circuit is a real ESP32 design, running here in a simulator." | A1, A2, W1 or H1 |
| 2:28–2:38 | AWS diagram (PC3 makes this in the edit). | "Everything runs on AWS in Mumbai: IoT Core, Lambda, DynamoDB, EventBridge, SNS, Polly and Amplify." | edit |
| 2:38–2:48 | The team in frame, then the title and the line **Prototype, not a medical device. Fictional data.** | "Ushma. Warmth, before it's too late." | T1 |

If we get a nurse's or ASHA's permission to use a short clip or quote, it goes in at 0:30 in place of the second presenter line.

## Rules for every clip

- Don't call the email an SMS, and don't say the band exists as a product: it's a concept.
- Only show fictional babies, and no real phone numbers, emails or account details on screen. Hide email addresses when filming A2.
- If the simulator isn't running, the in-browser demo may stand in for S1; it gets the label "In-browser demo" in the edit.
