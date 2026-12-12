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
static_assert(!doorBlocksActuation(true, true) && !doorBlocksActuation(true, false),
              "An explicit TEST session may run with either door state");
static_assert(doorBlocksActuation(false, true) && !doorBlocksActuation(false, false),
              "Leaving TEST immediately restores the ordinary door interlock");
constexpr Eligibility openCustomer{true, false, true, true, Mode::Normal, true, true, true};
constexpr Eligibility openDiagnostic{true, false, true, true, Mode::Maintenance, true, true, true};
static_assert(openCustomer.check(false) == Refusal::DoorOpen && openDiagnostic.check(true) == Refusal::DoorOpen,
              "Service TEST policy does not permit open-door paid or diagnostic commands");
