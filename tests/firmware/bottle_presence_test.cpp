#include "../../arduino/ScentStationValveDevice/BottlePresence.h"
using Monitor = BottlePresenceMonitor;
using State = Monitor::State;

constexpr bool independentBottles() {
  Monitor monitor;
  if (monitor.state(0, 0) != State::Unknown || monitor.seen()) return false;
  monitor.sample(0xffff, true, 0);
  monitor.sample(0xffff, true, 99);
  if (monitor.state(0, 99) != State::Unknown) return false;
  monitor.sample(0xffff, true, 100);
  for (uint8_t i = 0; i < 5; ++i) {
    if (monitor.state(i, 100) != State::Absent) return false;
  }
  for (uint8_t i = 0; i < 5; ++i) {
    const auto word = uint16_t(0xffff & ~(uint16_t(1) << (9 + i)));
    const uint32_t now = 110 + i * 110;
    monitor.sample(word, true, now);
    if (monitor.state(i, now) != State::Unknown) return false;
    monitor.sample(word, true, now + 100);
    if (monitor.state(i, now + 100) != State::Present) return false;
    for (uint8_t j = 0; j < 5; ++j)
      if (j != i && monitor.state(j, now + 100) != State::Absent) return false;
  }
  return monitor.state(5, 650) == State::Unknown;
}
static_assert(independentBottles(), "P11..P15 are five independent active-LOW contacts");

constexpr bool faultsAndBounce() {
  Monitor monitor;
  monitor.sample(0, true, 0);
  monitor.sample(0, true, 100);
  if (monitor.state(0, 100) != State::Present) return false;
  monitor.sample(0x200, true, 110);
  monitor.sample(0, true, 120);
  monitor.sample(0, true, 219);
  if (monitor.state(0, 219) != State::Unknown) return false;
  monitor.sample(0, true, 220);
  if (monitor.state(0, 220) != State::Present) return false;
  monitor.sample(0, false, 230);
  if (monitor.state(0, 230) != State::Unknown) return false;
  monitor.sample(0, true, 240);
  if (monitor.state(0, 240) != State::Unknown) return false;
  monitor.sample(0, true, 340);
  if (monitor.state(0, 340) != State::Present || monitor.state(0, 441) != State::Unknown) return false;
  monitor.sample(0, true, 441);
  return monitor.state(0, 441) == State::Unknown;
}
static_assert(faultsAndBounce(), "Debounce, invalid reads, stale samples and recovery stay UNKNOWN");

constexpr bool wrapAndDisabled() {
  Monitor monitor;
  monitor.sample(0, true, 0xfffffff0);
  monitor.sample(0, true, 0x54);
  if (monitor.state(4, 0x54) != State::Present || monitor.age(0x60) != 12) return false;
  Monitor disabled(false);
  disabled.sample(0, true, 0);
  disabled.sample(0, true, 100);
  return !disabled.valid(100) && disabled.state(0, 100) == State::Unknown;
}
static_assert(wrapAndDisabled(), "millis rollover and disabled installation");
