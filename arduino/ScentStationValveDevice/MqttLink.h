#pragma once
#include <stdint.h>

// MQTT link timing only; never touches the network or actuators.
// MqttClient::connect() blocks the loop for seconds, so the schedule decides when that is safe.
class MqttLink {
 public:
  // ArduinoMqttClient pings every interval and drops the link after two silent ones.
  static constexpr uint32_t KEEPALIVE_MS = 15000;
  static constexpr uint32_t DEAD_LINK_MS = KEEPALIVE_MS * 2;
  static constexpr uint32_t RETRY_MS = 2000;
  static constexpr uint32_t REPLY_TIMEOUT_MS = 2000;
  // TLS only: the library defaults (30 s TCP, 120 s handshake) would stall recovery.
  static constexpr uint32_t TLS_CONNECT_MS = 10000;
  static constexpr uint32_t TLS_HANDSHAKE_SEC = 10;

  // While a paid customer may press the button, blocking would swallow the press. The broker
  // already has the ACK by then and the result is durable, so reconnecting can wait.
  static constexpr bool mayBlock(bool awaitingPress) { return !awaitingPress; }

  constexpr bool connectDue(uint32_t now, bool connected, bool clockReady, bool awaitingPress) const {
    return !connected && clockReady && mayBlock(awaitingPress) &&
           (!attempted_ || uint32_t(now - lastAttemptEnd_) >= RETRY_MS);
  }

  // Counted from the end of an attempt: buttons, doors and Serial get served in between.
  constexpr void attemptFinished(uint32_t now) {
    attempted_ = true;
    lastAttemptEnd_ = now;
  }

 private:
  bool attempted_ = false;
  uint32_t lastAttemptEnd_ = 0;
};
