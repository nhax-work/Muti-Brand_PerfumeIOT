#pragma once
#include <stdint.h>

// Only signed managed service frames can renew this short lease. It is not the
// customer cutoff, which remains 3500 ms for every normal/one-shot cycle.
class ServiceTestLease {
 public:
  static constexpr uint32_t LEASE_MS = 8000;
  static constexpr uint32_t MAX_PRIME_MS = 60000;
  constexpr bool open(uint32_t sequence, uint32_t now) {
    if (active_ || sequence == 0) return false;
    active_ = true; paused_ = false; sequence_ = sequence; renewedAt_ = now;
    return true;
  }
  constexpr bool accept(uint32_t sequence, uint32_t now, bool stop = false) {
    if (!active_ || sequence <= sequence_ || (!stop && expired(now))) return false;
    sequence_ = sequence;
    if (!stop) renewedAt_ = now;
    return true;
  }
  constexpr bool expired(uint32_t now) const {
    return active_ && (paused_ || uint32_t(now - renewedAt_) >= LEASE_MS);
  }
  constexpr void pause() { if (active_) paused_ = true; }
  constexpr bool paused() const { return paused_; }
  // A fresh signed heartbeat restores control, never a saved/queued pump operation.
  constexpr bool resume(uint32_t sequence, uint32_t now) {
    if (!active_ || !paused_ || sequence <= sequence_) return false;
    paused_ = false; sequence_ = sequence; renewedAt_ = now;
    return true;
  }
  constexpr bool active() const { return active_; }
  constexpr uint32_t sequence() const { return sequence_; }
  constexpr void clear() { active_ = false; paused_ = false; }
 private:
  bool active_ = false;
  bool paused_ = false;
  uint32_t sequence_ = 0;
  uint32_t renewedAt_ = 0;
};
