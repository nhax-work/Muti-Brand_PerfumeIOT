import type { ThemeConfig } from 'antd';

/** Dòng Select đang chọn hoặc được trỏ tới: chữ trắng trên nền xám. */
const SELECT_HIGHLIGHT_THEME = {
  optionSelectedColor: '#ffffff',
  optionSelectedBg: '#52525b',
  optionActiveBg: '#52525b',
  controlItemBgActiveHover: '#3f3f46',
};

/**
 * Theme antd riêng cho các trang xác thực (AuthLayout): đen trắng, góc vuông, cùng nhận diện với kiosk
 * và landing. Phần quản trị bên trong dùng ADMIN_THEME. Giá trị khớp biến `--auth-*` trong
 * `styles/global.css`.
 */
export const AUTH_THEME: ThemeConfig = {
  components: { Select: SELECT_HIGHLIGHT_THEME },
  token: {
    colorPrimary: '#000000',
    colorLink: '#000000',
    colorLinkHover: '#5f5e5e',
    colorBorder: '#d4d4d4',
    borderRadius: 0,
    controlHeight: 48,
    fontFamily:
      "'Plus Jakarta Sans', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif",
  },
};

/**
 * Theme của phần quản trị bên trong: đen trắng như trang đăng nhập, kiosk và landing — nút chính
 * đen, liên kết đen, nền xám trung tính. Màu trạng thái (Tag, Alert) vẫn theo bảng màu theo nghĩa
 * của antd. Giá trị khớp biến `--ink`, `--bg-main` ở `styles/global.css`.
 */
export const ADMIN_THEME: ThemeConfig = {
  token: {
    colorPrimary: '#111111',
    colorLink: '#111111',
    colorLinkHover: '#52525b',
    colorLinkActive: '#000000',
    colorBgLayout: '#f4f4f5',
    colorBgContainer: '#ffffff',
    colorBorder: '#e4e4e7',
    colorBorderSecondary: '#f0f0f2',
    colorTextBase: '#18181b',
    borderRadius: 10,
    borderRadiusLG: 14,
    borderRadiusSM: 8,
    controlHeight: 38,
    controlHeightLG: 42,
    controlHeightSM: 32,
    fontFamily:
      "'Plus Jakarta Sans', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif",
  },
  components: {
    Select: {
      ...SELECT_HIGHLIGHT_THEME,
      borderRadius: 10,
      controlHeight: 38,
      activeBorderColor: '#111111',
      hoverBorderColor: '#a1a1aa',
      activeOutlineColor: 'rgba(17, 17, 17, 0.08)',
    },
    Input: {
      borderRadius: 10,
      controlHeight: 38,
      activeBorderColor: '#111111',
      hoverBorderColor: '#a1a1aa',
      activeShadow: '0 0 0 3px rgba(17, 17, 17, 0.08)',
    },
    InputNumber: {
      borderRadius: 10,
      controlHeight: 38,
      activeBorderColor: '#111111',
      hoverBorderColor: '#a1a1aa',
      activeShadow: '0 0 0 3px rgba(17, 17, 17, 0.08)',
    },
    DatePicker: {
      borderRadius: 10,
      controlHeight: 38,
      activeBorderColor: '#111111',
      hoverBorderColor: '#a1a1aa',
      activeShadow: '0 0 0 3px rgba(17, 17, 17, 0.08)',
    },
    Button: {
      borderRadius: 10,
      borderRadiusSM: 8,
      controlHeight: 38,
      fontWeight: 500,
      defaultBorderColor: '#e4e4e7',
      defaultHoverBorderColor: '#a1a1aa',
      defaultHoverColor: '#111111',
      primaryShadow: '0 1px 2px rgba(0, 0, 0, 0.12)',
    },
    Card: {
      borderRadiusLG: 16,
      paddingLG: 22,
      headerFontSize: 15,
    },
    Table: {
      headerBg: '#fafafa',
      headerColor: '#52525b',
      headerBorderRadius: 10,
      borderColor: '#f0f0f2',
      rowHoverBg: '#fafafa',
      cellPaddingBlock: 14,
      cellPaddingInline: 16,
      headerSplitColor: 'transparent',
    },
    Tabs: {
      inkBarColor: '#111111',
      itemColor: '#71717a',
      itemHoverColor: '#111111',
      itemSelectedColor: '#111111',
      horizontalItemPadding: '10px 4px',
    },
    Modal: {
      borderRadiusLG: 16,
      titleFontSize: 17,
    },
    Alert: {
      borderRadiusLG: 12,
    },
    Tag: {
      borderRadiusSM: 999,
    },
    // Mặc định antd tô thanh tiến độ xanh dương.
    Progress: { defaultColor: '#111111' },
  },
};

/**
 * Menu trái: nền trắng, mục đang mở là viên thuốc đen chữ trắng, tiêu đề nhóm chữ in nhỏ màu xám.
 * Khớp các biến `--sider-*` ở `styles/global.css`.
 */
export const SIDER_THEME: ThemeConfig = {
  components: {
    Menu: {
      itemBg: 'transparent',
      subMenuItemBg: 'transparent',
      itemColor: '#3f3f46',
      itemHoverColor: '#111111',
      itemHoverBg: '#f4f4f5',
      itemActiveBg: '#e4e4e7',
      itemSelectedBg: '#111111',
      itemSelectedColor: '#ffffff',
      itemBorderRadius: 10,
      itemHeight: 40,
      itemMarginInline: 12,
      itemMarginBlock: 2,
      activeBarBorderWidth: 0,
      collapsedWidth: 72,
    },
  },
};
