/**
 * Gửi MỘT bản tin telemetry (spec/contracts/mqtt.md §3) thay cho máy, để demo các cảnh báo đi từ số đo
 * cảm biến mà bộ giả lập (`npm run sim`) không gửi: cửa mở ngoài phiếu (FR-ALR-18) và lỗi cơ cấu xịt
 * (FR-ALR-05, tự tạo phiếu bảo trì theo FR-ALR-13). ADR-0038 mục 9.
 *
 *   npm run sim:telemetry -- --door open             # M001 báo cửa mở
 *   npm run sim:telemetry -- --door closed           # M001 báo cửa đóng
 *   npm run sim:telemetry -- --door closed --fault 2 # cửa đóng, cơ cấu slot 2 báo FAULT
 *   npm run sim:telemetry -- --door open --serial M002
 *
 * Cảnh báo cửa mở chỉ sinh khi bản tin trước đó báo cửa đóng (hoặc chưa có bản tin cửa nào): muốn báo
 * lại thì gửi `--door closed` rồi `--door open`. Để cửa mở quá DOOR_OPEN_ALERT_MIN phút thì có thêm
 * cảnh báo cửa mở quá lâu (FR-ALR-03), nên demo xong nhớ gửi `--door closed`.
 *
 * Broker lấy từ --broker, rồi MQTT_URL trong .env. Máy thật cùng serial đang chạy thì bản tin kế tiếp
 * của máy thật sẽ ghi đè trạng thái cửa.
 */

import 'dotenv/config';
import { parseArgs } from 'node:util';
import { connect } from 'mqtt';

const { values } = parseArgs({
  options: {
    serial: { type: 'string', default: 'M001' },
    door: { type: 'string' },
    fault: { type: 'string', multiple: true },
    power: { type: 'string', default: 'AC' },
    broker: { type: 'string' },
  },
});

function fail(message: string): never {
  console.error(message);
  console.error('Ví dụ: npm run sim:telemetry -- --door open   hoặc   --door closed --fault 2');
  process.exit(1);
}

if (values.door !== 'open' && values.door !== 'closed') {
  fail(`--door phải là open hoặc closed, nhận được: ${values.door ?? '(trống)'}`);
}
if (!['AC', 'BATTERY', 'LOW_BATTERY'].includes(values.power)) {
  fail(`--power phải là AC, BATTERY hoặc LOW_BATTERY, nhận được: ${values.power}`);
}
const faultSlots = (values.fault ?? []).map(Number);
if (faultSlots.some((slot) => !Number.isInteger(slot) || slot < 1)) {
  fail(`--fault phải là số slot nguyên dương, nhận được: ${values.fault?.join(', ')}`);
}

const serial = values.serial;
const broker = values.broker ?? process.env['MQTT_URL'] ?? 'mqtt://localhost:1883';
const message = {
  schema_version: 1,
  machine_serial: serial,
  ts: new Date().toISOString(),
  door_open: values.door === 'open',
  power_status: values.power,
  // Chỉ gửi slot báo lỗi: máy chủ chỉ ghi số đo của slot có trong bản tin.
  slots: [...new Set(faultSlots)].map((slot) => ({ slot_number: slot, actuator_status: 'FAULT' })),
};

const client = connect(broker, { clientId: `telemetry-cli-${Date.now()}` });

client.on('connect', () => {
  client.publish(`scentstation/${serial}/telemetry`, JSON.stringify(message), { qos: 1 }, (err) => {
    if (err) fail(`Lỗi gửi telemetry: ${err.message}`);
    const faults = faultSlots.length > 0 ? `, slot lỗi: ${faultSlots.join(', ')}` : '';
    console.log(`Đã gửi telemetry của ${serial}: cửa ${values.door}${faults}`);
    client.end();
    process.exit(0);
  });
});

client.on('error', (err) => fail(`Lỗi kết nối MQTT: ${err.message}`));
