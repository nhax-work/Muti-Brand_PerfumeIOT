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
    colorTextBase: '#18181b',
    borderRadius: 8,
    fontFamily:
      "'Plus Jakarta Sans', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif",
  },
  components: {
    Select: SELECT_HIGHLIGHT_THEME,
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
