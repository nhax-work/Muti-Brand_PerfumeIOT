/**
 * Cửa vào scheduler (ADR-0003). Hiện chạy chung tiến trình với HTTP.
 *
 * Mọi job đều chịu được chạy trễ hay chạy bù sau downtime: chúng quét trạng thái trong CSDL theo
 * mốc thời gian, không dựa vào việc đã chạy đúng giờ.
 */

import { Logger, type INestApplicationContext } from '@nestjs/common';
import { AlrService } from '../modules/alr/index.js';
import { DspJobs } from '../modules/dsp/index.js';
import { EvdService } from '../modules/evd/index.js';
import { ExpJobs } from '../modules/exp/index.js';
import { BatchExpiryService } from '../modules/inv/index.js';
import { AutoTicketService, MntService } from '../modules/mnt/index.js';
import { OrdService, RefundClaimsService } from '../modules/ord/index.js';
import { RevService } from '../modules/rev/index.js';
import { OutageService, RelocationService, SltJobs } from '../modules/slt/index.js';
import { StaffIdentityService } from '../modules/usr/index.js';
import { IotMqttGateway } from '../modules/iot/iot.mqtt.js';
import { DeviceTestMqttGateway } from '../modules/iot/device-test.mqtt.js';

/** Nhịp điều phối lệnh xịt — đủ nhanh cho WEBHOOK_TO_ARMED_MAX_SEC (NFR-PER-03). */
const DSP_TICK_MS = 1000;
/** Quét đơn quá hạn thanh toán (FR-ORD-16); kiosk poll cũng tự chuyển EXPIRED nên không cần dày. */
const ORDER_EXPIRY_TICK_MS = 30_000;
/** Quét phiên thuê slot quá hạn giữ chỗ (FR-SLT-39). */
const RENTAL_CHECKOUT_EXPIRY_TICK_MS = 60_000;
/**
 * Phiếu khiếu nại hoàn tiền: hết hạn, cảnh báo quá SLA, xóa liên hệ (FR-ORD-31, 32). Các mốc tính
 * bằng giờ và ngày nên năm phút một lần là đủ.
 */
const REFUND_CLAIM_TICK_MS = 5 * 60_000;
/**
 * Kỳ chi trả doanh thu: cộng dồn DRAFT, chốt CONFIRMED khi hết tháng (FR-SLT-52). Số DRAFT là số tạm
 * nên trễ vài phút không sao; mốc chốt kỳ tính theo dữ liệu nên chạy trễ vẫn đúng.
 */
const PAYOUT_TICK_MS = 5 * 60_000;
/**
 * Gửi email thông báo tiền/hàng đã xếp hàng (FR-ALR-16, ADR-0017). Khoảng thử lại do
 * EMAIL_RETRY_INTERVAL_MIN quyết định ở truy vấn; nhịp này chỉ cần đủ nhanh cho email mới.
 */
const EMAIL_TICK_MS = 30_000;
/**
 * Phiếu trả hàng: nhắc trước hạn bàn giao 3 ngày, thanh lý khi quá hạn (FR-EXP-28). Hạn tính bằng
 * ngày nên năm phút một lần là đủ; truy vấn theo mốc thời gian nên chạy bù vẫn đúng.
 */
const BOTTLE_RETURN_TICK_MS = 5 * 60_000;
/**
 * Kiểm tra định kỳ, phiếu bảo trì quá hạn và phiếu cho máy mất kết nối lâu (FR-MNT-19, FR-ALR-14,
 * FR-ALR-13) — hạn tính theo ngày, giờ, phút.
 */
const MAINTENANCE_TICK_MS = 60_000;
/**
 * Lô sắp hết hạn (FR-INV-20) — ngưỡng tính bằng ngày và mỗi lô chỉ báo một lần, nên mỗi giờ quét một lần
 * là đủ; chạy bù sau downtime vẫn đúng.
 */
const BATCH_EXPIRY_TICK_MS = 60 * 60_000;

export interface SchedulerOptions {
  /** Chạy vòng điều phối lệnh xịt — chỉ bật khi đã kết nối MQTT. */
  readonly dispense: boolean;
}

