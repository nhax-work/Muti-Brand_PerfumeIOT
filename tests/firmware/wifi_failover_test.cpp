#include "../../arduino/ScentStationValveDevice/WifiFailover.h"

using Action = WifiFailover::Action;
using Network = WifiFailover::Network;

static_assert(WifiFailover::CONNECT_MS == 5000, "Demo association window must be 5 s");
static_assert(WifiFailover::CLOUD_UNREACHABLE_MS == 10000, "Demo MQTT outage window must be 10 s");
static_assert(WifiFailover::PRIMARY_PROBE_MS == 20000, "Demo primary probe interval must be 20 s");

constexpr bool triesPrimaryBeforeBackup() {
  WifiFailover wifi(true);
  if (wifi.next(0, false, false, true) != Action::ConnectPrimary) return false;
  if (wifi.next(4999, false, false, true) != Action::None) return false;
  if (wifi.next(5000, false, false, true) != Action::ConnectBackup) return false;
  return wifi.network() == Network::Backup && wifi.next(5001, false, false, true) == Action::None;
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
  wifi.next(5000, false, false, true);
  if (wifi.next(6000, true, true, true) != Action::None) return false;
  if (wifi.next(19999, true, true, true) != Action::None) return false;
  if (wifi.next(20000, true, true, true) != Action::ScanPrimary) return false;
  if (wifi.network() != Network::Backup) return false;
  if (wifi.next(20001, true, true, true) != Action::None) return false;
  wifi.scanFinished(21000, false);
  if (wifi.next(40999, true, true, true) != Action::None) return false;
  return wifi.next(41000, true, true, true) == Action::ScanPrimary;
}

constexpr bool foundPrimaryIsTriedAndFailedProbeReturnsToBackup() {
  WifiFailover wifi(true);
  wifi.next(0, false, false, true);
  wifi.next(5000, false, false, true);
  wifi.next(20000, true, true, true);
  wifi.scanFinished(21000, true);
  if (wifi.next(21001, true, true, true) != Action::ConnectPrimary) return false;
  if (wifi.next(26000, false, false, true) != Action::None) return false;
  return wifi.next(26001, false, false, true) == Action::ConnectBackup;
}

constexpr bool cloudFailureTriggersBackupEvenWhenWifiIsAssociated() {
  WifiFailover wifi(true);
  wifi.next(0, false, false, true);
  wifi.next(1000, true, true, true);
  wifi.next(2000, true, false, true);
  if (wifi.next(11999, true, false, true) != Action::None) return false;
  if (wifi.next(12000, true, false, true) != Action::ConnectBackup) return false;
  wifi.next(13000, true, false, true);
  if (wifi.next(22999, true, false, true) != Action::None) return false;
  return wifi.next(23000, true, false, true) == Action::ConnectPrimary;
}

constexpr bool transientCloudFailureDoesNotSwitch() {
  WifiFailover wifi(true);
  wifi.next(0, false, false, true);
  wifi.next(1000, true, false, true);
  if (wifi.next(10999, true, true, true) != Action::None) return false;
  if (wifi.next(20000, true, false, true) != Action::None) return false;
  if (wifi.next(29999, true, false, true) != Action::None) return false;
  return wifi.next(30000, true, false, true) == Action::ConnectBackup;
}

constexpr bool neverMutatesNetworkWhileServingCustomerOrTest() {
  WifiFailover wifi(true);
  if (wifi.next(0, false, false, false) != Action::None) return false;
  wifi.next(1, false, false, true);
  if (wifi.next(5001, false, false, false) != Action::None) return false;
  wifi.next(5002, false, false, true);
  if (wifi.next(20001, true, true, false) != Action::None) return false;
  if (wifi.next(20002, true, true, true) != Action::ScanPrimary) return false;
  wifi.scanFinished(21000, true);
  if (wifi.next(21001, true, true, false) != Action::None) return false;
  return wifi.next(21002, true, true, true) == Action::ConnectPrimary;
}

constexpr bool noBackupRetainsSingleNetworkRetry() {
  WifiFailover wifi(false);
  if (wifi.backupEnabled()) return false;
  wifi.next(0, false, false, true);
  if (wifi.next(5000, false, false, true) != Action::ConnectPrimary) return false;
  wifi.next(6000, true, false, true);
  if (wifi.next(999999, true, false, true) != Action::None) return false;
  return wifi.next(1000000, false, false, true) == Action::ConnectPrimary;
}

