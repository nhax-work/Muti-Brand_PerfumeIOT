import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiRequestError, recordKioskInteraction, useKioskCatalog } from '@/shared/api';
import { config } from '@/shared/config';
import { I18nProvider, useI18n } from '@/shared/i18n';
import { KioskSessionProvider } from '@/shared/session';
import CatalogScreen from './CatalogScreen';

const mockNavigate = vi.fn();
const mockMutate = vi.fn();
const mockReset = vi.fn();
let mockCreated: unknown = undefined;
type CancelCallbacks = { onSuccess?: () => void; onError?: (error: unknown) => void };
let mockCancelError: unknown = null;
let mockStatus: unknown = undefined;
let mockStatusFailures = 0;
let mockCreateError: unknown = null;
const mockRemember = vi.fn();
const mockForget = vi.fn();
const mockCancelOrphaned = vi.fn();
/** Mặc định máy chủ hủy thành công; test đổi bằng `mockCancelError`. */
const mockCancel = vi.fn((_orderId: string, callbacks?: CancelCallbacks) => {
  if (mockCancelError) callbacks?.onError?.(mockCancelError);
  else callbacks?.onSuccess?.();
});
let mockShowDevTools = true;

vi.mock('@/shared/config', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/shared/config')>();
  return {
    ...actual,
    config: {
      ...actual.config,
      get showDevTools() {
        return mockShowDevTools;
      },
    },
  };
});

vi.mock('react-router', () => ({
  useNavigate: () => mockNavigate,
  useParams: () => ({}),
  useLocation: () => ({ pathname: '/' }),
}));

vi.mock('@/shared/api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/shared/api')>();
  return {
    ...actual,
    useKioskCatalog: vi.fn(),
    recordKioskInteraction: vi.fn(),
    useCreateOrder: () => ({
      mutate: mockMutate,
      reset: mockReset,
      data: mockCreated,
      isPending: false,
      isError: mockCreateError !== null,
      error: mockCreateError,
    }),
    rememberPendingOrder: (id: string) => mockRemember(id),
    forgetPendingOrder: () => mockForget(),
    cancelOrphanedOrder: () => mockCancelOrphaned(),
    useOrderStatus: () => ({ data: mockStatus, failureCount: mockStatusFailures }),
    useCancelOrder: () => ({
      mutate: mockCancel,
      reset: vi.fn(),
      isPending: false,
      error: mockCancelError,
    }),
    useConfirmReady: () => ({ mutate: vi.fn(), reset: vi.fn(), isPending: false }),
  };
});

const mockCatalogData = {
  machineSerial: 'SS-HCM-001',
  machineStatus: 'ONLINE' as const,
  operatingMode: 'NORMAL' as const,
  items: [
    {
      slotId: 'slot-1',
      slotNumber: 1,
      available: true,
      brandName: 'Chanel',
      product: {
        id: 'prod-1',
        allergenCodes: ['LINALOOL' as const, 'COUMARIN' as const],
        otherAllergens: 'Nhựa thơm Peru',
        name: 'Chanel No 5',
        description: 'Hương thơm quyến rũ vượt thời gian',
        imageUrl: 'https://example.com/no5.png',
        fragranceNotes: {
          top: ['Aldehydes', 'Ylang-Ylang'],
          heart: ['Rose', 'Jasmine'],
          base: ['Vanilla', 'Sandalwood'],
        },
      },
      pricePerSpray: '35000',
      currency: 'VND' as const,
    },
    {
      slotId: 'slot-2',
      slotNumber: 2,
      available: true,
      brandName: 'Dior',
      product: {
        id: 'prod-2',
        allergenCodes: [],
        otherAllergens: null,
        name: 'Sauvage',
        description: 'Mạnh mẽ và tươi mát',
        imageUrl: 'https://example.com/sauvage.png',
        fragranceNotes: {
          top: ['Bergamot', 'Pepper'],
          heart: ['Lavender', 'Sichuan Pepper'],
          base: ['Ambroxan', 'Cedar'],
        },
      },
      pricePerSpray: '40000',
      currency: 'VND' as const,
    },
    {
      slotId: 'slot-3',
      slotNumber: 3,
      available: false,
      brandName: null,
      product: null,
      pricePerSpray: null,
      currency: 'VND' as const,
    },
  ],
};

