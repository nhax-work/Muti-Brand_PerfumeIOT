import {
  GlobalOutlined,
  LockOutlined,
  LogoutOutlined,
  MenuFoldOutlined,
  MenuUnfoldOutlined,
  QuestionCircleOutlined,
  UserOutlined,
} from '@ant-design/icons';
import { LOCALES, translate, type Locale } from '@scentstation/i18n';
import {
  Avatar,
  Button,
  ConfigProvider,
  Layout,
  Menu,
  Select,
  Space,
  Tooltip,
  Typography,
} from 'antd';
import type { MenuProps } from 'antd';
import { useEffect, useState } from 'react';
import { Outlet, useLocation, useNavigate } from 'react-router';
import { FrameworkAgreementModal, useCurrentAgreement } from '@/shared/agreement';
import { useAuth } from '@/shared/auth';
import { useI18n } from '@/shared/i18n';
import { activeNavPath, groupOfPath, isNavGroup, visibleNav } from '../navigation';
import { PORTAL_NAME, PORTAL_ROLE, portalOf } from '../portal';
import { SIDER_THEME } from '../theme';
import { BrandOnboardingTour } from '../onboarding/BrandOnboardingTour';
import { EmailVerificationBanner } from './EmailVerificationBanner';
import { NotificationBell } from './NotificationBell';
import { SalesStopBanner } from './SalesStopBanner';
import { isOnboardingDone, markOnboardingDone } from '../onboarding/onboarding-storage';

/** Tên mỗi ngôn ngữ viết bằng chính ngôn ngữ đó, nên không đổi theo ngôn ngữ đang chọn. */
const localeOptions = LOCALES.map((l) => ({ value: l, label: translate(l, 'ui.localeName') }));

/** Nhớ người dùng đã thu gọn menu hay chưa giữa các lần tải trang. */
const COLLAPSED_STORAGE_KEY = 'scentstation.admin.siderCollapsed';

function readCollapsed(): boolean {
  try {
    return window.localStorage.getItem(COLLAPSED_STORAGE_KEY) === '1';
  } catch {
    return false;
  }
}

function saveCollapsed(collapsed: boolean): void {
  try {
    window.localStorage.setItem(COLLAPSED_STORAGE_KEY, collapsed ? '1' : '0');
  } catch {
    // Trình duyệt chặn localStorage thì chỉ không nhớ được, menu vẫn chạy.
  }
}

