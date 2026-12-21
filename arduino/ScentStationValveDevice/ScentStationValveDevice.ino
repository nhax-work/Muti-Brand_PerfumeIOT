// Rev C board firmware; control GPIO mapping remains compatible with Rev B.
// ESP32 Arduino core 3.x; ArduinoJson 7, ArduinoMqttClient 0.1.8, Crypto 0.4.0.
#include <Arduino.h>
#include <Wire.h>
#include "ValveDriver.h"
#include "WifiFailover.h"
#include "MqttLink.h"
#include "DevicePolicy.h"
#include "SlotCycle.h"
#include "DoorAlarm.h"
#include "BottlePresence.h"
#include "FlowPolicy.h"
#include "PumpTiming.h"
#include "RepeatCycle.h"
#include "ServiceTestPolicy.h"
#include "TokenHistory.h"
#include <ArduinoJson.h>
#include <ArduinoMqttClient.h>
#include <Ed25519.h>
#include <LittleFS.h>
#include <Preferences.h>
#include <WiFi.h>
#include <WiFiClientSecure.h>
#include <esp_wifi.h>
#include <mbedtls/base64.h>
#include <hal/gpio_ll.h>
#include <soc/gpio_struct.h>
#include <algorithm>
#include <vector>
#include <time.h>
#if __has_include("config.h")
#include "config.h"
#else
#error "Copy config.example.h to config.h and configure this device before compiling."
#endif

// Existing private configurations remain compatible until a backup is explicitly configured.
#ifndef WIFI_BACKUP_SSID
#define WIFI_BACKUP_SSID ""
#endif
#ifndef WIFI_BACKUP_PASSWORD
#define WIFI_BACKUP_PASSWORD ""
#endif

#ifndef PCF_DOOR_ALARM_ENABLED
#define PCF_DOOR_ALARM_ENABLED 1
#endif
#ifndef PCF_BOTTLE_PRESENCE_ENABLED
#define PCF_BOTTLE_PRESENCE_ENABLED 0
#endif
static_assert(PCF_BOTTLE_PRESENCE_ENABLED == 0 || PCF_BOTTLE_PRESENCE_ENABLED == 1,
              "Bottle presence flag must be 0 or 1");
BottlePresenceMonitor bottlePresence(PCF_BOTTLE_PRESENCE_ENABLED != 0);
#ifndef PCF_DOOR1_ENABLED
#define PCF_DOOR1_ENABLED 1
#endif
#ifndef PCF_DOOR2_ENABLED
#define PCF_DOOR2_ENABLED 1
#endif
static_assert((PCF_DOOR1_ENABLED == 0 || PCF_DOOR1_ENABLED == 1) &&
              (PCF_DOOR2_ENABLED == 0 || PCF_DOOR2_ENABLED == 1), "Door enable flags must be 0 or 1");
static_assert(!PCF_DOOR_ALARM_ENABLED || PCF_DOOR1_ENABLED || PCF_DOOR2_ENABLED,
              "Enable at least one installed PCF door sensor, or disable PCF door alarms explicitly");
constexpr uint8_t DOOR_ENABLED_MASK = PCF_DOOR_ALARM_ENABLED ?
    ((PCF_DOOR1_ENABLED ? 1U : 0U) | (PCF_DOOR2_ENABLED ? 2U : 0U)) : 0;
constexpr uint16_t DOOR1_INPUT_MASK = PCF_DOOR_ALARM_ENABLED && PCF_DOOR1_ENABLED ? (1U << 6) : 0;
constexpr uint16_t DOOR2_INPUT_MASK = PCF_DOOR_ALARM_ENABLED && PCF_DOOR2_ENABLED ? (1U << 8) : 0;
constexpr uint16_t DOOR_INPUT_MASK = DOOR1_INPUT_MASK | DOOR2_INPUT_MASK;
constexpr uint16_t PCF_INPUT_MASK = DOOR_INPUT_MASK |
    (PCF_BOTTLE_PRESENCE_ENABLED ? BottlePresenceMonitor::INPUT_MASK : 0);
constexpr uint16_t BUZZER_OUTPUT_MASK = PCF_DOOR_ALARM_ENABLED ? (1U << 7) : 0;
static_assert((DOOR_INPUT_MASK & (0x003f | BUZZER_OUTPUT_MASK)) == 0, "Door inputs must not overlap valve, READY or buzzer outputs");
DoorAlarm doorAlarm(2, DOOR_ENABLED_MASK);
bool buzzerOn = false;
bool doorInputsValid = false;
bool doorChanged = false;
uint8_t lastDoorMask = DOOR_ENABLED_MASK;
uint8_t pendingDoorEvents = 0;
unsigned long lastDoorSampleMs = 0;

#ifndef VALVE_LEAD_MS
#define VALVE_LEAD_MS 0UL
#endif
#ifndef VALVE_TAIL_MS
#define VALVE_TAIL_MS 0UL
#endif
#ifndef VALVE_I2C_SDA
#define VALVE_I2C_SDA 16
#define VALVE_I2C_SCL 17
#define VALVE_I2C_ADDRESS 0x20
#define LOAD_RUN_REQUEST_PIN 14
#define DRIVER_WATCHDOG_PIN 4
#endif

constexpr uint8_t SLOT_COUNT = 5;
constexpr uint8_t BUTTON_PINS[SLOT_COUNT] = {27, 34, 35, 36, 39};
constexpr uint8_t PUMP_PINS[SLOT_COUNT] = {25, 18, 19, 21, 22};
constexpr uint8_t LIGHT_PINS[SLOT_COUNT] = {26, 23, 32, 33, 13};
constexpr uint8_t PUMP_OFF_LEVEL = PUMP_ON_LEVEL == HIGH ? LOW : HIGH;
constexpr uint8_t LIGHT_OFF_LEVEL = LIGHT_ON_LEVEL == HIGH ? LOW : HIGH;
constexpr unsigned long DEBOUNCE_MS = 30;
// Mặc định 100 ms; config mới từ web điều khiển thời gian riêng từng slot.
constexpr unsigned long PUMP_RUN_MS = PumpTiming::DEFAULT_RUN_MS;
constexpr unsigned long ACTUATOR_MAX_MS = PumpTiming::MAX_CYCLE_MS;
static_assert(PUMP_RUN_MS > 0 && PUMP_RUN_MS < ACTUATOR_MAX_MS,
              "Pump duration must be below the hardware cutoff");
static_assert(VALVE_LEAD_MS <= 1000 && VALVE_TAIL_MS <= 1000 &&
              PUMP_RUN_MS + VALVE_LEAD_MS + VALVE_TAIL_MS < ACTUATOR_MAX_MS,
              "Valve and pump cycle must fit below the hardware cutoff");
static_assert(PUMP_ON_LEVEL == HIGH && LIGHT_ON_LEVEL == HIGH,
              "Rev C / Rev B AHCT541 uses active-HIGH pump/light signals");
constexpr unsigned long RESTART_GAP_MS = RepeatCycle::REST_MS;
constexpr uint16_t HISTORY_SIZE = 500;
constexpr uint16_t OUTBOX_SIZE = 500;

enum class DeviceState { IDLE, WAITING, DISPENSING };
struct ButtonState { uint8_t raw; uint8_t stable; unsigned long changedAt; bool released; };
struct SlotConfig { bool enabled; unsigned long runMs; bool diagnosticEnabled; };
ButtonState buttons[SLOT_COUNT];
SlotConfig slots[SLOT_COUNT];
DeviceState state = DeviceState::IDLE;
Preferences preferences;
#if MQTT_USE_TLS
WiFiClientSecure transport;
#else
WiFiClient transport;
#endif
MqttClient mqtt(transport);
// Random per MQTT connection; client id and broker will carry it so a late will of an old link
// cannot mark a reconnected machine OFFLINE (spec/contracts/mqtt.md §2.1, ADR-0062 item 8).
String connectionId;
hw_timer_t* cutoffTimer = nullptr;
volatile bool hardTimeout = false;
volatile bool serviceContinuousRunning = false;
volatile bool serviceLeaseTimeout = false;
bool valveTransition = false;
uint32_t stopGeneration = 0;
unsigned long lastWatchdogPulseMs = 0;
unsigned long lastValveCheckMs = 0;

struct ValveBus {
  uint16_t lastWritten = 0xffff;
  uint16_t lastRead = 0;
  const char* firstFault = nullptr;
  uint16_t faultWritten = 0;
  uint16_t faultRead = 0;
  uint8_t faultDetail = 0;
  void rememberFault(const char* reason, uint8_t detail) {
    if (firstFault) return;
    firstFault = reason;
    faultWritten = lastWritten;
    faultRead = lastRead;
    faultDetail = detail;
  }
  bool write(uint16_t word) {
    lastWritten = word;
    Wire.beginTransmission(VALVE_I2C_ADDRESS);
    Wire.write(static_cast<uint8_t>(word));
    Wire.write(static_cast<uint8_t>(word >> 8));
    const uint8_t status = Wire.endTransmission();
    if (status != 0) rememberFault("WRITE_ERROR", status);
    return status == 0;
  }
  bool read(uint16_t& word) {
    const size_t received = Wire.requestFrom(static_cast<uint8_t>(VALVE_I2C_ADDRESS), size_t(2));
    if (received != 2) {
      rememberFault("READ_SHORT", static_cast<uint8_t>(received));
      return false;
    }
    const uint8_t low = Wire.read();
    const uint8_t high = Wire.read();
    word = uint16_t(low) | (uint16_t(high) << 8);
    lastRead = word;
    if (((word ^ lastWritten) & ~PCF_INPUT_MASK) != 0) rememberFault("READ_MISMATCH", 0);
    return true;
  }
};
struct LoadGate {
  void disable() { digitalWrite(LOAD_RUN_REQUEST_PIN, LOW); }
  bool enable() {
    // The cutoff ISR can run during I2C. Never re-enable OE after it trips.
    noInterrupts();
    const bool permitted = !hardTimeout && !serviceLeaseTimeout;
    if (permitted) digitalWrite(LOAD_RUN_REQUEST_PIN, HIGH);
    interrupts();
    return permitted;
  }
};
ValveBus valveBus;
LoadGate loadGate;
ValveDriver<ValveBus, LoadGate> valves(valveBus, loadGate, PCF_INPUT_MASK, BUZZER_OUTPUT_MASK);
bool hardwareTelemetryPending = true;
uint16_t lastBottleStates = 0xffff;
TokenHistory<HISTORY_SIZE> tokenHistory;
bool storageReady = false;
bool configReady = false;
bool customerArmed = false;
bool firstConnection = true;
bool publishing = false;
bool clockReady = false;
uint32_t configurationVersion = 0;
String operatingMode = "DISABLED";
String commandToken;
String executedAt;
String pressedAt;
String incomingCommand;
String incomingConfig;
String incomingTest;
String incomingTestResponse;
unsigned long testActivityMs = 0;
bool wifiTestSession = false;
bool testControlPaused = false;
int activeSlot = -1;
unsigned long armedAtMs = 0;
bool commandConnectionInterrupted = false;
unsigned long pumpStartedAtMs = 0;
unsigned long lastStoppedAtMs = 0;
bool resting = false;
bool testMode = false;
SlotCycle slotCycle;
RepeatCycle repeatCycle;
ServiceTestLease serviceTestLease;
String managedTestSession;
bool configuredTestPulse = false;
unsigned long repeatServiceLimitMs = 0;
unsigned long repeatServiceStartedAtMs = 0;
bool testPumpRunning = false;
int testSlot = -1;
bool primeActive = false;
bool flowForever = false;
uint8_t primeSlot = 0;
unsigned long primeRemainingMs = 0;
unsigned long testTargetMs = 0;
unsigned long testStartedAtMs = 0;
unsigned long testRunMs[SLOT_COUNT];
String serialLine;
bool serialOverflow = false;
unsigned long heartbeatMs = 30000;
unsigned long telemetryMs = 60000;
unsigned long pressWindowMs = 60000;
unsigned long lastHeartbeat = 0;
unsigned long lastTelemetry = 0;
WifiFailover wifiFailover(WIFI_BACKUP_SSID[0] != '\0' && strcmp(WIFI_SSID, WIFI_BACKUP_SSID) != 0);
bool wifiAutoScanActive = false;
unsigned long wifiAutoScanAt = 0;
bool wifiBeginPending = false;
bool wifiAttempted = false;
unsigned long wifiDisconnectAt = 0;
bool wifiScanActive = false;
bool wifiScanStarted = false;
unsigned long wifiScanRequestedAt = 0;
bool driverFaultEventQueued = false;
bool driverFaultObserved = false;
MqttLink mqttLink;
unsigned long lastOutboxAttempt = 0;
uint32_t queueHead = 0;
uint32_t queueTail = 0;
uint32_t eventSequence = 0;
uint16_t historyNext = 0;

