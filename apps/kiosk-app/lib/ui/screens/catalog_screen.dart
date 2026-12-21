import 'dart:async';

import 'package:flutter/material.dart';

import '../../app_scope.dart';
import '../../core/api/api_error.dart';
import '../../core/api/models.dart';
import '../../core/i18n.dart';
import '../../core/ids.dart';
import '../../flow/order_flow.dart';
import '../theme.dart';
import 'catalog_rail.dart';
import 'dispense_flow.dart';
import 'out_of_service_screen.dart';
import 'payment_page.dart';
import 'product_detail_page.dart';

/// Màn kiosk chính: danh mục, chi tiết, mã QR và nhận lượt xịt là các trang toàn màn của cùng một
/// màn — đơn đang thanh toán được giữ nguyên khi đổi trang (giống `CatalogScreen` bản web).
class CatalogScreen extends StatefulWidget {
  const CatalogScreen({super.key, required this.onHome, this.clock});

  /// Lượt đã kết thúc — về màn chờ.
  final VoidCallback onHome;

  /// Đồng hồ của luồng đơn; chỉ test mới truyền vào.
  final DateTime Function()? clock;

  @override
  State<CatalogScreen> createState() => _CatalogScreenState();
}

class _CatalogScreenState extends State<CatalogScreen> {
  late final AppServices _s;
  late final OrderFlowController _flow;
  final _reportedImpressions = <String>{};

  @override
  void initState() {
    super.initState();
    _s = AppScope.of(context);
    _flow = OrderFlowController(
      api: _s.api,
      session: _s.session,
      pendingOrders: _s.pendingOrders,
      onExit: (to) {
        _s.session.startNewSession();
        if (to == ExitTarget.home) widget.onHome();
      },
      clock: widget.clock,
    );
    _flow.addListener(_syncHeader);
    _s.catalog.addListener(_reportImpressions);
    _reportImpressions();
  }

  @override
  void dispose() {
    _s.catalog.removeListener(_reportImpressions);
    _flow.removeListener(_syncHeader);
    _flow.dispose();
    final session = _s.session;
    scheduleMicrotask(() => session.atCatalogList = true);
    super.dispose();
  }

  void _syncHeader() => _s.session.atCatalogList = _flow.item == null;

  /// Ghi nhận lượt xem sản phẩm (FR-RPT-06, BR-007), mỗi slot một lần.
  void _reportImpressions() {
    for (final item in _s.catalog.items) {
      if (item.available && _reportedImpressions.add(item.slotId)) {
        _s.api.recordInteraction(
          eventType: 'PRODUCT_IMPRESSION',
          slotId: item.slotId,
          kioskSessionId: _s.session.kioskSessionId,
          eventId: newUuid(),
        );
      }
    }
  }

  void _select(KioskCatalogItem item) {
    if (!item.available) return;
    _s.api.recordInteraction(
      eventType: 'PRODUCT_SELECTED',
      slotId: item.slotId,
      kioskSessionId: _s.session.kioskSessionId,
      eventId: newUuid(),
    );
    _flow.discard();
    _flow.item = item;
  }

  @override
  Widget build(BuildContext context) {
    return ListenableBuilder(
      listenable: Listenable.merge([_flow, _s.catalog]),
      builder: (context, _) {
        final flow = _flow;
        final item = flow.item;

        if (isMachineInMaintenance(flow.createError)) {
          return OutOfServiceScreen(onLogoHold: () {});
        }

        // Mỗi lúc một trang toàn màn: sau thanh toán → mã QR → chi tiết → danh mục.
        final Widget page;
        if (flow.isPostPayment && flow.created != null) {
          page = DispenseFlow(
            slot: item?.slotNumber ?? 1,
            productName: item?.product?.name,
            flow: flow,
          );
        } else if (flow.paymentOpen && item != null) {
          page = PaymentPage(item: item, flow: flow);
        } else if (item != null) {
          page = ProductDetailPage(
            item: item,
            onPay: flow.startPayment,
            onBack: () => flow.exit(ExitTarget.catalog),
          );
        } else if (_s.catalog.items.isEmpty) {
          page = Center(
            child: Text(
              context.t('kiosk.emptyCatalog'),
              style: K.sansStyle(K.fsBody, color: K.textMuted),
            ),
          );
        } else {
          page = CatalogRail(items: _s.catalog.items, onSelect: _select);
        }

        return Column(
          children: [
            // Màn sự cố mất kết nối đã nói đủ — không lặp lại dải báo.
            if (flow.connectionLost && !flow.offlineIncident)
              _ConnectionLost(reference: flow.created!.order.paymentReference),
            Expanded(
              // Khóa cố định: dải báo hiện ra hay mất đi không dựng lại màn khách đang xem.
              key: const ValueKey('page'),
              child: AnimatedSwitcher(
                duration: K.motion,
                switchInCurve: K.ease,
                child: KeyedSubtree(
                  key: ValueKey(page.runtimeType),
                  child: page,
                ),
              ),
            ),
          ],
        );
      },
    );
  }
}

/// Kiosk không hỏi được máy chủ trong lúc khách có đơn (FR-IOT-13, FR-ORD-21): báo đang thử lại kèm mã
/// đơn để khách chụp lại.
class _ConnectionLost extends StatelessWidget {
  const _ConnectionLost({required this.reference});
  final String reference;

  @override
  Widget build(BuildContext context) => Container(
    width: double.infinity,
    color: K.text,
    padding: const EdgeInsets.symmetric(horizontal: K.sp3, vertical: K.sp1),
    child: Semantics(
      liveRegion: true,
      child: Text(
        context.t('kiosk.connectionLostOrder', {'reference': reference}),
        style: K.sansStyle(K.fsSmall, color: K.onAction),
        textAlign: TextAlign.center,
      ),
    ),
  );
}
