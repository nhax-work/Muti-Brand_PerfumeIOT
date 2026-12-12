import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { App as AntdApp, ConfigProvider } from 'antd';
// Bản ESM: Vite nạp `antd/locale/*` (CommonJS) thành `{ default }`, locale antd mất trên trình duyệt.
import enUS from 'antd/es/locale/en_US';
import viVN from 'antd/es/locale/vi_VN';
import type { Locale } from 'antd/es/locale';
import { useState, type ReactNode } from 'react';
import { ApiRequestError } from '@/shared/api';
import { AuthProvider, ReauthProvider } from '@/shared/auth';
import { I18nProvider, useI18n } from '@/shared/i18n';
import { ADMIN_THEME } from './theme';

/**
 * Ô chọn ngày hiện `30/11/2026` như mọi chỗ khác (shared/format.ts) thay vì `2026-11-30` mặc định của
 * antd. Chỉ đổi cách hiện; giá trị gửi máy chủ vẫn do màn hình tự `format('YYYY-MM-DD')`.
 */
function withDayFirstDates(locale: Locale): Locale {
  const dayFirst = { fieldDateFormat: 'DD/MM/YYYY', fieldDateTimeFormat: 'DD/MM/YYYY HH:mm' };
  // DatePicker đơn đọc `DatePicker`, RangePicker đọc `Calendar`: vá cả hai.
  return {
    ...locale,
    ...(locale.DatePicker && {
      DatePicker: { ...locale.DatePicker, lang: { ...locale.DatePicker.lang, ...dayFirst } },
    }),
    ...(locale.Calendar && {
      Calendar: { ...locale.Calendar, lang: { ...locale.Calendar.lang, ...dayFirst } },
    }),
  };
}

// `Modal.confirm`, `notification` gọi tĩnh nằm ngoài cây React nên không đọc được theme ở ConfigProvider
// bên dưới — không khai ở đây thì nút chính của chúng về xanh dương mặc định của antd.
ConfigProvider.config({ theme: ADMIN_THEME });

const ANTD_LOCALES = { vi: withDayFirstDates(viVN), en: withDayFirstDates(enUS) } as const;

function createQueryClient(): QueryClient {
  return new QueryClient({
    defaultOptions: {
      queries: {
        // Lỗi 4xx là câu trả lời thật của máy chủ (sai quyền, không tồn tại) — thử lại vô ích.
        retry: (failureCount, error) =>
          !(error instanceof ApiRequestError && error.status >= 400 && error.status < 500) &&
          failureCount < 2,
      },
    },
  });
}

/**
 * Chữ của component antd (phân trang, DatePicker, Empty...) đi theo ngôn ngữ đang chọn. Theme đen
 * trắng đặt ở đây; trang xác thực lồng `AUTH_THEME` để có góc vuông, ô nhập cao.
 */
function AntdLocaleBridge({ children }: { children: ReactNode }) {
  const { locale } = useI18n();
  return (
    <ConfigProvider locale={ANTD_LOCALES[locale]} theme={ADMIN_THEME}>
      <AntdApp>{children}</AntdApp>
    </ConfigProvider>
  );
}

export function AppProviders({ children }: { children: ReactNode }) {
  const [queryClient] = useState(createQueryClient);
  return (
    <QueryClientProvider client={queryClient}>
      <I18nProvider>
        <AntdLocaleBridge>
          <AuthProvider>
            <ReauthProvider>{children}</ReauthProvider>
          </AuthProvider>
        </AntdLocaleBridge>
      </I18nProvider>
    </QueryClientProvider>
  );
}