bool doorOpen() {
  return PCF_DOOR_ALARM_ENABLED ? doorAlarm.open() :
    (DOOR_SENSOR_PIN >= 0 && digitalRead(DOOR_SENSOR_PIN) == HIGH);
}

bool doorBlocksActuation() {
  return DevicePolicy::doorBlocksActuation(testMode, doorOpen());
}

void serviceDoorAlarm() {
  if ((!PCF_DOOR_ALARM_ENABLED && !bottlePresence.enabled()) || millis() - lastDoorSampleMs < 25) return;
  lastDoorSampleMs = millis();
  const bool valid = valves.sample();
  bottlePresence.sample(valves.inputs(),valid && valves.healthy(),millis());
  uint16_t states = 0;
  for (uint8_t i = 0; i < SLOT_COUNT; ++i)
    states |= uint16_t(bottlePresence.state(i,millis())) << (2 * i);
  if (states != lastBottleStates) {
    lastBottleStates = states;
    hardwareTelemetryPending = true;
  }
  if (!PCF_DOOR_ALARM_ENABLED) return;
  if (doorInputsValid != valid) doorChanged = true;
  doorInputsValid = valid;
  doorAlarm.sampleDoor(0, (valves.inputs() & DOOR1_INPUT_MASK) != 0, valid, millis());
  doorAlarm.sampleDoor(1, (valves.inputs() & DOOR2_INPUT_MASK) != 0, valid, millis());
  if (lastDoorMask != doorAlarm.openMask()) {
    pendingDoorEvents |= lastDoorMask ^ doorAlarm.openMask();
    lastDoorMask = doorAlarm.openMask(); doorChanged = true;
    Serial.printf("DOOR1=%s DOOR2=%s; authorized=%u\n", doorAlarm.isOpen(0) ? "OPEN" : "CLOSED",
                  doorAlarm.isOpen(1) ? "OPEN" : "CLOSED", unsigned(doorAlarm.authorized(millis())));
  }
  const bool alarm = doorAlarm.alarm(millis(), testMode);
  if (alarm != buzzerOn) {
    doorChanged = true;
    if (valves.setAuxiliary(alarm ? 0 : BUZZER_OUTPUT_MASK)) buzzerOn = alarm;
  }
}

String topic(const char* suffix) { return String("scentstation/") + MACHINE_SERIAL + "/" + suffix; }

// Hardware timer cuts all pumps independently of Wi-Fi, MQTT, flash writes and loop().
void ARDUINO_ISR_ATTR cutOffPumps() {
  // Direct GPIO only: disables BOTH pump and expander-held valve via OE.
  gpio_ll_set_level(&GPIO, LOAD_RUN_REQUEST_PIN, LOW);
  for (uint8_t i = 0; i < SLOT_COUNT; ++i) gpio_ll_set_level(&GPIO, PUMP_PINS[i], PUMP_OFF_LEVEL);
  if (serviceContinuousRunning) serviceLeaseTimeout = true;
  else hardTimeout = true;
}

void stopOutputs() {
  loadGate.disable();
  for (uint8_t i = 0; i < SLOT_COUNT; ++i) {
    digitalWrite(PUMP_PINS[i], PUMP_OFF_LEVEL);
    digitalWrite(LIGHT_PINS[i], LIGHT_OFF_LEVEL);
  }
  valves.close();
}

// Progress pulse for the Rev B CD74HC123; not generated by a background timer.
void serviceDriver() {
  serviceDoorAlarm();
  if (hardTimeout) valves.trip();
  if (!valves.healthy()) { loadGate.disable(); return; }
  const unsigned long now = millis();
  if (now - lastValveCheckMs >= 25) {
    lastValveCheckMs = now;
    if (!valves.check()) return;
  }
  if (now - lastWatchdogPulseMs >= 10) {
    lastWatchdogPulseMs = now;
    digitalWrite(DRIVER_WATCHDOG_PIN, HIGH);
    delayMicroseconds(5);
    digitalWrite(DRIVER_WATCHDOG_PIN, LOW);
  }
}

void handleTestSerial();

bool waitValveDelay(unsigned long duration) {
  const unsigned long started = millis();
  const uint32_t generation = stopGeneration;
  while (millis() - started < duration) {
    serviceDriver();
    if (testMode) handleTestSerial();
    if (generation != stopGeneration) return false;
    if (hardTimeout || serviceLeaseTimeout || !valves.healthy() ||
        doorBlocksActuation()) {
      valves.trip(); return false;
    }
    delay(1);
  }
  return valves.healthy() && !hardTimeout;
}

bool prepareValve(uint8_t slot, unsigned long runMs) {
  stopOutputs();
  if (!valves.healthy() || hardTimeout || !cutoffTimer || runMs == 0 ||
      runMs >= ACTUATOR_MAX_MS - VALVE_LEAD_MS - VALVE_TAIL_MS) return false;
  if (!valves.select(slot)) return false;
  timerAlarm(cutoffTimer, ACTUATOR_MAX_MS * 1000, false, 0);
  timerWrite(cutoffTimer, 0);
  timerStart(cutoffTimer); // Bounds the whole energized valve + pump cycle.
  serviceDriver();
  if (!valves.enable() || !waitValveDelay(VALVE_LEAD_MS)) {
    stopOutputs(); timerStop(cutoffTimer); return false;
  }
  return true;
}

String timestampNow() {
  time_t epoch = time(nullptr);
  struct tm utc;
  gmtime_r(&epoch, &utc);
  char output[25];
  strftime(output, sizeof(output), "%Y-%m-%dT%H:%M:%SZ", &utc);
  return String(output);
}

void commonFields(JsonDocument& doc) {
  doc["schema_version"] = 1;
  doc["machine_serial"] = MACHINE_SERIAL;
  doc["ts"] = timestampNow();
}

String nextEventId() {
  ++eventSequence;
  if (preferences.putUInt("eventSeq", eventSequence) != sizeof(uint32_t)) storageReady = false;
  return String(MACHINE_SERIAL) + "-" + String(static_cast<unsigned long>(time(nullptr))) + "-" + String(eventSequence);
}

bool publishPayload(const char* suffix, const String& payload, uint8_t qos) {
  if (!mqtt.connected() || publishing) return false;
  publishing = true;
  const bool started = mqtt.beginMessage(topic(suffix), static_cast<unsigned long>(payload.length()), false, qos) == 1;
  const bool written = started && mqtt.print(payload) == payload.length();
  const bool sent = written && mqtt.endMessage() == 1;
  publishing = false;
  return sent;
}

String queuePath(uint32_t sequence) { return "/outbox/" + String(sequence) + ".json"; }

bool queueMessage(const char* suffix, JsonDocument& doc) {
  if (!storageReady || queueTail - queueHead >= OUTBOX_SIZE) return false;
  JsonDocument envelope;
  envelope["suffix"] = suffix;
  envelope["message"].set(doc.as<JsonVariantConst>());
  File file = LittleFS.open(queuePath(queueTail), "w");
  if (!file) { storageReady = false; return false; }
  const size_t expected = measureJson(envelope);
  const size_t written = serializeJson(envelope, file);
  file.close();
  if (written != expected) { storageReady = false; return false; }
  ++queueTail;
  if (preferences.putUInt("qTail", queueTail) != sizeof(uint32_t)) { storageReady = false; return false; }
  return true;
}

void flushOutbox() {
  // A lost PUBACK blocks for seconds; stored events can wait until the customer has pressed.
  if (!MqttLink::mayBlock(state == DeviceState::WAITING)) return;
  if (!storageReady || queueHead == queueTail || !mqtt.connected()) return;
  if (millis() - lastOutboxAttempt < 1000) return;
  lastOutboxAttempt = millis();
  const String path = queuePath(queueHead);
  File file = LittleFS.open(path, "r");
  JsonDocument envelope;
  if (!file || deserializeJson(envelope, file)) { storageReady = false; return; }
  file.close();
  String payload;
  serializeJson(envelope["message"], payload);
  if (!publishPayload(envelope["suffix"].as<const char*>(), payload, 1)) return;
  // Advance persisted head before deleting; a power loss can replay the same event safely.
  if (preferences.putUInt("qHead", queueHead + 1) != sizeof(uint32_t)) { storageReady = false; return; }
  ++queueHead;
  LittleFS.remove(path);
}

bool rememberToken(const String& token) {
  File file = LittleFS.open("/history/" + String(historyNext) + ".txt", "w");
  if (!file) return false;
  const size_t written = file.print(token);
  file.close();
  if (written != token.length()) return false;
  tokenHistory.set(historyNext, token.c_str());
  historyNext = (historyNext + 1) % HISTORY_SIZE;
  return preferences.putUShort("histNext", historyNext) == sizeof(uint16_t);
}

// Runs while the backend waits for a reply: RAM only, never scan flash here.
bool tokenSeen(const String& token) { return tokenHistory.contains(token.c_str()); }

// Boot only, before the network starts and with all loads OFF.
bool loadTokenHistory() {
  const unsigned long started = millis();
  File directory = LittleFS.open("/history", "r");
  if (!directory || !directory.isDirectory()) return false;
  uint16_t loaded = 0;
  // List names instead of openNextFile(): that cannot tell a read failure from the end.
  for (String path = directory.getNextFileName(); !path.isEmpty(); path = directory.getNextFileName()) {
    const int index = TokenHistory<HISTORY_SIZE>::indexFromName(path.c_str() + path.lastIndexOf('/') + 1);
    if (index < 0) continue;
    File file = LittleFS.open(path, "r");
    if (!file) return false; // A partial history must not authorize pumps.
    // An empty file is a write cut by power loss; that token was never accepted.
    if (tokenHistory.set(static_cast<uint16_t>(index), file.readString().c_str())) ++loaded;
    file.close();
  }
  directory.close();
  Serial.printf("Replay history: %u tokens loaded in %lu ms\n", unsigned(loaded), millis() - started);
  return true;
}

// Sort every object recursively to match backend canonicalJson().
String canonicalJson(JsonVariantConst value) {
  if (value.is<JsonObjectConst>()) {
    std::vector<String> keys;
    for (JsonPairConst pair : value.as<JsonObjectConst>()) keys.emplace_back(pair.key().c_str());
    std::sort(keys.begin(), keys.end(), [](const String& a, const String& b) { return a.compareTo(b) < 0; });
    String result = "{";
    for (size_t i = 0; i < keys.size(); ++i) {
      if (i) result += ",";
      String encodedKey;
      JsonDocument keyDoc;
      keyDoc.set(keys[i]);
      serializeJson(keyDoc, encodedKey);
      result += encodedKey + ":" + canonicalJson(value[keys[i]]);
    }
    return result + "}";
  }
  if (value.is<JsonArrayConst>()) {
    String result = "[";
    for (JsonVariantConst child : value.as<JsonArrayConst>()) {
      if (result.length() > 1) result += ",";
      result += canonicalJson(child);
    }
    return result + "]";
  }
  String result;
  serializeJson(value, result);
  return result;
}

bool verifyCommand(JsonDocument& doc, bool allowDevelopment = true) {
  const String encodedSignature = doc["signature"] | "";
  if (encodedSignature.isEmpty()) return false;
#if DEV_ALLOW_UNSIGNED_COMMANDS
  if (allowDevelopment && (encodedSignature == "dev-unsigned" || encodedSignature == "DEV_ONLY")) return true;
#endif
  String keyHex = COMMAND_PUBLIC_KEY_HEX;
  if (keyHex.length() != 64 || encodedSignature.length() != 86) return false;
  uint8_t key[32];
  for (uint8_t i = 0; i < 32; ++i) {
    const String byte = keyHex.substring(i * 2, i * 2 + 2);
    if (!isxdigit(byte[0]) || !isxdigit(byte[1])) return false;
    key[i] = strtoul(byte.c_str(), nullptr, 16);
  }
  String base64 = encodedSignature;
  base64.replace('-', '+'); base64.replace('_', '/'); base64 += "==";
  uint8_t signature[64];
  size_t length = 0;
  if (mbedtls_base64_decode(signature, sizeof(signature), &length,
      reinterpret_cast<const unsigned char*>(base64.c_str()), base64.length()) != 0 || length != 64) return false;
  doc.remove("signature");
  const String canonical = canonicalJson(doc.as<JsonVariantConst>());
  doc["signature"] = encodedSignature;
  return Ed25519::verify(signature, key, canonical.c_str(), canonical.length());
}

// Backend emits UTC ISO-8601 timestamps, optionally including milliseconds.
bool commandExpiry(const String& value, time_t& expiry) {
  struct tm utc = {};
  char* end = strptime(value.c_str(), "%Y-%m-%dT%H:%M:%S", &utc);
  if (!end) return false;
  if (*end == '.') { ++end; if (!isdigit(*end)) return false; while (isdigit(*end)) ++end; }
  if (strcmp(end, "Z") != 0) return false;
  expiry = mktime(&utc); // setup() sets UTC; no local time zone is used.
  return expiry > 0;
}

