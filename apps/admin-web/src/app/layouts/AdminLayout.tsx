import {
  LockOutlined,
  LogoutOutlined,
  MenuFoldOutlined,
  MenuOutlined,
  MenuUnfoldOutlined,
  MoreOutlined,
  QuestionCircleOutlined,
  RightOutlined,
} from '@ant-design/icons';
import { LOCALES, translate, type Locale } from '@scentstation/i18n';
import {
  Avatar,
  Button,
  ConfigProvider,
  Drawer,
  Dropdown,
  Layout,
  Menu,
  Segmented,
  Tooltip,
  Typography,
} from 'antd';
import type { MenuProps } from 'antd';
import { useEffect, useState } from 'react';
import { Outlet, useLocation, useNavigate } from 'react-router';
import { FrameworkAgreementModal, useCurrentAgreement } from '@/shared/agreement';
import { useAuth } from '@/shared/auth';
import { useI18n } from '@/shared/i18n';
import { activeNavPath, locateNav, visibleNav, type NavItem } from '../navigation';
import { PORTAL_NAME, PORTAL_ROLE, portalOf } from '../portal';
import { CONTENT_THEME, SIDER_THEME } from '../theme';
import { BrandOnboardingTour } from '../onboarding/BrandOnboardingTour';
import { EmailVerificationBanner } from './EmailVerificationBanner';
import { NotificationBell } from './NotificationBell';
import { NoMachineBanner } from './NoMachineBanner';
import { SalesStopBanner } from './SalesStopBanner';
import { isOnboardingDone, markOnboardingDone } from '../onboarding/onboarding-storage';

/** Nút gạt VI | EN; rê chuột hiện tên ngôn ngữ viết bằng chính ngôn ngữ đó. */
const localeOptions = LOCALES.map((l) => ({
  value: l,
  label: l.toUpperCase(),
  title: translate(l, 'ui.localeName'),
}));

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

/** Dưới mức này (điện thoại) menu trái thành ngăn kéo trượt ra, không chiếm chỗ của nội dung. */
const MOBILE_QUERY = '(max-width: 767px)';

function useIsMobile(): boolean {
  const [mobile, setMobile] = useState(() => window.matchMedia?.(MOBILE_QUERY).matches === true);
  useEffect(() => {
    const query = window.matchMedia?.(MOBILE_QUERY);
    if (!query) return;
    const onChange = () => setMobile(query.matches);
    query.addEventListener('change', onChange);
    return () => query.removeEventListener('change', onChange);
  }, []);
  return mobile;
}

