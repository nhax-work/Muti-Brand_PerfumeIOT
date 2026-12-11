package vn.scentstation.scentstation_kiosk

import android.app.ActivityManager
import android.app.admin.DevicePolicyManager
import android.content.ComponentName
import android.os.Build
import io.flutter.embedding.android.FlutterActivity
import io.flutter.embedding.engine.FlutterEngine
import io.flutter.plugin.common.MethodChannel

/**
 * Khóa máy bằng Lock Task Mode khi app là chủ thiết bị (ADR-0033 mục 6): khách không kéo được thanh
 * thông báo, không dùng được Home/đa nhiệm và không mở được app khác. Chưa là chủ thiết bị thì chạy
 * như cũ (chỉ ẩn thanh hệ thống).
 *
 * Người lắp máy mở khóa ở màn cài đặt (sau PIN) qua kênh [CHANNEL]. "Tạm mở khóa" chỉ có hiệu lực tới
 * khi app rời màn hình rồi quay lại; "Gỡ quyền chủ thiết bị" tắt hẳn tính năng này.
 */
class MainActivity : FlutterActivity() {
    private val dpm by lazy { getSystemService(DevicePolicyManager::class.java) }
    private val admin by lazy { ComponentName(this, KioskAdminReceiver::class.java) }

    /** Đã tạm mở khóa: không khóa lại cho tới khi app rời màn hình (onStop). */
    private var unlockedByStaff = false

    override fun configureFlutterEngine(flutterEngine: FlutterEngine) {
        super.configureFlutterEngine(flutterEngine)
        MethodChannel(flutterEngine.dartExecutor.binaryMessenger, CHANNEL).setMethodCallHandler { call, result ->
            when (call.method) {
                "status" -> result.success(mapOf("deviceOwner" to isDeviceOwner(), "locked" to isLocked()))
                "unlock" -> {
                    unlockedByStaff = true
                    unlock()
                    result.success(null)
                }
                "relinquish" -> {
                    relinquish()
                    result.success(null)
                }
                else -> result.notImplemented()
            }
        }
    }

    override fun onResume() {
        super.onResume()
        if (!unlockedByStaff) lock()
    }

    override fun onStop() {
        super.onStop()
        // Người lắp máy đã sang màn khác (ví dụ Cài đặt Android): lần quay lại kiosk sẽ khóa lại.
        unlockedByStaff = false
    }

    private fun isDeviceOwner() = dpm.isDeviceOwnerApp(packageName)

    private fun isLocked() =
        getSystemService(ActivityManager::class.java).lockTaskModeState != ActivityManager.LOCK_TASK_MODE_NONE

    private fun lock() {
        if (!isDeviceOwner()) return
        dpm.setLockTaskPackages(admin, arrayOf(packageName))
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
            // Không Home, không đa nhiệm, không thông báo, không menu nguồn, không thông tin hệ thống.
            dpm.setLockTaskFeatures(admin, DevicePolicyManager.LOCK_TASK_FEATURE_NONE)
        }
        dpm.setStatusBarDisabled(admin, true)
        if (!isLocked()) startLockTask()
    }

    private fun unlock() {
        if (!isDeviceOwner()) return
        dpm.setStatusBarDisabled(admin, false)
        if (isLocked()) stopLockTask()
    }

    private fun relinquish() {
        if (!isDeviceOwner()) return
        unlock()
        dpm.setLockTaskPackages(admin, emptyArray())
        dpm.clearDeviceOwnerApp(packageName)
    }

    companion object {
        const val CHANNEL = "vn.scentstation.kiosk/lock"
    }
}