const char* safetyCheck(int slot, bool diagnostic = false) {
  const bool valid = slot >= 0 && slot < SLOT_COUNT;
  const DevicePolicy::Eligibility eligibility{
    valves.healthy(), hardTimeout,
    doorOpen(), configReady,
    operatingMode == "NORMAL" ? DevicePolicy::Mode::Normal :
      (operatingMode == "MAINTENANCE" ? DevicePolicy::Mode::Maintenance : DevicePolicy::Mode::Disabled),
    valid, valid && slots[slot].enabled, valid && slots[slot].diagnosticEnabled
  };
  switch (eligibility.check(diagnostic)) {
    case DevicePolicy::Refusal::ActuatorFault: return "ACTUATOR_FAULT";
    case DevicePolicy::Refusal::DoorOpen: return "DOOR_OPEN";
    case DevicePolicy::Refusal::MachineUnavailable: return "MACHINE_IN_MAINTENANCE";
    case DevicePolicy::Refusal::SlotUnavailable: return "SLOT_EMPTY";
    default: return nullptr;
  }
}

void rejectCommand(const String& token, const char* reason) {
  JsonDocument doc;
  commonFields(doc);
  doc["command_token"] = token; doc["stage"] = "REJECT"; doc["failure_code"] = reason;
  if (String(reason) == "PRESS_TIMEOUT" && token == commandToken)
    doc["connection_interrupted"] = commandConnectionInterrupted;
  if (!queueMessage("command/result", doc)) Serial.println("ERROR: could not persist rejection");
  Serial.printf("Command rejected: %s\n", reason);
}

void clearCommand() {
  customerArmed = false;
  stopOutputs();
  state = DeviceState::IDLE;
  activeSlot = -1;
  commandToken = "";
  pressedAt = "";
  executedAt = "";
}

void startPump(bool customer) {
  if (customer && (!customerArmed || state != DeviceState::WAITING || activeSlot < 0)) return;
  if (customer && digitalRead(LIGHT_PINS[activeSlot]) != LIGHT_ON_LEVEL) {
    rejectCommand(commandToken, "ACTUATOR_FAULT"); clearCommand(); return;
  }
  if (const char* reason = safetyCheck(activeSlot, !customer)) {
    rejectCommand(commandToken, reason); clearCommand(); return;
  }
  if (!prepareValve(activeSlot, slots[activeSlot].runMs)) {
    rejectCommand(commandToken, "ACTUATOR_FAULT"); clearCommand(); return;
  }
  pressedAt = customer ? timestampNow() : "";
  executedAt = timestampNow();
  pumpStartedAtMs = millis();
  state = DeviceState::DISPENSING;
  customerArmed = false;
  digitalWrite(LIGHT_PINS[activeSlot], LIGHT_ON_LEVEL);
  digitalWrite(PUMP_PINS[activeSlot], PUMP_ON_LEVEL);
  Serial.printf("Slot %d: pump ON; target=%lu ms; cutoff=%lu ms; config=%lu\n",
                activeSlot + 1, slots[activeSlot].runMs, ACTUATOR_MAX_MS,
                static_cast<unsigned long>(configurationVersion));
}

void finishPump() {
  digitalWrite(PUMP_PINS[activeSlot], PUMP_OFF_LEVEL);
  const unsigned long pumpDuration = millis() - pumpStartedAtMs;
  if (!hardTimeout && valves.healthy()) waitValveDelay(VALVE_TAIL_MS);
  stopOutputs();
  timerStop(cutoffTimer);
  Serial.printf("Slot %d: pump stopped after %lu ms; hardTimeout=%s\n",
                activeSlot + 1, millis() - pumpStartedAtMs, hardTimeout ? "true" : "false");
  JsonDocument doc;
  commonFields(doc);
  doc["command_token"] = commandToken;
  doc["stage"] = "RESULT";
  doc["device_event_id"] = nextEventId();
  const bool success = !hardTimeout && valves.healthy();
  doc["success"] = success;
  doc["executed_at"] = executedAt;
  if (!pressedAt.isEmpty()) doc["pressed_at"] = pressedAt;
  doc["result_code"] = success ? "OK" : nullptr;
  doc["failure_code"] = hardTimeout ? "HARD_TIMEOUT" : (success ? nullptr : "ACTUATOR_FAULT");
  // This is commanded actuator status, not proof of delivered liquid.
  doc["sensor_snapshot"]["slot_number"] = activeSlot + 1;
  doc["sensor_snapshot"]["actuator_run_ms"] = pumpDuration;
  doc["sensor_snapshot"]["valve_driver"] = "PCF8575_REV_B";
  doc["sensor_snapshot"]["delivery_sensor_present"] = false;
  if (!queueMessage("command/result", doc)) Serial.println("ERROR: result persistence failed; device disabled");
  Serial.printf("Slot %d: pump OFF; result queued\n", activeSlot + 1);
  clearCommand();
  resting = true;
  lastStoppedAtMs = millis();
}

void acceptCommand(JsonDocument& doc) {
  if (testMode) return;
  const String token = doc["command_token"] | "";
  if (token.isEmpty() || token.length() > 255) return;
  const bool diagnostic = String(doc["dispense_type"] | "") == "DIAGNOSTIC";
  // A diagnostic starts without a physical press, so development signatures never authorize it.
  if (!verifyCommand(doc, DevicePolicy::allowDevelopmentSignature(diagnostic, DEV_ALLOW_UNSIGNED_COMMANDS))) {
    rejectCommand(token, "CMD_INVALID_SIGNATURE"); return;
  }
  if (String(doc["machine_serial"] | "") != MACHINE_SERIAL) { rejectCommand(token, "CMD_WRONG_MACHINE"); return; }
  time_t expiry = 0;
  if (!clockReady || !commandExpiry(doc["expires_at"] | "", expiry) || expiry <= time(nullptr)) {
    rejectCommand(token, "CMD_EXPIRED"); return;
  }
  if (token == commandToken || tokenSeen(token)) { rejectCommand(token, "CMD_DUPLICATE"); return; }
  // Ignore other commands while busy. No command is allowed to replace the armed slot.
  if (state != DeviceState::IDLE || resting) return;
  if (doc["schema_version"] != 1 || String(doc["command_type"] | "") != "DISPENSE") return;
  const String type = doc["dispense_type"] | "";
  if (type != "CUSTOMER" && type != "DIAGNOSTIC") return;
  const int slot = (doc["slot_number"] | 0) - 1;
  if (const char* reason = safetyCheck(slot, diagnostic)) { rejectCommand(token, reason); return; }
  // Reserve a result slot and refuse to arm if durable replay protection cannot be written.
  if (!storageReady || queueTail - queueHead >= OUTBOX_SIZE - 1 || !cutoffTimer || !rememberToken(token)) {
    storageReady = false; rejectCommand(token, "ACTUATOR_FAULT"); return;
  }
  commandToken = token;
  commandConnectionInterrupted = false;
  activeSlot = slot;
  state = DeviceState::WAITING;
  armedAtMs = millis();
  if (type == "CUSTOMER") {
    stopOutputs();
    if (!valves.enable()) { clearCommand(); return; }
    digitalWrite(LIGHT_PINS[slot], LIGHT_ON_LEVEL);
    customerArmed = true;
    // A button already held when authorization arrives must be released again.
    for (uint8_t i = 0; i < SLOT_COUNT; ++i) {
      const uint8_t level = digitalRead(BUTTON_PINS[i]);
      buttons[i] = {level, LOW, millis(), false};
    }
  }
  JsonDocument ack;
  commonFields(ack); ack["command_token"] = token; ack["stage"] = "ACK";
  String payload; serializeJson(ack, payload);
  // ACK is not persisted/replayed: after reset the waiting command exists only on the server.
  if (!publishPayload("command/result", payload, 1)) { clearCommand(); return; }
  if (type == "DIAGNOSTIC") startPump(false);
  Serial.printf("Command armed: slot %d\n", slot + 1);
}

void applyConfiguration(JsonDocument& doc) {
  if (doc["schema_version"] != 1 || String(doc["machine_serial"] | "") != MACHINE_SERIAL) return;
  const uint32_t version = doc["configuration_version"] | 0U;
  if (version < configurationVersion || (configReady && version == configurationVersion)) return;
  const String mode = doc["operating_mode"] | "";
  if (mode != "NORMAL" && mode != "MAINTENANCE" && mode != "DISABLED" && mode != "TEST") return;
  const unsigned long heartbeat = doc["heartbeat_interval_sec"] | 0UL;
  const unsigned long telemetry = doc["telemetry_interval_sec"] | 0UL;
  const unsigned long window = doc["press_window_sec"] | 0UL;
  if (!heartbeat || heartbeat > 3600 || !telemetry || telemetry > 3600 || !window || window > 3600) return;
  SlotConfig next[SLOT_COUNT] = {};
  bool seen[SLOT_COUNT] = {};
  if (!doc["slot_timing_version"].isNull() && doc["slot_timing_version"] != 1) return;
  const bool perSlotTiming = doc["slot_timing_version"] == 1;
  for (JsonObject slot : doc["slots"].as<JsonArray>()) {
    const int index = (slot["slot_number"] | 0) - 1;
    const bool useBoardDefault = slot["actuator_run_ms"].isNull();
    if (!useBoardDefault && !slot["actuator_run_ms"].is<unsigned long>()) return;
    const unsigned long duration = PumpTiming::resolve(slot["actuator_run_ms"] | 0UL,
        perSlotTiming, VALVE_LEAD_MS, VALVE_TAIL_MS, useBoardDefault);
    if (index < 0 || index >= SLOT_COUNT || seen[index] || !duration) return;
    seen[index] = true;
    const bool enabled = slot["enabled"] | false;
    if (!slot["diagnostic_enabled"].isNull() && !slot["diagnostic_enabled"].is<bool>()) return;
    // Older configs may diagnose only slots already enabled for sales.
    next[index] = {enabled, duration, slot["diagnostic_enabled"] | enabled};
  }
  for (uint8_t i = 0; i < SLOT_COUNT; ++i) if (!seen[i]) return;
  if (preferences.putUInt("cfgVersion", version) != sizeof(uint32_t)) { storageReady = false; return; }
  configurationVersion = version;
  operatingMode = mode;
  heartbeatMs = heartbeat * 1000; telemetryMs = telemetry * 1000; pressWindowMs = window * 1000;
  for (uint8_t i = 0; i < SLOT_COUNT; ++i) slots[i] = next[i];
  configReady = true;
  doorAlarm.revoke();
  if (doc["door_access"].is<JsonObject>()) {
    JsonDocument grant;
    grant.set(doc["door_access"]);
    time_t expiry = 0;
    if (clockReady && verifyCommand(grant, false) && grant["schema_version"] == 1 &&
        String(grant["command_type"] | "") == "DOOR_ACCESS" &&
        String(grant["machine_serial"] | "") == MACHINE_SERIAL &&
        (grant["configuration_version"] | 0U) == version && grant["allowed"] == true &&
        commandExpiry(grant["expires_at"] | "", expiry) && expiry > time(nullptr) && expiry - time(nullptr) <= 120) {
      doorAlarm.allow(millis(), static_cast<uint32_t>(expiry - time(nullptr)) * 1000);
    }
  }
  if (state == DeviceState::WAITING) {
    if (const char* reason = safetyCheck(activeSlot)) { rejectCommand(commandToken, reason); clearCommand(); }
  }
  Serial.printf("Configuration applied: version %lu; per-slot timing=%u\n",
                static_cast<unsigned long>(version), unsigned(perSlotTiming));
  for (uint8_t i = 0; i < SLOT_COUNT; ++i)
    Serial.printf("Slot %u configured pump duration=%lu ms\n", i + 1, slots[i].runMs);
}

void readIncoming(int messageSize) {
  const String destination = mqtt.messageTopic();
  const bool retained = mqtt.messageRetain() == 1;
  String payload;
  const bool acceptable = messageSize > 0 && messageSize <= 4096;
  if (acceptable) payload.reserve(messageSize);
  while (mqtt.available()) { const char ch = mqtt.read(); if (acceptable) payload += ch; }
  if (!acceptable) return;
  // Callbacks can run inside QoS 1 publish waits: defer all business logic to loop().
  if (destination == topic("test/command") && !retained && incomingTest.isEmpty()) incomingTest = payload;
  if (destination == topic("config")) incomingConfig = payload;
  if (destination == topic("command") && !testMode && !retained && incomingCommand.isEmpty()) incomingCommand = payload;
}

// Maintenance commands via USB or signed MQTT: never create customer dispense results.
void cancelPrime() {
  primeActive = false;
  flowForever = false;
  primeRemainingMs = 0;
}

