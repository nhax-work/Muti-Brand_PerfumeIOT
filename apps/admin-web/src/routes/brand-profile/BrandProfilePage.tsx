import type { MessageKey } from '@scentstation/i18n';
import {
  Alert,
  Avatar,
  Button,
  Col,
  Descriptions,
  Divider,
  Form,
  Input,
  Row,
  Select,
  Spin,
  Tag,
  message,
} from 'antd';
import { useEffect, useState } from 'react';
import { useLocation } from 'react-router';
import { RequireRole } from '@/app/guards/RequireRole';
import { errorMessage } from '@/shared/api';
import { VIETQR_BANKS } from '@/shared/banks';
import { SPEC_CONSTRAINTS } from '@/shared/constraints.generated';
import { formatDateTime } from '@/shared/format';
import { useI18n } from '@/shared/i18n';
import { ImageField } from '@/shared/ImageField';
import { bytesToMb, type ImageChange } from '@/shared/image-upload';
import { Page, PageCard, PageHead } from '@/shared/ui';
import {
  type Brand,
  useDeleteMyBrandLogo,
  useMyBrand,
  useUpdateMyBrand,
  useUpdateMyBrandLegalProfile,
  useUploadMyBrandLogo,
} from './api';
import { BRAND_ADDRESS_ANCHOR } from './contact';
import { LEGAL_PROFILE_ANCHOR } from './legal';
import { LegalStatusAlert } from './LegalStatusAlert';

const LOGO_MAX_BYTES = SPEC_CONSTRAINTS.BRAND_LOGO_MAX_BYTES;

const STATUS_LABELS: Record<Brand['status'], MessageKey> = {
  ACTIVE: 'ui.brandActive',
  SUSPENDED: 'ui.brandSuspended',
  DISABLED: 'ui.brandDisabled',
};

interface ProfileForm {
  name: string;
  description?: string;
  email?: string;
  phone?: string;
  address?: string;
}

interface LegalForm {
  taxCode: string;
  businessLicenseNumber?: string;
  bankCode?: string;
  accountNumber?: string;
  accountHolder?: string;
}

function contactOf(brand: Brand): Record<string, string | undefined> {
  const info = (brand.contactInfo ?? {}) as Record<string, unknown>;
  const pick = (k: string) => (typeof info[k] === 'string' ? (info[k] as string) : undefined);
  return { email: pick('email'), phone: pick('phone'), address: pick('address') };
}

/**
 * Hồ sơ thương hiệu của Brand Admin (FR-BND-06, FR-BND-09): tên hiển thị trên kiosk, logo, mô tả, liên hệ.
 * Hồ sơ pháp nhân và tài khoản nhận doanh thu (FR-BND-09, ADR-0013) được mã hóa tầng ứng dụng.
 */
