#include "../../arduino/ScentStationValveDevice/DoorAlarm.h"
constexpr bool checkDoor() {
  DoorAlarm door;
  if (!door.alarm(0)) return false; // Unknown contact fails closed for actuation.
  door.sample(false, true, 0);
  door.sample(false, true, 30);
  if (door.open() || door.alarm(30)) return false;
  door.sample(true, true, 40);
  door.sample(true, true, 69);
  if (door.open()) return false; // Debounce.
  door.sample(true, true, 70);
  if (!door.alarm(70)) return false;
  door.allow(70, 1000);
  if (door.alarm(1069) || !door.open()) return false;
  if (!door.alarm(1070)) return false; // Permission expires while still open.
  door.allow(1071, 1000); door.revoke();
  if (!door.alarm(1071)) return false;
  door.allow(0xfffffff0, 1000);
  if (!door.authorized(30) || door.authorized(1000)) return false; // millis wrap.
  door.allow(0, 120001);
  if (door.authorized(1)) return false;
  door.sample(false, false, 10);
  return door.open(); // Missing I2C sample never reads as closed.
}
static_assert(checkDoor(), "Door debounce, permission expiry, reboot default, fault and wrap");
constexpr bool checkTwoDoors() {
  DoorAlarm doors(2);
  doors.sampleDoor(0, false, true, 0); doors.sampleDoor(1, false, true, 0);
  doors.sampleDoor(0, false, true, 30); doors.sampleDoor(1, false, true, 30);
  if (doors.open() || doors.alarm(30)) return false;
  doors.sampleDoor(0, true, true, 40); doors.sampleDoor(0, true, true, 70);
  if (!doors.isOpen(0) || doors.isOpen(1) || !doors.alarm(70)) return false;
  doors.sampleDoor(1, true, true, 80); doors.sampleDoor(1, true, true, 110);
  doors.sampleDoor(0, false, true, 120); doors.sampleDoor(0, false, true, 150);
  if (doors.isOpen(0) || !doors.isOpen(1) || !doors.alarm(150)) return false;
  doors.allow(150, 1000);
  if (doors.alarm(1149) || !doors.alarm(1150)) return false;
  doors.sampleDoor(1, false, true, 1160); doors.sampleDoor(1, false, true, 1190);
  if (doors.alarm(1190)) return false;
  doors.sampleDoor(0, false, false, 1200);
  return doors.isOpen(0) && !doors.isOpen(1) && doors.alarm(1200);
}
static_assert(checkTwoDoors(), "Independent door debounce, shared buzzer OR and common permission expiry");
constexpr bool checkTestSilencesBothDoors() {
  DoorAlarm doors(2);
  doors.sampleDoor(0, true, true, 0); doors.sampleDoor(1, true, true, 0);
  doors.sampleDoor(0, true, true, 30); doors.sampleDoor(1, true, true, 30);
  if (!doors.alarm(30) || doors.authorized(30)) return false;
  if (doors.alarm(30, true) || !doors.isOpen(0) || !doors.isOpen(1)) return false;
  if (doors.authorized(30) || !doors.alarm(31, false)) return false;
  // TEST may start with closed contacts; opening either contact stays quiet.
  for (uint8_t opened = 0; opened < 2; ++opened) {
    DoorAlarm pair(2);
    for (uint8_t i = 0; i < 2; ++i) {
      pair.sampleDoor(i, false, true, 0); pair.sampleDoor(i, false, true, 30);
    }
    if (pair.alarm(30, true)) return false;
    pair.sampleDoor(opened, true, true, 40); pair.sampleDoor(opened, true, true, 70);
    if (pair.alarm(70, true) || !pair.isOpen(opened) || !pair.alarm(70, false)) return false;
    pair.allow(70, 1000);
    if (pair.alarm(71, false) || pair.alarm(1070, true) || !pair.alarm(1070, false)) return false;
  }
  return true;
}
static_assert(checkTestSilencesBothDoors(), "TEST mutes the shared buzzer without faking doors or web permission; exit restores the alarm");
constexpr bool checkOnlyP10Installed() {
  DoorAlarm doors(2, 2);
  if (doors.enabled(0) || !doors.enabled(1) || doors.openMask() != 2) return false;
  // P10 starts UNKNOWN/open until a valid closed contact has debounced.
  if (!doors.alarm(0)) return false;
  doors.sampleDoor(1, false, true, 0); doors.sampleDoor(1, false, true, 30);
  if (doors.open() || doors.alarm(30)) return false;
  // Missing/invalid P06 must never turn an uninstalled sensor into an alarm.
  doors.sampleDoor(0, true, false, 40);
  if (doors.open() || doors.isOpen(0)) return false;
  doors.sampleDoor(1, true, true, 50); doors.sampleDoor(1, true, true, 80);
  if (doors.openMask() != 2 || !doors.alarm(80)) return false;
  doors.allow(80, 1000);
  if (doors.alarm(1079) || !doors.alarm(1080)) return false;
  doors.sampleDoor(1, false, true, 1090); doors.sampleDoor(1, false, true, 1120);
  if (doors.open()) return false;
  doors.sampleDoor(1, false, false, 1130);
  return doors.openMask() == 2 && doors.alarm(1130);
}
static_assert(checkOnlyP10Installed(), "P10-only installation keeps real door protection without phantom P06 alarms");
constexpr bool checkMaintenancePermissionP10() {
  DoorAlarm doors(2, 2);
  doors.sampleDoor(1, true, true, 0); doors.sampleDoor(1, true, true, 30);
  if (!doors.alarm(30)) return false;
  doors.allow(30, 120000);
  if (doors.alarm(31) || !doors.open()) return false; // Quiet alarm never authorizes pumping with an open door.
  doors.revoke();
  return doors.open() && doors.alarm(32);
}
static_assert(checkMaintenancePermissionP10(), "Maintenance lease silences shared buzzer; revocation restores alarm with P10 open");
