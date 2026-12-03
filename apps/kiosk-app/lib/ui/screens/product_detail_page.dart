import 'package:flutter/material.dart';

import '../../core/api/models.dart';
import '../../core/format.dart';
import '../../core/i18n.dart';
import '../theme.dart';
import '../widgets/product_image.dart';

List<String> _noteValues(Object? val) {
  if (val == null) return const [];
  if (val is List) {
    return val.map((v) => '$v'.trim()).where((s) => s.isNotEmpty).toList();
  }
  if (val is String) {
    return val
        .split(RegExp(r'[,;\n]'))
        .map((s) => s.trim())
        .where((s) => s.isNotEmpty)
        .toList();
  }
  return ['$val'];
}

/// Trang chi tiết toàn màn (FR-ORD-02, FR-ORD-40): ảnh nửa trái, nút quay lại nổi ở góc ảnh; nửa phải là thương hiệu, tên kèm ô
/// số nút, mô tả, tầng hương, giá, cảnh báo dị ứng rồi nút thanh toán. Điều khoản bấm nút hiện ở màn
/// mã QR (FR-ORD-25). Nội dung thương hiệu nhập giữ nguyên văn (NFR-USA-07); không có thì không hiện.
class ProductDetailPage extends StatelessWidget {
  const ProductDetailPage({
    super.key,
    required this.item,
    required this.onPay,
    required this.onBack,
  });

  final KioskCatalogItem item;
  final VoidCallback onPay;
  final VoidCallback onBack;

  @override
  Widget build(BuildContext context) {
    final i18n = context.i18n;
    final product = item.product;
    final price = formatPrice(item.pricePerSpray, item.currency, i18n.locale);
    final short = K.isShort(context);

    final raw = product?.fragranceNotes ?? const {};
    final notes = [
      (
        i18n.t('kiosk.topNotes'),
        _noteValues(raw['top'] ?? raw['Top'] ?? raw['huongDau']),
      ),
      (
        i18n.t('kiosk.heartNotes'),
        _noteValues(
          raw['heart'] ?? raw['Heart'] ?? raw['middle'] ?? raw['huongGiua'],
        ),
      ),
      (
        i18n.t('kiosk.baseNotes'),
        _noteValues(raw['base'] ?? raw['Base'] ?? raw['huongCuoi']),
      ),
    ].where((n) => n.$2.isNotEmpty).toList();

    final otherAllergens = product?.otherAllergens?.trim() ?? '';
    final allergens = [
      for (final code in product?.allergenCodes ?? const <String>[])
        i18n.t('allergen.$code'),
      if (otherAllergens.isNotEmpty) otherAllergens,
    ];

    final gap = short ? K.sp2 : K.sp3;

    return Row(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        // Màn thấp: cột chữ rộng hơn để cảnh báo ít dòng, chừa chỗ cho tên và mô tả.
        Expanded(
          flex: short ? 2 : 1,
          child: Stack(
            fit: StackFit.expand,
            children: [
              ProductImage(
                src: product?.imageUrl,
                alt: product?.name ?? i18n.t('kiosk.productImageAlt'),
              ),
              Positioned(
                top: gap,
                left: gap,
                child: _BackButton(
                  label: i18n.t('kiosk.backToCatalog'),
                  onPressed: onBack,
                ),
              ),
            ],
          ),
        ),
        Expanded(
          flex: short ? 3 : 1,
          child: Padding(
            padding: EdgeInsets.fromLTRB(K.gutter, gap, K.gutter, K.sp3),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                // Mô tả dài thì cuộn trong cột; giá, cảnh báo và nút thanh toán luôn ở cuối màn.
                Expanded(
                  child: ShaderMask(
                    shaderCallback: (rect) => const LinearGradient(
                      begin: Alignment.topCenter,
                      end: Alignment.bottomCenter,
                      colors: [Colors.black, Colors.black, Colors.transparent],
                      stops: [0, 0.9, 1],
                    ).createShader(rect),
                    blendMode: BlendMode.dstIn,
                    child: SingleChildScrollView(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Row(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              Expanded(
                                child: Column(
                                  crossAxisAlignment: CrossAxisAlignment.start,
                                  children: [
                                    if (item.brandName != null)
                                      Text(
                                        item.brandName!.toUpperCase(),
                                        style: K.caps(),
                                      ),
                                    const SizedBox(height: K.sp2),
                                    Text(
                                      product?.name ?? '',
                                      style: K.serifStyle(
                                        short ? K.fsH1 : K.fsDisplay,
                                      ),
                                    ),
                                  ],
                                ),
                              ),
                              const SizedBox(width: K.sp2),
                              _SlotTag(slot: item.slotNumber),
                            ],
                          ),
                          if (product?.description != null) ...[
                            const SizedBox(height: K.sp2),
                            Text(
                              product!.description!,
                              style: K.sansStyle(K.fsBody),
                            ),
                          ],
                          if (notes.isNotEmpty) ...[
                            const SizedBox(height: K.sp2),
                            for (final (label, values) in notes)
                              Padding(
                                padding: const EdgeInsets.only(bottom: K.sp1),
                                child: Text.rich(
                                  TextSpan(
                                    children: [
                                      TextSpan(
                                        text: '$label   ',
                                        style: K.sansStyle(
                                          K.fsSmall,
                                          color: K.textMuted,
                                        ),
                                      ),
                                      TextSpan(
                                        text: values.join(', '),
                                        style: K.sansStyle(K.fsSmall),
                                      ),
                                    ],
                                  ),
                                ),
                              ),
                          ],
                          const SizedBox(height: K.sp3),
                        ],
                      ),
                    ),
                  ),
                ),
                if (price.isNotEmpty) ...[
                  SizedBox(height: gap),
                  Text.rich(
                    TextSpan(
                      children: [
                        TextSpan(
                          text: '$price ',
                          style: K.sansStyle(short ? K.fsBody : K.fsH2),
                        ),
                        TextSpan(
                          text: i18n.t('kiosk.perSpray'),
                          style: K.sansStyle(K.fsSmall, color: K.textMuted),
                        ),
                      ],
                    ),
                  ),
                ],
                SizedBox(height: gap),
                _AllergyWarning(
                  text: i18n.t('kiosk.allergyWarning'),
                  // FR-PRD-07: chưa khai thì nói rõ là chưa có thông tin.
                  allergens:
                      '${i18n.t('kiosk.allergens')}: ${allergens.isEmpty ? i18n.t('kiosk.allergensUnknown') : allergens.join(', ')}',
                ),
                SizedBox(height: gap),
                PrimaryButton(
                  label: i18n.t('kiosk.payAmount', {'price': price}),
                  onPressed: onPay,
                  height: short ? K.touchMin : K.touchMin + K.sp2,
                  expand: true,
                ),
              ],
            ),
          ),
        ),
      ],
    );
  }
}

