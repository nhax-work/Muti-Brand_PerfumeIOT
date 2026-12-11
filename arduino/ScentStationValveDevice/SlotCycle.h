#pragma once
#include <stdint.h>

// One physical press, one selected slot, one run; finishing never enables free button tests.
class SlotCycle {
 public:
  enum class Phase { Off, Waiting, Running, Finished };
  static constexpr uint32_t PRESS_WINDOW_MS = 60000;

  constexpr bool arm(uint8_t slot, uint32_t duration, uint32_t now) {
    if (slot >= 5 || duration == 0 || duration >= 3500 || waiting() || running()) return false;
    slot_ = slot;
    duration_ = duration;
    armedAt_ = now;
    phase_ = Phase::Waiting;
    return true;
  }
  constexpr bool expired(uint32_t now) const {
    return waiting() && uint32_t(now - armedAt_) >= PRESS_WINDOW_MS;
  }
  constexpr bool press(uint8_t slot, uint32_t now) {
    if (!waiting() || slot != slot_ || expired(now)) return false;
    phase_ = Phase::Running;
    return true;
  }
  constexpr void finish() { if (enabled()) phase_ = Phase::Finished; }
  constexpr void clear() { phase_ = Phase::Off; }
  constexpr bool enabled() const { return phase_ != Phase::Off; }
  constexpr bool waiting() const { return phase_ == Phase::Waiting; }
  constexpr bool running() const { return phase_ == Phase::Running; }
  constexpr uint8_t slot() const { return slot_; }
  constexpr uint32_t duration() const { return duration_; }
  constexpr const char* phaseName() const {
    switch (phase_) {
      case Phase::Waiting: return "WAITING";
      case Phase::Running: return "RUNNING";
      case Phase::Finished: return "FINISHED";
      default: return "OFF";
    }
  }
 private:
  Phase phase_ = Phase::Off;
  uint8_t slot_ = 0;
  uint32_t duration_ = 0;
  uint32_t armedAt_ = 0;
};