void stopTestPump(bool completedRepeat = false) {
  ++stopGeneration;
  stopOutputs();
  if (cutoffTimer) timerStop(cutoffTimer);
  serviceContinuousRunning = false;
  if (repeatCycle.active()) {
    if (completedRepeat && !hardTimeout && valves.healthy() && repeatCycle.completePulse(millis())) {
      Serial.printf("REPEAT slot %u COMPLETE: completed=%llu; pump/valve/light OFF\n",
                    repeatCycle.slot() + 1, static_cast<unsigned long long>(repeatCycle.completed()));
    } else {
      repeatCycle.stop();
      // A button held during REPEAT must not trigger a free test after STOP.
      for (uint8_t i = 0; i < SLOT_COUNT; ++i)
        buttons[i] = {static_cast<uint8_t>(digitalRead(BUTTON_PINS[i])), LOW, millis(), false};
      Serial.printf("REPEAT STOPPED: slot=%u completed=%llu; unfinished pulse not counted\n",
                    repeatCycle.slot() + 1, static_cast<unsigned long long>(repeatCycle.completed()));
    }
  }
  if (slotCycle.waiting() || slotCycle.running()) {
    slotCycle.finish();
    Serial.println("CYCLE stopped: pump/valve/light OFF; send CYCLE to arm again");
  }
  testPumpRunning = false;
  testSlot = -1;
  resting = true;
  lastStoppedAtMs = millis();
  Serial.println("TEST pump stopped");
}

void startTestPump(uint8_t slot) {
  if (wifiTestSession && (testControlPaused || (!managedTestSession.isEmpty() && serviceTestLease.expired(millis())))) return;
  if (slot >= SLOT_COUNT || !testMode || testPumpRunning || valveTransition || state != DeviceState::IDLE || resting || !cutoffTimer) return;
  if (doorBlocksActuation()) {
    Serial.println("TEST blocked: door open"); return;
  }
  if (slotCycle.enabled() && !slotCycle.press(slot, millis())) return;
  if (repeatCycle.active() && (slot != repeatCycle.slot() || !repeatCycle.startPulse(millis()))) return;
  testTargetMs = repeatCycle.active() ? repeatCycle.duration() : configuredTestPulse ? (configReady ? slots[slot].runMs : PUMP_RUN_MS) : slotCycle.running() ? slotCycle.duration() :
    (primeActive ? flowBurst(primeRemainingMs, flowForever) : testRunMs[slot]);
  valveTransition = true;
  const bool prepared = prepareValve(slot, testTargetMs);
  valveTransition = false;
  if (!prepared) {
    if (slotCycle.enabled() || repeatCycle.active()) stopTestPump();
    cancelPrime(); Serial.println("TEST blocked: valve driver fault or invalid cycle duration"); return;
  }
  testSlot = slot;
  testStartedAtMs = millis();
  testPumpRunning = true;
  digitalWrite(LIGHT_PINS[slot], LIGHT_ON_LEVEL);
  digitalWrite(PUMP_PINS[slot], PUMP_ON_LEVEL);
  Serial.printf("TEST slot %u ON for %lu ms\n", slot + 1, testTargetMs);
  if (slotCycle.running())
    Serial.printf("CYCLE slot %u: valve commanded OPEN; pump/light ON for %lu ms\n", slot + 1, testTargetMs);
}

bool armSlotCycle(uint8_t slot, unsigned long duration) {
  if (!testMode || state != DeviceState::IDLE || testPumpRunning || primeActive ||
      resting || valveTransition || !cutoffTimer || slotCycle.waiting() || slotCycle.running() ||
      slot >= SLOT_COUNT || duration == 0 || duration >= ACTUATOR_MAX_MS - VALVE_LEAD_MS - VALVE_TAIL_MS ||
      hardTimeout || !valves.healthy()) return false;
  if (doorBlocksActuation()) return false;
  // Waiting lights may be ON, but every pump and valve stays OFF until a fresh correct press.
  stopOutputs();
  if (!valves.healthy() || !valves.enable()) return false;
  if (!slotCycle.arm(slot, duration, millis())) { stopOutputs(); return false; }
  for (uint8_t i = 0; i < SLOT_COUNT; ++i)
    buttons[i] = {static_cast<uint8_t>(digitalRead(BUTTON_PINS[i])), LOW, millis(), false};
  digitalWrite(LIGHT_PINS[slot], LIGHT_ON_LEVEL);
  Serial.printf("CYCLE slot %u ARMED: light ON; pumps/valves OFF; release then press button %u within 60 s\n", slot + 1, slot + 1);
  return true;
}

// The customer timer remains unchanged. Continuous service uses a short signed
// lease, with the same ISR/OE cut even if MQTT or the control loop stalls.
bool startContinuousService(uint8_t slot, unsigned long duration) {
  if (slot >= SLOT_COUNT || duration > ServiceTestLease::MAX_PRIME_MS || !testMode ||
      !wifiTestSession || !serviceTestLease.active() || serviceTestLease.expired(millis()) ||
      testPumpRunning || primeActive || repeatCycle.active() || slotCycle.enabled() ||
      valveTransition || resting || state != DeviceState::IDLE || !cutoffTimer ||
      hardTimeout || serviceLeaseTimeout || !valves.healthy() || doorBlocksActuation()) return false;
  valveTransition = true;
  stopOutputs();
  serviceContinuousRunning = true;
  timerAlarm(cutoffTimer, ServiceTestLease::LEASE_MS * 1000, false, 0);
  timerWrite(cutoffTimer, 0);
  timerStart(cutoffTimer);
  serviceDriver();
  const bool prepared = valves.healthy() && valves.select(slot) && valves.enable() && waitValveDelay(VALVE_LEAD_MS);
  valveTransition = false;
  if (!prepared || serviceLeaseTimeout || hardTimeout) { stopTestPump(); return false; }
  testSlot = slot;
  testTargetMs = duration; // Zero means ON until STOP, while the signed lease remains valid.
  testStartedAtMs = millis();
  testPumpRunning = true;
  digitalWrite(LIGHT_PINS[slot], LIGHT_ON_LEVEL);
  digitalWrite(PUMP_PINS[slot], PUMP_ON_LEVEL);
  Serial.printf("WEB TEST slot %u continuous ON; duration=%lu ms (0=until STOP); signed lease=%lu ms\n",
                slot + 1, duration, static_cast<unsigned long>(ServiceTestLease::LEASE_MS));
  return true;
}

void pauseTestControl() {
  if (testControlPaused) return;
  stopTestPump();
  cancelPrime();
  slotCycle.clear();
  serviceTestLease.pause();
  testControlPaused = true;
  incomingCommand = "";
  serviceLeaseTimeout = false; // All outputs and the timer are already OFF; no automatic resume.
  for (uint8_t i = 0; i < SLOT_COUNT; ++i)
    buttons[i] = {static_cast<uint8_t>(digitalRead(BUTTON_PINS[i])), LOW, millis(), false};
  Serial.println("TEST remains ON: control paused, all loads OFF; TEST OFF exits");
}

bool armRepeatCycle(uint8_t slot, unsigned long durationOverride = 0) {
  if (slot >= SLOT_COUNT || !testMode || (wifiTestSession && !serviceTestLease.active()) || state != DeviceState::IDLE ||
      testPumpRunning || primeActive || repeatCycle.active() || slotCycle.enabled() ||
      resting || valveTransition || !cutoffTimer || hardTimeout || !valves.healthy() || doorBlocksActuation()) return false;
  // Snapshot this REPEAT override or the normal per-slot duration; never write it to NVS/config.
  const unsigned long duration = durationOverride ? durationOverride : (configReady ? slots[slot].runMs : PUMP_RUN_MS);
  if (duration == 0 || duration >= ACTUATOR_MAX_MS - VALVE_LEAD_MS - VALVE_TAIL_MS ||
      !repeatCycle.arm(slot, duration, millis())) return false;
  repeatServiceLimitMs = 0;
  repeatServiceStartedAtMs = millis();
  Serial.printf("REPEAT slot %u: pump=%lu ms; rest=%lu ms; completed=0; STOP cancels\n",
                slot + 1, duration, RESTART_GAP_MS);
  startTestPump(slot);
  return repeatCycle.active() && testPumpRunning;
}

void serviceRepeatCycle() {
  if (!repeatCycle.active()) return;
  if (repeatServiceLimitMs && millis() - repeatServiceStartedAtMs >= repeatServiceLimitMs) {
    stopTestPump();
    Serial.println("REPEAT time limit reached");
    return;
  }
  if (hardTimeout || !valves.healthy() || doorBlocksActuation()) {
    stopTestPump();
    Serial.println("REPEAT aborted: driver fault or door interlock outside TEST");
    return;
  }
  if (!resting && repeatCycle.ready(millis())) {
    startTestPump(repeatCycle.slot());
    if (repeatCycle.active() && !testPumpRunning) stopTestPump();
  }
}

void serviceSlotCycle() {
  if (!slotCycle.waiting()) return;
  const bool fault = hardTimeout || !valves.healthy();
  const bool opened = doorBlocksActuation();
  if (!fault && !opened && !slotCycle.expired(millis())) return;
  Serial.println(fault ? "CYCLE aborted: driver fault" :
                 (opened ? "CYCLE aborted: door open" : "CYCLE PRESS_TIMEOUT: no fresh correct button press"));
  stopTestPump();
}

// Exercise one lamp with all valve bits closed and every pump output OFF.
// Reuse the independent cutoff and service STOP/watchdog while waiting.
bool runTestLight(uint8_t slot, unsigned long duration) {
  if (slot >= SLOT_COUNT || !testMode || testPumpRunning || valveTransition ||
      primeActive || resting || state != DeviceState::IDLE || !cutoffTimer ||
      duration == 0 || duration > 3000 || hardTimeout || !valves.healthy()) return false;
  if (doorBlocksActuation()) return false;
  valveTransition = true;
  stopOutputs();
  timerAlarm(cutoffTimer, ACTUATOR_MAX_MS * 1000, false, 0);
  timerWrite(cutoffTimer, 0);
  timerStart(cutoffTimer);
  serviceDriver();
  bool completed = false;
  if (valves.healthy() && valves.enable()) {
    digitalWrite(LIGHT_PINS[slot], LIGHT_ON_LEVEL);
    Serial.printf("LIGHT slot %u ON for %lu ms; pumps and valves OFF\n", slot + 1, duration);
    completed = waitValveDelay(duration);
  }
  stopOutputs();
  timerStop(cutoffTimer);
  valveTransition = false;
  resting = true;
  lastStoppedAtMs = millis();
  Serial.println(completed ? "LIGHT OFF" : "LIGHT stopped or driver fault");
  return completed;
}

const char* doorStateName(uint8_t door) {
  if (!doorAlarm.enabled(door)) return "DISABLED";
  if (!doorInputsValid) return "UNKNOWN";
  return doorAlarm.isOpen(door) ? "OPEN" : "CLOSED";
}

void printDriverStatus() {
  Serial.printf("DOORS inputsValid=%u door1=%s door2=%s authorized=%u buzzer=%u\n",
                unsigned(doorInputsValid), doorStateName(0), doorStateName(1),
                unsigned(doorAlarm.authorized(millis())), unsigned(buzzerOn));
  Serial.printf("DRIVER healthy=%u hardTimeout=%u timer=%u state=%u test=%u pump=%u prime=%u resting=%u transition=%u doorOpen=%u\n",
                unsigned(valves.healthy()), unsigned(hardTimeout), unsigned(cutoffTimer != nullptr),
                unsigned(state), unsigned(testMode), unsigned(testPumpRunning), unsigned(primeActive),
                unsigned(resting), unsigned(valveTransition),
                unsigned(doorOpen()));
  Serial.printf("PCF lastWritten=0x%04X lastRead=0x%04X firstFault=%s expected=0x%04X actual=0x%04X detail=%u\n",
                unsigned(valveBus.lastWritten), unsigned(valveBus.lastRead),
                valveBus.firstFault ? valveBus.firstFault : "NONE",
                unsigned(valveBus.faultWritten), unsigned(valveBus.faultRead), unsigned(valveBus.faultDetail));
  Serial.print("BUTTON raw (1=released, 0=pressed):");
  for (uint8_t i = 0; i < SLOT_COUNT; ++i)
    Serial.printf(" %u=%d", i + 1, digitalRead(BUTTON_PINS[i]));
  Serial.println();
  Serial.printf("BOTTLES enabled=%u (P11..P15, LOW=present):", unsigned(bottlePresence.enabled()));
  for (uint8_t i = 0; i < SLOT_COUNT; ++i)
    Serial.printf(" %u=%s", i + 1, BottlePresenceMonitor::name(bottlePresence.state(i,millis())));
  Serial.println();
}

