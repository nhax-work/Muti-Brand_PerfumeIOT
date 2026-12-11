#include "../../arduino/ScentStationValveDevice/SlotCycle.h"

constexpr bool oneShot() {
  SlotCycle cycle;
  if (cycle.enabled() || cycle.press(0, 0)) return false;
  for (uint8_t slot = 0; slot < 5; ++slot) {
    if (!cycle.arm(slot, 2000, 100)) return false;
    for (uint8_t wrong = 0; wrong < 5; ++wrong)
      if (wrong != slot && cycle.press(wrong, 200)) return false;
    if (!cycle.waiting()) return false;
    if (!cycle.press(slot, 201) || !cycle.running()) return false;
    if (cycle.press(slot, 202) || cycle.arm(slot, 1000, 202)) return false;
    cycle.finish();
    if (!cycle.enabled() || cycle.running() || cycle.waiting() || cycle.press(slot, 203)) return false;
  }
  cycle.clear();
  return !cycle.enabled();
}
constexpr bool deadlineAndCancel() {
  SlotCycle cycle;
  if (cycle.arm(5, 1000, 0) || cycle.arm(0, 0, 0) || cycle.arm(0, 3500, 0)) return false;
  if (!cycle.arm(0, 3499, 0xfffffff0U)) return false;
  if (cycle.expired(uint32_t(0xfffffff0U + 59999U))) return false;
  if (!cycle.expired(uint32_t(0xfffffff0U + 60000U))) return false;
  if (cycle.press(0, uint32_t(0xfffffff0U + 60000U))) return false;
  cycle.finish(); // STOP or timeout must not re-enable arbitrary button tests.
  if (!cycle.enabled() || cycle.press(0, 0)) return false;
  if (!cycle.arm(4, 1, 20) || cycle.slot() != 4 || cycle.duration() != 1) return false;
  cycle.finish();
  return !cycle.press(4, 21) && cycle.enabled();
}
static_assert(oneShot(), "Each selected slot must consume exactly one correct physical press");
static_assert(deadlineAndCancel(), "Timeout, cancellation, duration validation and millis rollover must be safe");
