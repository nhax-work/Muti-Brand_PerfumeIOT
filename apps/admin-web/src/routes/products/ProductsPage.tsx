import {
  ArrowLeftOutlined,
  PictureOutlined,
  PlusOutlined,
  ReloadOutlined,
} from '@ant-design/icons';
import {
  Alert,
  Button,
  Col,
  Form,
  Input,
  InputNumber,
  Modal,
  Row,
  Select,
  Space,
  Table,
  Tag,
  Typography,
  message,
} from 'antd';
import type { ColumnsType } from 'antd/es/table';
import { catalogs } from '@scentstation/i18n';
import { useEffect, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router';
import { RequireRole } from '@/app/guards/RequireRole';
import { errorMessage } from '@/shared/api';
import { useAuth } from '@/shared/auth';
import { formatVnd, formatVndInput, parseVndInput } from '@/shared/format';
import { useI18n } from '@/shared/i18n';
import { RowActions, StatusChips } from '@/shared/table';
import { PRODUCT_PARAM, RETURN_TO_PARAM, safeReturnTo, withParams } from '@/shared/return-to';
import { Page, PageCard, PageHead } from '@/shared/ui';
import {
  type AllergenCode,
  type Product,
  type ProductStatus,
  useDeleteProductImage,
  useDiscontinueProduct,
  useProducts,
  useSaveProduct,
  useUploadProductImage,
} from './api';
import { type ImageChange } from './product-image';
import { PriceEstimateBox } from './PriceEstimateBox';
import { ProductImageField } from './ProductImageField';
import { skuSuffix, suggestSku } from './sku';

interface ProductForm {
  sku: string;
  name: string;
  description?: string;
  defaultPrice: number;
  fullBottleRetailPrice?: number | null;
  fullBottleVolumeMl: number;
  allergenCodes?: AllergenCode[];
  otherAllergens?: string | null;
}

/** Tập mã lấy từ catalog — `tests/contract/allergens.test.ts` giữ khớp với openapi.yaml. */
const ALLERGEN_CODES = Object.keys(catalogs.vi.allergen) as AllergenCode[];
const OTHER_ALLERGENS_MAX_LENGTH = 500;

/** InputNumber trả số hoặc chuỗi (parser tiền) hoặc rỗng — ước tính giá cần số hoặc null. */
const toNumber = (v: unknown): number | null => {
  if (v === null || v === undefined || v === '') return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
};

/**
 * Danh mục sản phẩm (FR-PRD-01 ÷ 03). Brand Admin tạo, sửa, ngừng kinh doanh sản phẩm của thương
 * hiệu mình — điều kiện để gán sản phẩm vào slot đã thuê (FR-SLT-27). Super Admin chỉ xem: máy chủ
 * từ chối tạo sản phẩm từ tài khoản không gắn thương hiệu.
 */
export default function ProductsPage() {
  const { t } = useI18n();
  const { user } = useAuth();
  const canEdit = Boolean(user?.brandId);
  const [page, setPage] = useState(1);
  const [status, setStatus] = useState<ProductStatus | undefined>();
  const { data, isLoading } = useProducts({ page, pageSize: 20, status });
  const save = useSaveProduct();
  const discontinue = useDiscontinueProduct();
  const navigate = useNavigate();
  // `?new=1&returnTo=…`: tới từ nút "Tạo sản phẩm" ở modal cấu hình slot — mở sẵn pop-up tạo sản
  // phẩm, tạo xong đưa về đúng slot đó với sản phẩm mới được chọn sẵn.
  const [searchParams, setSearchParams] = useSearchParams();
  const wantsNew = canEdit && searchParams.get('new') === '1';
  const [returnTo] = useState(() => safeReturnTo(searchParams.get(RETURN_TO_PARAM)));
  const [editing, setEditing] = useState<Product | 'new' | null>(() => (wantsNew ? 'new' : null));
  // Bỏ tham số sau lần mở đầu để tải lại trang không bật pop-up lần nữa.
  useEffect(() => {
    if (wantsNew) setSearchParams({}, { replace: true });
  }, [wantsNew, setSearchParams]);
  const [form] = Form.useForm<ProductForm>();
  const watchedPrice = Form.useWatch('defaultPrice', form);
  const watchedRetail = Form.useWatch('fullBottleRetailPrice', form);
  const watchedVolume = Form.useWatch('fullBottleVolumeMl', form);
  const uploadImage = useUploadProductImage();
  const deleteImage = useDeleteProductImage();
  const [imageChange, setImageChange] = useState<ImageChange>({ kind: 'keep' });
  // SKU tự sinh theo tên khi tạo mới; người dùng sửa tay ô SKU thì thôi không ghi đè nữa.
  const [skuSeed, setSkuSeed] = useState(skuSuffix);
  const [skuTouched, setSkuTouched] = useState(false);
  const [hasNewDraft, setHasNewDraft] = useState(false);

  const open = (product: Product | 'new') => {
    setEditing(product);
    if (product === 'new') {
      if (!hasNewDraft) {
        setImageChange({ kind: 'keep' });
        setSkuSeed(skuSuffix());
        setSkuTouched(false);
        form.resetFields();
        setHasNewDraft(true);
      }
      return;
    }
    setHasNewDraft(false);
    setImageChange({ kind: 'keep' });
    setSkuSeed(skuSuffix());
    setSkuTouched(false);
    form.resetFields();
    form.setFieldsValue({
      sku: product.sku,
      name: product.name,
      description: product.description ?? undefined,
      defaultPrice: Number(product.defaultPrice),
      fullBottleRetailPrice: product.fullBottleRetailPrice
        ? Number(product.fullBottleRetailPrice)
        : null,
      fullBottleVolumeMl: product.fullBottleVolumeMl ?? undefined,
      allergenCodes: product.allergenCodes,
      otherAllergens: product.otherAllergens,
    });
  };

  const handleResetForm = () => {
    setImageChange({ kind: 'keep' });
    setSkuSeed(skuSuffix());
    setSkuTouched(false);
    if (editing === 'new') {
      form.resetFields();
      setHasNewDraft(false);
    } else if (editing) {
      open(editing);
    }
  };

  const submit = async () => {
    // Form sai: antd đã hiện lỗi cạnh từng ô — không ném tiếp thành lỗi promise không ai bắt.
    const v = await form.validateFields().catch(() => null);
    if (!v) return;
    let saved: Product;
    try {
      // imageUrl không gửi kèm: ảnh đổi qua endpoint riêng bên dưới, gửi lại URL cũ là thừa.
      saved = await save.mutateAsync({
        id: editing === 'new' ? undefined : (editing as Product).id,
        body: {
          sku: v.sku,
          name: v.name,
          description: v.description || undefined,
          defaultPrice: String(v.defaultPrice),
          currency: 'VND',
          fullBottleRetailPrice:
            v.fullBottleRetailPrice != null ? String(v.fullBottleRetailPrice) : undefined,
          fullBottleVolumeMl: v.fullBottleVolumeMl,
          allergenCodes: v.allergenCodes ?? [],
          otherAllergens: v.otherAllergens?.trim() || null,
        },
      });
    } catch (error) {
      message.error(errorMessage(error, t));
      return;
    }
    // Sản phẩm mới phải có id trước mới upload ảnh được (ADR-0020). Ảnh lỗi thì sản phẩm vẫn đã lưu:
    // giữ pop-up mở ở chế độ sửa để người dùng thử lại ảnh mà không tạo trùng sản phẩm.
    try {
      if (imageChange.kind === 'upload') {
        await uploadImage.mutateAsync({ id: saved.id, file: imageChange.file });
      } else if (imageChange.kind === 'remove') {
        await deleteImage.mutateAsync(saved.id);
      }
    } catch (error) {
      message.error(t('ui.productImageSaveFailed', { reason: errorMessage(error, t) }));
      setEditing(saved);
      return;
    }
    message.success(t('ui.productSaved'));
    setEditing(null);
    if (editing === 'new' && returnTo) {
      void navigate(withParams(returnTo, { [PRODUCT_PARAM]: saved.id }));
    }
  };

  const columns: ColumnsType<Product> = [
    { title: 'SKU', dataIndex: 'sku', key: 'sku' },
    {
      title: t('ui.productName'),
      key: 'name',
      render: (_, p) => (
        <Space>
          {/* Khung 4:5 như trên kiosk; chưa có ảnh thì hiện biểu tượng, không để trống lệch hàng. */}
          {p.imageUrl ? (
            <img
              src={p.imageUrl}
              alt=""
              width={40}
              height={50}
              style={{ objectFit: 'cover', borderRadius: 4, display: 'block' }}
            />
          ) : (
            <div
              aria-label={t('ui.productNoImage')}
              style={{
                width: 40,
                height: 50,
                borderRadius: 4,
                background: '#f1f5f9',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <PictureOutlined style={{ color: '#94a3b8' }} />
            </div>
          )}
          <Typography.Text strong>{p.name}</Typography.Text>
        </Space>
      ),
    },
    {
      title: t('ui.productDefaultPrice'),
      key: 'price',
      render: (_, p) => formatVnd(p.defaultPrice),
    },
    {
      title: t('ui.productRetailPrice'),
      key: 'retail',
      render: (_, p) =>
        p.fullBottleRetailPrice
          ? `${formatVnd(p.fullBottleRetailPrice)} / ${p.fullBottleVolumeMl ?? '—'} ml`
          : '—',
    },
    {
      title: t('ui.pricingStatus'),
      dataIndex: 'status',
      key: 'status',
      render: (s: ProductStatus) =>
        s === 'ACTIVE' ? (
          <Tag color="green">{t('ui.productActive')}</Tag>
        ) : (
          <Tag>{t('ui.productDiscontinued')}</Tag>
        ),
    },
    ...(canEdit
      ? [
          {
            title: t('ui.actions'),
            key: 'actions',
            render: (_: unknown, p: Product) => (
              <RowActions
                primary={{ key: 'edit', label: t('ui.pricingEdit'), onClick: () => open(p) }}
                actions={[
                  {
                    key: 'discontinue',
                    label: t('ui.productDiscontinue'),
                    danger: true,
                    visible: p.status === 'ACTIVE',
                    confirm: { title: t('ui.productDiscontinueConfirm') },
                    onClick: () =>
                      discontinue.mutateAsync(p.id).catch((e) => message.error(errorMessage(e, t))),
                  },
                ]}
              />
            ),
          },
        ]
      : []),
  ];

  return (
    <RequireRole allow={['BRAND_ADMIN', 'PLATFORM_SUPER_ADMIN']}>
      <Page>
        <PageHead title={t('ui.products')} />
        {returnTo && (
          <Alert
            type="info"
            showIcon
            style={{ marginBottom: 16 }}
            title={t('ui.productReturnToSlotHint')}
            action={
              <Button
                size="small"
                icon={<ArrowLeftOutlined />}
                onClick={() => void navigate(returnTo)}
              >
                {t('ui.backToSlotSetup')}
              </Button>
            }
          />
        )}
        <PageCard
          actions={
            canEdit && (
              <Button type="primary" icon={<PlusOutlined />} onClick={() => open('new')}>
                {t('ui.productAdd')}
              </Button>
            )
          }
          filters={
            <StatusChips
              value={status}
              onChange={(v) => {
                setStatus(v);
                setPage(1);
              }}
              options={[
                { value: 'ACTIVE', label: t('ui.productActive') },
                { value: 'DISCONTINUED', label: t('ui.productDiscontinued') },
              ]}
            />
          }
        >
          <Table
            rowKey="id"
            loading={isLoading}
            columns={columns}
            dataSource={data?.items ?? []}
            pagination={{
              current: page,
              pageSize: 20,
              total: data?.meta.total ?? 0,
              onChange: setPage,
            }}
          />
        </PageCard>
        <Modal
          open={editing !== null}
          title={editing === 'new' ? t('ui.productAdd') : t('ui.productEdit')}
          onCancel={() => setEditing(null)}
          centered
          width={640}
          className="product-form-modal"
          footer={[
            <Button key="cancel" onClick={() => setEditing(null)}>
              {t('ui.cancel')}
            </Button>,
            <Button key="reset" icon={<ReloadOutlined />} onClick={handleResetForm}>
              {t('ui.refresh')}
            </Button>,
            <Button
              key="submit"
              type="primary"
              loading={save.isPending || uploadImage.isPending || deleteImage.isPending}
              onClick={() => void submit()}
            >
              {t('ui.save')}
            </Button>,
          ]}
          styles={{
            header: {
              paddingBottom: 16,
              marginBottom: 20,
              borderBottom: '1px solid var(--line, #f0f0f0)',
            },
            body: {
              maxHeight: 'calc(85vh - 160px)',
              overflowY: 'auto',
              paddingRight: 6,
            },
            footer: {
              paddingTop: 16,
              marginTop: 20,
              borderTop: '1px solid var(--line, #f0f0f0)',
            },
          }}
        >
          <Form
            form={form}
            layout="vertical"
            onValuesChange={(changed: Partial<ProductForm>) => {
              if (editing !== 'new') return;
              if ('sku' in changed) setSkuTouched(true);
              else if ('name' in changed && !skuTouched) {
                const name = changed.name?.trim() ?? '';
                form.setFieldValue('sku', name ? suggestSku(name, skuSeed) : '');
              }
            }}
          >
            <Form.Item
              name="name"
              label={t('ui.productName')}
              rules={[{ required: true, message: t('validation.required') }]}
            >
              <Input maxLength={200} />
            </Form.Item>
            <Form.Item
              name="sku"
              label={t('ui.productSku')}
              extra={editing === 'new' ? t('ui.productSkuHint') : undefined}
              rules={[{ required: true, message: t('validation.required') }]}
            >
              <Input maxLength={100} disabled={editing !== 'new'} />
            </Form.Item>
            <Form.Item name="description" label={t('ui.pricingDescription')}>
              <Input.TextArea rows={3} />
            </Form.Item>
            <Form.Item
              name="allergenCodes"
              label={t('ui.productAllergens')}
              extra={t('ui.productAllergensHint')}
            >
              <Select
                mode="multiple"
                allowClear
                optionFilterProp="label"
                placeholder={t('ui.productAllergensPlaceholder')}
                options={ALLERGEN_CODES.map((code) => ({
                  value: code,
                  label: t(`allergen.${code}`),
                }))}
              />
            </Form.Item>
            <Form.Item name="otherAllergens" label={t('ui.productOtherAllergens')}>
              <Input
                maxLength={OTHER_ALLERGENS_MAX_LENGTH}
                placeholder={t('ui.productOtherAllergensPlaceholder')}
              />
            </Form.Item>
            <Form.Item label={t('ui.productImage')}>
              <ProductImageField
                currentUrl={editing && editing !== 'new' ? editing.imageUrl : null}
                value={imageChange}
                onChange={setImageChange}
              />
            </Form.Item>
            {/* Lưới co theo bề rộng modal — chiều rộng cố định từng làm ô dung tích tràn ra ngoài. */}
            <Row gutter={12}>
              <Col xs={24} sm={14}>
                <Form.Item name="fullBottleRetailPrice" label={t('ui.productRetailPrice')}>
                  <InputNumber
                    min={0}
                    precision={0}
                    suffix="VND"
                    style={{ width: '100%' }}
                    formatter={formatVndInput}
                    parser={parseVndInput}
                  />
                </Form.Item>
              </Col>
              <Col xs={24} sm={10}>
                <Form.Item
                  name="fullBottleVolumeMl"
                  label={t('ui.productVolumeMl')}
                  rules={[
                    { required: true, message: t('validation.required') },
                    {
                      // Dung tích chai bán lẻ, chỉ cần > 0 (ADR-0034). Ngưỡng 500 ml là của tổng lô
                      // gửi hàng, kiểm ở form khai báo lô, không áp ở đây.
                      validator: (_, value: number | null | undefined) =>
                        value == null || value > 0
                          ? Promise.resolve()
                          : Promise.reject(new Error(t('prd.bottleVolumeInvalid'))),
                    },
                  ]}
                >
                  {/* Để Form kiểm ngưỡng: min trên InputNumber có thể giữ giá trị cũ khi nhập sai. */}
                  <InputNumber suffix="ml" style={{ width: '100%' }} />
                </Form.Item>
              </Col>
            </Row>
            <Typography.Paragraph type="secondary" style={{ marginTop: -12 }}>
              {t('ui.productRetailPriceHint')}
            </Typography.Paragraph>
            <Form.Item
              name="defaultPrice"
              label={t('ui.productDefaultPrice')}
              extra={t('ui.productDefaultPriceHint')}
              rules={[{ required: true, message: t('validation.required') }]}
            >
              <InputNumber
                min={0}
                precision={0}
                suffix="VND"
                style={{ width: '100%' }}
                formatter={formatVndInput}
                parser={parseVndInput}
              />
            </Form.Item>
            <PriceEstimateBox
              price={toNumber(watchedPrice)}
              retailPrice={toNumber(watchedRetail)}
              volumeMl={toNumber(watchedVolume)}
            />
          </Form>
        </Modal>
      </Page>
    </RequireRole>
  );
}
