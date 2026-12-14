import { Card, Typography } from 'antd';
import { useI18n } from '@/shared/i18n';

/**
 * Hình minh họa trực quan 3 bước Brand thực hiện sau khi nhận chai rỗng:
 * 1. Chiết & dán nhãn -> 2. Dán tem niêm phong ngang nắp -> 3. Chụp ảnh & đóng gói.
 */
export function DecantGuideIllustrations() {
  const { t } = useI18n();
  const steps = [
    {
      key: 'step1',
      title: t('ui.decantGuideStep1Title'),
      desc: t('ui.decantGuideStep1Desc'),
      svg: (
        <svg viewBox="0 0 120 84" width="100%" height="84" aria-hidden="true">
          <rect
            x="14"
            y="34"
            width="26"
            height="40"
            rx="4"
            fill="#e6f4ff"
            stroke="#1677ff"
            strokeWidth="2"
          />
          <rect
            x="21"
            y="22"
            width="12"
            height="12"
            rx="2"
            fill="#91caff"
            stroke="#1677ff"
            strokeWidth="2"
          />
          <path
            d="M40 28 Q58 26 66 42"
            fill="none"
            stroke="#1677ff"
            strokeWidth="2"
            strokeDasharray="3 3"
          />
          <polygon points="62,40 68,45 68,38" fill="#1677ff" />
          <rect
            x="74"
            y="34"
            width="28"
            height="40"
            rx="5"
            fill="#f6ffed"
            stroke="#52c41a"
            strokeWidth="2"
          />
          <rect
            x="79"
            y="46"
            width="18"
            height="16"
            rx="2"
            fill="#ffffff"
            stroke="#52c41a"
            strokeWidth="1.5"
          />
          <line x1="82" y1="52" x2="94" y2="52" stroke="#52c41a" strokeWidth="1.5" />
          <line x1="82" y1="57" x2="91" y2="57" stroke="#52c41a" strokeWidth="1.5" />
        </svg>
      ),
    },
    {
      key: 'step2',
      title: t('ui.decantGuideStep2Title'),
      desc: t('ui.decantGuideStep2Desc'),
      svg: (
        <svg viewBox="0 0 120 84" width="100%" height="84" aria-hidden="true">
          <rect
            x="44"
            y="30"
            width="32"
            height="44"
            rx="5"
            fill="#f6ffed"
            stroke="#52c41a"
            strokeWidth="2"
          />
          <rect
            x="52"
            y="18"
            width="16"
            height="12"
            rx="2"
            fill="#d9f7be"
            stroke="#52c41a"
            strokeWidth="2"
          />
          <path
            d="M44 26 L52 14 L68 14 L76 26"
            fill="none"
            stroke="#fa541c"
            strokeWidth="4"
            strokeLinecap="round"
          />
          <rect
            x="40"
            y="10"
            width="40"
            height="8"
            rx="2"
            fill="#fff2e8"
            stroke="#fa541c"
            strokeWidth="1.5"
          />
          <text x="60" y="16" textAnchor="middle" fontSize="6" fontWeight="bold" fill="#fa541c">
            SEAL
          </text>
        </svg>
      ),
    },
    {
      key: 'step3',
      title: t('ui.decantGuideStep3Title'),
      desc: t('ui.decantGuideStep3Desc'),
      svg: (
        <svg viewBox="0 0 120 84" width="100%" height="84" aria-hidden="true">
          <rect
            x="16"
            y="28"
            width="40"
            height="44"
            rx="4"
            fill="#fff7e6"
            stroke="#fa8c16"
            strokeWidth="2"
          />
          <line x1="16" y1="42" x2="56" y2="42" stroke="#fa8c16" strokeWidth="1.5" />
          <line x1="36" y1="28" x2="36" y2="42" stroke="#fa8c16" strokeWidth="1.5" />
          <rect
            x="68"
            y="34"
            width="36"
            height="28"
            rx="4"
            fill="#f0f5ff"
            stroke="#2f54eb"
            strokeWidth="2"
          />
          <rect
            x="78"
            y="28"
            width="16"
            height="6"
            rx="2"
            fill="#adc6ff"
            stroke="#2f54eb"
            strokeWidth="1.5"
          />
          <circle cx="86" cy="48" r="7" fill="#ffffff" stroke="#2f54eb" strokeWidth="2" />
          <circle cx="86" cy="48" r="3" fill="#2f54eb" />
        </svg>
      ),
    },
  ];

  return (
    <div>
      <Typography.Text strong style={{ display: 'block', marginBottom: 8 }}>
        {t('ui.decantGuideTitle')}
      </Typography.Text>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 8 }}>
        {steps.map((s) => (
          <Card key={s.key} size="small" styles={{ body: { padding: 10 } }}>
            {s.svg}
            <Typography.Text strong style={{ display: 'block', fontSize: 13, marginTop: 4 }}>
              {s.title}
            </Typography.Text>
            <Typography.Text type="secondary" style={{ fontSize: 12 }}>
              {s.desc}
            </Typography.Text>
          </Card>
        ))}
      </div>
    </div>
  );
}
