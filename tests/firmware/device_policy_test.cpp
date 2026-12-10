#include "../../arduino/ScentStationValveDevice/DevicePolicy.h"
using namespace DevicePolicy;

constexpr bool checks() {
  Eligibility state{true, false, false, true, Mode::Normal, true, true, true};
  if (state.check(false) != Refusal::None || state.check(true) != Refusal::None) return false;
  state.mode = Mode::Maintenance;
  state.salesEnabled = false;
  if (state.check(false) != Refusal::MachineUnavailable || state.check(true) != Refusal::None) return false;
  state.diagnosticEnabled = false;
  if (state.check(true) != Refusal::SlotUnavailable) return false;
  state.diagnosticEnabled = true;
  state.mode = Mode::Disabled;
  if (state.check(true) != Refusal::MachineUnavailable) return false;
  state.mode = Mode::Maintenance;
  state.configReady = false;
  if (state.check(true) != Refusal::MachineUnavailable) return false;
  state.configReady = true;
  state.doorOpen = true;
  if (state.check(true) != Refusal::DoorOpen) return false;
  state.driverHealthy = false;
  if (state.check(true) != Refusal::ActuatorFault) return false;
  state.driverHealthy = true;
  state.hardTimeout = true;
  if (state.check(true) != Refusal::ActuatorFault) return false;
  state.hardTimeout = false;
  state.doorOpen = false;
  state.slotValid = false;
  return state.check(true) == Refusal::SlotUnavailable;
}
static_assert(checks(), "Diagnostics must preserve the hardware/door/config gates and sales isolation");
static_assert(!allowDevelopmentSignature(true, true), "Unsigned diagnostics must never run automatically");
static_assert(allowDevelopmentSignature(false, true), "Existing LAN development customer flow is preserved");
static_assert(!allowDevelopmentSignature(false, false), "Production commands require signatures");
static_assert(driverFaulted(false, false) && driverFaulted(true, true) && !driverFaulted(true, false),
              "Cloud fault status follows the shared driver and cutoff");
