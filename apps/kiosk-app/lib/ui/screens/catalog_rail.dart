import 'package:flutter/material.dart';
import 'package:flutter/scheduler.dart';

import '../../core/api/models.dart';
import '../../core/format.dart';
import '../../core/i18n.dart';
import '../theme.dart';
import '../widgets/product_image.dart';

/// Tốc độ trôi của băng chuyền — chậm đủ để đọc tên khi thẻ đi qua.
const _driftPxPerSec = 30.0;

/// Khách chạm/kéo thì dừng trôi, chừng này sau lần chạm cuối mới trôi tiếp.
const _resumeAfter = Duration(seconds: 3);

/// Băng chuyền danh mục trôi chậm từ phải sang trái, lặp vô tận; khách vuốt hay chạm mũi tên để xem
/// nhanh (FR-ORD-01). Thẻ xếp theo số slot — cũng là số nút có đèn trên máy (ADR-0007). Slot không
/// khả dụng không có thương hiệu hay sản phẩm (BR-012).
class CatalogRail extends StatefulWidget {
  const CatalogRail({super.key, required this.items, required this.onSelect});

  final List<KioskCatalogItem> items;
  final ValueChanged<KioskCatalogItem> onSelect;

  @override
  State<CatalogRail> createState() => _CatalogRailState();
}

class _CatalogRailState extends State<CatalogRail>
    with SingleTickerProviderStateMixin {
  final _scroll = ScrollController();
  late final Ticker _ticker;
  Duration _last = Duration.zero;
  DateTime _pausedUntil = DateTime.now().add(_resumeAfter);
  bool _dragging = false;

  /// Tắt trôi khi máy bật giảm chuyển động.
  bool get _drift => !MediaQuery.disableAnimationsOf(context);

  @override
  void initState() {
    super.initState();
    _ticker = createTicker(_onTick)..start();
  }

  @override
  void dispose() {
    _ticker.dispose();
    _scroll.dispose();
    super.dispose();
  }

  void _onTick(Duration elapsed) {
    final dt = (elapsed - _last).inMicroseconds / 1e6;
    _last = elapsed;
    if (!_drift || _dragging || !_scroll.hasClients) return;
    if (DateTime.now().isBefore(_pausedUntil)) return;
    _scroll.jumpTo(_scroll.offset + _driftPxPerSec * dt.clamp(0, 0.1));
  }

  void _pause() => _pausedUntil = DateTime.now().add(_resumeAfter);

  double _cardExtent(BuildContext context) {
    final h = MediaQuery.sizeOf(context).height;
    return (h * 0.42).clamp(220.0, 340.0) * 4 / 5 + K.sp3;
  }

  /// Mỗi lần chạm mũi tên trượt đúng một thẻ.
  void _step(int direction) {
    _pause();
    if (!_scroll.hasClients) return;
    _scroll.animateTo(
      _scroll.offset + direction * _cardExtent(context),
      duration: K.motion,
      curve: K.ease,
    );
  }

  @override
  Widget build(BuildContext context) {
    final i18n = context.i18n;
    final sorted = [...widget.items]
      ..sort((a, b) => a.slotNumber.compareTo(b.slotNumber));
    final extent = _cardExtent(context);

    return Padding(
      padding: const EdgeInsets.symmetric(vertical: K.sp3),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Padding(
            padding: const EdgeInsets.symmetric(horizontal: K.gutter),
            child: Row(
              children: [
                for (final (n, key) in [
                  (1, 'kiosk.introChoose'),
                  (2, 'kiosk.introScan'),
                  (3, 'kiosk.introPress'),
                ]) ...[
                  Text(
                    '$n  ',
                    style: K.sansStyle(K.fsSmall, color: K.accentInk),
                  ),
                  Text(i18n.t(key), style: K.sansStyle(K.fsSmall)),
                  const SizedBox(width: K.sp4),
                ],
                const Spacer(),
                _Arrow(
                  icon: Icons.arrow_back,
                  label: i18n.t('kiosk.scrollLeft'),
                  onTap: () => _step(-1),
                ),
                const SizedBox(width: K.sp1),
                _Arrow(
                  icon: Icons.arrow_forward,
                  label: i18n.t('kiosk.scrollRight'),
                  onTap: () => _step(1),
                ),
              ],
            ),
          ),
          const SizedBox(height: K.sp3),
          Expanded(
            child: Listener(
              onPointerDown: (_) {
                _dragging = true;
                _pause();
              },
              onPointerUp: (_) {
                _dragging = false;
                _pause();
              },
              onPointerCancel: (_) => _dragging = false,
              child: ListView.builder(
                controller: _scroll,
                scrollDirection: Axis.horizontal,
                padding: const EdgeInsets.symmetric(horizontal: K.gutter),
                itemExtent: extent,
                // Lặp vô tận khi trôi; giảm chuyển động thì chỉ một vòng.
                itemCount: _drift ? null : sorted.length,
                itemBuilder: (context, index) => Padding(
                  padding: const EdgeInsets.only(right: K.sp3),
                  child: _Card(
                    item: sorted[index % sorted.length],
                    onTap: widget.onSelect,
                  ),
                ),
              ),
            ),
          ),
        ],
      ),
    );
  }
}

