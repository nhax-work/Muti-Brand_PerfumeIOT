/** A privileged diagnostic may test a maintenance slot, but never a disabled machine/slot. */
export function diagnosticMachineAllowed(mode: string): boolean {
  return mode === 'NORMAL' || mode === 'MAINTENANCE';
}

export function diagnosticSlotAllowed(status: string, dosageMl: string | number | null): boolean {
  return (
    ['AVAILABLE', 'UNAVAILABLE', 'MAINTENANCE'].includes(status) &&
    dosageMl !== null &&
    Number.isFinite(Number(dosageMl)) &&
    Number(dosageMl) > 0
  );
}
