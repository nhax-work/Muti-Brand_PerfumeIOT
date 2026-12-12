import { Module } from '@nestjs/common';
import { MchModule } from '../mch/index.js';
import { IotController } from './iot.http.js';
import { IotMqttGateway } from './iot.mqtt.js';
import { IotQueries } from './iot.queries.js';
import { IotService } from './iot.service.js';
import { DeviceTestService } from './device-test.service.js';
import { DeviceTestController } from './device-test.http.js';
import { DeviceTestMqttGateway } from './device-test.mqtt.js';

/** MchModule: phản hồi đẩy cấu hình là `Machine` dựng bằng MchService. MCH không import IOT. */
@Module({
  imports: [MchModule],
  controllers: [IotController, DeviceTestController],
  providers: [IotService, IotMqttGateway, IotQueries, DeviceTestService, DeviceTestMqttGateway],
  exports: [IotService, IotMqttGateway, DeviceTestService, DeviceTestMqttGateway],
})
export class IotModule {}
