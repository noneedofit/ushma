/*
  Ushma ESP32 sensor (prototype, not a medical device)

  ESP32 + DS18B20 probe -> Wi-Fi -> MQTT over TLS -> AWS IoT Core
  Topic:   ushma/readings/{BABY_ID}
  Payload: {"babyId":"B01","tempC":35.8,"ts":"2026-12-20T21:04:00Z","contact":true,"battery":87}

  Wiring (DS18B20, waterproof probe version):
    red    -> 3V3
    black  -> GND
    yellow -> GPIO 4  (ONE_WIRE_PIN), with a 4.7 kOhm pull-up from GPIO 4 to 3V3
  Optional battery sense: a 100k/100k divider from the battery + to GPIO 34.

  Libraries (Arduino Library Manager): PubSubClient (Nick O'Leary),
  OneWire, DallasTemperature. Board: "ESP32 Dev Module" (esp32 by Espressif).

  Secrets: copy secrets.example.h to secrets.h, or run
    python infra/make_firmware_secrets.py
  from device/ after infra/setup_iot.py. secrets.h is git-ignored.
*/

#include <WiFi.h>
#include <WiFiClientSecure.h>
#include <PubSubClient.h>
#include <OneWire.h>
#include <DallasTemperature.h>
#include <time.h>

#include "secrets.h"

// ------------------------------------------------------------------ settings
#define ONE_WIRE_PIN 4
// #define BATTERY_ADC_PIN 34          // uncomment if the divider is wired
#define LED_PIN 2                      // onboard LED on most dev boards

const unsigned long PUBLISH_INTERVAL_MS = 5000;  // demo: every 5 s
// Contact rule, same as simulator/model.py and lambda/ingest_readings.py:
// 25-42 C is on skin, however fast it fell (warm cup -> cold cup of 25 C or
// more stays contact:true). Below 25 C it is reading the room, not a baby.
const float SKIN_MIN_C = 25.0;
const float SKIN_MAX_C = 42.0;
// This many failed readings in a row (probe unplugged or broken) and we send
// contact:false, so the dashboard shows "probe off" instead of going quiet.
const int FAULTS_BEFORE_OFF = 3;
const int SAMPLES_PER_READING = 3;
const int QUEUE_SIZE = 120;  // readings kept while offline (10 min at 5 s)

// ------------------------------------------------------------------- globals
OneWire oneWire(ONE_WIRE_PIN);
DallasTemperature probe(&oneWire);
WiFiClientSecure net;
PubSubClient mqtt(net);

char topic[64];
unsigned long lastPublish = 0;
int faultsInRow = 0;
float lastGoodTempC = NAN;

struct Reading {
  float tempC;
  bool contact;
  int battery;
  char ts[21];  // 2026-12-20T21:04:00Z
};

// Ring buffer: readings wait here until MQTT is connected, so a dropped
// signal loses nothing (the oldest go first if the buffer fills).
Reading queue[QUEUE_SIZE];
int qHead = 0, qCount = 0;

void enqueue(const Reading& r) {
  int tail = (qHead + qCount) % QUEUE_SIZE;
  queue[tail] = r;
  if (qCount < QUEUE_SIZE) {
    qCount++;
  } else {
    qHead = (qHead + 1) % QUEUE_SIZE;  // full: drop the oldest
  }
}

// ---------------------------------------------------------------- networking
void connectWiFi() {
  if (WiFi.status() == WL_CONNECTED) return;
  Serial.printf("Wi-Fi: connecting to %s", WIFI_SSID);
  WiFi.mode(WIFI_STA);
  WiFi.begin(WIFI_SSID, WIFI_PASSWORD);
  unsigned long start = millis();
  while (WiFi.status() != WL_CONNECTED && millis() - start < 15000) {
    delay(500);
    Serial.print(".");
  }
  Serial.println(WiFi.status() == WL_CONNECTED ? " ok" : " failed (will retry)");
}

// Before NTP answers, the clock says 1970. A reading stamped 1970 is useless
// downstream (the backend skips readings over 60 min old), so none is sent
// until the clock is set.
bool clockValid() { return time(nullptr) > 1700000000; }

void syncClock() {
  if (WiFi.status() != WL_CONNECTED) return;
  configTime(0, 0, "pool.ntp.org", "time.google.com");
  Serial.print("NTP: syncing");
  unsigned long start = millis();
  while (!clockValid() && millis() - start < 20000) {
    delay(500);
    Serial.print(".");
  }
  Serial.println(clockValid() ? " ok" : " failed (will retry)");
}

