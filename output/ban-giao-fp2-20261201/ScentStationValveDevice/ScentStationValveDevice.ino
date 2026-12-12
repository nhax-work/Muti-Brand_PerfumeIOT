// Rev C board firmware; control GPIO mapping remains compatible with Rev B.
// ESP32 Arduino core 3.x; ArduinoJson 7, ArduinoMqttClient 0.1.8, Crypto 0.4.0.
#include <Arduino.h>
#include <Wire.h>
#include "ValveDriver.h"
#include <ArduinoJson.h>
#include <ArduinoMqttClient.h>
#include <Ed25519.h>
#include <LittleFS.h>
#include <Preferences.h>
#include <WiFi.h>
#include <WiFiClientSecure.h>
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

#ifndef ALLOW_DIAGNOSTIC_COMMANDS
#define ALLOW_DIAGNOSTIC_COMMANDS false
#endif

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
// Thời gian bơm cố định trên ESP; MQTT vẫn quyết định slot được phép chạy.
constexpr unsigned long PUMP_RUN_MS = 2000;
constexpr unsigned long ACTUATOR_MAX_MS = 3500;
static_assert(PUMP_RUN_MS > 0 && PUMP_RUN_MS < ACTUATOR_MAX_MS,
              "Pump duration must be below the hardware cutoff");
static_assert(VALVE_LEAD_MS <= 1000 && VALVE_TAIL_MS <= 1000 &&
              PUMP_RUN_MS + VALVE_LEAD_MS + VALVE_TAIL_MS < ACTUATOR_MAX_MS,
              "Valve and pump cycle must fit below the hardware cutoff");
static_assert(PUMP_ON_LEVEL == HIGH && LIGHT_ON_LEVEL == HIGH,
              "Rev C / Rev B AHCT541 uses active-HIGH pump/light signals");
constexpr unsigned long RESTART_GAP_MS = 500;
constexpr uint16_t HISTORY_SIZE = 500;
constexpr uint16_t OUTBOX_SIZE = 500;

enum class DeviceState { IDLE, WAITING, DISPENSING };
struct ButtonState { uint8_t raw; uint8_t stable; unsigned long changedAt; bool released; };
struct SlotConfig { bool enabled; unsigned long runMs; };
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
hw_timer_t* cutoffTimer = nullptr;
volatile bool hardTimeout = false;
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
    if (word != lastWritten) rememberFault("READ_MISMATCH", 0);
    return true;
  }
};
struct LoadGate {
  void disable() { digitalWrite(LOAD_RUN_REQUEST_PIN, LOW); }
  bool enable() {
    // The cutoff ISR can run during I2C. Never re-enable OE after it trips.
    noInterrupts();
    const bool permitted = !hardTimeout;
    if (permitted) digitalWrite(LOAD_RUN_REQUEST_PIN, HIGH);
    interrupts();
    return permitted;
  }
};
ValveBus valveBus;
LoadGate loadGate;
ValveDriver<ValveBus, LoadGate> valves(valveBus, loadGate);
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
int activeSlot = -1;
unsigned long armedAtMs = 0;
unsigned long pumpStartedAtMs = 0;
unsigned long lastStoppedAtMs = 0;
bool resting = false;
bool testMode = false;
bool testPumpRunning = false;
int testSlot = -1;
bool primeActive = false;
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
unsigned long lastWifiAttempt = 0;
unsigned long lastMqttAttempt = 0;
unsigned long lastOutboxAttempt = 0;
uint32_t queueHead = 0;
uint32_t queueTail = 0;
uint32_t eventSequence = 0;
uint16_t historyNext = 0;

String topic(const char* suffix) { return String("scentstation/") + MACHINE_SERIAL + "/" + suffix; }

