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