function renderCatalog() {
  return render(
    <I18nProvider>
      <KioskSessionProvider>
        <CatalogScreen />
      </KioskSessionProvider>
    </I18nProvider>,
  );
}

describe('CatalogScreen (FR-ORD-01, FR-ORD-03)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockCreated = undefined;
    mockCancelError = null;
    mockStatus = undefined;
    mockStatusFailures = 0;
    mockCreateError = null;
    vi.mocked(useKioskCatalog).mockReturnValue({
      data: mockCatalogData,
      isLoading: false,
      isError: false,
      error: null,
    } as unknown as ReturnType<typeof useKioskCatalog>);
  });

  afterEach(() => {
    cleanup();
  });

  it('test_FR_ORD_01_kiosk_display_available_products — hiển thị sản phẩm khả dụng kèm thương hiệu và làm mờ slot tạm ngừng', () => {
    renderCatalog();

    expect(screen.getByRole('heading', { level: 2, name: 'Chanel No 5' })).toBeTruthy();
    expect(screen.getByText('Chanel')).toBeTruthy();
    expect(screen.getByRole('heading', { level: 2, name: 'Sauvage' })).toBeTruthy();
    expect(screen.getByText('Dior')).toBeTruthy();
    expect(screen.getByText('Tạm ngừng')).toBeTruthy();
  });

  it('test_FR_ORD_01_unavailable_slot_cannot_be_selected — slot không khả dụng không chạm được', () => {
    renderCatalog();

    const unavailable = screen.getByText('Tạm ngừng').closest('button')!;
    expect(unavailable.disabled).toBe(true);
    fireEvent.click(unavailable);
    expect(mockNavigate).not.toHaveBeenCalled();
  });

  it('test_FR_ORD_01_suspended_rented_slot_keeps_info_and_is_disabled — slot đã thuê tạm ngừng vẫn hiện thông tin nhưng bôi mờ và không bấm được', () => {
    vi.mocked(useKioskCatalog).mockReturnValue({
      data: {
        ...mockCatalogData,
        items: [
          {
            slotId: 'slot-susp',
            slotNumber: 3,
            available: false,
            brandName: 'Maison Aurore',
            product: {
              id: 'prd-susp',
              name: 'Aurore Mist',
              description: null,
              imageUrl: 'https://cdn.test/aurore.webp',
              fragranceNotes: null,
              allergenCodes: [],
              otherAllergens: null,
            },
            pricePerSpray: '30000.0000',
            currency: 'VND',
          },
        ],
      },
      isLoading: false,
      isError: false,
      error: null,
    } as unknown as ReturnType<typeof useKioskCatalog>);

    renderCatalog();

    expect(screen.getByRole('heading', { level: 2, name: 'Aurore Mist' })).toBeTruthy();
    expect(screen.getByText('Maison Aurore')).toBeTruthy();
    expect(screen.getByText('Tạm ngừng')).toBeTruthy();
    const card = screen.getByRole('heading', { level: 2, name: 'Aurore Mist' }).closest('button')!;
    expect(card.disabled).toBe(true);
    fireEvent.click(card);
    expect(mockNavigate).not.toHaveBeenCalled();
  });

  it('test_FR_ORD_01_cards_follow_button_order — thẻ xếp theo số nút trên máy, không bịa dữ liệu', () => {
    vi.mocked(useKioskCatalog).mockReturnValue({
      data: { ...mockCatalogData, items: [...mockCatalogData.items].reverse() },
    } as unknown as ReturnType<typeof useKioskCatalog>);
    const { container } = renderCatalog();

    const numbers = screen.getAllByLabelText(/^Nút số \d$/).map((el) => el.textContent);
    expect(numbers).toEqual(['1', '2', '3']);
    // Slot tạm ngừng không mang thương hiệu/ảnh bịa; không còn nhãn trang trí cũ.
    expect(container.textContent).not.toMatch(/HAUTE SILLAGE|100 ML|ScentStation PARIS/);
    expect(container.querySelectorAll('img')).toHaveLength(2);
  });

  it('test_FR_RPT_06_record_interactions — ghi nhận impression và chuyển hướng khi chọn sản phẩm khả dụng', () => {
    renderCatalog();

    // Kiểm tra impression được ghi cho các slot khả dụng
    expect(recordKioskInteraction).toHaveBeenCalledWith(
      expect.objectContaining({
        eventType: 'PRODUCT_IMPRESSION',
        slotId: 'slot-1',
      }),
    );
    expect(recordKioskInteraction).toHaveBeenCalledWith(
      expect.objectContaining({
        eventType: 'PRODUCT_IMPRESSION',
        slotId: 'slot-2',
      }),
    );

    // Bấm vào thẻ sản phẩm slot 1
    const chanelCard = screen.getByText('Chanel No 5').closest('button');
    expect(chanelCard).not.toBeNull();
    fireEvent.click(chanelCard!);

    // Ghi nhận PRODUCT_SELECTED và điều hướng sang /products/1
    expect(recordKioskInteraction).toHaveBeenCalledWith(
      expect.objectContaining({
        eventType: 'PRODUCT_SELECTED',
        slotId: 'slot-1',
      }),
    );
    expect(mockNavigate).toHaveBeenCalledWith('/products/1');
  });

  function openDetail(name: string) {
    fireEvent.click(screen.getByText(name).closest('button')!);
  }

  it('test_FR_ORD_25_show_press_terms_before_payment — chi tiết hiện số nút; màn QR hiện điều khoản bấm nút cạnh mã', () => {
    renderCatalog();
    openDetail('Chanel No 5');

    expect(screen.getByLabelText('Nút số 1')).toBeTruthy();
    expect(screen.queryByText(/Quá giờ không hoàn tiền/)).toBeNull();
    expect(mockMutate).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: /^Thanh toán 35\.000/ }));
    expect(
      screen.getByText('Thanh toán xong, bấm nút số 1 trong 60 giây. Quá giờ không hoàn tiền.'),
    ).toBeTruthy();
  });

  it('test_FR_ORD_40_kiosk_allergy_warning_before_qr — cảnh báo dị ứng hiện ở trang chi tiết, trên nút thanh toán, chưa tạo đơn', () => {
    renderCatalog();
    openDetail('Chanel No 5');

    const warning = screen.getByText(/Có thể gây kích ứng nếu bạn dị ứng nước hoa/);
    const pay = screen.getByRole('button', { name: /^Thanh toán 35\.000/ });
    expect(warning.compareDocumentPosition(pay) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(screen.queryByRole('img', { name: 'Quét mã để thanh toán' })).toBeNull();
    expect(mockMutate).not.toHaveBeenCalled();
  });

  it('test_FR_ORD_40_kiosk_allergy_warning_follows_language — đổi sang tiếng Anh thì cảnh báo đổi ngay', () => {
    function SwitchToEnglish() {
      const { setLocale } = useI18n();
      return (
        <button type="button" onClick={() => setLocale('en')}>
          EN
        </button>
      );
    }
    render(
      <I18nProvider>
        <KioskSessionProvider>
          <SwitchToEnglish />
          <CatalogScreen />
        </KioskSessionProvider>
      </I18nProvider>,
    );
    openDetail('Chanel No 5');
    fireEvent.click(screen.getByRole('button', { name: 'EN' }));

    expect(screen.getByText(/May irritate skin if you are allergic/)).toBeTruthy();
    expect(screen.queryByText(/Có thể gây kích ứng nếu bạn dị ứng nước hoa/)).toBeNull();
  });

  it('test_FR_PRD_07_kiosk_declared_allergens — hiện chất đã khai, trên nút thanh toán', () => {
    renderCatalog();
    openDetail('Chanel No 5');

    const allergens = screen.getByText(
      'Chất dễ gây dị ứng đã khai: Linalool, Coumarin, Nhựa thơm Peru',
    );
    const pay = screen.getByRole('button', { name: /^Thanh toán 35\.000/ });
    expect(allergens.compareDocumentPosition(pay) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('test_FR_PRD_07_kiosk_undeclared_allergens — chưa khai thì ghi chưa có thông tin, vẫn giữ cảnh báo chung', () => {
    renderCatalog();
    openDetail('Sauvage');

    expect(screen.getByText('Chất dễ gây dị ứng đã khai: Chưa có thông tin')).toBeTruthy();
    expect(screen.getByText(/Có thể gây kích ứng nếu bạn dị ứng nước hoa/)).toBeTruthy();
  });

  it('test_FR_ORD_08_agree_goes_straight_to_qr — đồng ý là vào thẳng mã QR, không có bước chọn phương thức', () => {
    renderCatalog();
    openDetail('Chanel No 5');
    fireEvent.click(screen.getByRole('button', { name: /^Thanh toán 35\.000/ }));

    expect(mockMutate).toHaveBeenCalledWith(expect.objectContaining({ slotId: 'slot-1' }));
    expect(screen.getByRole('heading', { name: 'Quét mã để thanh toán' })).toBeTruthy();
    expect(screen.queryByText(/phương thức thanh toán/i)).toBeNull();
    expect(screen.queryByText(/Visa|NFC/)).toBeNull();
  });

  it('test_FR_ORD_08_qr_countdown_follows_order_expiry — đồng hồ đếm theo hạn của đơn, không đếm cục bộ', () => {
    mockCreated = {
      order: {
        id: 'order-1',
        paymentReference: 'ORD-20261014-ABC123',
        amount: '35000.0000',
        currency: 'VND',
        expiresAt: new Date(Date.now() + 90_000).toISOString(),
      },
      qrPayload: '00020101021238570010A000000727',
    };
    renderCatalog();
    openDetail('Chanel No 5');
    fireEvent.click(screen.getByRole('button', { name: /^Thanh toán 35\.000/ }));

    expect(screen.getByRole('img', { name: 'Quét mã để thanh toán' })).toBeTruthy();
    expect(screen.getByText(/^01:(30|29)$/)).toBeTruthy();
    expect(screen.getByText('Mã QR hết hạn sau')).toBeTruthy();
    // Màn tối giản: chỉ một phương thức (ADR-0016), không liệt kê ví khác, không hiện mã đơn cho khách.
    expect(screen.queryByText(/MOMO|ZALOPAY|VNPAY|NAPAS/)).toBeNull();
    expect(screen.getByText(/bấm nút số 1 trong 60 giây/)).toBeTruthy();
    expect(screen.queryByText('Mã thanh toán:', { exact: false })).toBeNull();
  });

  it('test_FR_ORD_08_cancel_with_qr_asks_for_confirmation — đã có mã QR thì hủy phải xác nhận lại', () => {
    mockCreated = {
      order: {
        id: 'order-1',
        paymentReference: 'ORD-20261014-ABC123',
        amount: '35000.0000',
        currency: 'VND',
        expiresAt: new Date(Date.now() + 90_000).toISOString(),
      },
      qrPayload: '00020101021238570010A000000727',
    };
    renderCatalog();
    openDetail('Chanel No 5');
    fireEvent.click(screen.getByRole('button', { name: /^Thanh toán 35\.000/ }));
    mockReset.mockClear();

    // Nút Hủy — lối thoát duy nhất — chỉ mở hộp xác nhận, không bỏ đơn.
    fireEvent.click(screen.getByRole('button', { name: 'Hủy' }));
    expect(screen.getByRole('alertdialog')).toBeTruthy();
    expect(screen.getByText(/đã quét mã và chuyển khoản/)).toBeTruthy();
    expect(mockReset).not.toHaveBeenCalled();

    // Ở lại: mã QR vẫn còn, hộp xác nhận đóng.
    fireEvent.click(screen.getByRole('button', { name: 'Tiếp tục thanh toán' }));
    expect(screen.queryByRole('alertdialog')).toBeNull();
    expect(screen.getByRole('img', { name: 'Quét mã để thanh toán' })).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Hủy' }));
    expect(screen.getByRole('alertdialog')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Vẫn hủy' }));
    // FR-ORD-33: hủy đơn ở máy chủ rồi mới đóng.
    expect(mockCancel).toHaveBeenCalledWith('order-1', expect.any(Object));
    expect(mockReset).toHaveBeenCalled();
    expect(mockNavigate).toHaveBeenLastCalledWith('/catalog');
  });

  it('test_FR_ORD_16_expired_qr_is_hidden — hết hạn thì ẩn mã QR, tự hủy đơn, về trang chủ không hỏi lại', () => {
    mockCreated = {
      order: {
        id: 'order-1',
        paymentReference: 'ORD-20261021-SAG9YC',
        amount: '10000.0000',
        currency: 'VND',
        expiresAt: new Date(Date.now() - 1_000).toISOString(),
      },
      qrPayload: '00020101021238570010A000000727',
    };
    renderCatalog();
    openDetail('Chanel No 5');
    fireEvent.click(screen.getByRole('button', { name: /^Thanh toán 35\.000/ }));

    // Đồng hồ đã về 0: không còn mã để quét, kiosk tự hủy đơn ở máy chủ (FR-ORD-33).
    expect(screen.queryByRole('img', { name: 'Quét mã để thanh toán' })).toBeNull();
    expect(screen.getByText('Mã thanh toán đã hết hạn')).toBeTruthy();
    expect(screen.getByText(/Hãy lưu lại mã ORD-20261021-SAG9YC/)).toBeTruthy();
    expect(mockCancel).toHaveBeenCalledWith('order-1');

    mockNavigate.mockClear();
    fireEvent.click(screen.getByRole('button', { name: 'Trang chủ' }));
    expect(screen.queryByRole('alertdialog')).toBeNull();
    expect(mockNavigate).toHaveBeenLastCalledWith('/');
  });

  it('test_FR_ORD_16_server_expired_hides_qr — máy chủ báo EXPIRED thì ẩn mã dù đồng hồ kiosk còn giờ', () => {
    mockCreated = {
      order: {
        id: 'order-1',
        paymentReference: 'ORD-20261021-SAG9YC',
        amount: '10000.0000',
        currency: 'VND',
        expiresAt: new Date(Date.now() + 30_000).toISOString(),
      },
      qrPayload: '00020101021238570010A000000727',
    };
    mockStatus = { orderId: 'order-1', status: 'EXPIRED', revenueOwner: 'BRAND' };
    renderCatalog();
    openDetail('Chanel No 5');
    fireEvent.click(screen.getByRole('button', { name: /^Thanh toán 35\.000/ }));

    expect(screen.queryByRole('img', { name: 'Quét mã để thanh toán' })).toBeNull();
    expect(screen.getByText('Mã thanh toán đã hết hạn')).toBeTruthy();
  });

  it('test_FR_ORD_16_late_payment_shows_refund_screen — tiền về sau hạn thì sang màn hoàn tiền, không xịt', () => {
    const view = renderCatalog();
    openDetail('Chanel No 5');
    fireEvent.click(screen.getByRole('button', { name: /^Thanh toán 35\.000/ }));

    // Mã đã hết hạn, rồi máy chủ báo tiền vẫn về: đơn REFUND_PENDING, chưa từng có lệnh xịt.
    mockCreated = {
      order: {
        id: 'order-1',
        paymentReference: 'ORD-20261021-SAG9YC',
        amount: '10000.0000',
        currency: 'VND',
        expiresAt: new Date(Date.now() - 60_000).toISOString(),
      },
      qrPayload: '00020101021238570010A000000727',
    };
    mockStatus = {
      orderId: 'order-1',
      status: 'REFUND_PENDING',
      revenueOwner: 'BRAND',
      claimToken: null,
    };
    view.rerender(
      <I18nProvider>
        <KioskSessionProvider>
          <CatalogScreen />
        </KioskSessionProvider>
      </I18nProvider>,
    );

    expect(screen.queryByRole('img', { name: 'Quét mã để thanh toán' })).toBeNull();
    expect(screen.getByText('Tiền về sau khi mã đã hết hạn')).toBeTruthy();
    expect(screen.getByText(/Máy không xịt cho giao dịch này/)).toBeTruthy();
  });

  it('test_FR_IOT_13_connection_lost_banner_during_order — kiosk mất mạng khi có đơn: báo đang thử lại kèm mã đơn, có mạng thì tự ẩn', () => {
    const view = renderCatalog();
    openDetail('Chanel No 5');
    fireEvent.click(screen.getByRole('button', { name: /^Thanh toán 35\.000/ }));
    mockCreated = {
      order: {
        id: 'order-1',
        paymentReference: 'ORD-20261021-SAG9YC',
        amount: '35000.0000',
        currency: 'VND',
        expiresAt: new Date(Date.now() + 60_000).toISOString(),
      },
      qrPayload: '00020101021238570010A000000727',
    };
    const show = (status: string, failures: number) => {
      mockStatus = { orderId: 'order-1', status, revenueOwner: 'BRAND' };
      mockStatusFailures = failures;
      view.rerender(
        <I18nProvider>
          <KioskSessionProvider>
            <CatalogScreen />
          </KioskSessionProvider>
        </I18nProvider>,
      );
    };
    const banner = () => screen.queryByText(/Mất kết nối với hệ thống/);

    show('PAID', 1);
    expect(banner()).toBeNull();
    show('PAID', 2);
    expect(banner()?.textContent).toContain('ORD-20261021-SAG9YC');
    show('PAID', 0);
    expect(banner()).toBeNull();
    // Đã có kết quả thì không cần hỏi nữa.
    show('DISPENSED', 2);
    expect(banner()).toBeNull();
  });

  it('test_FR_ORD_26_result_returns_home_after_idle_timeout — có kết quả rồi về màn chờ sau KIOSK_IDLE_TIMEOUT_SEC', () => {
    vi.useFakeTimers();
    try {
      const view = renderCatalog();
      openDetail('Chanel No 5');
      fireEvent.click(screen.getByRole('button', { name: /^Thanh toán 35\.000/ }));
      mockCreated = {
        order: {
          id: 'order-1',
          paymentReference: 'ORD-20261021-SAG9YC',
          amount: '35000.0000',
          currency: 'VND',
          expiresAt: new Date(Date.now() + 60_000).toISOString(),
        },
        qrPayload: '00020101021238570010A000000727',
      };
      mockStatus = { orderId: 'order-1', status: 'DISPENSED', revenueOwner: 'BRAND' };
      view.rerender(
        <I18nProvider>
          <KioskSessionProvider>
            <CatalogScreen />
          </KioskSessionProvider>
        </I18nProvider>,
      );
      expect(screen.getByRole('heading', { name: 'Cảm ơn bạn!' })).toBeTruthy();
      mockNavigate.mockClear();

      act(() => {
        vi.advanceTimersByTime(config.idleTimeoutMs - 1);
      });
      expect(mockNavigate).not.toHaveBeenCalled();
      act(() => {
        vi.advanceTimersByTime(1);
      });
      expect(mockNavigate).toHaveBeenLastCalledWith('/');
    } finally {
      vi.useRealTimers();
    }
  });

  it('test_FR_ORD_35_create_error_does_not_retry_in_loop — MACHINE_BUSY: màn máy bận toàn màn, không dội lại máy chủ', () => {
    mockCreateError = new ApiRequestError(409, {
      code: 'MACHINE_BUSY',
      message: 'Máy đang phục vụ khách khác. Vui lòng chờ trong giây lát.',
      details: { messageKey: 'ord.machineBusy' },
    });
    const view = renderCatalog();
    openDetail('Chanel No 5');
    fireEvent.click(screen.getByRole('button', { name: /^Thanh toán 35\.000/ }));
    view.rerender(
      <I18nProvider>
        <KioskSessionProvider>
          <CatalogScreen />
        </KioskSessionProvider>
      </I18nProvider>,
    );

    // Không gọi tạo đơn lại sau lỗi — trước đây mỗi lần render là một lần 409 nữa.
    expect(mockMutate).not.toHaveBeenCalled();
    // Chưa trả tiền: màn riêng, không còn cột thông tin sản phẩm / mã QR.
    expect(screen.getByRole('heading', { name: 'Máy đang phục vụ khách khác' })).toBeTruthy();
    expect(screen.getByText('Vui lòng chờ trong giây lát')).toBeTruthy();
    expect(screen.queryByRole('heading', { name: 'Quét mã để thanh toán' })).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Thử lại' }));
    expect(mockReset).toHaveBeenCalled();
  });

  it('test_FR_ORD_35_machine_busy_retries_on_poll_interval — máy bận thì tự thử lại sau một chu kỳ chờ; "Chọn hương khác" về danh mục', () => {
    vi.useFakeTimers();
    try {
      mockCreateError = new ApiRequestError(409, { code: 'MACHINE_BUSY', message: 'busy' });
      renderCatalog();
      openDetail('Chanel No 5');
      fireEvent.click(screen.getByRole('button', { name: /^Thanh toán 35\.000/ }));
      mockReset.mockClear();

      act(() => {
        vi.advanceTimersByTime(config.busyRetryMs - 1);
      });
      expect(mockReset).not.toHaveBeenCalled();
      act(() => {
        vi.advanceTimersByTime(1);
      });
      expect(mockReset).toHaveBeenCalled();

      fireEvent.click(screen.getByRole('button', { name: 'Chọn hương khác' }));
      expect(mockNavigate).toHaveBeenLastCalledWith('/catalog');
    } finally {
      vi.useRealTimers();
    }
  });

  it('test_FR_ORD_33_orphaned_order_cancelled_after_reload — khởi động lại thì hủy đơn của phiên trước', () => {
    renderCatalog();
    expect(mockCancelOrphaned).toHaveBeenCalledTimes(1);
  });

  it('test_FR_ORD_33_remember_order_while_paying — ghi nhớ đơn khi đang hiện mã QR', () => {
    mockCreated = {
      order: {
        id: 'order-9',
        paymentReference: 'ORD-20261021-9897TZ',
        amount: '10000.0000',
        currency: 'VND',
        expiresAt: new Date(Date.now() + 90_000).toISOString(),
      },
      qrPayload: '00020101021238570010A000000727',
    };
    renderCatalog();
    openDetail('Chanel No 5');
    fireEvent.click(screen.getByRole('button', { name: /^Thanh toán 35\.000/ }));
    expect(mockRemember).toHaveBeenCalledWith('order-9');
  });

  it('test_FR_ORD_33_stay_on_qr_when_payment_already_received — tiền đã về thì ở lại màn QR', () => {
    mockCreated = {
      order: {
        id: 'order-1',
        paymentReference: 'ORD-20261014-ABC123',
        amount: '35000.0000',
        currency: 'VND',
        expiresAt: new Date(Date.now() + 90_000).toISOString(),
      },
      qrPayload: '00020101021238570010A000000727',
    };
    mockCancelError = new ApiRequestError(409, {
      code: 'ORDER_NOT_CANCELLABLE',
      message: 'Hệ thống đã nhận được tiền của bạn nên không hủy đơn được nữa.',
      details: { messageKey: 'ord.orderNotCancellable' },
    });
    renderCatalog();
    openDetail('Chanel No 5');
    fireEvent.click(screen.getByRole('button', { name: /^Thanh toán 35\.000/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Hủy' }));
    mockReset.mockClear();
    mockNavigate.mockClear();
    fireEvent.click(screen.getByRole('button', { name: 'Vẫn hủy' }));

    expect(mockReset).not.toHaveBeenCalled();
    expect(mockNavigate).not.toHaveBeenCalled();
    expect(screen.queryByRole('alertdialog')).toBeNull();
    expect(screen.getByRole('img', { name: 'Quét mã để thanh toán' })).toBeTruthy();
    expect(screen.getByRole('status').textContent).toMatch(/đã nhận được tiền/);
  });

  it('test_FR_ORD_02_kiosk_display_product_details — chi tiết có tên, thương hiệu, mô tả, tầng hương và giá', () => {
    renderCatalog();
    openDetail('Chanel No 5');

    const page = screen.getByRole('article', { name: 'Chanel No 5' });
    expect(within(page).getByText('Chanel')).toBeTruthy();
    expect(within(page).getByRole('heading', { level: 1, name: 'Chanel No 5' })).toBeTruthy();
    expect(within(page).getByText('Hương thơm quyến rũ vượt thời gian')).toBeTruthy();
    expect(within(page).getByText('/ lượt xịt')).toBeTruthy();
    expect(within(page).getByText('Aldehydes, Ylang-Ylang')).toBeTruthy();
    expect(within(page).getByText('Rose, Jasmine')).toBeTruthy();
    expect(within(page).getByText('Vanilla, Sandalwood')).toBeTruthy();
    // FR-ORD-25: nút thanh toán ghi rõ số tiền, chỉ dẫn nút bấm nằm ngay trên.
    expect(within(page).getByRole('button', { name: /^Thanh toán 35\.000\s₫$/ })).toBeTruthy();
  });

  it('trang chi tiết có nút quay lại về danh mục, không tạo đơn', () => {
    renderCatalog();
    openDetail('Chanel No 5');
    mockReset.mockClear();

    fireEvent.click(screen.getByRole('button', { name: 'Quay lại danh mục' }));

    expect(screen.queryByRole('article')).toBeNull();
    expect(screen.getByRole('heading', { level: 2, name: 'Sauvage' })).toBeTruthy();
    expect(mockNavigate).toHaveBeenLastCalledWith('/catalog');
    expect(mockReset).toHaveBeenCalled();
    expect(mockMutate).not.toHaveBeenCalled();
  });

  it('máy bảo trì lúc tạo đơn (MACHINE_IN_MAINTENANCE) thì hiện màn tạm ngưng (ADR-0015)', () => {
    mockCreateError = new ApiRequestError(503, {
      code: 'MACHINE_IN_MAINTENANCE',
      message: 'Thiết bị đang bảo trì',
    });
    renderCatalog();

    expect(screen.getByText('Máy đang tạm ngưng phục vụ')).toBeTruthy();
  });

  it('bản build thật: có QR quét được, không lộ lệnh thanh toán giả lập (FR-ORD-08)', () => {
    mockShowDevTools = false;
    mockCreated = {
      order: {
        id: 'order-1',
        paymentReference: 'ORD-20261014-ABC123',
        amount: '35000.0000',
        currency: 'VND',
        expiresAt: new Date(Date.now() + 90_000).toISOString(),
      },
      qrPayload: '00020101021238570010A000000727',
    };
    try {
      const { container } = renderCatalog();
      openDetail('Chanel No 5');
      fireEvent.click(screen.getByRole('button', { name: /^Thanh toán 35\.000/ }));

      const qr = screen.getByRole('img', { name: 'Quét mã để thanh toán' });
      expect(qr.querySelector('path')).not.toBeNull();
      expect(screen.queryByText(/npm run pay:mock/)).toBeNull();
      expect(container.textContent).not.toContain('00020101021238570010A000000727');
    } finally {
      mockShowDevTools = true;
    }
  });

  it('test_FR_ORD_08_switching_product_discards_previous_order — đổi sản phẩm/hủy là bỏ đơn cũ', () => {
    renderCatalog();
    openDetail('Chanel No 5');
    fireEvent.click(screen.getByRole('button', { name: /^Thanh toán 35\.000/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Hủy' }));
    expect(mockReset).toHaveBeenCalled();

    mockReset.mockClear();
    openDetail('Sauvage');
    expect(mockReset).toHaveBeenCalled();
    expect(screen.getByLabelText('Nút số 2')).toBeTruthy();
  });
});
