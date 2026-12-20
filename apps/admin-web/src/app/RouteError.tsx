import { ReloadOutlined, WarningOutlined } from '@ant-design/icons';
import { Button, Result, Space, Spin } from 'antd';
import { useEffect, useState } from 'react';
import { useRouteError } from 'react-router';
import { useI18n } from '@/shared/i18n';
import { canReloadForNewBuild, isStaleBuildError, reloadForNewBuild } from './stale-build';

/**
 * Lỗi khi nạp hoặc hiển thị một màn hình. Lỗi do bản build cũ (vừa deploy) thì tự tải lại trang; lỗi
 * khác, hoặc tải lại rồi vẫn lỗi, thì hiện thông báo kèm nút tải lại thay cho màn hình lỗi mặc định của
 * React Router.
 */
export function RouteError() {
  const { t } = useI18n();
  const error = useRouteError();
  const stale = isStaleBuildError(error);
  // Quyết định một lần lúc hiện lỗi; tải lại trong effect để render không có tác dụng phụ.
  const [reloading] = useState(() => stale && canReloadForNewBuild());

  useEffect(() => {
    if (reloading) reloadForNewBuild();
  }, [reloading]);

  if (reloading) {
    return (
      <Result
        icon={<Spin size="large" />}
        title={t('ui.routeErrorUpdating')}
        subTitle={t('ui.routeErrorUpdatingHint')}
      />
    );
  }

  return (
    <Result
      icon={<WarningOutlined />}
      title={t('ui.routeErrorTitle')}
      subTitle={t(stale ? 'ui.routeErrorStaleHint' : 'ui.routeErrorHint')}
      extra={
        <Space>
          <Button type="primary" icon={<ReloadOutlined />} onClick={() => window.location.reload()}>
            {t('ui.routeErrorReload')}
          </Button>
          <Button onClick={() => window.location.assign('/')}>{t('ui.backHome')}</Button>
        </Space>
      }
    />
  );
}
