import { DownloadOutlined } from '@ant-design/icons';
import { Button } from 'antd';
import { useI18n } from '@/shared/i18n';
import { type CsvColumn, csvFileName, downloadCsv, toCsv } from './csv';

/**
 * Nút "Xuất CSV" (FR-RPT-14): xuất đúng các dòng bảng đang hiện, theo bộ lọc hiện tại. Không có dòng nào
 * thì nút bị khóa.
 */
export function ExportCsvButton<T>({
  fileName,
  columns,
  rows,
}: {
  readonly fileName: string;
  readonly columns: readonly CsvColumn<T>[];
  readonly rows: readonly T[] | undefined;
}) {
  const { t } = useI18n();
  return (
    <Button
      icon={<DownloadOutlined />}
      disabled={!rows || rows.length === 0}
      onClick={() => rows && downloadCsv(csvFileName(fileName), toCsv(columns, rows))}
    >
      {t('ui.exportCsv')}
    </Button>
  );
}
