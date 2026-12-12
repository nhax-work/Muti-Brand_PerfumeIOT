/**
 * Danh sách ngân hàng phổ biến theo mã BIN chuẩn NAPAS / VietQR.
 */
export interface BankInfo {
  readonly bin: string;
  readonly code: string;
  readonly name: string;
}

export const VIETQR_BANKS: readonly BankInfo[] = [
  { bin: '970436', code: 'VCB', name: 'Vietcombank' },
  { bin: '970415', code: 'CTG', name: 'VietinBank' },
  { bin: '970418', code: 'BIDV', name: 'BIDV' },
  { bin: '970405', code: 'AGR', name: 'Agribank' },
  { bin: '970422', code: 'MB', name: 'MB Bank' },
  { bin: '970407', code: 'TCB', name: 'Techcombank' },
  { bin: '970416', code: 'ACB', name: 'ACB' },
  { bin: '970432', code: 'VPB', name: 'VPBank' },
  { bin: '970423', code: 'TPB', name: 'TPBank' },
  { bin: '970403', code: 'STB', name: 'Sacombank' },
  { bin: '970441', code: 'VIB', name: 'VIB' },
  { bin: '970443', code: 'SHB', name: 'SHB' },
  { bin: '970437', code: 'HDB', name: 'HDBank' },
  { bin: '970448', code: 'OCB', name: 'OCB' },
  { bin: '970426', code: 'MSB', name: 'MSB' },
];

/** Hiển thị tên ngân hàng kèm mã BIN (ví dụ: "Vietcombank (970436)"). */
export function formatBankName(bin: string): string {
  const found = VIETQR_BANKS.find((b) => b.bin === bin);
  return found ? `${found.name} (${bin})` : bin;
}
