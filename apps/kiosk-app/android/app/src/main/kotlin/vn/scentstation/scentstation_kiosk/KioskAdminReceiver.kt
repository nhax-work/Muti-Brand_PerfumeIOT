package vn.scentstation.scentstation_kiosk

import android.app.admin.DeviceAdminReceiver

/**
 * Thành phần quản trị để app làm chủ thiết bị (device owner) và khóa máy bằng Lock Task Mode
 * (ADR-0033 mục 6). Đặt khi lắp máy, trên máy chưa đăng nhập tài khoản nào:
 * `adb shell dpm set-device-owner vn.scentstation.scentstation_kiosk/.KioskAdminReceiver`.
 */
class KioskAdminReceiver : DeviceAdminReceiver()