export function AdminLayout() {
  const { t, locale, setLocale } = useI18n();
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const { pathname } = useLocation();

  const [detailCrumb, setDetailCrumb] = useState<string | null>(null);

  useEffect(() => {
    const selected = document.querySelector('.admin-sider-nav .ant-menu-item-selected');
    selected?.scrollIntoView?.({ block: 'nearest', behavior: 'smooth' });
  }, [pathname]);
  const isMobile = useIsMobile();
  const isBrandAdmin = user?.roles.includes('BRAND_ADMIN') ?? false;
  // Brand Admin mới: tự bật hướng dẫn ở lần đầu, và mở rộng menu để có chỗ trỏ vào.
  const [tourOpen, setTourOpen] = useState(
    () => isBrandAdmin && !!user && !isOnboardingDone(user.id),
  );
  const [collapsed, setCollapsed] = useState(() => readCollapsed() && !tourOpen);
  const [drawerOpen, setDrawerOpen] = useState(() => isMobile && tourOpen);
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

  const groups = visibleNav(user?.roles ?? []);
  const activePath = activeNavPath(groups, pathname);
  const located = locateNav(groups, activePath);
  // Mọi nhóm mở sẵn như các mục của một trang mục lục; người dùng gập nhóm nào thì nhóm đó gập.
  const [openKeys, setOpenKeys] = useState<string[]>(() => groups.map((g) => g.key));

  // `data-tour` cho màn hướng dẫn biết trỏ vào dòng menu nào.
  const itemOf = (item: NavItem) => ({
    key: item.path,
    icon: item.icon,
    label: <span data-tour={item.path}>{t(item.label)}</span>,
  });
  const menuItems = (iconsOnly: boolean): MenuProps['items'] =>
    iconsOnly
      ? // Menu thu gọn: một cột icon, các nhóm ngăn bằng đường kẻ.
        groups.flatMap((group, index) => [
          ...(index > 0 ? [{ type: 'divider' as const, key: `divider-${group.key}` }] : []),
          ...group.children.map(itemOf),
        ])
      : groups.map((group) => ({
          key: group.key,
          label: <span data-tour={group.key}>{t(group.label)}</span>,
          children: group.children.map(itemOf),
        }));
  const tourTargets = [
    ...groups.flatMap((g) => [g.key, ...g.children.map((c) => c.path)]),
    'help',
    ...(user?.emailVerificationPending ? ['email-verification'] : []),
  ];

  const go = (path: string) => {
    setDrawerOpen(false);
    void navigate(path);
  };

  const startTour = () => {
    setCollapsed(false);
    if (isMobile) setDrawerOpen(true);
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
  const toggleLabel = isMobile
    ? t('ui.openMenu')
    : collapsed
      ? t('ui.expandMenu')
      : t('ui.collapseMenu');

  const initial = user?.fullName?.charAt(0).toUpperCase();
  const roleLabel = t(PORTAL_ROLE[portal]);
  const accountItems: MenuProps['items'] = [
    { key: 'change-password', icon: <LockOutlined />, label: t('ui.changePassword') },
    { type: 'divider' },
    { key: 'logout', icon: <LogoutOutlined />, label: t('ui.logout'), danger: true },
  ];

  /** Thân menu trái — dùng chung cho thanh cố định (máy tính) và ngăn kéo (điện thoại). */
  const siderBody = (iconsOnly: boolean) => (
    <div className="admin-sider-body">
      <div className="admin-brand">
        {iconsOnly ? (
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

      <nav className="admin-sider-nav" aria-label={portalName}>
        <ConfigProvider theme={SIDER_THEME}>
          <Menu
            className="admin-menu"
            mode="inline"
            inlineIndent={12}
            selectedKeys={activePath ? [activePath] : []}
            {...(iconsOnly ? {} : { openKeys, onOpenChange: setOpenKeys })}
            items={menuItems(iconsOnly)}
            onClick={({ key }) => go(key)}
          />
        </ConfigProvider>
      </nav>

      {/* Thẻ tài khoản ở đáy menu: ai đang đăng nhập, vai trò gì; bấm để đổi mật khẩu, đăng xuất. */}
      <Dropdown
        trigger={['click']}
        placement="topLeft"
        menu={{
          items: accountItems,
          onClick: ({ key }) => (key === 'logout' ? void logout() : go('/change-password')),
        }}
      >
        <button
          type="button"
          className={iconsOnly ? 'admin-account is-compact' : 'admin-account'}
          aria-label={t('ui.accountMenu')}
          title={iconsOnly ? `${user?.fullName ?? ''} · ${roleLabel}` : undefined}
        >
          <Avatar className="admin-user-avatar">{initial}</Avatar>
          {!iconsOnly && (
            <>
              <span className="admin-user">
                <Typography.Text strong ellipsis className="admin-user-name">
                  {user?.fullName}
                </Typography.Text>
                <Typography.Text type="secondary" ellipsis className="admin-user-role">
                  {roleLabel}
                </Typography.Text>
              </span>
              <MoreOutlined className="admin-account-more" aria-hidden="true" />
            </>
          )}
        </button>
      </Dropdown>
    </div>
  );

  return (
    <Layout className="admin-layout">
      {isMobile ? (
        <Drawer
          placement="left"
          size={280}
          open={drawerOpen}
          onClose={() => setDrawerOpen(false)}
          closable={false}
          rootClassName="admin-drawer"
        >
          {siderBody(false)}
        </Drawer>
      ) : (
        // Thanh menu cố định bên trái — thu gọn còn cột icon.
        <Layout.Sider
          className="admin-sider"
          width={256}
          collapsedWidth={72}
          collapsible
          collapsed={collapsed}
          trigger={null}
          breakpoint="xl"
          onBreakpoint={(narrow) => narrow && setCollapsed(true)}
        >
          {siderBody(collapsed)}
        </Layout.Sider>
      )}

      {/* KHUNG NỘI DUNG CHÍNH (HEADER CỐ ĐỊNH, CHỈ CUỘN PHẦN BODY) */}
      <Layout className="admin-main-layout">
        <Layout.Header className="admin-header">
          {/* Trái: nút menu và vị trí đang đứng "Nhóm › Màn hình" */}
          <div className="admin-header-left">
            <Tooltip title={toggleLabel}>
              <Button
                type="text"
                icon={
                  isMobile ? (
                    <MenuOutlined />
                  ) : collapsed ? (
                    <MenuUnfoldOutlined />
                  ) : (
                    <MenuFoldOutlined />
                  )
                }
                onClick={() => (isMobile ? setDrawerOpen(true) : toggle(!collapsed))}
                aria-label={toggleLabel}
                aria-expanded={isMobile ? drawerOpen : !collapsed}
                className="admin-sider-toggle"
              />
            </Tooltip>
            {located && (
              <div className="admin-crumb">
                <span className="admin-crumb-group">{t(located.group.label)}</span>
                <RightOutlined className="admin-crumb-sep" aria-hidden="true" />
                {detailCrumb ? (
                  <>
                    <a
                      href={located.item.path}
                      className="admin-crumb-group"
                      onClick={(e) => {
                        e.preventDefault();
                        go(located.item.path);
                      }}
                    >
                      {t(located.item.label)}
                    </a>
                    <RightOutlined className="admin-crumb-sep" aria-hidden="true" />
                    <span className="admin-crumb-page">{detailCrumb}</span>
                  </>
                ) : (
                  <span className="admin-crumb-page">{t(located.item.label)}</span>
                )}
              </div>
            )}
          </div>

          {/* Phải: hướng dẫn (thương hiệu), thông báo, ngôn ngữ */}
          <div className="admin-header-right">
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
            <div role="group" aria-label={t('ui.language')}>
              <Segmented<Locale>
                className="admin-locale"
                value={locale}
                onChange={setLocale}
                options={localeOptions}
              />
            </div>
          </div>
        </Layout.Header>

        <ConfigProvider theme={CONTENT_THEME}>
          {/* Thanh nhắc dùng chung cho mọi trang; không có gì thì khối này rỗng và ẩn đi. */}
          <div className="admin-notices">
            <EmailVerificationBanner />
            {/* Tổng quan nền tảng đã liệt kê máy dừng bán ở "Cần xử lý". */}
            {!(pathname === '/' && user?.permissions.includes('report.platform')) && (
              <SalesStopBanner />
            )}
            <NoMachineBanner />
          </div>

          {/* NỘI DUNG CUỘN CHUỘT (BODY) */}
          <Layout.Content className="admin-content">
            <Outlet context={{ setDetailCrumb }} />
          </Layout.Content>
        </ConfigProvider>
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
