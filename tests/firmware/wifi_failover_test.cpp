#include "../../arduino/ScentStationValveDevice/WifiFailover.h"

using Action = WifiFailover::Action;
using Network = WifiFailover::Network;

constexpr bool triesPrimaryBeforeBackup() {
  WifiFailover wifi(true);
  if (wifi.next(0, false, false, true) != Action::ConnectPrimary) return false;
  if (wifi.next(29999, false, false, true) != Action::None) return false;
  if (wifi.next(30000, false, false, true) != Action::ConnectBackup) return false;
  return wifi.network() == Network::Backup && wifi.next(30001, false, false, true) == Action::None;
}

constexpr bool keepsWorkingPrimaryAndFallsBackOnLinkLoss() {
  WifiFailover wifi(true);
  wifi.next(0, false, false, true);
  if (wifi.next(1000, true, true, true) != Action::None) return false;
  if (wifi.next(500000, true, true, true) != Action::None) return false;
  return wifi.next(500001, false, false, true) == Action::ConnectBackup;
}

constexpr bool onlyProbesPrimaryPeriodicallyWhileKeepingBackup() {
  WifiFailover wifi(true);
  wifi.next(0, false, false, true);
  wifi.next(30000, false, false, true);
  if (wifi.next(35000, true, true, true) != Action::None) return false;
  if (wifi.next(119999, true, true, true) != Action::None) return false;
  if (wifi.next(120000, true, true, true) != Action::ScanPrimary) return false;
  if (wifi.network() != Network::Backup) return false;
  if (wifi.next(120001, true, true, true) != Action::None) return false;
  wifi.scanFinished(122000, false);
  if (wifi.next(241999, true, true, true) != Action::None) return false;
  return wifi.next(242000, true, true, true) == Action::ScanPrimary;
}

constexpr bool foundPrimaryIsTriedAndFailedProbeReturnsToBackup() {
  WifiFailover wifi(true);
  wifi.next(0, false, false, true);
  wifi.next(30000, false, false, true);
  wifi.next(120000, true, true, true);
  wifi.scanFinished(122000, true);
  if (wifi.next(122001, true, true, true) != Action::ConnectPrimary) return false;
  if (wifi.next(152000, false, false, true) != Action::None) return false;
  return wifi.next(152001, false, false, true) == Action::ConnectBackup;
}

constexpr bool cloudFailureTriggersBackupEvenWhenWifiIsAssociated() {
  WifiFailover wifi(true);
  wifi.next(0, false, false, true);
  wifi.next(1000, true, true, true);
  wifi.next(2000, true, false, true);
  if (wifi.next(61999, true, false, true) != Action::None) return false;
  if (wifi.next(62000, true, false, true) != Action::ConnectBackup) return false;
  wifi.next(63000, true, false, true);
  if (wifi.next(122999, true, false, true) != Action::None) return false;
  return wifi.next(123000, true, false, true) == Action::ConnectPrimary;
}

constexpr bool transientCloudFailureDoesNotSwitch() {
  WifiFailover wifi(true);
  wifi.next(0, false, false, true);
  wifi.next(1000, true, false, true);
  if (wifi.next(60000, true, true, true) != Action::None) return false;
  if (wifi.next(90000, true, false, true) != Action::None) return false;
  return wifi.next(149999, true, false, true) == Action::None;
}

constexpr bool neverMutatesNetworkWhileServingCustomerOrTest() {
  WifiFailover wifi(true);
  if (wifi.next(0, false, false, false) != Action::None) return false;
  wifi.next(1, false, false, true);
  if (wifi.next(30001, false, false, false) != Action::None) return false;
  wifi.next(30002, false, false, true);
  if (wifi.next(120001, true, true, false) != Action::None) return false;
  if (wifi.next(120002, true, true, true) != Action::ScanPrimary) return false;
  wifi.scanFinished(122000, true);
  if (wifi.next(122001, true, true, false) != Action::None) return false;
  return wifi.next(122002, true, true, true) == Action::ConnectPrimary;
}

constexpr bool noBackupRetainsSingleNetworkRetry() {
  WifiFailover wifi(false);
  if (wifi.backupEnabled()) return false;
  wifi.next(0, false, false, true);
  if (wifi.next(30000, false, false, true) != Action::ConnectPrimary) return false;
  wifi.next(31000, true, false, true);
  if (wifi.next(999999, true, false, true) != Action::None) return false;
  return wifi.next(1000000, false, false, true) == Action::ConnectPrimary;
}

constexpr bool deferredBeginGetsAFullAssociationWindow() {
  WifiFailover wifi(true);
  wifi.next(0, false, false, true);
  wifi.next(30000, false, false, true);
  if (wifi.next(90000, false, false, false) != Action::None) return false;
  wifi.attemptStarted(90001);
  if (wifi.next(120000, false, false, true) != Action::None) return false;
  return wifi.next(120001, false, false, true) == Action::ConnectPrimary;
}

constexpr bool manualScanDoesNotTriggerFalseLinkLoss() {
  WifiFailover wifi(true);
  wifi.next(0, false, false, true);
  wifi.next(1000, true, true, true);
  wifi.resumeAfterManualScan(5000);
  if (wifi.next(34999, false, false, true) != Action::None) return false;
  return wifi.next(35000, false, false, true) == Action::ConnectBackup;
}

constexpr bool timeoutAndProbeSurviveMillisRollover() {
  WifiFailover wifi(true);
  constexpr uint32_t start = 0xFFFFF000u;
  wifi.next(start, false, false, true);
  if (wifi.next(uint32_t(start + 29999u), false, false, true) != Action::None) return false;
  if (wifi.next(uint32_t(start + 30000u), false, false, true) != Action::ConnectBackup) return false;
  wifi.next(uint32_t(start + 31000u), true, true, true);
  if (wifi.next(uint32_t(start + 120000u), true, true, true) != Action::ScanPrimary) return false;
  wifi.scanFinished(uint32_t(start + 122000u), true);
  if (wifi.next(uint32_t(start + 122001u), true, true, true) != Action::ConnectPrimary) return false;
  wifi.next(uint32_t(start + 123000u), true, false, true);
  return wifi.next(uint32_t(start + 183000u), true, false, true) == Action::ConnectBackup;
}

static_assert(triesPrimaryBeforeBackup(), "Primary must have a bounded first attempt");
static_assert(keepsWorkingPrimaryAndFallsBackOnLinkLoss(), "Healthy primary / lost link regression");
static_assert(onlyProbesPrimaryPeriodicallyWhileKeepingBackup(), "Backup must survive absent primary");
static_assert(foundPrimaryIsTriedAndFailedProbeReturnsToBackup(), "Failed primary probe must fall back");
static_assert(cloudFailureTriggersBackupEvenWhenWifiIsAssociated(), "WAN/cloud outage needs fallback");
static_assert(transientCloudFailureDoesNotSwitch(), "Brief MQTT outage must not flap Wi-Fi");
static_assert(neverMutatesNetworkWhileServingCustomerOrTest(), "Do not switch during customer/test work");
static_assert(noBackupRetainsSingleNetworkRetry(), "Empty backup must remain backward compatible");
static_assert(deferredBeginGetsAFullAssociationWindow(), "Deferred begin must not time out immediately");
static_assert(manualScanDoesNotTriggerFalseLinkLoss(), "USB scan must not be treated as an AP loss");
static_assert(timeoutAndProbeSurviveMillisRollover(), "Failover timers must survive millis rollover");