/** @returns hàm dừng mọi job */
export function startScheduler(
  app: INestApplicationContext,
  options: SchedulerOptions,
): () => void {
  const logger = new Logger('Scheduler');
  const timers: NodeJS.Timeout[] = [];

  if (options.dispense) {
    const dsp = app.get(DspJobs);
    const iot = app.get(IotMqttGateway);
    const tests = app.get(DeviceTestMqttGateway);
    let deviceTickRunning = false;
    const tickDevices = async () => {
      if (deviceTickRunning) return;
      deviceTickRunning = true;
      try {
        // Publish cấu hình trước lệnh đầu tiên: ESP boot ở DISABLED cho tới khi nhận config.
        const configPublished = await iot.tick();
        await tests.tick();
        await dsp.tick(configPublished);
      } finally {
        deviceTickRunning = false;
      }
    };
    void tickDevices();
    timers.push(setInterval(() => void tickDevices(), DSP_TICK_MS));
  }

  const orders = app.get(OrdService);
  let expiring = false;
  timers.push(
    setInterval(() => {
      if (expiring) return;
      expiring = true;
      orders
        .expireOverdueOrders()
        .then((n) => n > 0 && logger.log(`Đã chuyển ${n} đơn quá hạn thanh toán sang EXPIRED`))
        .catch((e: unknown) => logger.error(`Quét đơn quá hạn lỗi: ${String(e)}`))
        .finally(() => (expiring = false));
    }, ORDER_EXPIRY_TICK_MS),
  );

  const slt = app.get(SltJobs);
  const outages = app.get(OutageService);
  const relocations = app.get(RelocationService);
  let cancellingCheckouts = false;
  timers.push(
    setInterval(() => {
      if (cancellingCheckouts) return;
      cancellingCheckouts = true;
      slt
        .cancelExpiredCheckouts()
        .then((n) => n > 0 && logger.log(`Đã hủy ${n} phiên thuê slot quá hạn giữ chỗ`))
        .catch((e: unknown) => logger.error(`Hủy phiên thuê slot quá hạn lỗi: ${String(e)}`))
        .finally(() => (cancellingCheckouts = false));
    }, RENTAL_CHECKOUT_EXPIRY_TICK_MS),
  );

  let activatingStockingOverdue = false;
  const activateStockingOverdue = () => {
    if (activatingStockingOverdue) return;
    activatingStockingOverdue = true;
    slt
      .autoActivateStockingOverdue()
      .then((n) => n > 0 && logger.log(`Đã tự kích hoạt ${n} hóa đơn quá hạn lưu kho`))
      .catch((e: unknown) => logger.error(`Tự kích hoạt hóa đơn quá hạn lỗi: ${String(e)}`))
      .finally(() => (activatingStockingOverdue = false));
  };
  // Chạy ngay khi khởi động để bù hóa đơn quá hạn trong lúc dịch vụ tắt (FR-SLT-42 AC2).
  activateStockingOverdue();
  timers.push(setInterval(activateStockingOverdue, RENTAL_CHECKOUT_EXPIRY_TICK_MS));

  let handlingExpiry = false;
  const handleExpiryJobs = () => {
    if (handlingExpiry) return;
    handlingExpiry = true;
    // Ghi lần ngừng bán trước: job thanh lý bỏ qua hóa đơn còn lần ngừng chờ duyệt (FR-EXP-14).
    outages
      .syncOutages()
      .then((n) => n > 0 && logger.log(`Đã ghi hoặc cập nhật ${n} lần máy ngừng bán`))
      .catch((e: unknown) => logger.error(`Ghi lần máy ngừng bán lỗi: ${String(e)}`))
      .then(() =>
        Promise.all([
          slt.scanExpiringRentals(),
          slt.sendExpiringNotices(),
          slt.autoTransitionToGrace(),
          slt.recordGraceFees(),
          slt.autoTransitionToLiquidated(),
          relocations.refundOverdueChoices(),
          relocations.resumeOverdueRentals(),
        ]),
      )
      .then(
        ([
          expiringCount,
          noticesCount,
          graceCount,
          feeCount,
          liquidatedCount,
          refundCount,
          resumedCount,
        ]) => {
          if (expiringCount > 0) logger.log(`Đã chuyển ${expiringCount} hóa đơn sang EXPIRING`);
          if (noticesCount > 0) logger.log(`Đã gửi ${noticesCount} thông báo hết hạn T-7/T-3`);
          if (graceCount > 0) logger.log(`Đã xử lý ${graceCount} hóa đơn chuyển GRACE/RENEWED`);
          if (feeCount > 0) logger.log(`Đã ghi ${feeCount} khoản phí lưu kho ân hạn`);
          if (liquidatedCount > 0) logger.log(`Đã chuyển ${liquidatedCount} hóa đơn sang thanh lý`);
          if (refundCount > 0) logger.log(`Đã tự chọn hoàn tiền cho ${refundCount} hóa đơn`);
          if (resumedCount > 0) logger.log(`Đã chạy tiếp ${resumedCount} kỳ thuê sau chuyển slot`);
        },
      )
      .catch((e: unknown) => logger.error(`Quét hết hạn và ân hạn lỗi: ${String(e)}`))
      .finally(() => (handlingExpiry = false));
  };
  // Chạy ngay khi khởi động để bù kiểm tra hết hạn / ân hạn trong lúc dịch vụ tắt
  handleExpiryJobs();
  timers.push(setInterval(handleExpiryJobs, RENTAL_CHECKOUT_EXPIRY_TICK_MS));

  const claims = app.get(RefundClaimsService);
  let maintainingClaims = false;
  timers.push(
    setInterval(() => {
      if (maintainingClaims) return;
      maintainingClaims = true;
      claims
        .runMaintenance()
        .then(({ expired, alerted, contactsPurged }) => {
          if (expired + alerted + contactsPurged > 0) {
            logger.log(
              `Phiếu khiếu nại: ${expired} hết hạn, ${alerted} cảnh báo quá SLA, ${contactsPurged} xóa liên hệ`,
            );
          }
        })
        .catch((e: unknown) => logger.error(`Bảo trì phiếu khiếu nại lỗi: ${String(e)}`))
        .finally(() => (maintainingClaims = false));
    }, REFUND_CLAIM_TICK_MS),
  );

  // ADR-0032 mục 9: xóa tệp bằng chứng camera tới hạn — quét theo mốc, bù được sau downtime.
  const evidence = app.get(EvdService);
  let purgingEvidence = false;
  timers.push(
    setInterval(() => {
      if (purgingEvidence) return;
      purgingEvidence = true;
      evidence
        .runMaintenance()
        .then(({ purged }) => {
          if (purged > 0) logger.log(`Bằng chứng camera: xóa ${purged} tệp tới hạn`);
        })
        .catch((e: unknown) => logger.error(`Xóa bằng chứng camera lỗi: ${String(e)}`))
        .finally(() => (purgingEvidence = false));
    }, REFUND_CLAIM_TICK_MS),
  );

  // ADR-0066 mục 7: xóa CCCD của tài khoản đã vô hiệu hóa quá STAFF_IDENTITY_RETENTION_DAYS.
  const identity = app.get(StaffIdentityService);
  let purgingIdentity = false;
  timers.push(
    setInterval(() => {
      if (purgingIdentity) return;
      purgingIdentity = true;
      identity
        .runPurge()
        .then(({ purged }) => {
          if (purged > 0) logger.log(`CCCD nhân viên: xóa ${purged} hồ sơ tới hạn`);
        })
        .catch((e: unknown) => logger.error(`Xóa CCCD tới hạn lỗi: ${String(e)}`))
        .finally(() => (purgingIdentity = false));
    }, REFUND_CLAIM_TICK_MS),
  );

  const rev = app.get(RevService);
  let refreshingPayouts = false;
  const refreshPayouts = () => {
    if (refreshingPayouts) return;
    refreshingPayouts = true;
    rev
      .refreshPayouts()
      .catch((e: unknown) => logger.error(`Cập nhật kỳ chi trả lỗi: ${String(e)}`))
      .finally(() => (refreshingPayouts = false));
  };
  // Chạy ngay khi khởi động để bù kỳ lỡ chốt trong lúc dịch vụ tắt.
  refreshPayouts();
  timers.push(setInterval(refreshPayouts, PAYOUT_TICK_MS));

  const alr = app.get(AlrService);
  let dispatchingEmails = false;
  const dispatchEmails = () => {
    if (dispatchingEmails) return;
    dispatchingEmails = true;
    alr
      .dispatchDueEmails()
      .then(({ sent, failed }) => {
        if (sent + failed > 0) logger.log(`Email thông báo: ${sent} đã gửi, ${failed} lỗi`);
      })
      .catch((e: unknown) => logger.error(`Gửi email thông báo lỗi: ${String(e)}`))
      .finally(() => (dispatchingEmails = false));
  };
  // Chạy ngay khi khởi động để gửi bù email xếp hàng trong lúc dịch vụ tắt.
  dispatchEmails();
  timers.push(setInterval(dispatchEmails, EMAIL_TICK_MS));

  let sweepingAlerts = false;
  const sweepAlerts = () => {
    if (sweepingAlerts) return;
    sweepingAlerts = true;
    Promise.all([alr.sweepDoorOpenAlerts(), alr.sweepLowStockAlerts(), alr.escalateOverdueAlerts()])
      .then(([doors, stocks, escalated]) => {
        if (doors + stocks + escalated > 0)
          logger.log(
            `Cảnh báo: ${doors} cửa mở quá hạn, ${stocks} slot cạn/hết, ${escalated} nâng mức`,
          );
      })
      .catch((e: unknown) => logger.error(`Quét cảnh báo lỗi: ${String(e)}`))
      .finally(() => (sweepingAlerts = false));
  };
  sweepAlerts();
  timers.push(setInterval(sweepAlerts, 60_000));

  let sweepingExpiry = false;
  const sweepExpiry = () => {
    if (sweepingExpiry) return;
    sweepingExpiry = true;
    alr
      .sweepExpiringRentals()
      .then(({ notified7, notified3 }) => {
        if (notified7 + notified3 > 0) {
          logger.log(`Nhắc hạn hợp đồng: ${notified7} mốc 7 ngày, ${notified3} mốc 3 ngày`);
        }
      })
      .catch((e: unknown) => logger.error(`Quét hết hạn hợp đồng lỗi: ${String(e)}`))
      .finally(() => (sweepingExpiry = false));
  };
  sweepExpiry();
  timers.push(setInterval(sweepExpiry, 5 * 60_000));

  const exp = app.get(ExpJobs);
  let sweepingReturns = false;
  const sweepReturns = () => {
    if (sweepingReturns) return;
    sweepingReturns = true;
    // ExpJobs tự bắt lỗi và ghi log, nên nhịp này không cần catch.
    exp
      .processReminders()
      .then(() => exp.processForfeitures())
      .then(() => exp.processAutoReceipts())
      .finally(() => (sweepingReturns = false));
  };
  sweepReturns();
  timers.push(setInterval(sweepReturns, BOTTLE_RETURN_TICK_MS));

  const mnt = app.get(MntService);
  const autoTickets = app.get(AutoTicketService);
  let sweepingMaintenance = false;
  const sweepMaintenance = () => {
    if (sweepingMaintenance) return;
    sweepingMaintenance = true;
    Promise.all([
      mnt.runPeriodicMaintenance(),
      mnt.remindOverdueTickets(),
      autoTickets.openOfflineTickets(),
    ])
      .then(([periodic, overdue, offline]) => {
        if (periodic + overdue + offline > 0)
          logger.log(
            `Bảo trì: nhắc ${periodic} máy đến hạn kiểm tra, ${overdue} phiếu quá hạn, ${offline} phiếu máy mất kết nối`,
          );
      })
      .catch((e: unknown) => logger.error(`Quét bảo trì lỗi: ${String(e)}`))
      .finally(() => (sweepingMaintenance = false));
  };
  sweepMaintenance();
  timers.push(setInterval(sweepMaintenance, MAINTENANCE_TICK_MS));

  const batchExpiry = app.get(BatchExpiryService);
  let sweepingBatches = false;
  const sweepBatches = () => {
    if (sweepingBatches) return;
    sweepingBatches = true;
    batchExpiry
      .notifyExpiringBatches()
      .then((n) => n > 0 && logger.log(`Đã báo ${n} lô sắp hết hạn`))
      .catch((e: unknown) => logger.error(`Quét lô sắp hết hạn lỗi: ${String(e)}`))
      .finally(() => (sweepingBatches = false));
  };
  sweepBatches();
  timers.push(setInterval(sweepBatches, BATCH_EXPIRY_TICK_MS));

  logger.log(
    `Đã bật job: hết hạn đơn, hết hạn phiên thuê slot, tự kích hoạt hóa đơn quá hạn lưu kho, phiếu khiếu nại, kỳ chi trả, gửi email, quét cảnh báo, nhắc hết hạn hợp đồng, phiếu trả hàng, bảo trì, lô sắp hết hạn${options.dispense ? ', điều phối lệnh xịt' : ''}`,
  );
  return () => timers.forEach(clearInterval);
}
