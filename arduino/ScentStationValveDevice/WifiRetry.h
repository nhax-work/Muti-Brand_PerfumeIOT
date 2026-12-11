#pragma once
#include <stdint.h>

// Retry scheduling only; never waits for Wi-Fi or changes actuator state.
class WifiRetry {
 public:
  enum class Action { None, Begin, Reconnect };
  static constexpr uint32_t RETRY_MS = 30000;

  constexpr Action next(uint32_t now, bool connected) {
    if (connected) {
      started_ = true;
      lastAttempt_ = now;
      return Action::None;
    }
    if (!started_) {
      started_ = true;
      lastAttempt_ = now;
      return Action::Begin;
    }
    if (uint32_t(now - lastAttempt_) < RETRY_MS) return Action::None;
    lastAttempt_ = now;
    return Action::Reconnect;
  }

 private:
  bool started_ = false;
  uint32_t lastAttempt_ = 0;
};