const char* wifiStatusName(wl_status_t status) {
  switch (status) {
    case WL_IDLE_STATUS: return "IDLE";
    case WL_NO_SSID_AVAIL: return "NO_SSID_AVAIL";
    case WL_SCAN_COMPLETED: return "SCAN_COMPLETED";
    case WL_CONNECTED: return "CONNECTED";
    case WL_CONNECT_FAILED: return "CONNECT_FAILED";
    case WL_CONNECTION_LOST: return "CONNECTION_LOST";
    case WL_DISCONNECTED: return "DISCONNECTED";
    default: return "OTHER";
  }
}

void printWifiStatus() {
  const wl_status_t status = WiFi.status();
  Serial.printf("WiFi status=%d (%s) connected=%u scan=%u\n",
                int(status), wifiStatusName(status), unsigned(status == WL_CONNECTED),
                unsigned(wifiScanActive));
  Serial.printf("WiFi target=%s backupConfigured=%u primaryScan=%u switchPending=%u\n",
                wifiFailover.network() == WifiFailover::Network::Primary ? "PRIMARY" : "BACKUP",
                unsigned(wifiFailover.backupEnabled()), unsigned(wifiAutoScanActive), unsigned(wifiBeginPending));
  if (status == WL_CONNECTED)
    Serial.printf("WiFi RSSI=%ld dBm channel=%ld MQTT=%u\n",
                  long(WiFi.RSSI()), long(WiFi.channel()), unsigned(mqtt.connected()));
  else
    Serial.println("WiFi RSSI=N/A (not connected); use WIFISCAN in idle USB TEST mode");
}

void cancelWifiScan() {
  if (!wifiScanActive) return;
  if (wifiScanStarted) esp_wifi_scan_stop();
  WiFi.scanDelete();
  wifiScanActive = false;
  wifiScanStarted = false;
  // Reconnect on the normal 30-second schedule after scanning, not during it.
  wifiFailover.resumeAfterManualScan(millis());
  // A button held during scanning must be released before it can run a test.
  for (uint8_t i = 0; i < SLOT_COUNT; ++i)
    buttons[i] = {static_cast<uint8_t>(digitalRead(BUTTON_PINS[i])), LOW, millis(), false};
}

void serviceWifiScan() {
  if (!wifiScanActive) return;
  if (millis() - wifiScanRequestedAt >= 10000) {
    cancelWifiScan();
    Serial.println("WiFi scan timed out; no signal conclusion; retry later");
    return;
  }
  if (!wifiScanStarted) {
    // Let the previous connection attempt stop; never wait in a blocking loop.
    if (millis() - wifiScanRequestedAt < 250) return;
    if (WiFi.scanNetworks(true, true, false, 180) != WIFI_SCAN_RUNNING) {
      cancelWifiScan();
      Serial.println("WiFi scan could not start; retry WIFISCAN");
      return;
    }
    wifiScanStarted = true;
    return;
  }
  const int16_t count = WiFi.scanComplete();
  if (count == WIFI_SCAN_RUNNING) return;
  if (count < 0) {
    cancelWifiScan();
    Serial.println("WiFi scan failed; no signal conclusion; retry later");
    return;
  }
  unsigned int matches = 0;
  unsigned int backupMatches = 0;
  for (int16_t i = 0; i < count; ++i) {
    const bool primary = WiFi.SSID(i) == WIFI_SSID;
    const bool backup = wifiFailover.backupEnabled() && WiFi.SSID(i) == WIFI_BACKUP_SSID;
    if (!primary && !backup) continue;
    if (primary) ++matches;
    if (backup) ++backupMatches;
    Serial.printf("Configured WiFi %s FOUND: RSSI=%ld dBm channel=%ld auth=%u\n",
                  primary ? "PRIMARY" : "BACKUP", long(WiFi.RSSI(i)), long(WiFi.channel(i)),
                  unsigned(WiFi.encryptionType(i)));
  }
  Serial.printf("WiFi scan complete: %d AP(s), primary=%s backup=%s; loads OFF\n",
                count, matches ? "FOUND" : "NOT FOUND",
                !wifiFailover.backupEnabled() ? "DISABLED" : backupMatches ? "FOUND" : "NOT FOUND");
  cancelWifiScan();
}

bool processTestCommand(String line, bool fromSerial = false) {
  line.trim();
  if (fromSerial && !managedTestSession.isEmpty() && line != "STOP" && line != "TEST OFF" && line != "SHOW" && line != "WIFI") return false;
  if (testControlPaused && line != "STOP" && line != "TEST OFF" && line != "TEST ON" && line != "SHOW" && line != "WIFI") return false;
  if (valveTransition && line != "STOP" && line != "TEST OFF" && line != "SHOW") return false;
  if (wifiScanActive && line != "STOP" && line != "TEST OFF" && line != "SHOW" && line != "WIFI") {
    Serial.println("WiFi scan running; wait for completion or send STOP"); return false;
  }
  if (repeatCycle.active() && line != "STOP" && line != "TEST OFF" && line != "SHOW" && line != "WIFI") {
    Serial.println("REPEAT running; use SHOW or STOP before another test"); return false;
  }
  if (slotCycle.enabled() && line != "STOP" && line != "TEST OFF" && line != "TEST ON" &&
      line != "SHOW" && line != "WIFI" && !line.startsWith("CYCLE ")) {
    Serial.println("CYCLE owns the button test; use CYCLE again after stopping, or TEST ON for free tests");
    return false;
  }
  if (line == "WIFI") {
    printWifiStatus();
  } else if (line == "WIFISCAN") {
    if (!fromSerial || !testMode || wifiTestSession || state != DeviceState::IDLE ||
        testPumpRunning || primeActive || resting || valveTransition) {
      Serial.println("WIFISCAN requires idle USB TEST mode; stops WiFi temporarily, keeps loads OFF");
      return false;
    }
    stopOutputs();
    if (wifiAutoScanActive) {
      esp_wifi_scan_stop();
      WiFi.scanDelete();
      wifiAutoScanActive = false;
      wifiFailover.scanFinished(millis(), false);
    }
    wifiBeginPending = false;
    if (!WiFi.disconnect(false, false)) {
      Serial.println("WiFi disconnect failed; scan not started"); return false;
    }
    wifiScanRequestedAt = millis();
    wifiScanStarted = false;
    wifiScanActive = true;
    Serial.println("WiFi scan started; configured SSID only, no passwords; loads OFF");
  } else if (line == "I2CSCAN") {
    if (state != DeviceState::IDLE || testPumpRunning || primeActive || resting) {
      Serial.println("I2CSCAN blocked: stop the current operation first"); return false;
    }
    // Address-only probes with OE disabled; never clear a latched driver fault.
    stopOutputs();
    Serial.printf("I2C scan: SDA=%d SCL=%d configured=0x%02X\n",
                  VALVE_I2C_SDA, VALVE_I2C_SCL, VALVE_I2C_ADDRESS);
    unsigned int found = 0;
    bool configuredFound = false;
    for (uint8_t address = 1; address < 127; ++address) {
      Wire.beginTransmission(address);
      const uint8_t result = Wire.endTransmission();
      if (result == 0) {
        ++found;
        configuredFound |= address == VALVE_I2C_ADDRESS;
        Serial.printf("I2C ACK at 0x%02X%s\n", address,
                      address == VALVE_I2C_ADDRESS ? " (configured address)" : "");
      }
      delay(1);
    }
    Serial.printf("I2C scan complete: %u address(es), configured address %s; loads OFF\n",
                  found, configuredFound ? "FOUND" : "NOT FOUND");
    if (!valves.healthy() || hardTimeout)
      Serial.println("Driver fault remains latched; fix wiring/address, then reset");
  } else if (line == "TEST OFF") {
    cancelWifiScan();
    if (testMode) { cancelPrime(); stopTestPump(); testMode = false; wifiTestSession = false; }
    slotCycle.clear();
    serviceTestLease.clear();
    managedTestSession = "";
    serviceLeaseTimeout = false;
    testControlPaused = false;
    Serial.println("TEST OFF");
  } else if (line == "STOP") {
    cancelWifiScan();
    if (testMode) { cancelPrime(); stopTestPump(); }
  } else if (line == "TEST ON") {
    if (state != DeviceState::IDLE || testPumpRunning || primeActive || resting || !cutoffTimer) {
      Serial.println("TEST blocked: device busy or timer unavailable"); return false;
    }
    testMode = true;
    testControlPaused = false;
    slotCycle.clear();
    incomingCommand = "";
    stopOutputs();
    // Require release before accepting any button after entering test mode.
    for (uint8_t i = 0; i < SLOT_COUNT; ++i) {
      buttons[i] = {static_cast<uint8_t>(digitalRead(BUTTON_PINS[i])), LOW, millis(), false};
    }
    Serial.println("TEST ON: REPEAT <slot> [ms 1-3499] repeats until STOP; omitted ms uses slot config; FLOW <slot> <seconds|FOREVER> via USB; CYCLE <slot 1-5> <ms 1-3499> waits for one button press; SET, RUN, LIGHT, PRIME, SHOW, STOP, TEST OFF also available");
  } else if (line.startsWith("REPEAT ")) {
    RepeatCommand repeat;
    if (!fromSerial || wifiTestSession || !parseRepeatCommand(line.c_str(), repeat) ||
        !armRepeatCycle(repeat.slot, repeat.durationMs)) {
      Serial.println("Use REPEAT <slot 1-5> [ms 1-3499] in idle local USB TEST mode; healthy driver required; doors may be open");
      printDriverStatus(); return false;
    }
  } else if (line.startsWith("CYCLE ")) {
    char slotText[3] = {}, durationText[5] = {}, extra;
    if (sscanf(line.c_str(), "CYCLE %2s %4s %c", slotText, durationText, &extra) != 2) {
      Serial.println("Use CYCLE <slot 1-5> <ms 1-3499>"); return false;
    }
    bool digits = true;
    for (const char* c = slotText; *c; ++c) if (*c < '0' || *c > '9') digits = false;
    for (const char* c = durationText; *c; ++c) if (*c < '0' || *c > '9') digits = false;
    const unsigned long slot = strtoul(slotText, nullptr, 10);
    const unsigned long duration = strtoul(durationText, nullptr, 10);
    if (!digits || slot < 1 || slot > SLOT_COUNT || duration == 0 || duration >= ACTUATOR_MAX_MS - VALVE_LEAD_MS - VALVE_TAIL_MS ||
        !armSlotCycle(static_cast<uint8_t>(slot - 1), duration)) {
      Serial.println("CYCLE blocked: requires idle TEST mode, healthy driver and valid duration");
      printDriverStatus(); return false;
    }
  } else if (line.startsWith("LIGHT ")) {
    char slotText[3] = {}, durationText[5] = {}, extra;
    if (sscanf(line.c_str(), "LIGHT %2s %4s %c", slotText, durationText, &extra) != 2) {
      Serial.println("Use LIGHT <slot 1-5> <ms 1-3000>"); return false;
    }
    bool digits = true;
    for (const char* c = slotText; *c; ++c) if (*c < '0' || *c > '9') digits = false;
    for (const char* c = durationText; *c; ++c) if (*c < '0' || *c > '9') digits = false;
    const unsigned long slot = strtoul(slotText, nullptr, 10);
    const unsigned long duration = strtoul(durationText, nullptr, 10);
    if (!digits || slot < 1 || slot > SLOT_COUNT || duration == 0 || duration > 3000) {
      Serial.println("Use LIGHT <slot 1-5> <ms 1-3000>"); return false;
    }
    if (!runTestLight(static_cast<uint8_t>(slot - 1), duration)) {
      Serial.println("LIGHT blocked or interrupted: check TEST mode, idle state and driver");
      printDriverStatus();
      return false;
    }
  } else if (line.startsWith("FLOW ")) {
    if (!testMode || testPumpRunning || primeActive || resting || valveTransition ||
        state != DeviceState::IDLE || wifiTestSession || !fromSerial) {
      Serial.println("FLOW requires idle local USB TEST mode; stop the previous operation first"); return false;
    }
    char slotText[3] = {}, secondsText[12] = {}, extra;
    if (sscanf(line.c_str(), "FLOW %2s %11s %c", slotText, secondsText, &extra) != 2 ||
        strlen(slotText) != 1 || slotText[0] < '1' || slotText[0] > '5') {
      Serial.println("Use FLOW <slot 1-5> <seconds 1-4294967|FOREVER>"); return false;
    }
    const FlowRequest request = parseFlowDuration(secondsText);
    if (!request.valid) { Serial.println("Use FLOW <slot 1-5> <seconds 1-4294967|FOREVER>"); return false; }
    primeSlot = slotText[0] - '1';
    primeRemainingMs = request.milliseconds;
    flowForever = request.forever;
    primeActive = true;
    Serial.printf("FLOW slot %u: %s; 2000 ms bursts with 500 ms rests; STOP cancels\n",
                  primeSlot + 1, flowForever ? "FOREVER" : secondsText);
    startTestPump(primeSlot);
    if (!testPumpRunning) { cancelPrime(); return false; }
  } else if (line.startsWith("PRIME ")) {
    if (!testMode || testPumpRunning || primeActive || resting) {
      Serial.println("PRIME requires idle TEST mode"); return false;
    }
    // Parse decimal digits only, reject signs, overflow and extra arguments.
    unsigned int slot = 0;
    unsigned long duration = 0;
    char slotText[3] = {}, durationText[7] = {}, extra;
    if (sscanf(line.c_str(), "PRIME %2s %6s %c", slotText, durationText, &extra) != 2) {
      Serial.println("Use PRIME <slot 1-5> <ms 1-60000>"); return false;
    }
    bool digits = true;
    for (const char* c = slotText; *c; ++c) if (*c < '0' || *c > '9') digits = false;
    for (const char* c = durationText; *c; ++c) if (*c < '0' || *c > '9') digits = false;
    slot = strtoul(slotText, nullptr, 10);
    duration = strtoul(durationText, nullptr, 10);
    if (!digits || slot < 1 || slot > SLOT_COUNT || duration == 0 || duration > 60000) {
      Serial.println("Use PRIME <slot 1-5> <ms 1-60000>"); return false;
    }
    primeSlot = slot - 1;
    primeRemainingMs = duration;
    flowForever = false;
    primeActive = true;
    Serial.println("PRIME: keep outlet unobstructed; use STOP to cancel");
    startTestPump(primeSlot);
    if (!testPumpRunning) { cancelPrime(); return false; }
  } else if (line.startsWith("RUN ")) {
    if (line.length() != 5 || line[4] < '1' || line[4] > '5' || !testMode || primeActive) return false;
    startTestPump(line[4] - '1');
    if (!testPumpRunning) return false;
  } else if (line == "SHOW") {
    printDriverStatus();
    Serial.printf("CYCLE state=%s slot=%u duration=%lu ms\n", slotCycle.phaseName(),
                  slotCycle.enabled() ? slotCycle.slot() + 1 : 0, static_cast<unsigned long>(slotCycle.duration()));
    Serial.printf("TEST %s; PRIME %s; remaining commanded ON time=%lu ms\n",
                  testMode ? "ON" : "OFF", primeActive ? "ON" : "OFF", primeRemainingMs);
    Serial.printf("FLOW forever=%u (duration counts pump ON time, excluding rests)\n", unsigned(flowForever));
    Serial.printf("REPEAT active=%u slot=%u duration=%lu ms completed=%llu\n",
                  unsigned(repeatCycle.active()), repeatCycle.duration() ? repeatCycle.slot() + 1 : 0,
                  static_cast<unsigned long>(repeatCycle.duration()),
                  static_cast<unsigned long long>(repeatCycle.completed()));
    for (uint8_t i = 0; i < SLOT_COUNT; ++i) Serial.printf("Slot %u: %lu ms\n", i + 1, testRunMs[i]);
  } else if (line.startsWith("SET ")) {
    if (!testMode || testPumpRunning || valveTransition || primeActive || resting) { Serial.println("SET requires idle TEST mode"); return false; }
    unsigned int slot = 0;
    unsigned long duration = 0;
    char extra;
    if (sscanf(line.c_str(), "SET %u %lu %c", &slot, &duration, &extra) != 2 ||
        slot < 1 || slot > SLOT_COUNT || duration == 0 ||
        duration >= ACTUATOR_MAX_MS - VALVE_LEAD_MS - VALVE_TAIL_MS) {
      Serial.println("Use SET <slot 1-5> <ms 1-3499>"); return false;
    }
    const String key = "testMs" + String(slot);
    if (preferences.putULong(key.c_str(), duration) != sizeof(unsigned long)) {
      Serial.println("TEST duration save failed"); return false;
    }
    testRunMs[slot - 1] = duration;
    Serial.printf("TEST slot %u saved: %lu ms\n", slot, duration);
  } else return false;
  testActivityMs = millis();
  return true;
}

