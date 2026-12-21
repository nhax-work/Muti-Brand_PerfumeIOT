import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

// Rào chắn mã nguồn; không thay thế đo mức GPIO và thử tải trên thiết bị thật.
const source = readFileSync('arduino/ScentStationValveDevice/ScentStationValveDevice.ino', 'utf8');
function body(name: string) {
  const start = source.search(
    new RegExp(
      `^(?:void|bool|const char\\*) (?:ARDUINO_ISR_ATTR )?${name}\\([^\\n;]*\\)\\s*\\{`,
      'm',
    ),
  );
  expect(start).toBeGreaterThan(-1);
  return source.slice(start, source.indexOf('\n}', start) + 2);
}

describe('Tách test mode khỏi luồng thanh toán trên firmware', () => {
  it('TEST giữ mở đến TEST OFF; mất mạng hoặc hết lease chỉ dừng tải và cần heartbeat mới', () => {
    const pause = body('pauseTestControl');
    expect(pause).toContain('stopTestPump()');
    expect(pause).toContain('serviceTestLease.pause()');
    expect(pause).toContain('testControlPaused = true');
    expect(pause).not.toMatch(/testMode = false|wifiTestSession = false|managedTestSession = ""/);
    expect(body('loop')).not.toContain('exitTestMode()');
    expect(body('handleManagedTestFrame')).toContain('serviceTestLease.resume(sequence, millis())');
    expect(body('processTestCommand')).not.toContain('exitTestMode()');
    expect(body('startTestPump')).toContain('testControlPaused');
    expect(body('processTestCommand')).toContain('line != "TEST OFF"');
  });
  it('TEST USB/web chạy được khi cửa mở nhưng vẫn báo trạng thái thật và khóa cửa cho giao dịch', () => {
    expect(body('doorBlocksActuation')).toContain(
      'DevicePolicy::doorBlocksActuation(testMode, doorOpen())',
    );
    for (const name of [
      'waitValveDelay',
      'startTestPump',
      'armSlotCycle',
      'startContinuousService',
      'armRepeatCycle',
      'serviceRepeatCycle',
      'serviceSlotCycle',
      'runTestLight',
    ]) {
      expect(body(name)).toContain('doorBlocksActuation()');
      expect(body(name)).not.toContain('doorOpen()');
    }
    expect(body('safetyCheck')).toContain('doorOpen(), configReady');
    expect(body('safetyCheck')).not.toContain('doorBlocksActuation()');
    const loop = body('loop');
    const customer = loop.slice(
      loop.indexOf('if (state == DeviceState::DISPENSING)'),
      loop.indexOf('if (serviceContinuousRunning)'),
    );
    expect(customer).toContain('if (doorOpen()) valves.trip()');
    const test = loop.slice(
      loop.indexOf('if (serviceContinuousRunning)'),
      loop.indexOf('// Original payment/button flow'),
    );
    expect(test).toContain('doorBlocksActuation()');
    expect(test).not.toContain('doorOpen()');
    for (const name of ['writeTestReply', 'publishTelemetry', 'printDriverStatus'])
      expect(body(name)).toContain('doorOpen()');
  });
  it('TEST web dùng chữ ký thật, sequence và lease; không ghi flash khi bơm đang ON', () => {
    const managed = body('handleManagedTestFrame');
    expect(managed).toContain('verifyCommand(doc, false)');
    expect(managed).toContain('serviceTestLease.accept(sequence, millis(), stopping)');
    expect(managed).toContain('session != managedTestSession');
    expect(managed).toContain('action == "KEEPALIVE"');
    expect(managed).toContain('action.startsWith("SPRAY ")');
    expect(managed).toContain('configuredTestPulse = true');
    const continuous = body('startContinuousService');
    expect(continuous).toContain('ServiceTestLease::LEASE_MS * 1000');
    expect(continuous).toContain('ServiceTestLease::MAX_PRIME_MS');
    expect(continuous).toContain('doorBlocksActuation()');
    expect(continuous).not.toMatch(/preferences\.|LittleFS|flowBurst|RESTART_GAP_MS/);
    expect(body('prepareValve')).toContain('timerAlarm(cutoffTimer, ACTUATOR_MAX_MS * 1000');
    expect(body('runTestLight')).toContain('timerAlarm(cutoffTimer, ACTUATOR_MAX_MS * 1000');
    expect(body('cutOffPumps')).toContain('serviceLeaseTimeout = true');
    const loop = body('loop');
    const branch = loop.slice(
      loop.indexOf('if (serviceContinuousRunning)'),
      loop.indexOf('if (resting &&'),
    );
    expect(branch).toContain('handleWifiTest()');
    expect(branch).toContain('publishHealth()');
    expect(branch).not.toMatch(/connectNetwork|flushOutbox|preferences\.|LittleFS/);
  });
  it('chống phát lại tra trong RAM khi xử lý lệnh, chỉ đọc flash lúc khởi động', () => {
    expect(source).toMatch(
      /^bool tokenSeen\(const String& token\) \{ return tokenHistory\.contains\(token\.c_str\(\)\); \}$/m,
    );
    const remember = body('rememberToken');
    expect(remember.indexOf('if (written != token.length()) return false')).toBeLessThan(
      remember.indexOf('tokenHistory.set(historyNext, token.c_str())'),
    );
    // Phải ghi đúng ô vòng của file vừa lưu, trước khi con trỏ chuyển sang ô kế tiếp.
    expect(remember.indexOf('tokenHistory.set(')).toBeLessThan(
      remember.indexOf('historyNext = (historyNext + 1)'),
    );
    expect(body('setup')).toContain('if (storageReady) storageReady = loadTokenHistory();');
    expect(source.match(/loadTokenHistory\(\)/g)).toHaveLength(2);
    // Đọc thiếu lịch sử phải khóa bơm, không được coi như đã đọc hết.
    const load = body('loadTokenHistory');
    expect(load).toContain('if (!file) return false;');
  });
  it('REPEAT USB kiểm tra thời gian riêng, thiếu giá trị dùng slot và không lấy SET hoặc PRIME', () => {
    const action = body('processTestCommand');
    const repeat = action.slice(
      action.indexOf('line.startsWith("REPEAT ")'),
      action.indexOf('} else if (line.startsWith("CYCLE "))'),
    );
    expect(repeat).toContain('!fromSerial || wifiTestSession');
    expect(repeat).toContain('parseRepeatCommand(line.c_str(), repeat)');
    expect(repeat).toContain('armRepeatCycle(repeat.slot, repeat.durationMs)');
    expect(body('handleManagedTestFrame')).toContain(
      'armRepeatCycle(repeat.slot, repeat.durationMs)',
    );
    expect(action).toContain('repeatCycle.active() && line != "STOP"');
    const arm = body('armRepeatCycle');
    for (const guard of [
      'slot >= SLOT_COUNT',
      '!testMode',
      'wifiTestSession',
      'state != DeviceState::IDLE',
      'testPumpRunning',
      'primeActive',
      'slotCycle.enabled()',
      'resting',
      'valveTransition',
      '!cutoffTimer',
      'hardTimeout',
      '!valves.healthy()',
      'doorBlocksActuation()',
    ])
      expect(arm).toContain(guard);
    expect(arm).toContain('configReady ? slots[slot].runMs : PUMP_RUN_MS');
    expect(arm).toContain('durationOverride ? durationOverride');
    expect(arm).toContain('ACTUATOR_MAX_MS - VALVE_LEAD_MS - VALVE_TAIL_MS');
    expect(arm).not.toMatch(/testRunMs\[|preferences\.|queueMessage/);
    expect(body('startTestPump')).toContain('repeatCycle.active() ? repeatCycle.duration()');
  });
  it('REPEAT đếm sau khi tắt/đóng tải; STOP và lỗi/cửa mở hủy cả lúc nghỉ', () => {
    const stop = body('stopTestPump');
    expect(stop.indexOf('stopOutputs()')).toBeLessThan(stop.indexOf('repeatCycle.completePulse'));
    expect(stop).toContain('completedRepeat && !hardTimeout && valves.healthy()');
    expect(stop).toContain('repeatCycle.stop()');
    expect(stop).toContain('digitalRead(BUTTON_PINS[i])), LOW, millis(), false');
    const service = body('serviceRepeatCycle');
    expect(service).toContain('hardTimeout || !valves.healthy() || doorBlocksActuation()');
    expect(service).toContain('!resting && repeatCycle.ready(millis())');
    const loop = body('loop');
    expect(loop.indexOf('if (!tailCompleted || hardTimeout')).toBeLessThan(
      loop.indexOf('stopTestPump(completedRepeat)'),
    );
    expect(loop.indexOf('serviceRepeatCycle()')).toBeGreaterThan(
      loop.indexOf('handleTestSerial()'),
    );
    expect(loop.indexOf('serviceRepeatCycle()')).toBeLessThan(loop.indexOf('connectNetwork()'));
    expect(body('updateButtons')).toContain('!primeActive && !repeatCycle.active()');
    expect(body('processTestCommand')).toContain(
      'REPEAT active=%u slot=%u duration=%lu ms completed=%llu',
    );
  });
  it('cấu hình thời gian từng slot phải hợp lệ nguyên bộ trước khi áp dụng cho lượt khách', () => {
    const config = body('applyConfiguration');
    expect(config).toContain('slot_timing_version');
    expect(config).toContain('PumpTiming::resolve');
    expect(config).toContain('const bool useBoardDefault = slot["actuator_run_ms"].isNull()');
    expect(config).toContain('perSlotTiming, VALVE_LEAD_MS, VALVE_TAIL_MS, useBoardDefault');
    expect(config).toContain('slot["actuator_run_ms"].is<unsigned long>()');
    expect(config).toContain('next[index] = {enabled, duration,');
    expect(config.indexOf('if (index < 0')).toBeLessThan(config.indexOf('preferences.putUInt'));
    expect(config.indexOf('if (!seen[i]) return')).toBeLessThan(
      config.indexOf('slots[i] = next[i]'),
    );
    expect(body('startPump')).toContain('prepareValve(activeSlot, slots[activeSlot].runMs)');
  });
  it('CYCLE chỉ sáng đèn chờ, giữ bơm/van tắt và yêu cầu nhả rồi nhấn mới', () => {
    const arm = body('armSlotCycle');
    for (const guard of [
      '!testMode',
      'testPumpRunning',
      'primeActive',
      'resting',
      '!cutoffTimer',
      'hardTimeout',
      '!valves.healthy()',
    ])
      expect(arm).toContain(guard);
    expect(arm).toContain('doorBlocksActuation()');
    expect(arm.indexOf('stopOutputs()')).toBeLessThan(arm.indexOf('valves.enable()'));
    expect(arm).not.toMatch(/valves\.select|PUMP_ON_LEVEL|startTestPump\(/);
    expect(arm).toContain('LOW, millis(), false');
    expect(arm).toContain('digitalWrite(LIGHT_PINS[slot], LIGHT_ON_LEVEL)');
    expect(body('updateButtons')).toContain('slotCycle.waiting() && i == slotCycle.slot()');
    expect(body('startTestPump')).toContain('!slotCycle.press(slot, millis())');
    expect(body('startTestPump')).toContain('slotCycle.duration()');
  });

  it('CYCLE hết lượt/STOP không trả về chế độ nút tự do; timeout/lỗi vẫn tắt tải', () => {
    const stop = body('stopTestPump');
    expect(stop.indexOf('stopOutputs()')).toBeLessThan(stop.indexOf('slotCycle.finish()'));
    expect(stop).not.toContain('slotCycle.clear()');
    const safety = body('serviceSlotCycle');
    expect(safety).toContain('slotCycle.expired(millis())');
    expect(safety).toContain('hardTimeout || !valves.healthy()');
    expect(safety).toContain('doorBlocksActuation()');
    expect(safety).toContain('stopTestPump()');
    const commands = body('processTestCommand');
    expect(commands).toContain('slotCycle.enabled() && line != "STOP"');
    expect(commands).toContain('line.startsWith("CYCLE ")');
    expect(body('exitTestMode')).toContain('slotCycle.clear()');
    const loop = body('loop');
    const localWait = loop.indexOf('if (slotCycle.waiting() && !wifiTestSession)');
    expect(localWait).toBeGreaterThan(loop.indexOf('serviceSlotCycle()'));
    expect(localWait).toBeLessThan(loop.indexOf('connectNetwork()'));
    expect(loop).toContain('if (completedCycle) Serial.println(!hardTimeout && valves.healthy()');
    expect(loop.indexOf('if (!tailCompleted || hardTimeout')).toBeLessThan(
      loop.indexOf('CYCLE COMPLETE'),
    );
  });
  it('chẩn đoán ký thật dùng quyền slot riêng và không bỏ khóa driver/cửa', () => {
    expect(body('acceptCommand')).toContain(
      'DevicePolicy::allowDevelopmentSignature(diagnostic, DEV_ALLOW_UNSIGNED_COMMANDS)',
    );
    expect(body('acceptCommand')).toContain('safetyCheck(slot, diagnostic)');
    expect(body('startPump')).toContain('safetyCheck(activeSlot, !customer)');
    expect(body('applyConfiguration')).toContain('diagnostic_enabled');
    expect(body('safetyCheck')).toContain('doorOpen()');
    expect(body('safetyCheck')).toContain('valves.healthy(), hardTimeout');
  });

  it('báo FAULT không ghi flash khi đang chạy tải, giữ snapshot và sự kiện có outbox', () => {
    const report = body('serviceFaultReporting');
    expect(
      report.indexOf('state != DeviceState::IDLE || testPumpRunning || valveTransition'),
    ).toBeLessThan(report.indexOf('queueMessage('));
    expect(report).toContain('driverFaultEventQueued');
    expect(report).toContain('!clockReady || !storageReady');
    expect(report).toContain('"DISPENSE_ERROR"');
    expect(report).toContain('queueMessage("event", event)');
    const snapshot = body('writeDriverSnapshot');
    expect(snapshot).toContain('valveBus.faultWritten');
    expect(snapshot).toContain('valveBus.faultRead');
    expect(body('publishTelemetry')).toContain('driverFaulted() ? "FAULT"');
    expect(body('publishTelemetry')).toContain(
      'testPumpRunning && testSlot == i ? "RUNNING" : "IDLE"',
    );
    expect(body('publishTelemetry')).not.toMatch(/digitalWrite|valves\.(enable|begin)|timerStart/);
    expect(body('serviceDriver')).not.toMatch(/queueMessage|LittleFS|publishPayload/);
    const loop = body('loop');
    expect(loop.indexOf('state == DeviceState::WAITING && driverFaulted()')).toBeLessThan(
      loop.indexOf('state == DeviceState::WAITING && millis() - armedAtMs >= pressWindowMs'),
    );
  });
  it('đo tín hiệu Wi-Fi không điều khiển tải, chỉ quét trong phiên USB rảnh', () => {
    const status = body('printWifiStatus');
    expect(status).toContain('status == WL_CONNECTED');
    expect(status).toContain('RSSI=N/A');
    expect(status).not.toMatch(
      /digitalWrite|valves\.|timerStart|WiFi\.(begin|disconnect|reconnect)/,
    );
    const action = body('processTestCommand');
    const scan = action.slice(
      action.indexOf('line == "WIFISCAN"'),
      action.indexOf('line == "I2CSCAN"'),
    );
    for (const guard of [
      '!fromSerial',
      '!testMode',
      'wifiTestSession',
      'state != DeviceState::IDLE',
      'testPumpRunning',
      'primeActive',
      'resting',
      'valveTransition',
    ])
      expect(scan).toContain(guard);
    expect(scan.indexOf('stopOutputs()')).toBeLessThan(scan.indexOf('WiFi.disconnect'));
    expect(body('handleTestSerial')).toContain('processTestCommand(line, true)');
    expect(body('handleWifiTest')).toContain('processTestCommand(action)');
  });

  it('quét Wi-Fi không chặn watchdog/STOP và không cho nút chạy tải trong lúc quét', () => {
    const loop = body('loop');
    const scanReturn = loop.indexOf('if (wifiScanActive) { serviceWifiScan(); delay(1); return; }');
    expect(scanReturn).toBeGreaterThan(loop.indexOf('serviceDriver()'));
    expect(scanReturn).toBeGreaterThan(loop.indexOf('handleTestSerial()'));
    expect(scanReturn).toBeLessThan(loop.indexOf('updateButtons()'));
    const scan = body('serviceWifiScan');
    expect(scan).toContain('WiFi.scanNetworks(true,');
    expect(scan).toContain('>= 10000');
    expect(scan).not.toMatch(/\bwhile\s*\(|startTestPump|valves\.enable/);
    const cancel = body('cancelWifiScan');
    expect(cancel).toContain('esp_wifi_scan_stop()');
    expect(cancel).toContain('wifiScanActive = false');
    expect(cancel).toContain('LOW, millis(), false');
    const action = body('processTestCommand');
    for (const command of ['TEST OFF', 'STOP']) {
      const start = action.indexOf(`} else if (line == "${command}")`);
      expect(action.slice(start, action.indexOf('} else if', start + 1))).toContain(
        'cancelWifiScan()',
      );
    }
  });

  it('SHOW và LIGHT bị chặn báo trạng thái mà không thay đổi đầu ra', () => {
    const status = body('printDriverStatus');
    for (const field of ['healthy=', 'hardTimeout=', 'resting=', 'firstFault=', 'BUTTON raw']) {
      expect(status).toContain(field);
    }
    expect(status).not.toMatch(/Wire\.|digitalWrite|valves\.(begin|enable|close|trip)|timerStart/);
    const action = body('processTestCommand');
    expect(
      action.slice(
        action.indexOf('if (!runTestLight'),
        action.indexOf('line.startsWith("PRIME ")'),
      ),
    ).toContain('printDriverStatus()');
    expect(
      action.slice(action.indexOf('line == "SHOW"', action.indexOf('line.startsWith("RUN ")'))),
    ).toContain('printDriverStatus()');
  });

  it('giữ lại lỗi PCF đầu tiên dù stopOutputs ghi đóng tải sau đó', () => {
    const start = source.indexOf('void rememberFault(');
    const remember = source.slice(start, source.indexOf('\n  }', start));
    expect(remember.indexOf('if (firstFault) return')).toBeLessThan(
      remember.indexOf('firstFault = reason'),
    );
    for (const reason of ['WRITE_ERROR', 'READ_SHORT', 'READ_MISMATCH'])
      expect(source).toContain(`rememberFault("${reason}"`);
  });
  it('quét địa chỉ I2C với tải tắt và không xóa lỗi driver', () => {
    const action = body('processTestCommand');
    const scan = action.slice(
      action.indexOf('line == "I2CSCAN"'),
      action.indexOf('line == "TEST OFF"', action.indexOf('line == "I2CSCAN"')),
    );
    expect(scan).toContain(
      'state != DeviceState::IDLE || testPumpRunning || primeActive || resting',
    );
    expect(scan.indexOf('stopOutputs()')).toBeLessThan(
      scan.indexOf('Wire.beginTransmission(address)'),
    );
    expect(scan).toContain('address < 127');
    expect(scan).toContain('Wire.endTransmission()');
    expect(scan).not.toMatch(/valves\.begin|valves\.enable|hardTimeout\s*=|Wire\.write/);
  });
  it('thử riêng đèn giữ van đóng, bơm tắt và giữ bộ ngắt độc lập', () => {
    const light = body('runTestLight');
    expect(light).toContain('!testMode || testPumpRunning || valveTransition');
    expect(light).toContain('primeActive || resting || state != DeviceState::IDLE');
    expect(light).toContain('duration == 0 || duration > 3000');
    expect(light).toContain('hardTimeout || !valves.healthy()');
    expect(light).toContain('doorBlocksActuation()');
    expect(light.indexOf('stopOutputs()')).toBeLessThan(light.indexOf('valves.enable()'));
    expect(light.indexOf('timerStart(cutoffTimer)')).toBeLessThan(light.indexOf('valves.enable()'));
    expect(light).toContain('digitalWrite(LIGHT_PINS[slot], LIGHT_ON_LEVEL)');
    expect(light).toContain('waitValveDelay(duration)');
    expect(light.lastIndexOf('stopOutputs()')).toBeGreaterThan(
      light.indexOf('waitValveDelay(duration)'),
    );
    expect(light).toContain('timerStop(cutoffTimer)');
    expect(light).not.toMatch(/valves\.select|PUMP_ON_LEVEL|digitalWrite\(PUMP_PINS/);
    expect(body('waitValveDelay')).toContain('handleTestSerial()');
    expect(body('waitValveDelay')).toContain('generation != stopGeneration');
  });

  it('test bơm bật đúng đèn cùng slot và dừng tắt mọi đèn', () => {
    expect(body('startTestPump')).toContain('digitalWrite(LIGHT_PINS[slot], LIGHT_ON_LEVEL)');
    expect(body('startTestPump')).toContain('digitalWrite(PUMP_PINS[slot], PUMP_ON_LEVEL)');
    expect(body('stopTestPump')).toContain('stopOutputs()');
    expect(body('stopOutputs')).toContain('digitalWrite(LIGHT_PINS[i], LIGHT_OFF_LEVEL)');
  });

  it('khởi động với test/mồi tắt, đặt bơm OFF và không gọi hàm chạy tải', () => {
    expect(source).toContain('bool testMode = false;');
    expect(source).toContain('bool testPumpRunning = false;');
    expect(source).toContain('bool primeActive = false;');
    expect(body('setup')).toContain('digitalWrite(PUMP_PINS[i], PUMP_OFF_LEVEL)');
    expect(body('setup')).not.toMatch(/start(?:Test)?Pump\(|PUMP_ON_LEVEL|processTestCommand\(/);
  });

  it('khách chỉ chạy đúng slot đã được cấp quyền và bật đèn', () => {
    const pump = body('startPump');
    expect(pump).toContain('!customerArmed || state != DeviceState::WAITING || activeSlot < 0');
    expect(pump).toContain('digitalRead(LIGHT_PINS[activeSlot]) != LIGHT_ON_LEVEL');
    expect(pump).toContain('customerArmed = false;');
    expect(pump).toContain('digitalWrite(LIGHT_PINS[activeSlot], LIGHT_ON_LEVEL)');
    expect(body('updateButtons')).toContain('state == DeviceState::WAITING && activeSlot == i');
    expect(body('updateButtons')).toContain('startPump(true)');
  });

  it('test dùng slot và thời điểm riêng, không ghi đè đơn khách', () => {
    for (const name of ['startTestPump', 'stopTestPump']) {
      expect(body(name)).not.toMatch(/\bactiveSlot\b|\bpumpStartedAtMs\b|\bcommandToken\b/);
    }
    expect(body('startTestPump')).toContain('!testMode');
    expect(body('startTestPump')).toContain('state != DeviceState::IDLE');
    expect(body('startTestPump')).toContain('slot >= SLOT_COUNT');
    expect(body('startTestPump')).toContain('testStartedAtMs = millis()');
  });

  it('không cho vào test khi đang chờ/running đơn khách và không tự chạy khi bật test', () => {
    const action = body('processTestCommand');
    const on = action.slice(
      action.indexOf('line == "TEST ON"'),
      action.indexOf('line.startsWith("CYCLE ")', action.indexOf('line == "TEST ON"')),
    );
    expect(on).toContain('state != DeviceState::IDLE');
    expect(on).toContain('incomingCommand = ""');
    expect(on).not.toMatch(/start(?:Test)?Pump\(/);
  });

  it('giữ thứ tự xử lý nút và đơn khách trước lệnh test Wi-Fi ở chế độ thường', () => {
    const loop = body('loop');
    const normal = loop.slice(loop.indexOf('// Original payment/button flow:'));
    expect(normal.indexOf('updateButtons()')).toBeLessThan(normal.indexOf('connectNetwork()'));
    expect(normal.indexOf('applyConfiguration(doc)')).toBeLessThan(
      normal.indexOf('acceptCommand(doc)'),
    );
    expect(normal.indexOf('acceptCommand(doc)')).toBeLessThan(normal.indexOf('handleWifiTest()'));
    expect(loop).toContain('slots[activeSlot].runMs');
  });

  it('mất mạng được nhận ra trong 30 giây nhưng không nối lại hay gửi bù khi khách đang chờ bấm nút', () => {
    expect(body('setup')).toContain('mqtt.setKeepAliveInterval(MqttLink::KEEPALIVE_MS)');
    const connect = body('connectNetwork');
    const guard = connect.indexOf(
      'if (!mqttLink.connectDue(now, mqtt.connected(), clockReady, state == DeviceState::WAITING)) return;',
    );
    expect(guard).toBeGreaterThan(-1);
    expect(guard).toBeLessThan(connect.indexOf('mqtt.connect(MQTT_HOST'));
    // Nghỉ tính từ lúc lần thử kết thúc, nếu không các lần thử chặn vòng lặp nối đuôi nhau.
    expect(connect.indexOf('mqtt.connect(MQTT_HOST')).toBeLessThan(
      connect.indexOf('mqttLink.attemptFinished(millis())'),
    );
    expect(source.match(/mqtt\.connect\(/g)).toHaveLength(1);
    const outbox = body('flushOutbox');
    expect(
      outbox.indexOf('if (!MqttLink::mayBlock(state == DeviceState::WAITING)) return;'),
    ).toBeGreaterThan(-1);
    expect(outbox.indexOf('MqttLink::mayBlock')).toBeLessThan(outbox.indexOf('publishPayload('));
    // Chỉ an toàn khi máy chủ đã nhận ACK: ACK lỗi thì bỏ lệnh, không để khách chờ bấm.
    expect(body('acceptCommand')).toContain(
      'if (!publishPayload("command/result", payload, 1)) { clearCommand(); return; }',
    );
  });
  it('PRESS_TIMEOUT ghi nhớ gián đoạn Wi-Fi hoặc MQTT trước khi hết cửa sổ bấm', () => {
    const loop = body('loop');
    const remember = loop.indexOf('commandConnectionInterrupted = true');
    expect(remember).toBeGreaterThan(-1);
    expect(remember).toBeLessThan(loop.indexOf('rejectCommand(commandToken, "PRESS_TIMEOUT")'));
    expect(loop).toContain('WiFi.status() != WL_CONNECTED || !mqtt.connected()');
    expect(body('acceptCommand')).toContain('commandConnectionInterrupted = false');
    expect(body('rejectCommand')).toContain(
      'doc["connection_interrupted"] = commandConnectionInterrupted',
    );
  });

  it('test_FR_IOT_03_each_connection_registers_will_with_its_own_connection_id', () => {
    // ADR-0062 mục 8 / mqtt.md §2.1: client id và di chúc mới cho mỗi lần thử, trước connect().
    const prepare = body('prepareConnection');
    expect(prepare).toContain('esp_random()');
    expect(prepare).toContain(
      'mqtt.setId(String("machine-") + MACHINE_SERIAL + "-" + connectionId)',
    );
    expect(prepare).toContain('will["state"] = "OFFLINE"');
    expect(prepare).toContain('will["connection_id"] = connectionId');
    // QoS 1, không retain: di chúc cũ không được nằm lại trên broker.
    expect(prepare).toContain('mqtt.beginWill(topic("status"), payload.length(), false, 1)');
    expect(prepare.indexOf('mqtt.beginWill(')).toBeLessThan(prepare.indexOf('mqtt.endWill()'));
    const connect = body('connectNetwork');
    expect(connect.indexOf('prepareConnection()')).toBeGreaterThan(
      connect.indexOf('mqttLink.connectDue('),
    );
    expect(connect.indexOf('prepareConnection()')).toBeLessThan(
      connect.indexOf('mqtt.connect(MQTT_HOST'),
    );
    expect(body('setup')).not.toContain('mqtt.setId(');
    expect(body('publishHealth')).toContain('doc["connection_id"] = connectionId');
    // Đổi Wi-Fi có chủ đích dùng stop() (gửi DISCONNECT) để broker bỏ di chúc.
    expect(body('serviceWifiFailover')).toContain('mqtt.stop()');
  });

  it('quyền mở cửa cần chữ ký thật, khớp version và có hạn; FLOW chỉ nhận USB', () => {
    const config = body('applyConfiguration');
    expect(config).toContain('doorAlarm.revoke()');
    expect(config).toContain('verifyCommand(grant, false)');
    expect(config).toContain('(grant["configuration_version"] | 0U) == version');
    expect(config).toContain('expiry - time(nullptr) <= 120');
    const action = body('processTestCommand');
    const flow = action.slice(
      action.indexOf('line.startsWith("FLOW ")'),
      action.indexOf('line.startsWith("PRIME ")'),
    );
    expect(flow).toContain('!fromSerial');
    expect(flow).toContain('wifiTestSession');
    expect(flow).toContain('parseFlowDuration(secondsText)');
    expect(body('cancelPrime')).toContain('flowForever = false');
    expect(body('serviceDriver')).toContain('serviceDoorAlarm()');
  });

  it('không nhận lệnh retained và không giữ lệnh khách phát trong lúc test để chạy về sau', () => {
    expect(body('readIncoming')).toContain('topic("test/command") && !retained');
    expect(body('readIncoming')).toContain('topic("command") && !testMode && !retained');
    expect(body('handleWifiTest')).toContain('!verifyCommand(doc)');
    expect(body('handleWifiTest')).toContain('tokenSeen(token)');
    expect(body('acceptCommand')).toContain('if (testMode) return;');
  });
});
