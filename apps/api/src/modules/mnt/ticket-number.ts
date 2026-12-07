/** Số phiếu bảo trì `MNT-YYYYMMDD-XXXX`, duy nhất toàn cục nhờ `uq_ticket_number`. */
export function newTicketNumber(now: Date): string {
  const date = now.toISOString().slice(0, 10).replace(/-/g, '');
  const random = Math.random().toString(36).substring(2, 6).toUpperCase();
  return `MNT-${date}-${random}`;
}
