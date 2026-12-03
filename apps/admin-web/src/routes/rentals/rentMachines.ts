import type { AvailableSlot } from './api';

/** Một máy trên màn thuê: các slot trống của nó và tổng số ô để vẽ đủ dãy như máy thật. */
export interface RentMachine {
  readonly machineId: string;
  readonly machineName: string;
  readonly locationName: string;
  /** Số ô cần vẽ: tổng slot của máy, không nhỏ hơn số thứ tự slot trống lớn nhất. */
  readonly bayCount: number;
  /** Slot trống theo số thứ tự ô. */
  readonly freeSlots: ReadonlyMap<number, AvailableSlot>;
}

/** Gom danh sách slot trống thành từng máy, giữ thứ tự máy chủ trả (địa điểm, tên máy). */
export function groupByMachine(slots: readonly AvailableSlot[]): RentMachine[] {
  const machines = new Map<
    string,
    { machine: Omit<RentMachine, 'bayCount'>; free: Map<number, AvailableSlot>; total: number }
  >();
  for (const slot of slots) {
    let entry = machines.get(slot.machineId);
    if (!entry) {
      const free = new Map<number, AvailableSlot>();
      entry = {
        machine: {
          machineId: slot.machineId,
          machineName: slot.machineDisplayName || slot.machineId,
          locationName: slot.locationName,
          freeSlots: free,
        },
        free,
        total: slot.machineSlotCount ?? 0,
      };
      machines.set(slot.machineId, entry);
    }
    entry.free.set(slot.slotNumber, slot);
  }
  return [...machines.values()].map(({ machine, free, total }) => ({
    ...machine,
    bayCount: Math.max(total, ...free.keys()),
  }));
}

/** Id của thẻ máy, để bản đồ cuộn tới máy của địa điểm vừa chọn. */
export const machineCardId = (machineId: string) => `rent-machine-card-${machineId}`;

/** Một địa điểm còn slot trống và đã có tọa độ, để hiện trên bản đồ (FR-SLT-62). */
export interface MapLocation {
  readonly locationId: string;
  readonly name: string;
  readonly latitude: number;
  readonly longitude: number;
  readonly freeCount: number;
  readonly machineIds: readonly string[];
}

/** Gom slot trống theo địa điểm. Địa điểm chưa có tọa độ chỉ được đếm; slot của nó vẫn ở danh sách. */
export function mapLocations(slots: readonly AvailableSlot[]): {
  readonly locations: readonly MapLocation[];
  readonly missingCount: number;
} {
  const locations = new Map<string, MapLocation>();
  const missing = new Set<string>();
  for (const slot of slots) {
    const { locationId, latitude, longitude } = slot;
    // So sánh lỏng để cả máy chủ bản cũ (thiếu trường) cũng được coi là chưa có tọa độ.
    if (latitude == null || longitude == null) {
      missing.add(locationId);
      continue;
    }
    const current = locations.get(locationId);
    const machineIds = current?.machineIds ?? [];
    locations.set(locationId, {
      locationId,
      name: slot.locationName,
      latitude,
      longitude,
      freeCount: (current?.freeCount ?? 0) + 1,
      machineIds: machineIds.includes(slot.machineId)
        ? machineIds
        : [...machineIds, slot.machineId],
    });
  }
  return { locations: [...locations.values()], missingCount: missing.size };
}
