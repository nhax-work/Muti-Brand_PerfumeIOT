#include "../../arduino/ScentStationValveDevice/MqttLink.h"

static_assert(MqttLink::DEAD_LINK_MS == 30000, "A silent broker is noticed within 30 s");
// The broker drops a client after 1.5 keepalives; the loop must ping well inside that.
static_assert(MqttLink::REPLY_TIMEOUT_MS * 2 < MqttLink::KEEPALIVE_MS, "A slow reply must not miss a ping");
static_assert(MqttLink::TLS_HANDSHAKE_SEC * 1000 + MqttLink::TLS_CONNECT_MS + MqttLink::REPLY_TIMEOUT_MS +
                  MqttLink::RETRY_MS < 60000,
              "One hung attempt still leaves room for the 60 s recovery target (NFR-REL-04)");

constexpr bool connectsAtOnceThenRetriesAfterEachAttempt() {
  MqttLink link;
  if (!link.connectDue(0, false, true, false)) return false;
  // The attempt started at 0 and blocked for 5 s.
  link.attemptFinished(5000);
  if (link.connectDue(5000, false, true, false) || link.connectDue(6999, false, true, false)) return false;
  return link.connectDue(7000, false, true, false);
}
static_assert(connectsAtOnceThenRetriesAfterEachAttempt(), "Retry gap must start after a blocking attempt");

constexpr bool neverConnectsWhenOnlineOrWithoutClock() {
  MqttLink link;
  return !link.connectDue(9000, true, true, false) && !link.connectDue(9000, false, false, false);
}
static_assert(neverConnectsWhenOnlineOrWithoutClock(), "No attempt while connected or before NTP");

constexpr bool customerPressWindowIsNeverBlocked() {
  MqttLink link;
  link.attemptFinished(1000);
  for (uint32_t now = 1000; now <= 61000; now += 100) {
    if (link.connectDue(now, false, true, true)) return false;
  }
  // Pressed or timed out: reconnect immediately so the stored result reaches the server.
  return link.connectDue(61001, false, true, false) && !MqttLink::mayBlock(true) && MqttLink::mayBlock(false);
}
static_assert(customerPressWindowIsNeverBlocked(), "Reconnecting must never swallow a paid button press");

constexpr bool survivesMillisRollover() {
  MqttLink link;
  constexpr uint32_t end = 0xFFFFFF00u;
  link.attemptFinished(end);
  return !link.connectDue(uint32_t(end + 1999u), false, true, false) &&
         link.connectDue(uint32_t(end + 2000u), false, true, false);
}
static_assert(survivesMillisRollover(), "millis rollover retry regression");