// Hardware timer cuts all pumps independently of Wi-Fi, MQTT, flash writes and loop().
void ARDUINO_ISR_ATTR cutOffPumps() {
  // Direct GPIO only: disables BOTH pump and expander-held valve via OE.
  gpio_ll_set_level(&GPIO, LOAD_RUN_REQUEST_PIN, LOW);
  for (uint8_t i = 0; i < SLOT_COUNT; ++i) gpio_ll_set_level(&GPIO, PUMP_PINS[i], PUMP_OFF_LEVEL);
  hardTimeout = true;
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
    if (hardTimeout || !valves.healthy() ||
        (DOOR_SENSOR_PIN >= 0 && digitalRead(DOOR_SENSOR_PIN) == HIGH)) {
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
  historyNext = (historyNext + 1) % HISTORY_SIZE;
  return preferences.putUShort("histNext", historyNext) == sizeof(uint16_t);
}

bool tokenSeen(const String& token) {
  for (uint16_t i = 0; i < HISTORY_SIZE; ++i) {
    const String path = "/history/" + String(i) + ".txt";
    if (!LittleFS.exists(path)) continue;
    File file = LittleFS.open(path, "r");
    if (!file) continue;
    const String remembered = file.readString();
    file.close();
    if (remembered == token) return true;
  }
  return false;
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

bool verifyCommand(JsonDocument& doc) {
  const String encodedSignature = doc["signature"] | "";
  if (encodedSignature.isEmpty()) return false;
#if DEV_ALLOW_UNSIGNED_COMMANDS
  if (encodedSignature == "dev-unsigned" || encodedSignature == "DEV_ONLY") return true;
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

const char* safetyCheck(int slot) {
  if (!valves.healthy() || hardTimeout) return "ACTUATOR_FAULT";
  if (DOOR_SENSOR_PIN >= 0 && digitalRead(DOOR_SENSOR_PIN) == HIGH) return "DOOR_OPEN";
  if (!configReady || operatingMode != "NORMAL") return "MACHINE_IN_MAINTENANCE";
  if (slot < 0 || slot >= SLOT_COUNT || !slots[slot].enabled) return "SLOT_EMPTY";
  return nullptr;
}

void rejectCommand(const String& token, const char* reason) {
  JsonDocument doc;
  commonFields(doc);
  doc["command_token"] = token; doc["stage"] = "REJECT"; doc["failure_code"] = reason;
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
  if (const char* reason = safetyCheck(activeSlot)) {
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
  if (!verifyCommand(doc)) { rejectCommand(token, "CMD_INVALID_SIGNATURE"); return; }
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
  if (type == "DIAGNOSTIC" && !ALLOW_DIAGNOSTIC_COMMANDS) {
    rejectCommand(token, "MACHINE_IN_MAINTENANCE"); return;
  }
  const int slot = (doc["slot_number"] | 0) - 1;
  if (const char* reason = safetyCheck(slot)) { rejectCommand(token, reason); return; }
  // Reserve a result slot and refuse to arm if durable replay protection cannot be written.
  if (!storageReady || queueTail - queueHead >= OUTBOX_SIZE - 1 || !cutoffTimer || !rememberToken(token)) {
    storageReady = false; rejectCommand(token, "ACTUATOR_FAULT"); return;
  }
  commandToken = token;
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
  if (mode != "NORMAL" && mode != "MAINTENANCE" && mode != "DISABLED") return;
  const unsigned long heartbeat = doc["heartbeat_interval_sec"] | 0UL;
  const unsigned long telemetry = doc["telemetry_interval_sec"] | 0UL;
  const unsigned long window = doc["press_window_sec"] | 0UL;
  if (!heartbeat || heartbeat > 3600 || !telemetry || telemetry > 3600 || !window || window > 3600) return;
  SlotConfig next[SLOT_COUNT] = {};
  bool seen[SLOT_COUNT] = {};
  for (JsonObject slot : doc["slots"].as<JsonArray>()) {
    const int index = (slot["slot_number"] | 0) - 1;
    const unsigned long duration = slot["actuator_run_ms"] | 0UL;
    if (index < 0 || index >= SLOT_COUNT || seen[index] || !duration || duration >= ACTUATOR_MAX_MS) return;
    seen[index] = true;
    next[index] = {slot["enabled"] | false, PUMP_RUN_MS};
  }
  for (uint8_t i = 0; i < SLOT_COUNT; ++i) if (!seen[i]) return;
  if (preferences.putUInt("cfgVersion", version) != sizeof(uint32_t)) { storageReady = false; return; }
  configurationVersion = version;
  operatingMode = mode;
  heartbeatMs = heartbeat * 1000; telemetryMs = telemetry * 1000; pressWindowMs = window * 1000;
  for (uint8_t i = 0; i < SLOT_COUNT; ++i) slots[i] = next[i];
  configReady = true;
  if (state == DeviceState::WAITING) {
    if (const char* reason = safetyCheck(activeSlot)) { rejectCommand(commandToken, reason); clearCommand(); }
  }
  Serial.printf("Configuration applied: version %lu; fixed pump duration=%lu ms\n",
                static_cast<unsigned long>(version), PUMP_RUN_MS);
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
  primeRemainingMs = 0;
}

void stopTestPump() {
  ++stopGeneration;
  stopOutputs();
  if (cutoffTimer) timerStop(cutoffTimer);
  testPumpRunning = false;
  testSlot = -1;
  resting = true;
  lastStoppedAtMs = millis();
  Serial.println("TEST pump stopped");
}

void startTestPump(uint8_t slot) {
  if (slot >= SLOT_COUNT || !testMode || testPumpRunning || valveTransition || state != DeviceState::IDLE || resting || !cutoffTimer) return;
  if (DOOR_SENSOR_PIN >= 0 && digitalRead(DOOR_SENSOR_PIN) == HIGH) {
    Serial.println("TEST blocked: door open"); return;
  }
  testTargetMs = primeActive ? std::min(primeRemainingMs, PUMP_RUN_MS) : testRunMs[slot];
  valveTransition = true;
  const bool prepared = prepareValve(slot, testTargetMs);
  valveTransition = false;
  if (!prepared) {
    cancelPrime(); Serial.println("TEST blocked: valve driver fault or invalid cycle duration"); return;
  }
  testSlot = slot;
  testStartedAtMs = millis();
  testPumpRunning = true;
  digitalWrite(LIGHT_PINS[slot], LIGHT_ON_LEVEL);
  digitalWrite(PUMP_PINS[slot], PUMP_ON_LEVEL);
  Serial.printf("TEST slot %u ON for %lu ms\n", slot + 1, testTargetMs);
}

// Exercise one lamp with all valve bits closed and every pump output OFF.
// Reuse the independent cutoff and service STOP/watchdog while waiting.
bool runTestLight(uint8_t slot, unsigned long duration) {
  if (slot >= SLOT_COUNT || !testMode || testPumpRunning || valveTransition ||
      primeActive || resting || state != DeviceState::IDLE || !cutoffTimer ||
      duration == 0 || duration > 3000 || hardTimeout || !valves.healthy()) return false;
  if (DOOR_SENSOR_PIN >= 0 && digitalRead(DOOR_SENSOR_PIN) == HIGH) return false;
  valveTransition = true;
  stopOutputs();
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

void printDriverStatus() {
  Serial.printf("DRIVER healthy=%u hardTimeout=%u timer=%u state=%u test=%u pump=%u prime=%u resting=%u transition=%u doorOpen=%u\n",
                unsigned(valves.healthy()), unsigned(hardTimeout), unsigned(cutoffTimer != nullptr),
                unsigned(state), unsigned(testMode), unsigned(testPumpRunning), unsigned(primeActive),
                unsigned(resting), unsigned(valveTransition),
                unsigned(DOOR_SENSOR_PIN >= 0 && digitalRead(DOOR_SENSOR_PIN) == HIGH));
  Serial.printf("PCF lastWritten=0x%04X lastRead=0x%04X firstFault=%s expected=0x%04X actual=0x%04X detail=%u\n",
                unsigned(valveBus.lastWritten), unsigned(valveBus.lastRead),
                valveBus.firstFault ? valveBus.firstFault : "NONE",
                unsigned(valveBus.faultWritten), unsigned(valveBus.faultRead), unsigned(valveBus.faultDetail));
  Serial.print("BUTTON raw (1=released, 0=pressed):");
  for (uint8_t i = 0; i < SLOT_COUNT; ++i)
    Serial.printf(" %u=%d", i + 1, digitalRead(BUTTON_PINS[i]));
  Serial.println();
}

bool processTestCommand(String line) {
  line.trim();
  if (valveTransition && line != "STOP" && line != "TEST OFF" && line != "SHOW") return false;
  if (line == "I2CSCAN") {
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
    if (testMode) { cancelPrime(); stopTestPump(); testMode = false; wifiTestSession = false; }
    Serial.println("TEST OFF");
  } else if (line == "STOP") {
    if (testMode) { cancelPrime(); stopTestPump(); }
  } else if (line == "TEST ON") {
    if (state != DeviceState::IDLE || testPumpRunning || primeActive || resting || !cutoffTimer) {
      Serial.println("TEST blocked: device busy or timer unavailable"); return false;
    }
    testMode = true;
    incomingCommand = "";
    stopOutputs();
    // Require release before accepting any button after entering test mode.
    for (uint8_t i = 0; i < SLOT_COUNT; ++i) {
      buttons[i] = {static_cast<uint8_t>(digitalRead(BUTTON_PINS[i])), LOW, millis(), false};
    }
    Serial.println("TEST ON: SET <slot 1-5> <ms 1-3499>, LIGHT <slot 1-5> <ms 1-3000>, PRIME <slot 1-5> <ms 1-60000>, SHOW, STOP, TEST OFF; press a physical button to test");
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
    Serial.printf("TEST %s; PRIME %s; remaining commanded ON time=%lu ms\n",
                  testMode ? "ON" : "OFF", primeActive ? "ON" : "OFF", primeRemainingMs);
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
    processTestCommand(line);
  }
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
  if (!storageReady || tokenSeen(token) || !rememberToken(token)) return;
  const String action = doc["action"] | "";
  const bool accepted = processTestCommand(action);
  if (accepted && action == "TEST ON") wifiTestSession = true;
  if (accepted && action == "TEST OFF") wifiTestSession = false;
  JsonDocument response;
  commonFields(response);
  response["command_token"] = token;
  response["accepted"] = accepted;
  response["test_mode"] = testMode;
  response["prime_active"] = primeActive;
  response["remaining_ms"] = primeRemainingMs;
  for (uint8_t i = 0; i < SLOT_COUNT; ++i) response["durations_ms"].add(testRunMs[i]);
  String encoded;
  serializeJson(response, encoded);
  // Never block on MQTT publishing with a pump ON: response is sent between pulses.
  incomingTestResponse = encoded;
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
    if (testMode) { if (!primeActive) startTestPump(i); continue; }
    if (state == DeviceState::WAITING && activeSlot == i && now - armedAtMs < pressWindowMs) startPump(true);
    else Serial.printf("Button %u ignored: no matching armed command\n", i + 1);
  }
}

void publishHealth() {
  if (!mqtt.connected() || !clockReady) return;
  if (millis() - lastHeartbeat >= heartbeatMs) {
    JsonDocument doc;
    commonFields(doc);
    doc["firmware_version"] = "scentstation-valve-revb-1.0.0";
    doc["configuration_version"] = configurationVersion;
    doc["operating_mode"] = operatingMode;
    doc["uptime_sec"] = millis() / 1000;
    String payload; serializeJson(doc, payload);
    if (publishPayload("heartbeat", payload, 0)) lastHeartbeat = millis();
  }
  if (millis() - lastTelemetry >= telemetryMs) {
    JsonDocument doc;
    commonFields(doc);
    doc["door_open"] = DOOR_SENSOR_PIN >= 0 && digitalRead(DOOR_SENSOR_PIN) == HIGH;
    doc["power_status"] = "AC";
    for (uint8_t i = 0; i < SLOT_COUNT; ++i) {
      JsonObject slot = doc["slots"].add<JsonObject>();
      slot["slot_number"] = i + 1;
      slot["actuator_status"] = "IDLE";
    }
    String payload; serializeJson(doc, payload);
    if (publishPayload("telemetry", payload, 0)) lastTelemetry = millis();
  }
}

void connectNetwork() {
  const unsigned long now = millis();
  if (WiFi.status() != WL_CONNECTED) {
    if (now - lastWifiAttempt >= 5000) { lastWifiAttempt = now; WiFi.begin(WIFI_SSID, WIFI_PASSWORD); }
    return;
  }
  if (mqtt.connected() || now - lastMqttAttempt < 2000 || !clockReady) return;
  lastMqttAttempt = now;
  if (!mqtt.connect(MQTT_HOST, MQTT_PORT)) {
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
  event["payload"]["door_sensor_present"] = DOOR_SENSOR_PIN >= 0;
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
  WiFi.mode(WIFI_STA);
#if MQTT_USE_TLS
  transport.setCACert(MQTT_ROOT_CA);
#endif
  mqtt.setId(String("machine-") + MACHINE_SERIAL);
  mqtt.setUsernamePassword(MQTT_USERNAME, MQTT_PASSWORD);
  mqtt.setCleanSession(true); // Pending commands must not survive a device reboot.
  mqtt.setConnectionTimeout(2000);
  mqtt.onMessage(readIncoming);
  setenv("TZ", "UTC0", 1); tzset();
  configTime(0, 0, "pool.ntp.org", "time.google.com");
  lastWifiAttempt = millis() - 5000;
  Serial.println("ScentStation system firmware: safe startup, all pumps and lights OFF");
  if (!storageReady) Serial.println("ERROR: durable storage unavailable; pumps disabled");
#if DEV_ALLOW_UNSIGNED_COMMANDS
  Serial.println("WARNING: unsigned development commands enabled; use only on a trusted LAN");
#endif
}

// Publish maintenance responses only with outputs OFF.
void flushTestResponse() {
  if (testPumpRunning || incomingTestResponse.isEmpty()) return;
  publishPayload("test/result", incomingTestResponse, 0);
  incomingTestResponse = "";
}

void exitTestMode() {
  cancelPrime();
  stopTestPump();
  testMode = false;
  wifiTestSession = false;
  incomingCommand = "";
}

void loop() {
  serviceDriver();
  // Customer cycle keeps its original priority and never polls the network while pumping.
  if (state == DeviceState::DISPENSING) {
    if (DOOR_SENSOR_PIN >= 0 && digitalRead(DOOR_SENSOR_PIN) == HIGH) valves.trip();
    if (hardTimeout || !valves.healthy() || millis() - pumpStartedAtMs >= slots[activeSlot].runMs) finishPump();
    else delay(1);
    return;
  }
  if (resting && millis() - lastStoppedAtMs >= RESTART_GAP_MS) resting = false;
  handleTestSerial();
  if (testMode) {
    if (wifiTestSession && (millis() - testActivityMs >= 120000 || WiFi.status() != WL_CONNECTED)) {
      exitTestMode();
      return;
    }
    if (testPumpRunning) {
      const bool doorOpen = DOOR_SENSOR_PIN >= 0 && digitalRead(DOOR_SENSOR_PIN) == HIGH;
      if (hardTimeout || !valves.healthy() || doorOpen) {
        cancelPrime(); stopTestPump();
        Serial.println("TEST aborted: hardware cutoff or door open");
      } else if (millis() - testStartedAtMs >= testTargetMs) {
        digitalWrite(PUMP_PINS[testSlot], PUMP_OFF_LEVEL);
        waitValveDelay(VALVE_TAIL_MS);
        if (hardTimeout || !valves.healthy()) { cancelPrime(); stopTestPump(); return; }
        if (primeActive) {
          primeRemainingMs -= testTargetMs;
          if (primeRemainingMs == 0) cancelPrime();
        }
        stopTestPump();
      } else delay(1);
      return;
    }
    clockReady = time(nullptr) >= 1700000000;
    if (wifiTestSession && !mqtt.connected()) { exitTestMode(); return; }
    connectNetwork();
    mqtt.poll();
    handleWifiTest();
    flushTestResponse();
    if (testPumpRunning || !testMode) return;
    if (wifiTestSession && !mqtt.connected()) { exitTestMode(); return; }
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
  if (state == DeviceState::WAITING && millis() - armedAtMs >= pressWindowMs) {
    stopOutputs(); rejectCommand(commandToken, "PRESS_TIMEOUT"); clearCommand();
  }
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
