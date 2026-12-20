// Copy to secrets.h (git-ignored) and fill in, or generate it with
//   python infra/make_firmware_secrets.py
#pragma once

#define WIFI_SSID "your-wifi-or-phone-hotspot"
#define WIFI_PASSWORD "your-wifi-password"

// From infra/setup_iot.py output / device/config.local.json
#define AWS_IOT_ENDPOINT "xxxxxxxxxxxxxx-ats.iot.ap-south-1.amazonaws.com"
#define THING_NAME "ushma-esp32"  // MQTT client id; the policy allows ushma-*
#define BABY_ID "B01"             // which seeded baby this probe plays

static const char AWS_CERT_CA[] = R"EOF(
-----BEGIN CERTIFICATE-----
paste device/certs/AmazonRootCA1.pem here
-----END CERTIFICATE-----
)EOF";

static const char AWS_CERT_CRT[] = R"EOF(
-----BEGIN CERTIFICATE-----
paste device/certs/ushma-esp32.cert.pem here
-----END CERTIFICATE-----
)EOF";

static const char AWS_CERT_PRIVATE[] = R"EOF(
-----BEGIN RSA PRIVATE KEY-----
paste device/certs/ushma-esp32.private.key here
-----END RSA PRIVATE KEY-----
)EOF";
