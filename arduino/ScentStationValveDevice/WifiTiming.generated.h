// SINH TỰ ĐỘNG từ spec/constraints.md bằng `npm run spec:generate`. KHÔNG SỬA TAY.
// Muốn đổi: sửa spec/constraints.md rồi chạy lại lệnh trên.

#pragma once
#include <stdint.h>

namespace WifiTiming {
  static constexpr uint32_t WIFI_CONNECT_TIMEOUT_MS = 5000U;
  static constexpr uint32_t WIFI_CLOUD_UNREACHABLE_MS = 10000U;
  static constexpr uint32_t WIFI_PRIMARY_PROBE_MS = 20000U;
}
