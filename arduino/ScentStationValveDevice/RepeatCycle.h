#pragma once
#include <stdint.h>
#include "PumpTiming.h"

// A local test session snapshots one slot's configured duration. Only a fully
// completed pulse is counted; STOP preserves the last count for SHOW.
class RepeatCycle {
 public:
  static constexpr uint32_t REST_MS = 500;
  constexpr bool arm(uint8_t slot, uint32_t duration, uint32_t now) {
    if (active_ || slot >= 5 || duration == 0 || duration >= PumpTiming::MAX_CYCLE_MS) return false;
    slot_ = slot;
    duration_ = duration;
    completed_ = 0;
    active_ = true;
    running_ = false;
    stoppedAt_ = now - REST_MS; // First pulse can start immediately.
    return true;
  }
  constexpr bool ready(uint32_t now) const {
    return active_ && !running_ && uint32_t(now - stoppedAt_) >= REST_MS;
  }
  constexpr bool startPulse(uint32_t now) {
    if (!ready(now)) return false;
    running_ = true;
    return true;
  }
  constexpr bool completePulse(uint32_t now) {
    if (!active_ || !running_) return false;
    ++completed_;
    running_ = false;
    stoppedAt_ = now;
    if (completed_ == UINT64_MAX) active_ = false; // Never wrap the count.
    return true;
  }
  constexpr void stop() { active_ = false; running_ = false; }
  constexpr bool active() const { return active_; }
  constexpr bool running() const { return running_; }
  constexpr uint8_t slot() const { return slot_; }
  constexpr uint32_t duration() const { return duration_; }
  constexpr uint64_t completed() const { return completed_; }
 private:
  bool active_ = false;
  bool running_ = false;
  uint8_t slot_ = 0;
  uint32_t duration_ = 0;
  uint32_t stoppedAt_ = 0;
  uint64_t completed_ = 0;
};