export function AdminLayout() {
  const { t, locale, setLocale } = useI18n();
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const isBrandAdmin = user?.roles.includes('BRAND_ADMIN') ?? false;
  // Brand Admin mới: tự bật hướng dẫn ở lần đầu, và mở rộng menu để có chỗ trỏ vào.
  const [tourOpen, setTourOpen] = useState(
    () => isBrandAdmin && !!user && !isOnboardingDone(user.id),
  );
  const [collapsed, setCollapsed] = useState(() => readCollapsed() && !tourOpen);
  const [agreementOpen, setAgreementOpen] = useState(false);
  const agreement = useCurrentAgreement({ enabled: isBrandAdmin });
  const agreementPending = !!agreement.data && agreement.data.acceptance === null;
  const portal = portalOf(user?.roles ?? []);
  const portalName = t(PORTAL_NAME[portal]);

  // Tab trình duyệt cũng mang tên cổng, để mở nhiều tài khoản cùng lúc vẫn phân biệt được.
  useEffect(() => {
    document.title = `${portalName} · ScentStation`;
    return () => {
      document.title = 'ScentStation';
    };
  }, [portalName]);

  const entries = visibleNav(user?.roles ?? []);
  const activePath = activeNavPath(entries, pathname);
  const activeGroup = groupOfPath(entries, activePath);

  // `data-tour` cho màn hướng dẫn biết trỏ vào dòng menu nào.
  const items: MenuProps['items'] = entries.map((entry) =>
    isNavGroup(entry)
      ? {
          key: entry.key,
          icon: entry.icon,
          label: <span data-tour={entry.key}>{t(entry.label)}</span>,
          children: entry.children.map((item) => ({
            key: item.path,
            icon: item.icon,
            label: <span data-tour={item.path}>{t(item.label)}</span>,
          })),
        }
      : {
          key: entry.path,
          icon: entry.icon,
          label: <span data-tour={entry.path}>{t(entry.label)}</span>,
        },
  );
  const tourTargets = [
    ...entries.map((e) => (isNavGroup(e) ? e.key : e.path)),
    'help',
    ...(user?.emailVerificationPending ? ['email-verification'] : []),
  ];

  const startTour = () => {
    setCollapsed(false);
    setTourOpen(true);
  };
  const closeTour = () => {
    if (user) markOnboardingDone(user.id);
    setTourOpen(false);
  };

  const toggle = (next: boolean) => {
    setCollapsed(next);
    saveCollapsed(next);
  };
  const toggleLabel = collapsed ? t('ui.expandMenu') : t('ui.collapseMenu');

  return (
    <Layout className="admin-layout">
      {/* SIDER MENU CỐ ĐỊNH BÊN TRÁI — thu gọn còn cột icon */}
      <Layout.Sider
        className="admin-sider"
        width={240}
        collapsedWidth={72}
        collapsible
        collapsed={collapsed}
        trigger={null}
        breakpoint="lg"
        onBreakpoint={(narrow) => narrow && setCollapsed(true)}
      >
        <div className="admin-brand">
          {collapsed ? (
            <span className="brand-logo" role="img" aria-label={`ScentStation · ${portalName}`} />
          ) : (
            <>
              <span className="brand-logo" aria-hidden="true" />
              <span className="admin-brand-text">
                <span className="admin-brand-name">ScentStation</span>
                <span className="admin-brand-portal">{portalName}</span>
              </span>
            </>
          )}
        </div>
        <ConfigProvider theme={SIDER_THEME}>
          <Menu
            theme="dark"
            mode="inline"
            selectedKeys={activePath ? [activePath] : []}
            defaultOpenKeys={activeGroup ? [activeGroup] : []}
            items={items}
            onClick={({ key }) => void navigate(key)}
          />
        </ConfigProvider>
      </Layout.Sider>

      {/* KHUNG NỘI DUNG CHÍNH (HEADER CỐ ĐỊNH, CHỈ CUỘN PHẦN BODY) */}
      <Layout className="admin-main-layout">
        <Layout.Header className="admin-header">
          {/* GÓC TRÁI HEADER: nút thu/mở menu, tên và vai trò người đang đăng nhập */}
          <div className="admin-header-left">
            <Space align="center" size={10}>
              <Tooltip title={toggleLabel}>
                <Button
                  type="text"
                  icon={collapsed ? <MenuUnfoldOutlined /> : <MenuFoldOutlined />}
                  onClick={() => toggle(!collapsed)}
                  aria-label={toggleLabel}
                  aria-expanded={!collapsed}
                  className="admin-sider-toggle"
                />
              </Tooltip>
              <Avatar
                className="admin-user-avatar"
                icon={user?.fullName ? undefined : <UserOutlined />}
              >
                {user?.fullName?.charAt(0).toUpperCase()}
              </Avatar>
              <span className="admin-user">
                <Typography.Text strong className="admin-user-name">
                  {user?.fullName}
                </Typography.Text>
                <Typography.Text type="secondary" className="admin-user-role">
                  {t(PORTAL_ROLE[portal])}
                </Typography.Text>
              </span>
            </Space>
          </div>

          {/* GÓC PHẢI HEADER: Chuyển đổi ngôn ngữ & Nút Đăng xuất */}
          <div className="admin-header-right">
            <Space align="center" size={12}>
              {isBrandAdmin && (
                <Tooltip title={t('ui.onboardingReplay')}>
                  <Button
                    type="text"
                    icon={<QuestionCircleOutlined />}
                    onClick={startTour}
                    aria-label={t('ui.onboardingReplay')}
                    data-tour="help"
                    className="admin-sider-toggle"
                  />
                </Tooltip>
              )}
              <NotificationBell />
              <Select<Locale>
                value={locale}
                onChange={setLocale}
                options={localeOptions}
                aria-label={t('ui.language')}
                style={{ width: 130 }}
                prefix={<GlobalOutlined style={{ color: '#64748b' }} />}
              />
              <Button
                icon={<LockOutlined />}
                onClick={() => void navigate('/change-password')}
                style={{ borderRadius: 8 }}
              >
                {t('ui.changePassword')}
              </Button>
              <Button
                icon={<LogoutOutlined />}
                onClick={() => void logout()}
                danger
                style={{
                  borderRadius: 8,
                  fontWeight: 500,
                }}
              >
                {t('ui.logout')}
              </Button>
            </Space>
          </div>
        </Layout.Header>

        <EmailVerificationBanner />
        <SalesStopBanner />

        {/* NỘI DUNG CUỘN CHUỘT (BODY) */}
        <Layout.Content className="admin-content">
          <Outlet />
        </Layout.Content>
      </Layout>

      {isBrandAdmin && (
        <>
          <BrandOnboardingTour
            open={tourOpen}
            targets={tourTargets}
            agreementPending={agreementPending}
            onClose={closeTour}
            // Hoàn thành hướng dẫn thì mời đồng ý hợp đồng khung luôn (ADR-0013: một lần, lúc đăng ký).
            onFinish={() => agreementPending && setAgreementOpen(true)}
          />
          <FrameworkAgreementModal
            open={agreementOpen}
            onClose={() => setAgreementOpen(false)}
            cancelLabel="ui.agreementLater"
          />
        </>
      )}
    </Layout>
  );
}
