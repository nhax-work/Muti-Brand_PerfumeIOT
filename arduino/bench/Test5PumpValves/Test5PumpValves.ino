#include <Arduino.h>

// Chỉ dùng cho bàn thử breadboard. Chọn slot bằng Serial để mô phỏng cấp lượt.
// Module MOSFET phải kích HIGH và có mức mặc định LOW khi ESP32 reset.
constexpr bool ENABLE_LOADS = false;  // Chỉ khóa bơm và van. Đèn vẫn hoạt động để kiểm tra dây.
constexpr uint8_t SLOT_COUNT = 5;
constexpr uint8_t BUTTON_PINS[SLOT_COUNT] = {27, 34, 35, 36, 39};  // 36 = VP, 39 = VN.
constexpr uint8_t PUMP_PINS[SLOT_COUNT] = {25, 18, 19, 21, 22};
constexpr uint8_t VALVE_PINS[SLOT_COUNT] = {26, 23, 32, 33, 13};
// Dùng GPIO16/17 cho đèn bàn thử, để PCF8575 rời bus. GPIO2 phải giữ LOW khi nạp code.
constexpr uint8_t LIGHT_PINS[SLOT_COUNT] = {16, 17, 14, 4, 2};

constexpr unsigned long DEBOUNCE_MS = 30;
constexpr unsigned long VALVE_LEAD_MS = 150;  // Mốc thử. Xác nhận van mở thật trước khi cho bơm chạy.
constexpr unsigned long PUMP_MS = 500;
constexpr unsigned long VALVE_TAIL_MS = 100;
constexpr unsigned long REST_MS = 500;
constexpr unsigned long PRESS_WINDOW_MS = 60000;
static_assert(VALVE_LEAD_MS + PUMP_MS + VALVE_TAIL_MS <= 800,
              "Chu ky thu khong duoc qua 800 ms");

enum class Phase { Idle, Armed, OpeningValve, Pumping, ClosingValve, Resting };

struct ButtonState {
  uint8_t raw;
  uint8_t stable;
  unsigned long changedAt;
};

ButtonState buttons[SLOT_COUNT];
Phase phase = Phase::Idle;
uint8_t activeSlot = 0;
unsigned long phaseStartedAt = 0;

void driveLoad(uint8_t pin, bool on) {
  digitalWrite(pin, ENABLE_LOADS && on ? HIGH : LOW);
}

void initOffOutput(uint8_t pin) {
  digitalWrite(pin, LOW);
  pinMode(pin, OUTPUT);
  digitalWrite(pin, LOW);
}

void advanceCycle(unsigned long now) {
  const unsigned long elapsed = now - phaseStartedAt;
  switch (phase) {
    case Phase::Idle:
      return;
    case Phase::Armed:
      if (elapsed < PRESS_WINDOW_MS) return;
      digitalWrite(LIGHT_PINS[activeSlot], LOW);
      phase = Phase::Idle;
      Serial.println("Het 60 giay. Gui lai so cum de thu tiep.");
      break;
    case Phase::OpeningValve:
      if (elapsed < VALVE_LEAD_MS) return;
      driveLoad(PUMP_PINS[activeSlot], true);
      phase = Phase::Pumping;
      Serial.printf("Cum %u: bat bom\n", unsigned(activeSlot + 1));
      break;
    case Phase::Pumping:
      if (elapsed < PUMP_MS) return;
      driveLoad(PUMP_PINS[activeSlot], false);
      phase = Phase::ClosingValve;
      Serial.printf("Cum %u: tat bom\n", unsigned(activeSlot + 1));
      break;
    case Phase::ClosingValve:
      if (elapsed < VALVE_TAIL_MS) return;
      driveLoad(VALVE_PINS[activeSlot], false);
      phase = Phase::Resting;
      Serial.printf("Cum %u: dong van\n", unsigned(activeSlot + 1));
      break;
    case Phase::Resting:
      if (elapsed < REST_MS) return;
      phase = Phase::Idle;
      break;
  }
  phaseStartedAt = now;
}

void readSlotCommand(unsigned long now) {
  const int command = Serial.read();
  if (command < '1' || command > '5') return;
  if (phase != Phase::Idle && phase != Phase::Armed) {
    Serial.println("Cum dang chay hoac dang nghi. Gui lai so cum sau khi ket thuc.");
    return;
  }

  if (phase == Phase::Armed) digitalWrite(LIGHT_PINS[activeSlot], LOW);
  activeSlot = command - '1';
  // Chỉ nhận lần nhấn mới sau khi nút đã ở mức nhả ổn định.
  buttons[activeSlot] = {uint8_t(digitalRead(BUTTON_PINS[activeSlot])), LOW, now};
  digitalWrite(LIGHT_PINS[activeSlot], HIGH);
  phase = Phase::Armed;
  phaseStartedAt = now;
  Serial.printf("Nut %u sang. Nhan dung nut trong 60 giay.\n", unsigned(activeSlot + 1));
}

void setup() {
  for (uint8_t i = 0; i < SLOT_COUNT; ++i) {
    initOffOutput(PUMP_PINS[i]);
    initOffOutput(VALVE_PINS[i]);
    initOffOutput(LIGHT_PINS[i]);

    // GPIO34/35/36/39 cần điện trở kéo lên 3V3 bên ngoài.
    pinMode(BUTTON_PINS[i], i == 0 ? INPUT_PULLUP : INPUT);
    // Cần nhận mức HIGH ổn định trước khi chấp nhận lần nhấn đầu tiên.
    buttons[i] = {uint8_t(digitalRead(BUTTON_PINS[i])), LOW, millis()};
  }
  Serial.begin(115200);
  Serial.println(ENABLE_LOADS ? "TEST BOM + VAN: co dieu khien tai"
                             : "TEST KHO: den hoat dong, bom va van giu LOW");
  Serial.println("Gui mot so 1-5 de bat den va cho phep nut cua cum do.");
}

void loop() {
  const unsigned long now = millis();
  advanceCycle(now);
  readSlotCommand(now);

  for (uint8_t i = 0; i < SLOT_COUNT; ++i) {
    ButtonState &button = buttons[i];
    const uint8_t level = digitalRead(BUTTON_PINS[i]);
    if (level != button.raw) {
      button.raw = level;
      button.changedAt = now;
    }
    if (button.raw == button.stable || now - button.changedAt < DEBOUNCE_MS) continue;
    button.stable = button.raw;
    if (button.stable == HIGH) continue;

    if (phase != Phase::Armed || i != activeSlot) {
      Serial.printf("Nut %u: bo qua, chua duoc cap luot\n", unsigned(i + 1));
      continue;
    }
    digitalWrite(LIGHT_PINS[i], LOW);
    driveLoad(VALVE_PINS[i], true);
    phase = Phase::OpeningValve;
    phaseStartedAt = now;
    Serial.printf("Cum %u: mo van\n", unsigned(i + 1));
  }
}
