#pragma once
#include <stdint.h>

// Rev C (same control pinout as Rev B): P00..P04 -> AHCT04 -> valves, P05 -> AHCT04 -> EXP_READY.
// Bus writes/reads a complete PCF8575 word, low byte first. Gate is GPIO14.
// No I2C operation is ever required to disable the loads.
template <class Bus, class Gate> class ValveDriver {
 public:
  static constexpr uint16_t ALL_OFF = 0xffff;
  static constexpr uint16_t READY_CLOSED = 0xffdf;

  ValveDriver(Bus& bus, Gate& gate, uint16_t inputMask = 0, uint16_t auxiliaryMask = 0)
      : bus_(bus), gate_(gate), inputMask_(inputMask), auxiliaryMask_(auxiliaryMask) {}

  bool begin() {
    gate_.disable();
    fault_ = true;
    if (!transfer(ALL_OFF) || !transfer(READY_CLOSED)) return false;
    fault_ = false;
    return true;
  }

  bool select(uint8_t slot) {
    gate_.disable();
    if (fault_ || slot >= 5) { trip(); return false; }
    // Close the previous channel before opening a new one, even with OE disabled.
    return transfer(READY_CLOSED) &&
           transfer(static_cast<uint16_t>(READY_CLOSED & ~(uint16_t(1) << slot)));
  }

  bool enable() {
    if (fault_ || !gate_.enable()) { trip(); return false; }
    return true;
  }

  bool close() {
    gate_.disable();
    // A successful close must never clear a previously latched fault.
    const bool healthy = !fault_;
    return transfer(healthy ? READY_CLOSED : ALL_OFF) && healthy;
  }

  bool check() {
    if (fault_) return false;
    return sample();
  }

  bool sample() {
    uint16_t actual = 0;
    if (!bus_.read(actual)) { trip(); return false; }
    inputs_ = actual;
    if (!fault_ && ((actual ^ shadow_) & ~inputMask_) != 0) { trip(); return false; }
    return true;
  }

  uint16_t inputs() const { return inputs_; }

  // One writer owns the whole port: auxiliary changes cannot overwrite a selected valve.
  bool setAuxiliary(uint16_t value) {
    auxiliary_ = value & auxiliaryMask_;
    return transfer(fault_ ? ALL_OFF : shadow_);
  }

  void trip() { gate_.disable(); fault_ = true; }
  bool healthy() const { return !fault_; }

 private:
  bool transfer(uint16_t value) {
    value = static_cast<uint16_t>((value & ~auxiliaryMask_) | (auxiliary_ & auxiliaryMask_) | inputMask_);
    uint16_t actual = 0;
    if (!bus_.write(value) || !bus_.read(actual) || ((actual ^ value) & ~inputMask_) != 0) {
      trip();
      return false;
    }
    shadow_ = value;
    inputs_ = actual;
    return true;
  }
  Bus& bus_;
  Gate& gate_;
  uint16_t shadow_ = ALL_OFF;
  uint16_t inputMask_ = 0;
  uint16_t auxiliaryMask_ = 0;
  uint16_t auxiliary_ = ALL_OFF;
  uint16_t inputs_ = ALL_OFF;
  bool fault_ = true;
};
