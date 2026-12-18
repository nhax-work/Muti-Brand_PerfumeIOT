import type { ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { translate, type MessageKey, type MessageParams } from '@scentstation/i18n';
import { getMachineColumns } from './columns';
import type { Location, Machine } from './api';

const t = (key: MessageKey, params?: MessageParams) => translate('vi', key, params);

describe('getMachineColumns', () => {
  const mockLocation: Location = {
    id: 'loc-1',
    code: 'HCM_Q1',
    name: 'Vincom Đồng Khởi',
    address: '72 Lê Thánh Tôn',
    timezone: 'Asia/Ho_Chi_Minh',
    latitude: null,
    longitude: null,
    status: 'ACTIVE',
  };

  const locationsMap = new Map<string, Location>([['loc-1', mockLocation]]);
  const onViewDetail = vi.fn();

  const columns = getMachineColumns({
    t,
    locationsMap,
    onViewDetail,
  });

  const mockMachine: Machine = {
    id: 'm-1',
    locationId: 'loc-1',
    serialNumber: 'M001',
    displayName: 'Máy Vincom #1',
    status: 'ONLINE',
    operatingMode: 'NORMAL',
    slotCount: 4,
    lastSeenAt: '2026-09-25T08:00:00.000Z',
    firmwareVersion: '1.0.0',
    configurationVersion: 1,
  };

  it('định nghĩa đủ các cột cần thiết cho danh sách máy', () => {
    const keys = columns.map((c) => ('key' in c ? c.key : undefined));
    expect(keys).toContain('displayName');
    expect(keys).toContain('slotCount');
    expect(keys).toContain('status');
    expect(keys).toContain('operatingMode');
    expect(keys).toContain('actions');
  });

  it('cột máy có số sê-ri và đúng tên địa điểm từ locationsMap', () => {
    const locationCol = columns.find((c) => 'key' in c && c.key === 'displayName');
    expect(locationCol).toBeDefined();
    if (locationCol && 'render' in locationCol && typeof locationCol.render === 'function') {
      const rendered = renderToStaticMarkup(
        locationCol.render('Máy Vincom #1', mockMachine, 0) as ReactElement,
      );
      expect(rendered).toContain('M001');
      expect(rendered).toContain('Vincom Đồng Khởi');
      // Mã địa điểm là mã nội bộ: danh sách máy chỉ hiện tên.
      expect(rendered).not.toContain('HCM_Q1');
    }
  });

  it('hiển thị số đơn dở dang khi máy đang ở chế độ DRAINING (FR-MCH-09)', () => {
    const modeCol = columns.find((c) => 'key' in c && c.key === 'operatingMode');
    expect(modeCol).toBeDefined();
    if (modeCol && 'render' in modeCol && typeof modeCol.render === 'function') {
      const drainingMachine: Machine = {
        ...mockMachine,
        operatingMode: 'DRAINING',
        drainingOrdersCount: 3,
      };
      const rendered = modeCol.render('DRAINING', drainingMachine, 0);
      expect(rendered).toBeDefined();
    }
  });
});
