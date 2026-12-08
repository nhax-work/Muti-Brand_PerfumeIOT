import { act, cleanup, screen, waitFor } from '@testing-library/react';
import { useEffect, useState } from 'react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { installDomStubs, renderScreen } from '@/test-utils';
import { LocationPicker } from './LocationPicker';

vi.mock('leaflet/dist/leaflet.css', () => ({}));

type Handler = (event?: unknown) => void;
const latLng = (lat: number, lng: number) => ({ lat, lng, wrap: () => ({ lat, lng }) });

interface FakeMarker {
  position: [number, number];
  handlers: Record<string, Handler>;
  removed: boolean;
}
let markers: FakeMarker[] = [];
let mapHandlers: Record<string, Handler> = {};
let tileHandlers: Record<string, Handler> = {};
let view: { center: [number, number]; zoom: number } | null = null;
let failToStart = false;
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
        const map = {
          setView(center: [number, number], zoom: number) {
            view = { center, zoom };
            return map;
          },
          on(event: string, handler: Handler) {
            mapHandlers[event] = handler;
            return map;
          },
          getZoom: () => view?.zoom ?? 0,
          invalidateSize: vi.fn(),
          remove: removeMap,
        };
        return map;
      },
      tileLayer: () => tileLayer,
      divIcon: (options: unknown) => options,
      marker: (position: [number, number]) => {
        const entry: FakeMarker = { position, handlers: {}, removed: false };
        markers.push(entry);
        const marker = {
          on(event: string, handler: Handler) {
            entry.handlers[event] = handler;
            return marker;
          },
          addTo: () => marker,
          setLatLng(next: [number, number]) {
            entry.position = next;
            return marker;
          },
          getLatLng: () => latLng(...entry.position),
          remove() {
            entry.removed = true;
          },
        };
        return marker;
      },
    },
  };
});

type Value = { latitude: number | null; longitude: number | null };
let setValue: (value: Value) => void = () => undefined;
/** Giữ giá trị như form cha, để đổi tọa độ mà không mất provider của renderScreen. */
function Harness({
  initial,
  onPick,
}: {
  initial: Value;
  onPick: (lat: number, lng: number) => void;
}) {
  const [value, set] = useState(initial);
  useEffect(() => {
    setValue = set;
  }, []);
  return <LocationPicker {...value} onPick={onPick} />;
}

beforeAll(installDomStubs);
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  markers = [];
  mapHandlers = {};
  tileHandlers = {};
  view = null;
  failToStart = false;
});

describe('LocationPicker (FR-MCH-03, FR-SLT-62)', () => {
  it('test_FR_SLT_62_location_picker_click_sets_coordinates', async () => {
    const onPick = vi.fn();
    renderScreen(<LocationPicker onPick={onPick} />);

    // Chưa có tọa độ: mở ở TP.HCM, chưa cắm ghim.
    await waitFor(() => expect(mapHandlers['click']).toBeDefined());
    expect(view).toEqual({ center: [10.7769, 106.7009], zoom: 12 });
    expect(markers).toHaveLength(0);

    act(() => mapHandlers['click']!({ latlng: latLng(10.79512345678, 106.72198765432) }));
    // Làm tròn 6 chữ số như ô nhập.
    expect(onPick).toHaveBeenCalledWith(10.795123, 106.721988);
  });

  it('test_FR_SLT_62_location_picker_pin_follows_typed_value_and_drag', async () => {
    const onPick = vi.fn();
    renderScreen(<Harness initial={{ latitude: 10.77, longitude: 106.7 }} onPick={onPick} />);

    await waitFor(() => expect(markers).toHaveLength(1));
    expect(view).toEqual({ center: [10.77, 106.7], zoom: 16 });
    expect(markers[0]!.position).toEqual([10.77, 106.7]);

    // Gõ tay / tìm địa chỉ ra tọa độ mới → ghim dời theo, không tạo ghim thứ hai, bản đồ bay tới đó.
    act(() => setValue({ latitude: 10.8, longitude: 106.65 }));
    await waitFor(() => expect(markers[0]!.position).toEqual([10.8, 106.65]));
    expect(markers).toHaveLength(1);
    expect(view).toEqual({ center: [10.8, 106.65], zoom: 16 });

    // Kéo ghim xong → báo tọa độ mới; form trả lại đúng tọa độ đó thì khung nhìn đứng yên.
    markers[0]!.position = [10.81, 106.66];
    act(() => markers[0]!.handlers['dragend']!());
    expect(onPick).toHaveBeenCalledWith(10.81, 106.66);
    act(() => setValue({ latitude: 10.81, longitude: 106.66 }));
    await waitFor(() => expect(markers[0]!.position).toEqual([10.81, 106.66]));
    expect(view).toEqual({ center: [10.8, 106.65], zoom: 16 });

    // Xóa trống hai ô → gỡ ghim.
    act(() => setValue({ latitude: null, longitude: null }));
    await waitFor(() => expect(markers[0]!.removed).toBe(true));
  });

  it('test_FR_SLT_62_location_picker_failure_keeps_manual_entry', async () => {
    failToStart = true;
    renderScreen(<LocationPicker onPick={vi.fn()} />);

    expect(
      await screen.findByText('Không tải được bản đồ. Bạn vẫn nhập tọa độ bằng tay được.'),
    ).toBeTruthy();
  });

  it('gỡ bản đồ khi đóng form', async () => {
    const view1 = renderScreen(<LocationPicker onPick={vi.fn()} />);
    await waitFor(() => expect(mapHandlers['click']).toBeDefined());
    view1.unmount();
    expect(removeMap).toHaveBeenCalledTimes(1);
  });
});
