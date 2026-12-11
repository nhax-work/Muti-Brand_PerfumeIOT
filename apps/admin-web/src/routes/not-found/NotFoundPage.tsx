import { FileSearchOutlined } from '@ant-design/icons';
import { Button, Result } from 'antd';
import { useNavigate } from 'react-router';
import { useI18n } from '@/shared/i18n';

export default function NotFoundPage() {
  const { t } = useI18n();
  const navigate = useNavigate();

  return (
    // Không dùng hình minh họa `status="404"` của antd: tranh nhiều màu, lệch khung đen trắng.
    <Result
      icon={<FileSearchOutlined />}
      title="404"
      subTitle={t('ui.notFound')}
      extra={
        <Button type="primary" onClick={() => void navigate('/')}>
          {t('ui.backHome')}
        </Button>
      }
    />
  );
}
