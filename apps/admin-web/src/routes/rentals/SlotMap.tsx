import { Alert, Typography } from 'antd';
import 'leaflet/dist/leaflet.css';
import { useEffect, useRef, useState } from 'react';
import { useI18n } from '@/shared/i18n';
import type { MapLocation } from './rentMachines';

const TILE_URL = 'https://tile.openstreetmap.org/{z}/{x}/{y}.png';
/** OpenStreetMap yêu cầu luôn ghi nguồn bản đồ. */
const ATTRIBUTION =
  '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">OpenStreetMap</a>';
const MAX_ZOOM = 19;
const SINGLE_LOCATION_ZOOM = 15;

interface Props {
  readonly locations: readonly MapLocation[];
  /** Số địa điểm có slot trống nhưng chưa nhập tọa độ. */
  readonly missingCount: number;
  readonly onSelect: (location: MapLocation) => void;
}

/**
 * Bản đồ địa điểm còn slot trống (FR-SLT-62). Chỉ là phần thêm: bản đồ không tải được hoặc địa điểm chưa có
 * tọa độ thì danh sách bên dưới vẫn đủ để thuê. Leaflet tải khi cần, lỗi tải không làm hỏng trang.
 */
export function SlotMap({ locations, missingCount, onSelect }: Props) {
  const { t } = useI18n();
  const container = useRef<HTMLDivElement>(null);
  const [failed, setFailed] = useState(false);
  // Bản đồ chỉ dựng lại khi địa điểm đổi, không phải mỗi lần trang vẽ lại.
  const select = useRef(onSelect);
  useEffect(() => {
    select.current = onSelect;
  }, [onSelect]);
  const key = JSON.stringify(locations);

  useEffect(() => {
    const points = JSON.parse(key) as MapLocation[];
    let cancelled = false;
    let remove: (() => void) | undefined;

    const draw = async () => {
      const { default: L } = await import('leaflet');
      if (cancelled || !container.current) return;
      const map = L.map(container.current, { scrollWheelZoom: false });
      remove = () => map.remove();
      L.tileLayer(TILE_URL, { attribution: ATTRIBUTION, maxZoom: MAX_ZOOM })
        .on('tileload', () => setFailed(false))
        .on('tileerror', () => setFailed(true))
        .addTo(map);
      for (const point of points) {
        // Dựng phần tử thay vì chuỗi HTML, để tên địa điểm không bao giờ được hiểu là mã.
        const pin = document.createElement('span');
        pin.textContent = String(point.freeCount);
        L.marker([point.latitude, point.longitude], {
          icon: L.divIcon({ className: 'rent-map-pin', html: pin, iconSize: [32, 32] }),
          title: t('ui.rentMapPin', { location: point.name, count: point.freeCount }),
          alt: t('ui.rentMapPin', { location: point.name, count: point.freeCount }),
        })
          .on('click', () => select.current(point))
          .addTo(map);
      }
      if (points.length === 1) {
        map.setView([points[0]!.latitude, points[0]!.longitude], SINGLE_LOCATION_ZOOM);
      } else {
        map.fitBounds(
          points.map((p) => [p.latitude, p.longitude]),
          { padding: [40, 40], maxZoom: SINGLE_LOCATION_ZOOM },
        );
      }
    };
    if (points.length > 0) {
      draw().catch(() => {
        if (!cancelled) setFailed(true);
      });
    }
    return () => {
      cancelled = true;
      remove?.();
    };
  }, [key, t]);

  return (
    <div>
      {failed && (
        <Alert
          type="warning"
          showIcon
          style={{ marginBottom: 8 }}
          message={t('ui.rentMapFailed')}
        />
      )}
      {locations.length > 0 && (
        <div ref={container} className="rent-map" role="region" aria-label={t('ui.rentMapTitle')} />
      )}
      {missingCount > 0 && (
        <Typography.Text type="secondary">
          {t('ui.rentMapMissing', { count: missingCount })}
        </Typography.Text>
      )}
    </div>
  );
}
