/**
 * Lệnh xịt và lượt xịt chẩn đoán (FR-DSP-20, FR-MNT-09). Người đọc là nhân viên vận hành trên web
 * quản trị.
 */
export const dsp = {
  slotNotFound: 'Không tìm thấy slot này trên máy',
  machineOffline: 'Máy đang mất kết nối nên không gửi được lệnh chẩn đoán',
  slotNotCalibrated: 'Slot chưa được hiệu chuẩn lượng xịt nên không xịt chẩn đoán được',
  diagnosticSlotUnavailable:
    'Slot đang bị vô hiệu hoặc chưa có liều hiệu chuẩn hợp lệ nên không thể xịt chẩn đoán',
  diagnosticModeUnavailable: 'Máy không hỗ trợ xịt chẩn đoán ở chế độ hiện tại',
  machineBusy:
    'Máy đang phục vụ khách hoặc đang chạy một lệnh khác. Vui lòng thử lại sau khi máy rảnh.',
  commandNotFound: 'Đơn này chưa có lệnh xịt',
  // Thông báo FR-MNT-07 khi máy tự hết DRAINING (ADR-0015 mục 7)
  maintenanceSubject: 'Máy {machine} đã chuyển sang bảo trì',
  maintenanceContent:
    'Máy {machine} đã phục vụ xong các đơn đang dở và chuyển sang bảo trì. Slot của bạn trên máy này tạm ngưng bán cho tới khi bảo trì xong.',
} as const;
