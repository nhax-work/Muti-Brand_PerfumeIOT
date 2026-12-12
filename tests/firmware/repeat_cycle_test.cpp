#include "../../arduino/ScentStationValveDevice/RepeatCycle.h"

constexpr bool repeatedPulses() {
  RepeatCycle cycle;
  if (cycle.active() || cycle.running() || cycle.completed() || cycle.startPulse(0) || cycle.completePulse(0)) return false;
  for (uint8_t slot = 0; slot < 5; ++slot) {
    const uint32_t duration = slot == 0 ? 100 : 250;
    if (!cycle.arm(slot, duration, 0) || cycle.slot() != slot || cycle.duration() != duration || cycle.completed()) return false;
    uint32_t now = 0;
    for (uint32_t count = 1; count <= 10; ++count) {
      if (!cycle.ready(now) || !cycle.startPulse(now) || !cycle.running()) return false;
      if (cycle.startPulse(now) || cycle.arm(1, 300, now)) return false;
      if (cycle.completed() != count - 1) return false;
      now += duration;
      if (!cycle.completePulse(now) || cycle.completed() != count || cycle.running()) return false;
      if (cycle.completePulse(now) || cycle.ready(now + 499) || cycle.startPulse(now + 499)) return false;
      now += 500;
    }
    cycle.stop();
    if (cycle.active() || cycle.ready(now) || cycle.completed() != 10) return false;
  }
  return true;
}
constexpr bool stopsAndRollover() {
  RepeatCycle cycle;
  if (cycle.arm(5, 100, 0) || cycle.arm(0, 0, 0) || cycle.arm(0, 3500, 0)) return false;
  if (!cycle.arm(4, 3499, 0xfffffff0U) || !cycle.startPulse(0xfffffff0U)) return false;
  cycle.stop(); // An interrupted first pulse must not count or resume.
  if (cycle.completePulse(50) || cycle.ready(5000) || cycle.completed() != 0) return false;
  if (!cycle.arm(2, 1, 0xfffffff0U) || !cycle.startPulse(0xfffffff0U) || !cycle.completePulse(0xfffffff1U)) return false;
  if (cycle.ready(uint32_t(0xfffffff1U + 499U)) || !cycle.ready(uint32_t(0xfffffff1U + 500U))) return false;
  if (!cycle.startPulse(uint32_t(0xfffffff1U + 500U))) return false;
  cycle.stop(); // STOP during a later pulse preserves only previously completed pulses.
  if (cycle.completed() != 1 || cycle.running() || cycle.startPulse(10000) || cycle.completePulse(10001)) return false;
  return cycle.arm(0, 100, 10000) && cycle.completed() == 0 && cycle.duration() == 100;
}
static_assert(repeatedPulses(), "Each slot repeats its duration, counts exactly once per completed pulse, and rests 500 ms");
static_assert(stopsAndRollover(), "STOP never counts an unfinished pulse or resumes; validation and millis rollover remain safe");

constexpr bool repeatCommands() {
  RepeatCommand command;
  if (!parseRepeatCommand("REPEAT 1", command) || command.slot != 0 || command.durationMs) return false;
  if (!parseRepeatCommand("REPEAT 5 250", command) || command.slot != 4 || command.durationMs != 250) return false;
  if (!parseRepeatCommand("REPEAT 2 1", command) || command.durationMs != 1) return false;
  if (!parseRepeatCommand("REPEAT 3 3499", command) || command.durationMs != 3499) return false;
  const char* bad[] = {nullptr, "", "REPEAT", "REPEAT 0", "REPEAT 6", "REPEAT 11",
    "REPEAT 1 ", "REPEAT 1 0", "REPEAT 1 -1", "REPEAT 1 3500", "REPEAT 1 60000",
    "REPEAT 1 429496729600", "REPEAT 1 0.2", "REPEAT 1 250 STOP", "REPEAT 1 250x"};
  for (const char* text : bad) if (parseRepeatCommand(text, command)) return false;
  RepeatCycle cycle;
  return parseRepeatCommand("REPEAT 4 200", command) &&
    cycle.arm(command.slot, command.durationMs, 0) && cycle.duration() == 200;
}
static_assert(repeatCommands(), "USB/MQTT accept an optional 1..3499 ms pulse, reject malformed or overflowing values, and preserve slot defaults");
