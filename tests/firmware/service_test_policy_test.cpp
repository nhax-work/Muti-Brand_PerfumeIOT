#include "../../arduino/ScentStationValveDevice/ServiceTestPolicy.h"
constexpr bool leasedService() {
  ServiceTestLease lease;
  if (lease.active() || lease.open(0, 0) || lease.accept(1, 0)) return false;
  if (!lease.open(1, 0xfffffff0U) || lease.open(2, 0)) return false;
  if (lease.accept(1, 0) || lease.expired(uint32_t(0xfffffff0U + 7999U))) return false;
  if (!lease.expired(uint32_t(0xfffffff0U + 8000U))) return false;
  if (lease.accept(2, uint32_t(0xfffffff0U + 8000U))) return false;
  if (!lease.accept(2, uint32_t(0xfffffff0U + 8000U), true)) return false;
  lease.clear();
  if (!lease.open(10, 100) || !lease.accept(12, 200)) return false;
  if (lease.accept(11, 300) || lease.expired(8199) || !lease.expired(8200)) return false;
  lease.clear();
  return !lease.active() && !lease.accept(13, 9000);
}
static_assert(leasedService(), "Service lease rejects replay, cannot revive after expiry, supports STOP and millis rollover");
static_assert(ServiceTestLease::MAX_PRIME_MS == 60000, "PRIME supports at most 60 seconds of uninterrupted ON time");

constexpr bool persistentModeWithPausedControl() {
  ServiceTestLease lease;
  if (!lease.open(1, 100) || !lease.expired(8100)) return false;
  lease.pause();
  if (!lease.active() || !lease.paused() || lease.accept(2, 9000)) return false;
  if (lease.resume(1, 9000) || !lease.accept(2, 9000, true)) return false;
  if (lease.resume(2, 9000) || !lease.resume(3, 9000)) return false;
  if (lease.paused() || lease.expired(9000) || lease.accept(3, 9001)) return false;
  if (!lease.accept(4, 9001) || !lease.expired(17001)) return false;
  lease.pause();
  lease.clear();
  return !lease.active() && !lease.paused() && !lease.resume(5, 18000);
}
static_assert(persistentModeWithPausedControl(), "Expired control stops loads but retains TEST ownership; only a fresh heartbeat restores control");