constexpr bool deferredBeginGetsAFullAssociationWindow() {
  WifiFailover wifi(true);
  wifi.next(0, false, false, true);
  wifi.next(5000, false, false, true);
  if (wifi.next(15000, false, false, false) != Action::None) return false;
  wifi.attemptStarted(15001);
  if (wifi.next(20000, false, false, true) != Action::None) return false;
  return wifi.next(20001, false, false, true) == Action::ConnectPrimary;
}

constexpr bool manualScanDoesNotTriggerFalseLinkLoss() {
  WifiFailover wifi(true);
  wifi.next(0, false, false, true);
  wifi.next(1000, true, true, true);
  wifi.resumeAfterManualScan(5000);
  if (wifi.next(9999, false, false, true) != Action::None) return false;
  return wifi.next(10000, false, false, true) == Action::ConnectBackup;
}

constexpr bool timeoutAndProbeSurviveMillisRollover() {
  WifiFailover wifi(true);
  constexpr uint32_t start = 0xFFFFF000u;
  wifi.next(start, false, false, true);
  if (wifi.next(uint32_t(start + 4999u), false, false, true) != Action::None) return false;
  if (wifi.next(uint32_t(start + 5000u), false, false, true) != Action::ConnectBackup) return false;
  wifi.next(uint32_t(start + 6000u), true, true, true);
  if (wifi.next(uint32_t(start + 20000u), true, true, true) != Action::ScanPrimary) return false;
  wifi.scanFinished(uint32_t(start + 21000u), true);
  if (wifi.next(uint32_t(start + 21001u), true, true, true) != Action::ConnectPrimary) return false;
  wifi.next(uint32_t(start + 22000u), true, false, true);
  if (wifi.next(uint32_t(start + 31999u), true, false, true) != Action::None) return false;
  return wifi.next(uint32_t(start + 32000u), true, false, true) == Action::ConnectBackup;
}

constexpr bool bothUnavailableNetworksRotateOnlyAtFiveSecondBoundaries() {
  WifiFailover wifi(true);
  if (wifi.next(0, false, false, true) != Action::ConnectPrimary) return false;
  if (wifi.next(4999, false, false, true) != Action::None) return false;
  if (wifi.next(5000, false, false, true) != Action::ConnectBackup) return false;
  if (wifi.next(9999, false, false, true) != Action::None) return false;
  if (wifi.next(10000, false, false, true) != Action::ConnectPrimary) return false;
  if (wifi.next(14999, false, false, true) != Action::None) return false;
  return wifi.next(15000, false, false, true) == Action::ConnectBackup;
}

constexpr bool expiredCloudTimerWaitsUntilCustomerOrTestReleasesNetwork() {
  WifiFailover wifi(true);
  wifi.next(0, false, false, true);
  wifi.next(1000, true, true, true);
  wifi.next(2000, true, false, true);
  if (wifi.next(12000, true, false, false) != Action::None) return false;
  if (wifi.network() != Network::Primary) return false;
  return wifi.next(12001, true, false, true) == Action::ConnectBackup;
}

constexpr bool visiblePrimaryWithoutMqttReturnsToWorkingBackup() {
  WifiFailover wifi(true);
  wifi.next(0, false, false, true);
  wifi.next(5000, false, false, true);
  wifi.next(6000, true, true, true);
  if (wifi.next(20000, true, true, true) != Action::ScanPrimary) return false;
  wifi.scanFinished(21000, true);
  if (wifi.next(21001, true, true, true) != Action::ConnectPrimary) return false;
  wifi.next(22000, true, false, true);
  if (wifi.next(31999, true, false, true) != Action::None) return false;
  return wifi.next(32000, true, false, true) == Action::ConnectBackup;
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
static_assert(bothUnavailableNetworksRotateOnlyAtFiveSecondBoundaries(), "Both failed APs need bounded retries");
static_assert(expiredCloudTimerWaitsUntilCustomerOrTestReleasesNetwork(), "Expired timers must respect network ownership");
static_assert(visiblePrimaryWithoutMqttReturnsToWorkingBackup(), "Visible primary still needs a working MQTT path");
