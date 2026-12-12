import { cleanup, fireEvent, screen } from '@testing-library/react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { installDomStubs, renderScreen } from '@/test-utils';
import { TelemetryCard } from './components/TelemetryCard';

const readingsQuery = vi.fn();
let showFault = false;
let showDoors = false;
vi.mock('./api', async () => ({
  ...(await vi.importActual<typeof import('./api')>('./api')),
  useSensorReadings: (machineId: string, params: unknown) => {
    readingsQuery(machineId, params);
    return {
      isLoading: false,
      data: {
        items: [
          ...(showDoors
            ? [
                {
                  id: 'door-1',
                  machineId: 'm-1',
                  slotId: null,
                  readingType: 'DOOR_1_OPEN',
                  numericValue: 1,
                  unit: null,
                  measuredAt: '2026-12-11T00:00:00Z',
                },
                {
                  id: 'door-2',
                  machineId: 'm-1',
                  slotId: null,
                  readingType: 'DOOR_2_OPEN',
                  numericValue: 0,
                  unit: null,
                  measuredAt: '2026-12-11T00:00:00Z',
                },
              ]
            : []),
          {
            id: 'r-1',
            machineId: 'm-1',
            slotId: 's-1',
            readingType: 'ESTIMATED_REMAINING_ML',
            numericValue: 48.2,
            unit: 'ml',
            measuredAt: '2026-10-26T03:00:00Z',
          },
          {
            id: 'r-2',
            machineId: 'm-1',
            slotId: null,
            readingType: 'DOOR_OPEN',
            numericValue: 0,
            unit: null,
            measuredAt: '2026-10-26T03:00:00Z',
          },
          ...(showFault
            ? [
                {
                  id: 'r-3',
                  machineId: 'm-1',
                  slotId: 's-1',
                  readingType: 'ACTUATOR_STATUS',
                  numericValue: null,
                  unit: null,
                  measuredAt: '2026-12-09T00:00:00Z',
                  payload: { actuator_status: 'FAULT', slot_number: 1 },
                },
                {
                  id: 'r-4',
                  machineId: 'm-1',
                  slotId: null,
                  readingType: 'DRIVER_STATUS',
                  numericValue: 0,
                  unit: null,
                  measuredAt: '2026-12-09T00:00:00Z',
                  payload: {
                    healthy: false,
                    hard_timeout: false,
                    fault_code: 'READ_MISMATCH',
                    pcf_expected: 65503,
                    pcf_actual: 0,
                  },
                },
              ]
            : []),
        ],
        meta: { page: 1, pageSize: 20, total: 2 },
      },
    };
  },
  useDeviceEvents: () => ({
    isLoading: false,
    data: {
      items: [
        {
          id: 'e-1',
          machineId: 'm-1',
          deviceEventId: 'EVT-1',
          eventType: 'SENSOR_ERROR',
          payload: { sensor: 'door_switch' },
          occurredAt: '2026-10-26T02:00:00Z',
          receivedAt: '2026-10-26T02:00:01Z',
        },
        {
          id: 'e-2',
          machineId: 'm-1',
          deviceEventId: 'SERVER-1',
          eventType: 'CONNECTION_LOST',
          payload: {
            source: 'SERVER',
            cause: 'UNKNOWN',
            last_heartbeat_at: '2026-10-26T01:50:00Z',
            heartbeat_gap_sec: 600,
            evidence: 'HEARTBEAT_TIMEOUT',
          },
          occurredAt: '2026-10-26T02:00:00Z',
          receivedAt: '2026-10-26T02:00:00Z',
        },
      ],
      meta: { page: 1, pageSize: 20, total: 1 },
    },
  }),
}));

const SLOTS = [{ id: 's-1', slotNumber: 1 }] as never[];

beforeAll(installDomStubs);
afterEach(() => {
  cleanup();
  readingsQuery.mockClear();
  showFault = false;
  showDoors = false;
});

describe('TelemetryCard (FR-IOT-04, 05)', () => {
  it('hiện tên và trạng thái riêng cửa 1/cửa 2', () => {
    showDoors = true;
    renderScreen(<TelemetryCard machineId="m-1" slots={SLOTS} />);
    expect(screen.getByText('Cửa 1')).toBeTruthy();
    expect(screen.getByText('Cửa 2')).toBeTruthy();
    expect(screen.getByText('Đang mở')).toBeTruthy();
    expect(screen.getByText('Đã đóng')).toBeTruthy();
  });
  it('hiện FAULT và nguyên nhân driver từ payload, thay vì dấu gạch ngang', () => {
    showFault = true;
    renderScreen(<TelemetryCard machineId="m-1" slots={SLOTS} />);
    expect(screen.getByText('FAULT')).toBeTruthy();
    expect(screen.getByText('READ_MISMATCH')).toBeTruthy();
  });
  it('test_FR_IOT_04_list_sensor_readings — số đo hiện slot, loại, giá trị kèm đơn vị; số đo mức máy ghi "Cả máy"', () => {
    renderScreen(<TelemetryCard machineId="m-1" slots={SLOTS} />);
    expect(screen.getByText('#1')).toBeTruthy();
    expect(screen.getByText('48.2 ml')).toBeTruthy();
    expect(screen.getByText('Cả máy')).toBeTruthy();
    expect(readingsQuery).toHaveBeenCalledWith('m-1', { page: 1 });
  });

  it('test_FR_IOT_05_list_device_events — sự kiện lỗi hiện kèm chi tiết payload', () => {
    renderScreen(<TelemetryCard machineId="m-1" slots={SLOTS} />);
    fireEvent.click(screen.getByText('Sự kiện thiết bị'));
    expect(screen.getByText('SENSOR_ERROR')).toBeTruthy();
    expect(screen.getByText('{"sensor":"door_switch"}')).toBeTruthy();
    expect(screen.getByText('Mất liên lạc')).toBeTruthy();
    expect(screen.getByText('Khoảng cách heartbeat: 600 giây')).toBeTruthy();
    expect(screen.getByText('Nguyên nhân: chưa xác định')).toBeTruthy();
  });
});