void handleTestSerial() {
  // Bound work and input size so serial traffic cannot delay actuator cutoff.
  for (uint8_t count = 0; count < 64 && Serial.available(); ++count) {
    const char ch = Serial.read();
    if (ch == '\r') continue;
    if (ch != '\n') {
      if (serialLine.length() < 63 && !serialOverflow) serialLine += ch;
      else serialOverflow = true;
      continue;
    }
    String line = serialLine;
    serialLine = "";
    if (serialOverflow) { serialOverflow = false; Serial.println("TEST input too long"); continue; }
    processTestCommand(line, true);
  }
}

void refreshServiceCutoff() {
  noInterrupts();
  if (serviceContinuousRunning && !serviceLeaseTimeout && !hardTimeout && cutoffTimer)
    timerWrite(cutoffTimer, 0);
  interrupts();
}

bool handleManagedTestFrame(JsonDocument& doc) {
  // Managed frames always need the real key, including in a development build.
  if (!verifyCommand(doc, false)) return false;
  const String session = doc["session_id"] | "";
  if (session.length() != 36 || !doc["sequence"].is<unsigned long>()) return false;
  for (uint8_t i = 0; i < 36; ++i) {
    const bool dash = i == 8 || i == 13 || i == 18 || i == 23;
    if (dash ? session[i] != '-' : !isxdigit(session[i])) return false;
  }
  const uint32_t sequence = doc["sequence"] | 0UL;
  if (!sequence || sequence > 2147483647UL) return false;
  const String action = doc["action"] | "";
  if (managedTestSession.isEmpty() && action == "SHOW") return true; // Capability preflight, no state changes.
  if (action == "TEST ON") {
    const String token = doc["command_token"] | "";
    if (operatingMode != "TEST" || !managedTestSession.isEmpty() || testMode || !storageReady ||
        tokenSeen(token) || !rememberToken(token) || !processTestCommand(action)) return false;
    if (!serviceTestLease.open(sequence, millis())) { processTestCommand("TEST OFF"); return false; }
    repeatCycle = RepeatCycle{};
    managedTestSession = session;
    wifiTestSession = true;
    testActivityMs = millis();
    return true;
  }
  if (session != managedTestSession) {
    // An already expired session may be acknowledged OFF, but cannot take over a local USB test.
    return !testMode && !testPumpRunning && (action == "STOP" || action == "TEST OFF");
  }
  const bool stopping = action == "STOP" || action == "TEST OFF";
  if (action == "KEEPALIVE" && serviceTestLease.expired(millis())) {
    pauseTestControl();
    if (!serviceTestLease.resume(sequence, millis())) return false;
    testControlPaused = false;
    testActivityMs = millis();
    return testMode && wifiTestSession;
  }
  if (!serviceTestLease.accept(sequence, millis(), stopping)) return false;
  if (action == "KEEPALIVE") {
    refreshServiceCutoff();
    testActivityMs = millis();
    return testMode && wifiTestSession;
  }
  if (stopping) {
    const bool accepted = processTestCommand(action);
    if (action == "TEST OFF") { serviceTestLease.clear(); managedTestSession = ""; }
    return accepted;
  }
  if (!testMode || !wifiTestSession || operatingMode != "TEST") return false;
  if (action == "SHOW") { testActivityMs = millis(); refreshServiceCutoff(); return true; }
  if (testPumpRunning || primeActive || repeatCycle.active() || slotCycle.waiting() || slotCycle.running()) return false;
  if (slotCycle.enabled()) slotCycle.clear(); // A completed one-shot does not require a second session.
  bool accepted = false;
  if (action.startsWith("SPRAY ")) {
    if (action.length() != 7 || action[6] < '1' || action[6] > '5') return false;
    configuredTestPulse = true;
    startTestPump(action[6] - '1');
    configuredTestPulse = false;
    accepted = testPumpRunning;
  } else if (action.startsWith("REPEAT ")) {
    RepeatCommand repeat;
    if (!parseRepeatCommand(action.c_str(), repeat) ||
        (!doc["run_for_ms"].isNull() && !doc["run_for_ms"].is<unsigned long>())) return false;
    const unsigned long limit = doc["run_for_ms"] | 0UL;
    if (limit > 3600000UL) return false;
    accepted = armRepeatCycle(repeat.slot, repeat.durationMs);
    if (accepted) repeatServiceLimitMs = limit;
  } else if (action.startsWith("CONTINUOUS ")) {
    if (action.length() != 12 || action[11] < '1' || action[11] > '5') return false;
    accepted = startContinuousService(action[11] - '1', 0);
  } else if (action.startsWith("PRIME ")) {
    char slotText[3] = {}, durationText[7] = {}, extra;
    if (sscanf(action.c_str(), "PRIME %2s %6s %c", slotText, durationText, &extra) != 2 ||
        strlen(slotText) != 1 || slotText[0] < '1' || slotText[0] > '5') return false;
    for (const char* c = durationText; *c; ++c) if (*c < '0' || *c > '9') return false;
    const unsigned long duration = strtoul(durationText, nullptr, 10);
    if (!duration || duration > ServiceTestLease::MAX_PRIME_MS) return false;
    accepted = startContinuousService(slotText[0] - '1', duration);
  } else if (action.startsWith("LIGHT ") || action.startsWith("CYCLE ")) accepted = processTestCommand(action);
  if (accepted) { testActivityMs = millis(); refreshServiceCutoff(); }
  return accepted;
}

void writeTestReply(JsonDocument& request, bool accepted) {
  JsonDocument response;
  commonFields(response);
  response["command_token"] = request["command_token"] | "";
  response["accepted"] = accepted;
  response["managed_test_version"] = 1;
  if (request["session_id"].is<const char*>()) response["session_id"] = request["session_id"];
  if (request["sequence"].is<unsigned long>()) response["sequence"] = request["sequence"];
  response["test_mode"] = testMode;
  response["prime_active"] = primeActive;
  response["pump_running"] = testPumpRunning;
  response["continuous_running"] = bool(serviceContinuousRunning);
  response["repeat_active"] = repeatCycle.active();
  response["repeat_completed"] = repeatCycle.completed();
  response["test_slot"] = testSlot >= 0 ? testSlot + 1 : repeatCycle.active() ? repeatCycle.slot() + 1 : 0;
  response["target_ms"] = testTargetMs;
  response["cycle_state"] = slotCycle.phaseName();
  response["cycle_slot"] = slotCycle.enabled() ? slotCycle.slot() + 1 : 0;
  response["cycle_duration_ms"] = slotCycle.duration();
  response["door_open"] = doorOpen();
  const unsigned long elapsed = millis() - testStartedAtMs;
  response["remaining_ms"] = serviceContinuousRunning && testTargetMs ?
      (elapsed >= testTargetMs ? 0UL : testTargetMs - elapsed) : primeRemainingMs;
  writeDriverSnapshot(response["driver"].to<JsonObject>());
  for (uint8_t i = 0; i < SLOT_COUNT; ++i) response["durations_ms"].add(testRunMs[i]);
  String encoded;
  serializeJson(response, encoded);
  incomingTestResponse = encoded;
}

void handleWifiTest() {
  if (incomingTest.isEmpty()) return;
  JsonDocument doc;
  const String payload = incomingTest;
  incomingTest = "";
  if (deserializeJson(doc, payload)) return;
  const String token = doc["command_token"] | "";
  if (token.isEmpty() || token.length() > 255 || !verifyCommand(doc)) return;
  if (doc["schema_version"] != 1 || String(doc["command_type"] | "") != "TEST" ||
      String(doc["machine_serial"] | "") != MACHINE_SERIAL) return;
  time_t expiry = 0;
  if (!clockReady || !commandExpiry(doc["expires_at"] | "", expiry) || expiry <= time(nullptr) ||
      expiry > time(nullptr) + 30) return;
  if (!doc["session_id"].isNull()) {
    if (expiry > time(nullptr) + 10) return;
    const bool accepted = handleManagedTestFrame(doc);
    writeTestReply(doc, accepted);
    return;
  }
  if (!managedTestSession.isEmpty() || serviceContinuousRunning) return;
  if (!storageReady || tokenSeen(token) || !rememberToken(token)) return;
  const String action = doc["action"] | "";
  const bool accepted = processTestCommand(action);
  if (accepted && action == "TEST ON") wifiTestSession = true;
  if (accepted && action == "TEST OFF") wifiTestSession = false;
  writeTestReply(doc, accepted);
}

