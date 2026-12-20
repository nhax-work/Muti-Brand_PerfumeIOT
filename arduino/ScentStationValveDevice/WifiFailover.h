#pragma once
#include <stdint.h>
#include "WifiTiming.generated.h"

// Pure scheduling policy. Network operations and credentials stay in the adapter.
// No waiting, probing or network changes are permitted while a customer/test owns the loads.
class WifiFailover {
 public:
  enum class Network { Primary, Backup };
  enum class Action { None, ConnectPrimary, ConnectBackup, ScanPrimary };
  static constexpr uint32_t CONNECT_MS = WifiTiming::WIFI_CONNECT_TIMEOUT_MS;
  static constexpr uint32_t CLOUD_UNREACHABLE_MS = WifiTiming::WIFI_CLOUD_UNREACHABLE_MS;
  static constexpr uint32_t PRIMARY_PROBE_MS = WifiTiming::WIFI_PRIMARY_PROBE_MS;

  explicit constexpr WifiFailover(bool backupEnabled) : backupEnabled_(backupEnabled) {}
  constexpr Network network() const { return network_; }
  constexpr bool backupEnabled() const { return backupEnabled_; }

  // The adapter may defer begin() while a buffered customer command finishes.
  // Count the association timeout from the real request, not the earlier switch decision.
  constexpr void attemptStarted(uint32_t now) {
    attemptAt_ = now;
    sawConnection_ = false;
    cloudMissing_ = false;
    if (network_ == Network::Primary) lastPrimaryProbe_ = now;
  }

  constexpr Action next(uint32_t now, bool wifiConnected, bool cloudConnected, bool idle) {
    if (!idle) return Action::None;
    if (!started_) return connect(now, Network::Primary);
    if (!wifiConnected) {
      cloudMissing_ = false;
      // An established link was lost: try the other configured path immediately when idle.
      if (sawConnection_ || uint32_t(now - attemptAt_) >= CONNECT_MS)
        return connect(now, other());
      return Action::None;
    }
    sawConnection_ = true;
    if (cloudConnected) cloudMissing_ = false;
    else if (!cloudMissing_) {
      cloudMissing_ = true;
      cloudMissingAt_ = now;
    }
    // MQTT reachability is an application signal, not proof that the ISP is the cause.
    // If both paths cannot reach cloud, rotate at bounded intervals instead of spinning.
    if (backupEnabled_ && cloudMissing_ && uint32_t(now - cloudMissingAt_) >= CLOUD_UNREACHABLE_MS)
      return connect(now, other());
    if (network_ == Network::Backup && cloudConnected) {
      if (primaryFound_) return connect(now, Network::Primary);
      if (!scanning_ && uint32_t(now - lastPrimaryProbe_) >= PRIMARY_PROBE_MS) {
        scanning_ = true;
        lastPrimaryProbe_ = now;
        return Action::ScanPrimary;
      }
    }
    return Action::None;
  }

  constexpr void scanFinished(uint32_t now, bool primaryFound) {
    scanning_ = false;
    primaryFound_ = primaryFound && network_ == Network::Backup;
    lastPrimaryProbe_ = now;
  }

  // Manual USB scans deliberately disconnect Wi-Fi. Do not treat that as an AP failure.
  constexpr void resumeAfterManualScan(uint32_t now) {
    started_ = true;
    sawConnection_ = false;
    cloudMissing_ = false;
    scanning_ = false;
    primaryFound_ = false;
    attemptAt_ = now;
    lastPrimaryProbe_ = now;
  }

 private:
  constexpr Network other() const {
    return backupEnabled_ && network_ == Network::Primary ? Network::Backup : Network::Primary;
  }
  constexpr Action connect(uint32_t now, Network network) {
    started_ = true;
    network_ = network;
    sawConnection_ = false;
    cloudMissing_ = false;
    scanning_ = false;
    primaryFound_ = false;
    attemptAt_ = now;
    if (network == Network::Primary) lastPrimaryProbe_ = now;
    return network == Network::Primary ? Action::ConnectPrimary : Action::ConnectBackup;
  }

  bool backupEnabled_;
  bool started_ = false;
  bool sawConnection_ = false;
  bool cloudMissing_ = false;
  bool scanning_ = false;
  bool primaryFound_ = false;
  Network network_ = Network::Primary;
  uint32_t attemptAt_ = 0;
  uint32_t cloudMissingAt_ = 0;
  uint32_t lastPrimaryProbe_ = 0;
};
