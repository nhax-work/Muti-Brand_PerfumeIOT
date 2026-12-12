#pragma once
#include <stdint.h>

class DoorAlarm {
 public:
  constexpr explicit DoorAlarm(uint8_t count = 1, uint8_t enabledMask = 3)
      : count_(count == 2 ? 2 : 1), enabledMask_(enabledMask & ((1U << count_) - 1)) {}
  constexpr void sample(bool open, bool valid, uint32_t now) {
    sampleDoor(0, open, valid, now);
  }
  constexpr void sampleDoor(uint8_t door, bool open, bool valid, uint32_t now) {
    if (!enabled(door)) return;
    if (!valid) { open_[door] = true; raw_[door] = true; changed_[door] = now; return; }
    if (open != raw_[door]) { raw_[door] = open; changed_[door] = now; }
    if (uint32_t(now - changed_[door]) >= 30) open_[door] = raw_[door];
  }
  constexpr void allow(uint32_t now, uint32_t duration) {
    started_ = now; duration_ = duration <= 120000 ? duration : 0;
  }
  constexpr void revoke() { duration_ = 0; }
  constexpr bool authorized(uint32_t now) const { return duration_ && uint32_t(now - started_) < duration_; }
  constexpr bool enabled(uint8_t door) const { return door < count_ && (enabledMask_ & (1U << door)); }
  constexpr bool isOpen(uint8_t door) const { return enabled(door) && open_[door]; }
  constexpr uint8_t openMask() const { return ((open_[0] ? 1 : 0) | (count_ == 2 && open_[1] ? 2 : 0)) & enabledMask_; }
  constexpr bool open() const { return openMask() != 0; }
  // TEST silences only the sound; contact states and web authorization stay real.
  constexpr bool alarm(uint32_t now, bool testMode = false) const {
    return !testMode && open() && !authorized(now);
  }
 private:
  uint8_t count_;
  uint8_t enabledMask_;
  bool open_[2] = {true, true};
  bool raw_[2] = {true, true};
  uint32_t changed_[2] = {0, 0};
  uint32_t started_ = 0;
  uint32_t duration_ = 0;
};
