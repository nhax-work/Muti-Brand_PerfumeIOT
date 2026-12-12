#pragma once
#include <stdint.h>

namespace PumpTiming {
constexpr uint32_t DEFAULT_RUN_MS = 100;
constexpr uint32_t MAX_CYCLE_MS = 3500;

// Config from an older backend must not silently restore its former global 2000 ms value.
// Version 1 opts into per-slot timing. NULL/missing uses the board default; explicit zero is invalid.
// A zero result means reject the entire configuration atomically.
constexpr uint32_t resolve(uint32_t requested, bool perSlot, uint32_t lead, uint32_t tail,
                           bool useBoardDefault = false) {
  if (lead > 1000 || tail > 1000) return 0;
  if (!useBoardDefault && (!requested || requested >= MAX_CYCLE_MS)) return 0;
  const uint32_t run = perSlot && !useBoardDefault ? requested : DEFAULT_RUN_MS;
  return run < MAX_CYCLE_MS - lead - tail ? run : 0;
}
}
