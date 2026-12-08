/**
 * Tra địa chỉ ra tọa độ qua Nominatim của OpenStreetMap — cùng nguồn với lớp bản đồ.
 *
 * Quy định dùng Nominatim: tối đa 1 yêu cầu/giây, không tra theo từng ký tự gõ. Vì vậy chỉ tra khi người
 * dùng bấm nút, và nút khóa trong lúc đang tra. Chỉ gửi chuỗi địa chỉ của địa điểm đặt máy (nơi công cộng),
 * không gửi dữ liệu cá nhân nào. Nền tảng chỉ đặt máy ở Việt Nam nên giới hạn kết quả trong nước.
 */

const SEARCH_URL = 'https://nominatim.openstreetmap.org/search';
export const GEOCODE_MAX_RESULTS = 5;
/** Cùng độ chính xác với ô nhập tọa độ. */
const DECIMALS = 6;

export interface GeocodeResult {
  readonly label: string;
  readonly latitude: number;
  readonly longitude: number;
}

interface NominatimPlace {
  readonly display_name: string;
  readonly lat: string;
  readonly lon: string;
}

const round = (value: number) => Number(value.toFixed(DECIMALS));

export async function geocodeAddress(
  query: string,
  locale: string,
  signal?: AbortSignal,
): Promise<GeocodeResult[]> {
  const params = new URLSearchParams({
    q: query,
    format: 'jsonv2',
    limit: String(GEOCODE_MAX_RESULTS),
    countrycodes: 'vn',
    'accept-language': locale,
  });
  const response = await fetch(`${SEARCH_URL}?${params.toString()}`, {
    signal,
    headers: { Accept: 'application/json' },
  });
  if (!response.ok) throw new Error(`Nominatim ${response.status}`);
  const places = (await response.json()) as NominatimPlace[];
  return places
    .map((place) => ({
      label: place.display_name,
      latitude: round(Number(place.lat)),
      longitude: round(Number(place.lon)),
    }))
    .filter((place) => Number.isFinite(place.latitude) && Number.isFinite(place.longitude));
}
