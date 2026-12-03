import 'dart:async';

import 'package:flutter/material.dart';

import '../../app_scope.dart';
import '../../core/i18n.dart';
import '../theme.dart';
import '../widgets/product_image.dart';

/// Mỗi ảnh đứng yên chừng này rồi mới mờ dần sang ảnh kế — chậm, không giành sự chú ý.
const _slideEvery = Duration(seconds: 6);

/// Màn chờ khi không ai dùng (NFR-USA-02): ảnh sản phẩm đang bán chuyển chậm; chạm bất kỳ đâu để vào
/// danh mục. Chỉ dùng ảnh máy chủ trả — slot không khả dụng hay chưa có ảnh thì bỏ qua.
class AttractScreen extends StatefulWidget {
  const AttractScreen({super.key, required this.onStart});
  final VoidCallback onStart;

  @override
  State<AttractScreen> createState() => _AttractScreenState();
}

class _AttractScreenState extends State<AttractScreen> {
  int _index = 0;
  Timer? _timer;

  @override
  void initState() {
    super.initState();
    _timer = Timer.periodic(_slideEvery, (_) => setState(() => _index++));
  }

  @override
  void dispose() {
    _timer?.cancel();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final s = AppScope.of(context);
    final i18n = context.i18n;
    return ListenableBuilder(
      listenable: s.catalog,
      builder: (context, _) {
        final slides =
            s.catalog.items
                .where((i) => i.available && (i.product?.imageUrl ?? '') != '')
                .toList()
              ..sort((a, b) => a.slotNumber.compareTo(b.slotNumber));
        final current = slides.isEmpty ? null : slides[_index % slides.length];

        final copy = Padding(
          padding: const EdgeInsets.all(K.gutter),
          child: Column(
            mainAxisAlignment: MainAxisAlignment.center,
            crossAxisAlignment: slides.isEmpty
                ? CrossAxisAlignment.center
                : CrossAxisAlignment.start,
            children: [
              Text(
                i18n.t('kiosk.tapToStart'),
                style: K.serifStyle(K.fsDisplay),
                textAlign: slides.isEmpty ? TextAlign.center : TextAlign.start,
              ),
              const SizedBox(height: K.sp3),
              Text(
                '${i18n.t('kiosk.introChoose')} · ${i18n.t('kiosk.introScan')} · ${i18n.t('kiosk.introPress')}',
                style: K.sansStyle(K.fsBody, color: K.textMuted),
              ),
            ],
          ),
        );

        return GestureDetector(
          behavior: HitTestBehavior.opaque,
          onTap: widget.onStart,
          child: slides.isEmpty
              ? copy
              : Row(
                  children: [
                    Expanded(
                      child: AnimatedSwitcher(
                        duration: const Duration(milliseconds: 1200),
                        child: KeyedSubtree(
                          key: ValueKey(current!.slotId),
                          child: ProductImage(
                            src: current.product?.imageUrl,
                            alt: current.product?.name ?? '',
                          ),
                        ),
                      ),
                    ),
                    Expanded(child: copy),
                  ],
                ),
        );
      },
    );
  }
}