void updateButtons() {
  const unsigned long now = millis();
  for (uint8_t i = 0; i < SLOT_COUNT; ++i) {
    ButtonState& button = buttons[i];
    const uint8_t level = digitalRead(BUTTON_PINS[i]);
    if (level != button.raw) { button.raw = level; button.changedAt = now; }
    if (now - button.changedAt < DEBOUNCE_MS || button.raw == button.stable) continue;
    button.stable = button.raw;
    if (button.stable == HIGH) { button.released = true; continue; }
    if (!button.released) continue;
    button.released = false;
    if (testMode) {
      if (slotCycle.enabled()) {
        if (slotCycle.waiting() && i == slotCycle.slot()) {
          Serial.printf("CYCLE button %u accepted\n", i + 1);
          startTestPump(i);
        } else Serial.printf("CYCLE button %u ignored; state=%s selected=%u\n", i + 1, slotCycle.phaseName(), slotCycle.slot() + 1);
      } else if (!primeActive && !repeatCycle.active()) startTestPump(i);
      continue;
    }
    if (state == DeviceState::WAITING && activeSlot == i && now - armedAtMs < pressWindowMs) startPump(true);
    else Serial.printf("Button %u ignored: no matching armed command\n", i + 1);
  }
}

bool driverFaulted() {
  return DevicePolicy::driverFaulted(valves.healthy(), hardTimeout);
}

void writeDriverSnapshot(JsonObject driver) {
  driver["healthy"] = !driverFaulted();
  driver["hard_timeout"] = bool(hardTimeout);
  driver["fault_code"] = hardTimeout ? "HARD_TIMEOUT" :
    (valveBus.firstFault ? valveBus.firstFault : (valves.healthy() ? "NONE" : "ACTUATOR_FAULT"));
  driver["pcf_expected"] = valveBus.firstFault ? valveBus.faultWritten : valveBus.lastWritten;
  driver["pcf_actual"] = valveBus.firstFault ? valveBus.faultRead : valveBus.lastRead;
  driver["i2c_detail"] = valveBus.firstFault ? valveBus.faultDetail : 0;
}

void serviceFaultReporting() {
  // Flash and network work must never run while a pump/light cycle is active.
  if (state != DeviceState::IDLE || testPumpRunning || valveTransition) return;
  if (doorChanged && clockReady && storageReady && queueTail - queueHead < OUTBOX_SIZE) {
    lastTelemetry = millis() - telemetryMs;
    doorChanged = false;
  }
  for (uint8_t door = 0; door < 2 && PCF_DOOR_ALARM_ENABLED && doorInputsValid && clockReady && storageReady && queueTail - queueHead < OUTBOX_SIZE; ++door) {
    if (!doorAlarm.enabled(door) || !(pendingDoorEvents & (1U << door))) continue;
    JsonDocument event;
    commonFields(event);
    event["device_event_id"] = nextEventId();
    event["event_type"] = doorAlarm.isOpen(door) ? "DOOR_OPENED" : "DOOR_CLOSED";
    event["payload"]["door_number"] = door + 1;
    event["payload"]["inputs_valid"] = doorInputsValid;
    if (doorAlarm.enabled(0)) event["payload"]["door_1_open"] = doorAlarm.isOpen(0);
    if (doorAlarm.enabled(1)) event["payload"]["door_2_open"] = doorAlarm.isOpen(1);
    event["payload"]["authorized"] = doorAlarm.authorized(millis());
    event["payload"]["buzzer_on"] = buzzerOn;
    if (queueMessage("event", event)) pendingDoorEvents &= ~(1U << door);
  }
  const bool fault = driverFaulted();
  if (fault != driverFaultObserved) {
    driverFaultObserved = fault;
    lastTelemetry = millis() - telemetryMs; // Report a new fault without waiting a minute.
  }
  if (!fault || driverFaultEventQueued || !clockReady || !storageReady ||
      queueTail - queueHead >= OUTBOX_SIZE) return;
  JsonDocument event;
  commonFields(event);
  event["device_event_id"] = nextEventId();
  event["event_type"] = "DISPENSE_ERROR";
  event["payload"]["source"] = "shared_load_driver";
  writeDriverSnapshot(event["payload"]["driver"].to<JsonObject>());
  driverFaultEventQueued = queueMessage("event", event);
}

void publishTelemetry() {
  if (!mqtt.connected() || !clockReady) return;
  if (millis() - lastTelemetry < telemetryMs &&
      (!hardwareTelemetryPending || millis() - lastTelemetry < 1000)) return;
  // Refresh inputs after any blocking network operation, before reporting presence.
  serviceDriver();
  const uint32_t sampledNow = millis();
  const uint16_t sentBottleStates = lastBottleStates;
  JsonDocument doc;
  commonFields(doc);
  doc["door_open"] = doorOpen();
  const bool wifiConnected = WiFi.status() == WL_CONNECTED;
  JsonObject wifi = doc["wifi"].to<JsonObject>();
  wifi["connected"] = wifiConnected;
  if (wifiConnected) {
    const String ssid = WiFi.SSID();
    wifi["ssid"] = ssid;
    wifi["role"] = ssid == WIFI_SSID ? "PRIMARY" :
      (wifiFailover.backupEnabled() && ssid == WIFI_BACKUP_SSID ? "BACKUP" : "UNKNOWN");
    wifi["rssi_dbm"] = WiFi.RSSI();
    wifi["channel"] = WiFi.channel();
  } else {
    wifi["ssid"] = nullptr;
    wifi["role"] = "UNKNOWN";
    wifi["rssi_dbm"] = nullptr;
    wifi["channel"] = nullptr;
  }
  doc["door_alarm"]["sensor_present"] = PCF_DOOR_ALARM_ENABLED || DOOR_SENSOR_PIN >= 0;
  doc["door_alarm"]["authorized"] = doorAlarm.authorized(millis());
  doc["door_alarm"]["buzzer_on"] = buzzerOn;
  doc["door_alarm"]["inputs_valid"] = PCF_DOOR_ALARM_ENABLED && doorInputsValid;
  if (PCF_DOOR_ALARM_ENABLED) {
    if (doorAlarm.enabled(0)) doc["door_alarm"]["door_1_open"] = doorAlarm.isOpen(0);
    if (doorAlarm.enabled(1)) doc["door_alarm"]["door_2_open"] = doorAlarm.isOpen(1);
  }
  doc["power_status"] = "AC";
  writeDriverSnapshot(doc["driver"].to<JsonObject>());
  for (uint8_t i = 0; i < SLOT_COUNT; ++i) {
    JsonObject slot = doc["slots"].add<JsonObject>();
    slot["slot_number"] = i + 1;
    // The shared driver gates all 15 loads. FAULT does not identify a broken individual MOSFET.
    slot["actuator_status"] = driverFaulted() ? "FAULT" : (testPumpRunning && testSlot == i ? "RUNNING" : "IDLE");
    if (bottlePresence.enabled()) {
      JsonObject bottle = slot["bottle_presence"].to<JsonObject>();
      bottle["state"] = BottlePresenceMonitor::name(bottlePresence.state(i,sampledNow));
      bottle["sample_valid"] = bottlePresence.valid(sampledNow);
      if (bottlePresence.seen()) bottle["sample_age_ms"] = bottlePresence.age(sampledNow);
      else bottle["sample_age_ms"] = nullptr;
    }
  }
  String payload;
  serializeJson(doc, payload);
  if (publishPayload("telemetry", payload, 0)) {
    lastTelemetry = millis();
    hardwareTelemetryPending = lastBottleStates != sentBottleStates;
  }
}

void publishHealth() {
  if (!mqtt.connected() || !clockReady) return;
  if (millis() - lastHeartbeat >= heartbeatMs) {
    JsonDocument doc;
    commonFields(doc);
    doc["firmware_version"] = "scentstation-fp2-service-test-11";
    doc["configuration_version"] = configurationVersion;
    doc["operating_mode"] = operatingMode;
    doc["uptime_sec"] = millis() / 1000;
    doc["connection_id"] = connectionId;
    String payload; serializeJson(doc, payload);
    if (publishPayload("heartbeat", payload, 0)) lastHeartbeat = millis();
  }
  publishTelemetry();
}

// Never intentionally leave a working path while a paid button press or test is in progress.
bool wifiMayChangeNetwork() {
  return state == DeviceState::IDLE && !valveTransition && !testPumpRunning &&
    !serviceContinuousRunning && !primeActive && !repeatCycle.active() &&
    !slotCycle.waiting() && !slotCycle.running() &&
    (managedTestSession.isEmpty() || testControlPaused);
}

bool serviceWifiFailover() {
  const unsigned long now = millis();
  const bool idle = wifiMayChangeNetwork();
  const bool connected = WiFi.status() == WL_CONNECTED && WiFi.SSID() ==
    (wifiFailover.network() == WifiFailover::Network::Primary ? WIFI_SSID : WIFI_BACKUP_SSID);
  if (wifiAutoScanActive) {
    const int16_t count = WiFi.scanComplete();
    if (!idle || !connected || now - wifiAutoScanAt >= 10000 || count != WIFI_SCAN_RUNNING) {
      bool found = false;
      if (idle && connected && count >= 0)
        for (int16_t i = 0; i < count; ++i) if (WiFi.SSID(i) == WIFI_SSID) found = true;
      if (count == WIFI_SCAN_RUNNING) esp_wifi_scan_stop();
      WiFi.scanDelete();
      wifiAutoScanActive = false;
      wifiFailover.scanFinished(now, found);
      Serial.printf("WiFi primary probe: %s; current path kept until an idle switch\n",
                    found ? "FOUND" : "not found, cancelled or scan failed");
    }
  }
  if (wifiBeginPending) {
    // Stop the old STA attempt before setting another SSID. No blocking wait loop.
    if (!idle || now - wifiDisconnectAt < 250) return false;
    wifiBeginPending = false;
    const bool primary = wifiFailover.network() == WifiFailover::Network::Primary;
    wifiFailover.attemptStarted(now);
    WiFi.begin(primary ? WIFI_SSID : WIFI_BACKUP_SSID, primary ? WIFI_PASSWORD : WIFI_BACKUP_PASSWORD);
    Serial.printf("WiFi connect requested: %s; attempt window=%lu s, USB test remains available\n",
                  primary ? "PRIMARY" : "BACKUP", static_cast<unsigned long>(WifiFailover::CONNECT_MS / 1000));
    return false;
  }
  const auto action = wifiFailover.next(now, connected, connected && mqtt.connected(), idle);
  if (action == WifiFailover::Action::ScanPrimary) {
    // Background scan while backup stays associated. No SSIDs/passwords are logged.
    const int16_t result = WiFi.scanNetworks(true, true, false, 120, 0, WIFI_SSID);
    if (result == WIFI_SCAN_RUNNING) {
      wifiAutoScanActive = true;
      wifiAutoScanAt = now;
      Serial.println("WiFi primary probe started; backup remains connected");
    } else {
      WiFi.scanDelete();
      wifiFailover.scanFinished(now, false);
      Serial.println("WiFi primary probe unavailable; backup retained");
    }
  } else if (action != WifiFailover::Action::None) {
    if (wifiAutoScanActive) {
      esp_wifi_scan_stop();
      WiFi.scanDelete();
      wifiAutoScanActive = false;
    }
    mqtt.stop();
    transport.stop();
    if (wifiAttempted && !WiFi.disconnect(false, false)) {
      Serial.printf("WiFi disconnect not accepted; connection attempt deferred %lu s\n",
                    static_cast<unsigned long>(WifiFailover::CONNECT_MS / 1000));
      return false;
    }
    wifiAttempted = true;
    wifiDisconnectAt = now;
    wifiBeginPending = true;
    Serial.printf("WiFi switching target=%s; no automatic actuation\n",
                  wifiFailover.network() == WifiFailover::Network::Primary ? "PRIMARY" : "BACKUP");
    return false;
  }
  return connected;
}

// New client id and Last Will for every attempt. The broker publishes the will only when the link
// dies without DISCONNECT (power, Wi-Fi, hang); mqtt.stop() on a planned switch sends DISCONNECT.
void prepareConnection() {
  char id[17];
  snprintf(id, sizeof(id), "%08lx%08lx", static_cast<unsigned long>(esp_random()),
           static_cast<unsigned long>(esp_random()));
  connectionId = id;
  mqtt.setId(String("machine-") + MACHINE_SERIAL + "-" + connectionId);
  JsonDocument will;
  commonFields(will);
  will["state"] = "OFFLINE";
  will["connection_id"] = connectionId;
  String payload; serializeJson(will, payload);
  mqtt.beginWill(topic("status"), payload.length(), false, 1);
  mqtt.print(payload);
  mqtt.endWill();
}

