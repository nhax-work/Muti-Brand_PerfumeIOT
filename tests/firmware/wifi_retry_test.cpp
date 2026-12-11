#include "../../arduino/ScentStationValveDevice/WifiRetry.h"

using Action = WifiRetry::Action;

constexpr bool initialAttemptIsNotRestartedEveryFiveSeconds() {
  WifiRetry retry;
  if (retry.next(648, false) != Action::Begin) return false;
  for (uint32_t now = 649; now < 30648; ++now) {
    if (retry.next(now, false) != Action::None) return false;
  }
  if (retry.next(30648, false) != Action::Reconnect) return false;
  if (retry.next(60647, false) != Action::None) return false;
  return retry.next(60648, false) == Action::Reconnect;
}

constexpr bool connectedDeviceAndFreshDisconnectDoNotRestart() {
  WifiRetry retry;
  if (retry.next(0, false) != Action::Begin) return false;
  if (retry.next(40000, true) != Action::None) return false;
  if (retry.next(80000, true) != Action::None) return false;
  if (retry.next(80001, false) != Action::None) return false;
  if (retry.next(109999, false) != Action::None) return false;
  return retry.next(110000, false) == Action::Reconnect;
}

constexpr bool retriesSurviveMillisRollover() {
  WifiRetry retry;
  constexpr uint32_t start = 0xFFFFF000u;
  if (retry.next(start, false) != Action::Begin) return false;
  if (retry.next(uint32_t(start + 29999u), false) != Action::None) return false;
  return retry.next(uint32_t(start + 30000u), false) == Action::Reconnect;
}

// Compile-time behavioral tests run with the ESP32 toolchain; no board is needed.
static_assert(initialAttemptIsNotRestartedEveryFiveSeconds(), "Repeated begin or retry too early");
static_assert(connectedDeviceAndFreshDisconnectDoNotRestart(), "Connected/loss retry regression");
static_assert(retriesSurviveMillisRollover(), "millis rollover retry regression");
