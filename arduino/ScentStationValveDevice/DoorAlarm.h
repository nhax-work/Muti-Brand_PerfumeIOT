#pragma once
#include <stdint.h>

class DoorAlarm {
 public:
  constexpr void sample(bool open, bool valid, uint32_t now) {
    if (!valid) { open_ = true; raw_ = true; changed_ = now; return; }
    if (open != raw_) { raw_ = open; changed_ = now; }
    if (uint32_t(now - changed_) >= 30) open_ = raw_;
  }
  constexpr void allow(uint32_t now, uint32_t duration) {
    started_ = now; duration_ = duration <= 120000 ? duration : 0;
  }
  constexpr void revoke() { duration_ = 0; }
  constexpr bool authorized(uint32_t now) const { return duration_ && uint32_t(now - started_) < duration_; }
  constexpr bool open() const { return open_; }
  constexpr bool alarm(uint32_t now) const { return open_ && !authorized(now); }
 private:
  bool open_ = true;
  bool raw_ = true;
  uint32_t changed_ = 0;
  uint32_t started_ = 0;
  uint32_t duration_ = 0;
};
