import { Alert, Typography } from 'antd';
import type { LatLng, Marker } from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { useEffect, useRef, useState } from 'react';
import { useI18n } from '@/shared/i18n';

const TILE_URL = 'https://tile.openstreetmap.org/{z}/{x}/{y}.png';
/** OpenStreetMap yêu cầu luôn ghi nguồn bản đồ. */
const ATTRIBUTION =
  '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">OpenStreetMap</a>';
const MAX_ZOOM = 19;
/** Chưa có tọa độ: mở ở trung tâm TP.HCM, nơi đặt các máy đầu tiên. */
const DEFAULT_CENTER: [number, number] = [10.7769, 106.7009];
const DEFAULT_ZOOM = 12;
const PICKED_ZOOM = 16;
/** Cùng độ chính xác với ô nhập (`precision={6}`), khoảng 0,1 m. */
const DECIMALS = 6;
const PIN_SIZE = 22;

interface Props {
  readonly latitude?: number | null;
  readonly longitude?: number | null;
  readonly onPick: (latitude: number, longitude: number) => void;
}

const round = (value: number) => Number(value.toFixed(DECIMALS));

/**
 * Bản đồ chọn tọa độ địa điểm (FR-MCH-03, FR-SLT-62): bấm để cắm ghim, kéo ghim để chỉnh. Tọa độ gõ tay
 * ở ô nhập thì ghim chạy theo. Chỉ là phần thêm: bản đồ không tải được thì vẫn nhập tay như cũ.
 */
export function LocationPicker({ latitude, longitude, onPick }: Props) {
  const { t } = useI18n();
  const container = useRef<HTMLDivElement>(null);
  const [failed, setFailed] = useState(false);
  const marker = useRef<Marker | null>(null);
  const pick = useRef(onPick);
  useEffect(() => {
    pick.current = onPick;
  }, [onPick]);

  // Giá trị mới nhất, để bản đồ tải xong (bất đồng bộ) vẫn đặt đúng ghim.
  const latest = useRef<readonly [number, number] | null>(null);
  const placePin = useRef<(() => void) | null>(null);
  // Đứng trước effect dựng bản đồ: lần đầu `latest` đã có giá trị khi bản đồ đọc nó.
  useEffect(() => {
    latest.current = latitude != null && longitude != null ? [latitude, longitude] : null;
    placePin.current?.();
  }, [latitude, longitude]);

  const pinTitle = t('ui.locationPickerPin');

  useEffect(() => {
    let cancelled = false;
    let cleanup: (() => void) | undefined;

    const draw = async () => {
      const { default: L } = await import('leaflet');
      if (cancelled || !container.current) return;
      const start = latest.current;
      const instance = L.map(container.current, { scrollWheelZoom: false }).setView(
        start ? [start[0], start[1]] : DEFAULT_CENTER,
        start ? PICKED_ZOOM : DEFAULT_ZOOM,
      );
      L.tileLayer(TILE_URL, { attribution: ATTRIBUTION, maxZoom: MAX_ZOOM })
        .on('tileload', () => setFailed(false))
        .on('tileerror', () => setFailed(true))
        .addTo(instance);

      // Tọa độ do chính bản đồ báo ra (bấm, kéo ghim): khi quay về qua form thì chỉ dời ghim, không
      // dời khung nhìn — người dùng đang nhìn đúng chỗ đó.
      let reported: readonly [number, number] | null = null;
      const report = (position: LatLng) => {
        const wrapped = position.wrap();
        reported = [round(wrapped.lat), round(wrapped.lng)];
        pick.current(reported[0], reported[1]);
      };

      // Đặt / dời ghim theo giá trị hiện tại. Tọa độ từ bên ngoài (gõ tay, tìm địa chỉ) thì bay tới.
      placePin.current = () => {
        const point = latest.current;
        if (!point) {
          marker.current?.remove();
          marker.current = null;
          return;
        }
        const position: [number, number] = [point[0], point[1]];
        if (marker.current) {
          marker.current.setLatLng(position);
        } else {
          marker.current = L.marker(position, {
            draggable: true,
            title: pinTitle,
            alt: pinTitle,
            icon: L.divIcon({ className: 'location-picker-pin', iconSize: [PIN_SIZE, PIN_SIZE] }),
          })
            .on('dragend', () => {
              if (marker.current) report(marker.current.getLatLng());
            })
            .addTo(instance);
        }
        const fromMap = reported !== null && reported[0] === point[0] && reported[1] === point[1];
        reported = null;
        if (!fromMap) instance.setView(position, Math.max(instance.getZoom(), PICKED_ZOOM));
      };
      placePin.current();
      instance.on('click', (event) => report(event.latlng));

      // Modal mở có hiệu ứng: khung bản đồ đổi cỡ sau khi Leaflet đã đo, phải đo lại.
      const resize =
        typeof ResizeObserver === 'undefined'
          ? undefined
          : new ResizeObserver(() => instance.invalidateSize());
      resize?.observe(container.current);
      cleanup = () => {
        resize?.disconnect();
        instance.remove();
        marker.current = null;
        placePin.current = null;
      };
    };
    draw().catch(() => {
      if (!cancelled) setFailed(true);
    });
    return () => {
      cancelled = true;
      cleanup?.();
    };
  }, [pinTitle]);

  return (
    <div>
      {failed && (
        <Alert
          type="warning"
          showIcon
          style={{ marginBottom: 8 }}
          message={t('ui.locationMapFailed')}
        />
      )}
      <Typography.Text type="secondary" style={{ display: 'block', marginBottom: 6 }}>
        {t('ui.locationPickerHint')}
      </Typography.Text>
      <div
        ref={container}
        className="location-picker"
        role="region"
        aria-label={t('ui.locationPickerTitle')}
      />
    </div>
  );
}
