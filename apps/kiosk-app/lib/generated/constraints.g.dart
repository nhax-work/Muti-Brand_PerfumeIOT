// SINH TỰ ĐỘNG từ spec/constraints.md bằng `npm run spec:generate`. KHÔNG SỬA TAY.
// Muốn đổi: sửa spec/constraints.md rồi chạy lại lệnh trên.

// ignore_for_file: constant_identifier_names

/// Ngưỡng số của hệ thống — đọc ở đây, không viết số thẳng trong mã (spec/PROJECT.md Mục 3).
abstract final class SpecConstraints {
  static const int HEARTBEAT_INTERVAL_SEC = 30;
  static const int MACHINE_UNSTABLE_MISSED = 2;
  static const int MACHINE_OFFLINE_SEC = 90;
  static const int DEVICE_EVENT_BUFFER_MIN = 500;
  static const int ORDER_PAYMENT_TTL_SEC = 300;
  static const int ORDER_STATUS_POLL_MAX_SEC = 3;
  static const int DISPENSE_CMD_TTL_SEC = 60;
  static const int DISPENSE_PRESS_WINDOW_SEC = 60;
  static const int DISPENSE_RESULT_TIMEOUT_SEC = 60;
  static const int WEBHOOK_TO_ARMED_MAX_SEC = 5;
  static const int PRESS_TO_ACTUATION_MAX_MS = 300;
  static const int PAID_QUEUE_MAX_SEC = 180;
  static const int ACTUATOR_MAX_MS = 3500;
  static const int ACTUATOR_RUN_MS = 2000;
  static const int ACCESS_TOKEN_TTL_MIN = 60;
  static const int REFRESH_TOKEN_TTL_DAYS = 7;
  static const int LOGIN_LOCKOUT_ATTEMPTS = 5;
  static const int LOGIN_LOCKOUT_MIN = 15;
  static const int SESSION_REVOKE_MAX_SEC = 60;
  static const int REAUTH_TOKEN_TTL_SEC = 300;
  static const int BRAND_REGISTER_RATE_LIMIT_PER_MIN = 5;
  static const int EMAIL_VERIFICATION_TOKEN_TTL_HOURS = 24;
  static const int PASSWORD_RESET_TOKEN_TTL_MIN = 30;
  static const int PASSWORD_RESET_RATE_LIMIT_PER_MIN = 5;
  static const int RENTAL_EXPIRING_DAYS = 7;
  static const List<int> RENTAL_NOTICE_DAYS = [7, 3];
  static const int RENTAL_CHECKOUT_HOLD_MIN = 15;
  static const int RENTAL_MAX_STOCKING_DAYS = 30;
  static const int GRACE_PERIOD_DEFAULT_DAYS = 7;
  static const int RETURN_PICKUP_MAX_DAYS = 14;
  static const int RETURN_AUTO_RECEIVE_DAYS = 7;
  static const int RETURN_DAMAGE_REPORT_HOURS = 48;
  static const int SLOT_SWAP_WINDOW_HOURS = 48;
  static const int BRAND_MAX_HELD_SLOTS = 5;
  static const int OUTAGE_COMPENSATION_MIN_HOURS = 24;
  static const int RELOCATION_RESPONSE_DAYS = 7;
  static const int INTEREST_MIN_RANKED_SLOTS = 3;
  static const int REFUND_CLAIM_SLA_HOURS = 24;
  static const int REFUND_CLAIM_MAX_OPEN_DAYS = 30;
  static const int REFUND_CLAIM_RATE_LIMIT_PER_MIN = 5;
  static const int REFUND_CLAIM_CONTACT_RETENTION_DAYS = 30;
  static const int REFUND_CLAIM_LOOKUP_RATE_LIMIT_PER_MIN = 10;
  static const int DOOR_OPEN_ALERT_MIN = 5;
  static const int CONSECUTIVE_FAIL_ALERT = 3;
  static const int ALERT_ESCALATE_AFTER_HOURS = 24;
  static const int BATCH_EXPIRY_WARN_DAYS = 30;
  static const int INVENTORY_TOLERANCE_PCT = 10;
  static const int EMAIL_MAX_ATTEMPTS = 5;
  static const int EMAIL_RETRY_INTERVAL_MIN = 10;
  static const int SHIPMENT_PHOTO_MAX_PER_KIND = 3;
  static const int SHIPMENT_PHOTO_MAX_BYTES = 5242880;
  static const int SHIPMENT_PHOTO_MAX_EDGE_PX = 1600;
  static const int SHIPMENT_RECEIVE_MAX_BOTTLES = 2000;
  static const int SHIPMENT_MIN_TOTAL_VOLUME_ML = 500;
  static const int PLATFORM_BOTTLE_MAX_ML = 500;
  static const int DECANT_LOSS_MAX_PERCENT = 2;
  static const int PERIODIC_MAINTENANCE_DEFAULT_DAYS = 30;
  static const int PERIODIC_MAINTENANCE_REMIND_DAYS = 3;
  static const int MAINTENANCE_OVERDUE_REMIND_HOURS = 24;
  static const int AUTO_TICKET_DUE_HOURS = 24;
  static const int OFFLINE_TICKET_AFTER_MIN = 30;
  static const int CAMERA_WINDOW_PADDING_SEC = 60;
  static const int CAMERA_CLIP_MAX_BYTES = 20971520;
  static const int CAMERA_IMAGE_MAX_BYTES = 5242880;
  static const int CAMERA_IMAGE_MAX_EDGE_PX = 1920;
  static const int CAMERA_EVIDENCE_MAX_PER_TARGET = 5;
  static const int CAMERA_EVIDENCE_URL_TTL_SEC = 300;
  static const int CAMERA_FOOTAGE_REQUEST_MAX_DAYS = 14;
  static const int CAMERA_REFILL_EVIDENCE_RETENTION_DAYS = 90;
  static const int PRODUCT_IMAGE_MAX_BYTES = 5242880;
  static const int PRODUCT_IMAGE_MAX_EDGE_PX = 1200;
  static const double SPRAY_REFERENCE_DOSAGE_ML = 0.12;
  static const int BRAND_LOGO_MAX_BYTES = 2097152;
  static const int BRAND_LOGO_MAX_EDGE_PX = 512;
  static const int KIOSK_IDLE_TIMEOUT_SEC = 60;
  static const int KIOSK_MIN_FONT_PX = 18;
  static const int ORDER_RATE_LIMIT_PER_MIN = 10;
  static const int KIOSK_SELECT_RESPONSE_MAX_MS = 500;
}
