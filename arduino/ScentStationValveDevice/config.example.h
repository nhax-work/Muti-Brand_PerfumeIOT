#pragma once

// Copy to config.h. Keep credentials out of version control.
#define WIFI_SSID "YOUR_WIFI_NAME"
#define WIFI_PASSWORD "YOUR_WIFI_PASSWORD"
// Optional fallback Wi-Fi. Empty SSID disables failover; keep actual passwords in config.h only.
// Primary remains WIFI_SSID/WIFI_PASSWORD. Use a different SSID for the backup network.
#define WIFI_BACKUP_SSID ""
#define WIFI_BACKUP_PASSWORD ""
#define MACHINE_SERIAL "M001"
#define MQTT_HOST "192.168.1.10"
#define MQTT_PORT 1883
#define MQTT_USERNAME ""
#define MQTT_PASSWORD ""

// LAN development only. Production requires TLS and verified Ed25519 commands.
#define MQTT_USE_TLS false
#define MQTT_ROOT_CA ""
#define DEV_ALLOW_UNSIGNED_COMMANDS false
// Signed DIAGNOSTIC commands run once without a button, only on config-authorized slots.
// Development/unsigned signatures never authorize DIAGNOSTIC. Legacy ALLOW_DIAGNOSTIC_COMMANDS
// is no longer used; the signed command and diagnostic_enabled config control this feature.
// Raw 32-byte Ed25519 public key as 64 hexadecimal characters (not PEM).
#define COMMAND_PUBLIC_KEY_HEX ""

// Set true ONCE to initialize LittleFS on a fresh ESP32, then set false and upload again.
// Formatting removes existing files in the LittleFS partition.
#define INITIALIZE_DEVICE_STORAGE false

// Rev C AHCT541 drives the on-board MOSFET stages with active-HIGH signals.
#define PUMP_ON_LEVEL HIGH
#define LIGHT_ON_LEVEL HIGH

// Optional door switch: open = HIGH, closed = LOW. -1 means no physical door sensor.
#define DOOR_SENSOR_PIN -1
// P06: door 1 to GND; P10 (bit 8): door 2 to GND. LOW means closed, independently.
// P07: one shared active-LOW buffered buzzer control. Do not wire the contacts in series.
// Wire sensor and a 3.3V-compatible driver BEFORE uploading with this set to 1.
#define PCF_DOOR_ALARM_ENABLED 1
// Both contacts are installed: door 1 on P06, door 2 on P10; one shared buzzer on P07.
// Set an uninstalled door to 0 explicitly; disabled inputs must remain disconnected.
#define PCF_DOOR1_ENABLED 1
#define PCF_DOOR2_ENABLED 1

// Five bottle lever switches: P11..P15 (bits 9..13), COM -> GND, NO -> input.
// Each input needs a 10k pull-up to 3V3. LOW = bottle present; HIGH = absent.
// Enable only after wiring these existing expansion pins. Display only; no dispense interlock.
#define PCF_BOTTLE_PRESENCE_ENABLED 0

// Rev C (current), electrically compatible with Rev B / Rev B 1 oz: PCF8575 -> AHCT04 -> AHCT541 + RUN_REQUEST.
// I2C on 16/17 avoids the pump GPIO21/22. Pull-ups must be to 3V3.
#define VALVE_I2C_SDA 16
#define VALVE_I2C_SCL 17
#define VALVE_I2C_ADDRESS 0x20
#define LOAD_RUN_REQUEST_PIN 14
#define DRIVER_WATCHDOG_PIN 4
// No measured lead/tail time is available yet; 0 means no added delay.
// Set after bench measurement and recalibrate ml/spray. Full cycle < 3500 ms.
#define VALVE_LEAD_MS 0UL
#define VALVE_TAIL_MS 0UL