void connectNetwork() {
  const unsigned long now = millis();
  if (!serviceWifiFailover()) return;
  if (!mqttLink.connectDue(now, mqtt.connected(), clockReady, state == DeviceState::WAITING)) return;
  prepareConnection();
  const bool connected = mqtt.connect(MQTT_HOST, MQTT_PORT);
  mqttLink.attemptFinished(millis());
  if (!connected) {
    Serial.printf("MQTT connection failed: host=%s port=%u error=%d; retrying\n",
                  MQTT_HOST, static_cast<unsigned int>(MQTT_PORT), mqtt.connectError());
    return;
  }
  mqtt.subscribe(topic("command"), 1);
  mqtt.subscribe(topic("config"), 1);
  mqtt.subscribe(topic("test/command"), 1);
  lastHeartbeat = now - heartbeatMs;
  lastTelemetry = now - telemetryMs;
  JsonDocument event;
  commonFields(event); event["device_event_id"] = nextEventId();
  event["event_type"] = firstConnection ? "BOOT" : "RECONNECTED";
  event["payload"]["door_sensor_present"] = PCF_DOOR_ALARM_ENABLED || DOOR_SENSOR_PIN >= 0;
  event["payload"]["delivery_sensor_present"] = false;
  queueMessage("event", event);
  firstConnection = false;
  Serial.println("MQTT connected; pumps remain OFF until an authorized command and button press");
}

void setup() {
  digitalWrite(LOAD_RUN_REQUEST_PIN, LOW);
  pinMode(LOAD_RUN_REQUEST_PIN, OUTPUT);
  digitalWrite(DRIVER_WATCHDOG_PIN, LOW);
  pinMode(DRIVER_WATCHDOG_PIN, OUTPUT);
  for (uint8_t i = 0; i < SLOT_COUNT; ++i) {
    digitalWrite(PUMP_PINS[i], PUMP_OFF_LEVEL); pinMode(PUMP_PINS[i], OUTPUT);
    digitalWrite(PUMP_PINS[i], PUMP_OFF_LEVEL);
    digitalWrite(LIGHT_PINS[i], LIGHT_OFF_LEVEL); pinMode(LIGHT_PINS[i], OUTPUT);
    digitalWrite(LIGHT_PINS[i], LIGHT_OFF_LEVEL);
    pinMode(BUTTON_PINS[i], i == 0 ? INPUT_PULLUP : INPUT);
    buttons[i] = {static_cast<uint8_t>(digitalRead(BUTTON_PINS[i])), LOW, millis(), false};
  }
  Serial.begin(115200);
  if (DOOR_SENSOR_PIN >= 0) pinMode(DOOR_SENSOR_PIN, INPUT_PULLUP);
  const bool busStarted = Wire.begin(VALVE_I2C_SDA, VALVE_I2C_SCL, 100000);
  Wire.setTimeOut(20);
  if (!busStarted || !valves.begin()) {
    valves.trip(); Serial.println("VALVE FAULT: driver disabled until reset");
  }
  const bool nvsReady = preferences.begin("scent-system", false);
  storageReady = nvsReady && LittleFS.begin(INITIALIZE_DEVICE_STORAGE);
  if (storageReady) storageReady = LittleFS.exists("/outbox") || LittleFS.mkdir("/outbox");
  if (storageReady) storageReady = LittleFS.exists("/history") || LittleFS.mkdir("/history");
  if (storageReady) storageReady = loadTokenHistory();
  for (uint8_t i = 0; i < SLOT_COUNT; ++i) {
    const String key = "testMs" + String(i + 1);
    const unsigned long saved = preferences.getULong(key.c_str(), PUMP_RUN_MS);
    testRunMs[i] = saved > 0 && saved < ACTUATOR_MAX_MS - VALVE_LEAD_MS - VALVE_TAIL_MS ? saved : PUMP_RUN_MS;
  }
  queueHead = preferences.getUInt("qHead", 0);
  queueTail = preferences.getUInt("qTail", 0);
  // Recover an append written just before power loss, without generating a new event ID.
  if (storageReady && LittleFS.exists(queuePath(queueTail))) {
    ++queueTail; preferences.putUInt("qTail", queueTail);
  }
  if (queueTail < queueHead || queueTail - queueHead > OUTBOX_SIZE) storageReady = false;
  eventSequence = preferences.getUInt("eventSeq", 0);
  historyNext = preferences.getUShort("histNext", 0) % HISTORY_SIZE;
  configurationVersion = preferences.getUInt("cfgVersion", 0);
  cutoffTimer = timerBegin(1000000);
  if (cutoffTimer) {
    timerAttachInterrupt(cutoffTimer, &cutOffPumps);
    timerAlarm(cutoffTimer, ACTUATOR_MAX_MS * 1000, false, 0);
    timerStop(cutoffTimer);
  }
  WiFi.persistent(false); // Repeated failover must not rewrite SSID/passwords to Wi-Fi NVS.
  WiFi.mode(WIFI_STA);
  WiFi.setAutoReconnect(false); // connectNetwork() owns primary/backup retry scheduling.
#if MQTT_USE_TLS
  transport.setCACert(MQTT_ROOT_CA);
  transport.setConnectionTimeout(MqttLink::TLS_CONNECT_MS);
  transport.setHandshakeTimeout(MqttLink::TLS_HANDSHAKE_SEC);
#endif
  mqtt.setUsernamePassword(MQTT_USERNAME, MQTT_PASSWORD);
  mqtt.setCleanSession(true); // Pending commands must not survive a device reboot.
  mqtt.setKeepAliveInterval(MqttLink::KEEPALIVE_MS);
  mqtt.setConnectionTimeout(MqttLink::REPLY_TIMEOUT_MS);
  mqtt.onMessage(readIncoming);
  setenv("TZ", "UTC0", 1); tzset();
  configTime(0, 0, "pool.ntp.org", "time.google.com");
  Serial.println("ScentStation system firmware: safe startup, all pumps and lights OFF");
  if (!storageReady) Serial.println("ERROR: durable storage unavailable; pumps disabled");
#if DEV_ALLOW_UNSIGNED_COMMANDS
  Serial.println("WARNING: unsigned development commands enabled; use only on a trusted LAN");
#endif
}

// Publish maintenance responses only with outputs OFF.
void flushTestResponse() {
  if ((testPumpRunning && !serviceContinuousRunning) || incomingTestResponse.isEmpty()) return;
  publishPayload("test/result", incomingTestResponse, 0);
  incomingTestResponse = "";
}

void exitTestMode() {
  cancelWifiScan();
  cancelPrime();
  stopTestPump();
  slotCycle.clear();
  serviceTestLease.clear();
  managedTestSession = "";
  serviceLeaseTimeout = false;
  testControlPaused = false;
  testMode = false;
  wifiTestSession = false;
  incomingCommand = "";
}

void loop() {
  serviceDriver();
  if (!managedTestSession.isEmpty() && !testControlPaused && (serviceLeaseTimeout || serviceTestLease.expired(millis()))) {
    pauseTestControl();
  }
  // Customer cycle keeps its original priority and never polls the network while pumping.
  if (state == DeviceState::DISPENSING) {
    if (doorOpen()) valves.trip();
    if (hardTimeout || !valves.healthy() || millis() - pumpStartedAtMs >= slots[activeSlot].runMs) finishPump();
    else delay(1);
    return;
  }
  if (serviceContinuousRunning) {
    handleTestSerial();
    if (!serviceContinuousRunning) return;
    if (hardTimeout || serviceLeaseTimeout || !valves.healthy() || doorBlocksActuation()) {
      pauseTestControl();
      return;
    }
    if (testTargetMs && millis() - testStartedAtMs >= testTargetMs) {
      digitalWrite(PUMP_PINS[testSlot], PUMP_OFF_LEVEL);
      waitValveDelay(VALVE_TAIL_MS);
      stopTestPump();
      Serial.println("WEB PRIME complete: continuous pump/valve/light OFF");
      return;
    }
    // Service only: no NVS/flash, reconnect, outbox or customer work with loads ON.
    // The independent short lease cuts GPIO/OE if MQTT blocks or keepalives stop.
    mqtt.poll();
    handleWifiTest();
    flushTestResponse();
    if (serviceContinuousRunning) publishHealth();
    delay(1);
    return;
  }
  if (resting && millis() - lastStoppedAtMs >= RESTART_GAP_MS) resting = false;
  // Ghi nhớ cả gián đoạn ngắn đã nối lại; outbox không được biến mất mạng thành lỗi của khách.
  if (state == DeviceState::WAITING && (WiFi.status() != WL_CONNECTED || !mqtt.connected()))
    commandConnectionInterrupted = true;
  handleTestSerial();
  // Scan only with idle local TEST ownership; keep driver service and STOP live.
  // Skip network commands and physical actuation until this asynchronous job ends.
  if (wifiScanActive) { serviceWifiScan(); delay(1); return; }
  if (testMode) {
    if (wifiTestSession && (millis() - testActivityMs >= 120000 || WiFi.status() != WL_CONNECTED)) pauseTestControl();
    serviceSlotCycle();
    if (repeatCycle.active() && repeatServiceLimitMs && millis() - repeatServiceStartedAtMs >= repeatServiceLimitMs &&
        (!testPumpRunning || millis() - testStartedAtMs < testTargetMs)) stopTestPump();
    if (testPumpRunning) {
      const bool opened = doorBlocksActuation();
      if (hardTimeout || !valves.healthy() || opened) {
        cancelPrime(); stopTestPump();
        Serial.println("TEST aborted: hardware cutoff or driver fault");
      } else if (millis() - testStartedAtMs >= testTargetMs) {
        const bool completedCycle = slotCycle.running();
        const bool completedRepeat = repeatCycle.running();
        digitalWrite(PUMP_PINS[testSlot], PUMP_OFF_LEVEL);
        const bool tailCompleted = waitValveDelay(VALVE_TAIL_MS);
        if (!tailCompleted || hardTimeout || !valves.healthy()) { cancelPrime(); stopTestPump(); return; }
        if (primeActive && !flowForever) {
          primeRemainingMs = flowRemaining(primeRemainingMs, testTargetMs);
          if (primeRemainingMs == 0) cancelPrime();
        }
        stopTestPump(completedRepeat);
        if (completedCycle) Serial.println(!hardTimeout && valves.healthy()
          ? "CYCLE COMPLETE: pump OFF, valve CLOSE, light OFF; send CYCLE to repeat"
          : "CYCLE aborted: driver fault while closing; loads OFF");
      } else delay(1);
      return;
    }
    // Local button testing must remain responsive even if Wi-Fi/MQTT is unavailable.
    if (repeatCycle.active() && !wifiTestSession) {
      serviceRepeatCycle();
      delay(1);
      return;
    }
    if (primeActive && !wifiTestSession) {
      if (!resting) {
        startTestPump(primeSlot);
        if (!testPumpRunning) cancelPrime();
      }
      delay(1);
      return;
    }
    if (slotCycle.waiting() && !wifiTestSession) {
      updateButtons();
      delay(1);
      return;
    }
    clockReady = time(nullptr) >= 1700000000;
    serviceFaultReporting();
    if (wifiTestSession && !mqtt.connected()) pauseTestControl();
    connectNetwork();
    mqtt.poll();
    handleWifiTest();
    flushTestResponse();
    if (testPumpRunning || !testMode) return;
    if (wifiTestSession) publishHealth();
    if (wifiTestSession && !mqtt.connected()) pauseTestControl();
    if (driverFaulted()) {
      cancelPrime();
      flushOutbox();
      publishTelemetry();
      delay(1);
      return;
    }
    if (repeatCycle.active() && wifiTestSession) {
      serviceRepeatCycle();
      delay(1);
      return;
    }
    if (primeActive && !resting) {
      startTestPump(primeSlot);
      if (!testPumpRunning) cancelPrime();
    }
    updateButtons();
    delay(1);
    return;
  }

  // Original payment/button flow: timeout -> physical press -> network -> config -> paid command.
  clockReady = time(nullptr) >= 1700000000;
  if (resting && millis() - lastStoppedAtMs >= RESTART_GAP_MS) resting = false;
  if (state == DeviceState::WAITING && driverFaulted()) {
    stopOutputs();
    rejectCommand(commandToken, "ACTUATOR_FAULT");
    clearCommand();
  }
  if (state == DeviceState::WAITING && millis() - armedAtMs >= pressWindowMs) {
    stopOutputs(); rejectCommand(commandToken, "PRESS_TIMEOUT"); clearCommand();
  }
  serviceFaultReporting();
  updateButtons();
  if (state == DeviceState::DISPENSING) return;
  connectNetwork();
  mqtt.poll();
  if (!incomingConfig.isEmpty()) {
    JsonDocument doc;
    if (!deserializeJson(doc, incomingConfig)) applyConfiguration(doc);
    incomingConfig = "";
  }
  if (!incomingCommand.isEmpty()) {
    JsonDocument doc;
    String payload = incomingCommand; incomingCommand = "";
    if (!deserializeJson(doc, payload)) acceptCommand(doc);
  }
  if (state == DeviceState::DISPENSING) return;
  // Paid commands above reserve their slot before TEST ON can be considered.
  handleWifiTest();
  flushTestResponse();
  if (testMode || testPumpRunning) return;
  flushOutbox();
  publishHealth();
}
