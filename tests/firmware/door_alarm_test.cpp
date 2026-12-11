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
