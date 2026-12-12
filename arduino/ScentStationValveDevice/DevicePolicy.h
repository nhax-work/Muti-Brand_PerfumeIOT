#pragma once

// Pure policy shared by the firmware and compile-time safety tests.
namespace DevicePolicy {
enum class Mode { Normal, Maintenance, Disabled };
enum class Refusal { None, ActuatorFault, DoorOpen, MachineUnavailable, SlotUnavailable };

// An explicit TEST session permits servicing with the enclosure open. Sensor
// readings remain real; ordinary customer/diagnostic eligibility stays separate.
constexpr bool doorBlocksActuation(bool testMode, bool doorOpen) {
  return doorOpen && !testMode;
}

struct Eligibility {
  bool driverHealthy;
  bool hardTimeout;
  bool doorOpen;
  bool configReady;
  Mode mode;
  bool slotValid;
  bool salesEnabled;
  bool diagnosticEnabled;

  constexpr Refusal check(bool diagnostic) const {
    if (!driverHealthy || hardTimeout) return Refusal::ActuatorFault;
    if (doorOpen) return Refusal::DoorOpen;
    if (!configReady || (mode != Mode::Normal && !(diagnostic && mode == Mode::Maintenance)))
      return Refusal::MachineUnavailable;
    if (!slotValid || !(diagnostic ? diagnosticEnabled : salesEnabled))
      return Refusal::SlotUnavailable;
    return Refusal::None;
  }
};

constexpr bool allowDevelopmentSignature(bool diagnostic, bool developmentEnabled) {
  return !diagnostic && developmentEnabled;
}

constexpr bool driverFaulted(bool healthy, bool hardTimeout) { return !healthy || hardTimeout; }
}