bool connectMqtt() {
  if (mqtt.connected()) return true;
  if (WiFi.status() != WL_CONNECTED) return false;
  Serial.printf("MQTT: connecting to %s as %s... ", AWS_IOT_ENDPOINT, THING_NAME);
  if (mqtt.connect(THING_NAME)) {
    Serial.println("ok");
    return true;
  }
  Serial.printf("failed, state %d\n", mqtt.state());
  return false;
}

// ------------------------------------------------------------------- sensing
int readBattery() {
#ifdef BATTERY_ADC_PIN
  // 1:2 divider; LiPo 3.3 V = 0%, 4.2 V = 100%.
  float volts = analogReadMilliVolts(BATTERY_ADC_PIN) * 2 / 1000.0;
  int pct = (int)((volts - 3.3) / (4.2 - 3.3) * 100);
  return constrain(pct, 0, 100);
#else
  return 100;  // USB powered
#endif
}

void stampNow(Reading& r) {
  time_t now = time(nullptr);
  struct tm utc;
  gmtime_r(&now, &utc);
  strftime(r.ts, sizeof(r.ts), "%Y-%m-%dT%H:%M:%SZ", &utc);
}

// Returns true if r holds something to send: a real reading, or (after
// FAULTS_BEFORE_OFF failures in a row) a contact:false "probe off" reading.
bool takeReading(Reading& r) {
  if (!clockValid()) {
    Serial.println("clock not set yet: waiting for Wi-Fi and NTP before sending");
    return false;
  }
  float sum = 0;
  int good = 0;
  for (int i = 0; i < SAMPLES_PER_READING; i++) {
    probe.requestTemperatures();
    float t = probe.getTempCByIndex(0);
    // -127 = probe unplugged; 85 = power-on value before a real conversion.
    if (t != DEVICE_DISCONNECTED_C && t != 85.0) {
      sum += t;
      good++;
    }
  }
  if (good == 0) {
    faultsInRow++;
    Serial.println("probe: no reading (check wiring and the 4.7k pull-up)");
    // tempC must be a number, so a "probe off" reading repeats the last good
    // value. Nothing downstream uses tempC when contact is false.
    if (faultsInRow < FAULTS_BEFORE_OFF || isnan(lastGoodTempC)) return false;
    stampNow(r);
    r.tempC = lastGoodTempC;
    r.contact = false;
    r.battery = readBattery();
    return true;
  }

  faultsInRow = 0;
  stampNow(r);
  r.tempC = roundf(sum / good * 100) / 100;
  lastGoodTempC = r.tempC;
  r.contact = r.tempC >= SKIN_MIN_C && r.tempC <= SKIN_MAX_C;
  r.battery = readBattery();
  return true;
}

bool publish(const Reading& r) {
  char payload[160];
  snprintf(payload, sizeof(payload),
           "{\"babyId\":\"%s\",\"tempC\":%.2f,\"ts\":\"%s\",\"contact\":%s,\"battery\":%d}",
           BABY_ID, r.tempC, r.ts, r.contact ? "true" : "false", r.battery);
  bool ok = mqtt.publish(topic, payload);
  Serial.printf("%s %s\n", ok ? "sent" : "send failed", payload);
  return ok;
}

void flushQueue() {
  while (qCount > 0 && mqtt.connected()) {
    if (!publish(queue[qHead])) return;
    qHead = (qHead + 1) % QUEUE_SIZE;
    qCount--;
    mqtt.loop();
  }
}

// ---------------------------------------------------------------- arduino
void setup() {
  Serial.begin(115200);
  delay(200);
  Serial.println("\nUshma sensor (prototype, not a medical device)");
  pinMode(LED_PIN, OUTPUT);

  probe.begin();
  probe.setResolution(12);  // 0.0625 C steps

  snprintf(topic, sizeof(topic), "ushma/readings/%s", BABY_ID);

  connectWiFi();
  syncClock();

  net.setCACert(AWS_CERT_CA);
  net.setCertificate(AWS_CERT_CRT);
  net.setPrivateKey(AWS_CERT_PRIVATE);
  mqtt.setServer(AWS_IOT_ENDPOINT, 8883);
  mqtt.setBufferSize(512);
  mqtt.setKeepAlive(60);
  connectMqtt();
}

void loop() {
  static unsigned long lastRetry = 0;
  if ((!mqtt.connected() || !clockValid()) && millis() - lastRetry > 5000) {
    lastRetry = millis();
    connectWiFi();
    if (!clockValid()) syncClock();
    connectMqtt();
  }
  mqtt.loop();

  if (millis() - lastPublish >= PUBLISH_INTERVAL_MS) {
    lastPublish = millis();
    Reading r;
    if (takeReading(r)) {
      enqueue(r);
      digitalWrite(LED_PIN, HIGH);
      flushQueue();
      digitalWrite(LED_PIN, LOW);
      if (qCount > 0) Serial.printf("offline: %d readings queued\n", qCount);
    }
  }
}
