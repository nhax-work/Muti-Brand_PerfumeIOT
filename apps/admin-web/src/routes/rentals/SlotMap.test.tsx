import { act, cleanup, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { installDomStubs, renderScreen } from '@/test-utils';
import type { AvailableSlot } from './api';
import { mapLocations } from './rentMachines';
import { SlotMap } from './SlotMap';

vi.mock('leaflet/dist/leaflet.css', () => ({}));

type Handler = () => void;
interface FakeMarker {
  position: [number, number];
  options: { title: string; icon: { html: HTMLElement } };
  click?: Handler;
}
let markers: FakeMarker[] = [];
let tileHandlers: Record<string, Handler> = {};
let failToStart = false;
let attribution = '';
const removeMap = vi.fn();

vi.mock('leaflet', () => {
  const tileLayer = {
    on(event: string, handler: Handler) {
      tileHandlers[event] = handler;
      return tileLayer;
    },
    addTo: () => tileLayer,
  };
  return {
    default: {
      map: () => {
        if (failToStart) throw new Error('không dựng được bản đồ');
        return { remove: removeMap, setView: vi.fn(), fitBounds: vi.fn() };
      },
      tileLayer: (_url: string, options: { attribution: string }) => {
        attribution = options.attribution;
        return tileLayer;
      },
      divIcon: (options: unknown) => options,
      marker: (position: [number, number], options: FakeMarker['options']) => {
        const entry: FakeMarker = { position, options };
        markers.push(entry);
        const marker = {
          on(_event: string, handler: Handler) {
            entry.click = handler;
            return marker;
          },
          addTo: () => marker,
        };
        return marker;
      },
    },
  };
});

const slot = (overrides: Partial<AvailableSlot>): AvailableSlot => ({
  slotId: 's-1',
  machineId: 'm-1',
  machineDisplayName: 'Máy 1',
  slotNumber: 1,
  machineSlotCount: 4,
  locationId: 'l-1',
  locationName: 'Vincom <b>Đồng Khởi</b>',
  latitude: 10.77,
  longitude: 106.7,
  interestLevel: null,
  monthlyRentPrice: '1000000.0000',
  graceFeePerDay: '0.0000',
  ...overrides,
});

beforeAll(installDomStubs);
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  markers = [];
  tileHandlers = {};
  failToStart = false;
});

describe('mapLocations (FR-SLT-62)', () => {
  it('gom theo địa điểm, đếm riêng địa điểm chưa có tọa độ', () => {
    const result = mapLocations([
      slot({}),
      slot({ slotId: 's-2', machineId: 'm-2', slotNumber: 2 }),
      slot({ slotId: 's-3', locationId: 'l-2', latitude: null, longitude: null }),
      slot({ slotId: 's-4', locationId: 'l-2', latitude: null, longitude: null }),
    ]);
    expect(result.missingCount).toBe(1);
    expect(result.locations).toEqual([
      {
        locationId: 'l-1',
        name: 'Vincom <b>Đồng Khởi</b>',
        latitude: 10.77,
        longitude: 106.7,
        freeCount: 2,
        machineIds: ['m-1', 'm-2'],
      },
    ]);
  });
});

describe('SlotMap (FR-SLT-62)', () => {
  const { locations } = mapLocations([slot({})]);

  it('vẽ điểm, ghi nguồn OpenStreetMap và báo địa điểm được chọn', async () => {
    const onSelect = vi.fn();
    const view = renderScreen(
      <SlotMap locations={locations} missingCount={2} onSelect={onSelect} />,
    );
    await waitFor(() => expect(markers).toHaveLength(1));
    expect(markers[0]!.position).toEqual([10.77, 106.7]);
    expect(markers[0]!.options.icon.html.textContent).toBe('1');
    // Tên địa điểm chỉ nằm ở thuộc tính title, không được chèn thành HTML.
    expect(markers[0]!.options.icon.html.innerHTML).not.toContain('<b>');
    expect(attribution).toContain('OpenStreetMap');
    expect(screen.getByText(/2 địa điểm chưa có tọa độ/)).toBeTruthy();

    markers[0]!.click!();
    expect(onSelect).toHaveBeenCalledWith(locations[0]);
    view.unmount();
    expect(removeMap).toHaveBeenCalledTimes(1);
  });

  it('ảnh bản đồ hoặc thư viện không tải được thì báo, trang không hỏng', async () => {
    renderScreen(<SlotMap locations={locations} missingCount={0} onSelect={vi.fn()} />);
    await waitFor(() => expect(tileHandlers['tileerror']).toBeDefined());
    act(() => tileHandlers['tileerror']!());
    expect(screen.getByText(/Không tải được bản đồ/)).toBeTruthy();
    act(() => tileHandlers['tileload']!());
    expect(screen.queryByText(/Không tải được bản đồ/)).toBeNull();
    cleanup();

    failToStart = true;
    renderScreen(<SlotMap locations={locations} missingCount={0} onSelect={vi.fn()} />);
    expect(await screen.findByText(/Không tải được bản đồ/)).toBeTruthy();
  });

  it('không địa điểm nào có tọa độ thì chỉ hiện ghi chú', () => {
    renderScreen(<SlotMap locations={[]} missingCount={3} onSelect={vi.fn()} />);
    expect(screen.queryByRole('region')).toBeNull();
    expect(screen.getByText(/3 địa điểm chưa có tọa độ/)).toBeTruthy();
  });
});
