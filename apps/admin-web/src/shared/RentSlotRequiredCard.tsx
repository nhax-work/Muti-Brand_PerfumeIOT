import { AppstoreAddOutlined } from '@ant-design/icons';
import { Button, Empty } from 'antd';
import { useNavigate } from 'react-router';
import { useI18n } from '@/shared/i18n';
import { PageCard } from '@/shared/ui';

/** Hiển thị lời nhắc thuê slot kèm nút đi tới `/rentals/available` khi brand chưa thuê slot nào. */
export function RentSlotRequiredCard({ description }: { description?: string }) {
  const { t } = useI18n();
  const navigate = useNavigate();
  return (
    <PageCard>
      <Empty
        style={{ padding: '40px 16px' }}
        description={description ?? t('ui.brandNeedsSlotDesc')}
      >
        <Button
          type="primary"
          icon={<AppstoreAddOutlined />}
          onClick={() => void navigate('/rentals/available')}
        >
          {t('ui.rentNewSlot')}
        </Button>
      </Empty>
    </PageCard>
  );
}
