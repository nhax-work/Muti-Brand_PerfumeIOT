#pragma once
#include <stdint.h>

// P11..P15 (bits 9..13): NO -> input, COM -> GND; input latch must stay HIGH.
class BottlePresenceMonitor {
 public:
  enum class State { Present, Absent, Unknown };
  static constexpr uint8_t COUNT = 5;
  static constexpr uint16_t INPUT_MASK = 0x3e00;
  static constexpr uint32_t SAMPLE_MS = 25;
  static constexpr uint32_t DEBOUNCE_MS = 100;
  static constexpr uint32_t MAX_AGE_MS = 100;

  explicit constexpr BottlePresenceMonitor(bool enabled = true) : enabled_(enabled) {}
  constexpr bool enabled() const { return enabled_; }
  constexpr void sample(uint16_t word, bool valid, uint32_t now) {
    const bool continuous = valid_ && uint32_t(now - sampledAt_) <= MAX_AGE_MS;
    if (!valid) { valid_ = false; return; }
    for (uint8_t i = 0; i < COUNT; ++i) {
      const bool high = (word & (uint16_t(1) << (9 + i))) != 0;
      if (!continuous || high != rawHigh_[i]) {
        changedAt_[i] = now;
        rawHigh_[i] = high;
        stable_[i] = State::Unknown;
      }
      if (uint32_t(now - changedAt_[i]) >= DEBOUNCE_MS)
        stable_[i] = high ? State::Absent : State::Present;
    }
    sampledAt_ = now;
    valid_ = true;
    seen_ = true;
  }
  constexpr bool valid(uint32_t now) const {
    return enabled_ && valid_ && uint32_t(now - sampledAt_) <= MAX_AGE_MS;
  }
  constexpr State state(uint8_t slot, uint32_t now) const {
    return slot < COUNT && valid(now) ? stable_[slot] : State::Unknown;
  }
  constexpr uint32_t age(uint32_t now) const { return uint32_t(now - sampledAt_); }
  constexpr bool seen() const { return seen_; }
  static constexpr const char* name(State state) {
    return state == State::Present ? "PRESENT" : state == State::Absent ? "ABSENT" : "UNKNOWN";
  }
 private:
  bool enabled_;
  bool seen_ = false;
  bool valid_ = false;
  uint32_t sampledAt_ = 0;
  bool rawHigh_[COUNT] = {true,true,true,true,true};
  State stable_[COUNT] = {State::Unknown,State::Unknown,State::Unknown,State::Unknown,State::Unknown};
  uint32_t changedAt_[COUNT] = {};
};
