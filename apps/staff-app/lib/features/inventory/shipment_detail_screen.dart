import 'package:flutter/material.dart';
import '../../core/auth/auth_scope.dart';
import '../../core/theme/app_theme.dart';
import '../../core/utils/formatters.dart';
import '../../core/widgets/common.dart';
import '../../core/widgets/photos.dart';
import '../../core/widgets/status_badge.dart';
import 'receive_shipment_screen.dart';

/// Chi tiết một lần gửi hàng: khai báo kèm ảnh của thương hiệu, và lô đã nhập kho từ khai báo đó.
/// Lô nhập tay không có khai báo thì chỉ hiện phần lô. Trả `true` khi vừa tiếp nhận xong.
class ShipmentDetailScreen extends StatelessWidget {
  final Map<String, dynamic>? shipment;
  final Map<String, dynamic>? batch;

  const ShipmentDetailScreen({super.key, this.shipment, this.batch});

  @override
  Widget build(BuildContext context) {
    final s = shipment;
    final b = batch;
    return Scaffold(
      appBar: AppBar(title: const Text('Chi tiết lô hàng')),
      body: ListView(
        padding: const EdgeInsets.all(AppTheme.pagePad),
        children: [
          if (s != null) ...[
            _declaration(s),
            _photos(context, s),
            if ((s['discrepancyEvidence'] as List?)?.isNotEmpty ?? false) _evidence(context, s),
          ],
          if (b != null) _batch(b),
          if (s == null)
            NoticeBox.text(
              'Lô này nhập tay tại kho nên không có khai báo và ảnh của thương hiệu.',
              tone: Tone.blue,
              icon: Icons.info_outline,
            ),
        ],
      ),
      bottomNavigationBar: s != null && s['status'] == 'DECLARED'
          ? BottomAction(
              label: 'Tiếp nhận',
              onPressed: () async {
                final received = await Navigator.of(context).push<bool>(
                  MaterialPageRoute(builder: (_) => ReceiveShipmentScreen(shipment: s)),
                );
                if (received == true && context.mounted) Navigator.pop(context, true);
              },
            )
          : null,
    );
  }

  Widget _declaration(Map<String, dynamic> s) {
    return AppCard(
      children: [
        CardHeader(
          s['productName'] as String? ?? 'Khai báo gửi hàng',
          trailing: StatusBadge.shipment(s['status'] as String?),
        ),
        const SizedBox(height: 4),
        InfoRow('Khai báo', '${s['declaredQuantity']} chai × ${formatMl(s['declaredBottleVolumeMl'])}'),
        InfoRow('Hạn sử dụng', expiryText(s['expiryDate'] as String?)),
        InfoRow('Dự kiến gửi', formatDate(s['expectedShipDate'] as String?)),
        InfoRow('Khai lúc', formatDateTime(s['createdAt'] as String?)),
        if (s['receivedQuantity'] != null)
          InfoRow(
            'Thực nhận',
            '${s['receivedQuantity']} chai'
            '${s['receivedBottleVolumeMl'] == null ? '' : ' × ${formatMl(s['receivedBottleVolumeMl'])}'}',
          ),
        if (s['receivedAt'] != null) InfoRow('Nhận lúc', formatDateTime(s['receivedAt'] as String?)),
        if (s['discrepancyNotes'] != null) InfoRow('Chênh lệch', s['discrepancyNotes'] as String),
      ],
    );
  }

  Widget _photos(BuildContext context, Map<String, dynamic> s) {
    final api = AuthScope.of(context).api;
    final photos = List<Map<String, dynamic>>.from(s['photos'] as List? ?? []);
    List<String> ofKind(String kind) => [
          for (final p in photos)
            if (p['kind'] == kind) api.resolveMediaUrl(p['url'] as String),
        ];
    Widget group(String label, List<String> urls) => Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            const SizedBox(height: 12),
            Text(label, style: const TextStyle(fontSize: 13, fontWeight: FontWeight.w600)),
            const SizedBox(height: 8),
            if (urls.isEmpty)
              const Text('Thương hiệu chưa gửi ảnh này', style: AppTheme.secondary)
            else
              PhotoStrip(urls, size: 96),
          ],
        );
    return AppCard(
      children: [
        const Text('Ảnh thương hiệu gửi', style: AppTheme.cardTitle),
        group('Lô hàng trước khi đóng gói', ofKind('BEFORE_PACKING')),
        group('Kiện hàng đã đóng gói', ofKind('PACKED')),
      ],
    );
  }

  /// Bằng chứng kho gửi khi số chai thực nhận khác khai báo (ADR-0055). App chưa phát được video.
  Widget _evidence(BuildContext context, Map<String, dynamic> s) {
    final api = AuthScope.of(context).api;
    final evidence = List<Map<String, dynamic>>.from(s['discrepancyEvidence'] as List);
    final images = [
      for (final e in evidence)
        if (e['mediaType'] != 'VIDEO') api.resolveMediaUrl(e['url'] as String),
    ];
    final videos = evidence.length - images.length;
    return AppCard(
      children: [
        const Text('Bằng chứng chênh lệch', style: AppTheme.cardTitle),
        const SizedBox(height: 12),
        if (images.isNotEmpty) PhotoStrip(images, size: 96),
        if (videos > 0) ...[
          if (images.isNotEmpty) const SizedBox(height: 8),
          Text('Có $videos video, xem trên web quản trị.', style: AppTheme.secondary),
        ],
      ],
    );
  }

  Widget _batch(Map<String, dynamic> b) {
    return AppCard(
      children: [
        CardHeader(
          'Lô ${b['batchNumber'] ?? '—'}',
          trailing: StatusBadge.authenticity(b['authenticityStatus'] as String?),
        ),
        const SizedBox(height: 4),
        if (b['productName'] != null) InfoRow('Sản phẩm', b['productName'] as String),
        InfoRow('Số lượng nhập', '${b['quantityReceived']} chai'),
        InfoRow('Hạn sử dụng', expiryText(b['expiresAt'] as String?)),
        InfoRow('Ngày nhập', formatDate(b['receivedAt'] as String?)),
        InfoRow('Nhập kho', formatMl(b['receivedVolumeMl'])),
        if ((b['decantedVolumeMl'] as num? ?? 0) > 0)
          InfoRow('Đã chiết', '${formatMl(b['decantedVolumeMl'])}, hao hụt ${formatMl(b['decantLossMl'])}'),
        InfoRow('Đã xịt', formatMl(b['consumedVolumeMl'])),
        if (b['authenticityRejectionReason'] != null)
          InfoRow('Lý do từ chối', b['authenticityRejectionReason'] as String),
      ],
    );
  }
}