export default function BrandProfilePage() {
  const { t } = useI18n();
  const { data: brand, isLoading } = useMyBrand();
  const update = useUpdateMyBrand();
  const updateLegal = useUpdateMyBrandLegalProfile();
  const uploadLogo = useUploadMyBrandLogo();
  const deleteLogo = useDeleteMyBrandLogo();
  const [logoChange, setLogoChange] = useState<ImageChange>({ kind: 'keep' });
  const [form] = Form.useForm<ProfileForm>();
  const [legalForm] = Form.useForm<LegalForm>();
  const { hash } = useLocation();

  useEffect(() => {
    if (brand) {
      form.setFieldsValue({
        name: brand.name,
        description: brand.description ?? undefined,
        ...contactOf(brand),
      });

      legalForm.setFieldsValue({
        taxCode: brand.taxCode ?? '',
        businessLicenseNumber: brand.businessLicenseNumber ?? undefined,
        bankCode: brand.payoutAccountMasked?.bankCode ?? undefined,
        accountHolder: brand.payoutAccountMasked?.accountHolder ?? undefined,
        accountNumber: undefined,
      });
    }
  }, [brand, form, legalForm]);

  // Đi từ thông báo ở Tổng quan (`/brand-profile#legal-profile`) thì cuộn thẳng tới hồ sơ pháp nhân;
  // đi từ modal báo không gia hạn (`#brand-address`) thì cuộn tới ô địa chỉ và đặt con trỏ vào đó.
  const loaded = !!brand;
  useEffect(() => {
    if (loaded && hash === `#${LEGAL_PROFILE_ANCHOR}`) scrollToLegal();
    if (loaded && hash === `#${BRAND_ADDRESS_ANCHOR}`) {
      form.scrollToField('address', { block: 'center', focus: true });
    }
  }, [loaded, hash, form]);

  const submit = async () => {
    const v = await form.validateFields();
    // Giữ các khóa liên hệ khác (nếu có) — contactInfo là jsonb tự do.
    const contactInfo = {
      ...((brand?.contactInfo ?? {}) as Record<string, unknown>),
      email: v.email || undefined,
      phone: v.phone || undefined,
      address: v.address || undefined,
    };
    try {
      // logoUrl không gửi kèm: logo đổi qua endpoint riêng bên dưới (ADR-0022).
      await update.mutateAsync({
        name: v.name,
        description: v.description,
        contactInfo,
      });
    } catch (error) {
      message.error(errorMessage(error, t));
      return;
    }
    // Thông tin đã lưu; logo lỗi thì báo riêng và giữ lựa chọn để người dùng bấm Lưu lại.
    try {
      if (logoChange.kind === 'upload') await uploadLogo.mutateAsync(logoChange.file);
      else if (logoChange.kind === 'remove') await deleteLogo.mutateAsync();
    } catch (error) {
      message.error(t('ui.brandLogoSaveFailed', { reason: errorMessage(error, t) }));
      return;
    }
    setLogoChange({ kind: 'keep' });
    message.success(t('ui.brandSaved'));
  };

  const submitLegal = async () => {
    const v = await legalForm.validateFields();
    try {
      const payoutAccount =
        v.bankCode && v.accountNumber && v.accountHolder
          ? {
              bankCode: v.bankCode,
              accountNumber: v.accountNumber,
              accountHolder: v.accountHolder,
            }
          : undefined;

      await updateLegal.mutateAsync({
        taxCode: v.taxCode,
        businessLicenseNumber: v.businessLicenseNumber || undefined,
        payoutAccount,
      });
      message.success(t('ui.brandSaved'));
      legalForm.setFieldValue('accountNumber', undefined);
    } catch (error) {
      message.error(errorMessage(error, t));
    }
  };

  if (isLoading || !brand) {
    return (
      <div style={{ textAlign: 'center', padding: 80 }}>
        <Spin size="large" />
      </div>
    );
  }

  return (
    <RequireRole allow={['BRAND_ADMIN']}>
      <Page>
        <PageHead
          title={t('ui.brandProfile')}
          meta={
            <Avatar size={40} src={brand.logoUrl ?? undefined}>
              {brand.name.charAt(0)}
            </Avatar>
          }
        />

        <LegalStatusAlert
          brand={brand}
          action={
            <Button type="primary" onClick={scrollToLegal}>
              {t('ui.brandLegalDeclareNow')}
            </Button>
          }
        />

        <PageCard padded>
          <Descriptions column={{ xs: 1, md: 2, xl: 4 }} size="small">
            <Descriptions.Item label={t('ui.brandCode')}>{brand.code}</Descriptions.Item>
            <Descriptions.Item label={t('ui.pricingStatus')}>
              <Tag color={brand.status === 'ACTIVE' ? 'green' : 'orange'}>
                {t(STATUS_LABELS[brand.status])}
              </Tag>
            </Descriptions.Item>
            <Descriptions.Item label={t('ui.brandLegal')}>
              {brand.legalVerifiedAt ? (
                <Tag color="green">{t('ui.brandLegalVerified')}</Tag>
              ) : (
                <Tag>{t('ui.brandLegalUnverified')}</Tag>
              )}
            </Descriptions.Item>
            <Descriptions.Item label={t('ui.createdAt')}>
              {formatDateTime(brand.createdAt)}
            </Descriptions.Item>
          </Descriptions>
          {brand.status !== 'ACTIVE' && (
            <Alert
              style={{ marginTop: 12 }}
              type="warning"
              showIcon
              message={t('ui.brandSuspendedNotice')}
            />
          )}
        </PageCard>

        <PageCard padded title={t('ui.brandProfileEdit')}>
          <Form form={form} layout="vertical" onFinish={() => void submit()}>
            <Row gutter={24}>
              <Col xs={24} lg={12}>
                <Form.Item
                  name="name"
                  label={t('ui.brandName')}
                  extra={t('ui.brandNameHint')}
                  rules={[{ required: true, message: t('validation.required') }]}
                >
                  <Input maxLength={200} />
                </Form.Item>
                <Form.Item name="description" label={t('ui.pricingDescription')}>
                  <Input.TextArea rows={3} />
                </Form.Item>
              </Col>
              <Col xs={24} lg={12}>
                <Form.Item label={t('ui.brandLogo')}>
                  <ImageField
                    currentUrl={brand.logoUrl}
                    value={logoChange}
                    onChange={setLogoChange}
                    maxBytes={LOGO_MAX_BYTES}
                    aspectRatio="1 / 1"
                    alt={t('ui.brandLogo')}
                    hint={t('ui.brandLogoHint', { maxMb: bytesToMb(LOGO_MAX_BYTES) })}
                    testId="brand-logo-input"
                  />
                </Form.Item>
              </Col>
              <Col xs={24} lg={12}>
                <Form.Item
                  name="email"
                  label="Email"
                  rules={[{ type: 'email', message: t('validation.invalidEmail') }]}
                >
                  <Input />
                </Form.Item>
              </Col>
              <Col xs={24} lg={12}>
                <Form.Item name="phone" label={t('ui.brandPhone')}>
                  <Input />
                </Form.Item>
              </Col>
              <Col span={24}>
                <Form.Item name="address" label={t('ui.brandAddress')}>
                  <Input />
                </Form.Item>
              </Col>
            </Row>
            <Button
              type="primary"
              htmlType="submit"
              loading={update.isPending || uploadLogo.isPending || deleteLogo.isPending}
            >
              {t('ui.save')}
            </Button>
          </Form>
        </PageCard>

        <div id={LEGAL_PROFILE_ANCHOR}>
          <PageCard padded title={t('ui.brandLegalProfile')}>
            {brand.legalVerifiedAt ? (
              <Alert
                style={{ marginBottom: 16 }}
                type="success"
                showIcon
                message={`${t('ui.brandLegalVerified')} — ${formatDateTime(brand.legalVerifiedAt)}`}
              />
            ) : (
              <Alert
                style={{ marginBottom: 16 }}
                type="info"
                showIcon
                message={t('ui.brandLegalUnverified')}
              />
            )}
            <Alert
              style={{ marginBottom: 16 }}
              type="warning"
              showIcon
              message={t('ui.brandLegalNotice')}
            />
            <Form form={legalForm} layout="vertical" onFinish={() => void submitLegal()}>
              <Row gutter={24}>
                <Col xs={24} lg={12}>
                  <Form.Item
                    name="taxCode"
                    label={t('ui.brandTaxCode')}
                    extra={t('ui.brandTaxCodeHint')}
                    rules={[
                      { required: true, message: t('validation.required') },
                      { min: 10, max: 20, message: t('ui.brandTaxCodeHint') },
                    ]}
                  >
                    <Input maxLength={20} />
                  </Form.Item>
                </Col>
                <Col xs={24} lg={12}>
                  <Form.Item
                    name="businessLicenseNumber"
                    label={t('ui.brandBusinessLicense')}
                    rules={[{ required: true, message: t('validation.required') }]}
                  >
                    <Input maxLength={100} />
                  </Form.Item>
                </Col>
              </Row>

              <Divider>{t('ui.brandPayoutAccount')}</Divider>

              {brand.payoutAccountMasked && (
                <Descriptions size="small" column={1} style={{ marginBottom: 16 }}>
                  <Descriptions.Item label={t('ui.brandPayoutAccountMasked')}>
                    {brand.payoutAccountMasked.bankCode} ·{' '}
                    {brand.payoutAccountMasked.maskedAccountNumber} (
                    {brand.payoutAccountMasked.accountHolder})
                  </Descriptions.Item>
                </Descriptions>
              )}

              <Row gutter={24}>
                <Col xs={24} lg={8}>
                  <Form.Item
                    name="bankCode"
                    label={t('ui.brandBankCode')}
                    rules={[{ required: true, message: t('validation.required') }]}
                  >
                    <Select
                      showSearch
                      optionFilterProp="label"
                      placeholder={t('ui.brandBankCodePlaceholder')}
                      options={VIETQR_BANKS.map((b) => ({
                        value: b.code,
                        label: `${b.name} (${b.code})`,
                      }))}
                    />
                  </Form.Item>
                </Col>
                <Col xs={24} lg={8}>
                  <Form.Item
                    name="accountNumber"
                    label={t('ui.brandAccountNumber')}
                    rules={[{ required: true, message: t('validation.required') }]}
                  >
                    <Input placeholder={t('ui.accountNumberPlaceholder')} maxLength={30} />
                  </Form.Item>
                </Col>
                <Col xs={24} lg={8}>
                  <Form.Item
                    name="accountHolder"
                    label={t('ui.brandAccountHolder')}
                    extra={t('ui.brandAccountHolderHint')}
                    rules={[{ required: true, message: t('validation.required') }]}
                  >
                    <Input maxLength={200} />
                  </Form.Item>
                </Col>
              </Row>
              <Button type="primary" htmlType="submit" loading={updateLegal.isPending}>
                {t('ui.save')}
              </Button>
            </Form>
          </PageCard>
        </div>
      </Page>
    </RequireRole>
  );
}

function scrollToLegal() {
  document.getElementById(LEGAL_PROFILE_ANCHOR)?.scrollIntoView({ behavior: 'smooth' });
}