class _Arrow extends StatelessWidget {
  const _Arrow({required this.icon, required this.label, required this.onTap});
  final IconData icon;
  final String label;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) => Semantics(
    button: true,
    label: label,
    child: InkWell(
      onTap: onTap,
      customBorder: const CircleBorder(),
      child: Container(
        width: K.touchMin,
        height: K.touchMin,
        decoration: const BoxDecoration(
          shape: BoxShape.circle,
          border: Border.fromBorderSide(BorderSide(color: K.line)),
        ),
        child: Icon(icon, size: 20, color: K.text),
      ),
    ),
  );
}

class _Card extends StatelessWidget {
  const _Card({required this.item, required this.onTap});
  final KioskCatalogItem item;
  final ValueChanged<KioskCatalogItem> onTap;

  @override
  Widget build(BuildContext context) {
    final i18n = context.i18n;
    final name = item.product?.name;
    final hasProduct = item.product != null;
    final price = formatPrice(item.pricePerSpray, item.currency, i18n.locale);
    return Opacity(
      opacity: item.available ? 1 : 0.45,
      child: GestureDetector(
        onTap: item.available ? () => onTap(item) : null,
        // Khung thẻ: viền mảnh bo góc, ảnh sát mép trên, chữ thụt vào trong khung.
        child: Container(
          decoration: BoxDecoration(
            color: K.bg,
            border: Border.all(color: K.line),
            borderRadius: BorderRadius.circular(K.radius),
          ),
          clipBehavior: Clip.antiAlias,
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Expanded(
                child: Stack(
                  children: [
                    Positioned.fill(
                      child: ProductImage(
                        src: hasProduct ? item.product?.imageUrl : null,
                        alt: name ?? i18n.t('kiosk.productImageAlt'),
                      ),
                    ),
                    // Số trên thẻ = số nút trên máy — nhãn duy nhất dùng màu đèn nút.
                    Positioned(
                      left: K.sp2,
                      top: K.sp2,
                      child: Semantics(
                        label: i18n.t('kiosk.buttonNumber', {
                          'slot': item.slotNumber,
                        }),
                        child: ButtonNumber(
                          number: item.slotNumber,
                          size: 44,
                          fontSize: K.fsBody,
                          halo: false,
                        ),
                      ),
                    ),
                    if (!item.available && hasProduct)
                      Positioned(
                        right: K.sp2,
                        top: K.sp2,
                        child: Container(
                          padding: const EdgeInsets.symmetric(
                            horizontal: K.sp2,
                            vertical: 4,
                          ),
                          decoration: BoxDecoration(
                            color: K.bg,
                            border: Border.all(color: K.line),
                            borderRadius: BorderRadius.circular(K.radius),
                          ),
                          child: Text(
                            i18n.t('kiosk.slotUnavailable').toUpperCase(),
                            style: K.caps(),
                          ),
                        ),
                      ),
                  ],
                ),
              ),
              Padding(
                padding: const EdgeInsets.all(K.sp2),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    if (hasProduct) ...[
                      if (item.brandName != null)
                        Text(
                          item.brandName!.toUpperCase(),
                          style: K.caps(),
                          maxLines: 1,
                          overflow: TextOverflow.ellipsis,
                        ),
                      Text(
                        name ?? '',
                        style: K.serifStyle(K.fsH2),
                        maxLines: 1,
                        overflow: TextOverflow.ellipsis,
                      ),
                      if (price.isNotEmpty)
                        Text.rich(
                          TextSpan(
                            children: [
                              TextSpan(
                                text: '$price ',
                                style: K.sansStyle(K.fsBody),
                              ),
                              TextSpan(
                                text: i18n.t('kiosk.perSpray'),
                                style: K.sansStyle(
                                  K.fsSmall,
                                  color: K.textMuted,
                                ),
                              ),
                            ],
                          ),
                        ),
                    ] else
                      Text(
                        i18n.t('kiosk.slotUnavailable').toUpperCase(),
                        style: K.caps(),
                      ),
                  ],
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }
}