/// Nút quay lại danh mục nổi ở góc trái trên của ảnh: nền trắng bo tròn, bóng nhẹ để vẫn tách khỏi
/// ảnh nền sáng.
class _BackButton extends StatelessWidget {
  const _BackButton({required this.label, required this.onPressed});
  final String label;
  final VoidCallback onPressed;

  @override
  Widget build(BuildContext context) => Material(
    color: K.bg,
    shape: const StadiumBorder(),
    elevation: 2,
    shadowColor: K.scrim,
    child: InkWell(
      onTap: onPressed,
      customBorder: const StadiumBorder(),
      child: ConstrainedBox(
        constraints: const BoxConstraints(minHeight: K.touchMin),
        child: Padding(
          padding: const EdgeInsets.symmetric(horizontal: K.sp3),
          child: Row(
            mainAxisSize: MainAxisSize.min,
            children: [
              const Icon(Icons.arrow_back, size: 22, color: K.text),
              const SizedBox(width: K.sp1),
              Text(
                label,
                style: K.sansStyle(K.fsSmall, weight: FontWeight.w500),
              ),
            ],
          ),
        ),
      ),
    ),
  );
}

/// Ô "NÚT SỐ" + vòng số màu đèn, góc phải ngang tên sản phẩm.
class _SlotTag extends StatelessWidget {
  const _SlotTag({required this.slot});
  final int slot;

  @override
  Widget build(BuildContext context) {
    final i18n = context.i18n;
    return Semantics(
      label: i18n.t('kiosk.buttonNumber', {'slot': slot}),
      excludeSemantics: true,
      child: Padding(
        padding: const EdgeInsets.all(K.sp1),
        child: Column(
          children: [
            Text(i18n.t('kiosk.buttonCaption').toUpperCase(), style: K.caps()),
            const SizedBox(height: K.sp2),
            ButtonNumber(number: slot),
          ],
        ),
      ),
    );
  }
}

/// FR-ORD-40: khối nổi bật nhất trước nút thanh toán — nền xám, vạch đen bên trái, chữ đậm.
class _AllergyWarning extends StatelessWidget {
  const _AllergyWarning({required this.text, required this.allergens});
  final String text;
  final String allergens;

  @override
  Widget build(BuildContext context) => Container(
    padding: EdgeInsets.symmetric(
      horizontal: K.sp2,
      vertical: K.isShort(context) ? K.sp1 : K.sp2,
    ),
    decoration: const BoxDecoration(
      color: K.surface2,
      border: Border(left: BorderSide(color: K.text, width: 4)),
    ),
    child: Row(
      children: [
        const Icon(Icons.warning_amber_rounded, size: 24, color: K.text),
        const SizedBox(width: K.sp2),
        Expanded(
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            mainAxisSize: MainAxisSize.min,
            children: [
              Text(
                text,
                style: K.sansStyle(K.fsSmall, weight: FontWeight.w500),
              ),
              // Danh sách dài thì cuộn trong khối, không đẩy nút thanh toán ra khỏi màn.
              ConstrainedBox(
                constraints: BoxConstraints(
                  maxHeight: K.fsSmall * (K.isShort(context) ? 3 : 4.5),
                ),
                child: SingleChildScrollView(
                  child: Text(allergens, style: K.sansStyle(K.fsSmall)),
                ),
              ),
            ],
          ),
        ),
      ],
    ),
  );
}
