import 'package:flutter/material.dart';
import '../../core/api/api_exception.dart';
import '../../core/auth/auth_scope.dart';
import '../../core/theme/app_theme.dart';
import '../../core/utils/formatters.dart';
import '../../core/widgets/common.dart';
import '../../core/widgets/status_badge.dart';
import 'empty_bottle_issues_screen.dart';
import 'receive_shipment_screen.dart';
import 'shipment_detail_screen.dart';

class ShipmentsTab extends StatefulWidget {
  const ShipmentsTab({super.key});

  @override
  State<ShipmentsTab> createState() => _ShipmentsTabState();
}

class _ShipmentsTabState extends State<ShipmentsTab> {
  bool _loading = true;
  String? _error;
  int _segment = 0; // 0: Khai báo gửi hàng, 1: Lô nước hoa
  List<Map<String, dynamic>> _shipments = [];
  List<Map<String, dynamic>> _batches = [];

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    if (_loading && _shipments.isEmpty && _batches.isEmpty && _error == null) {
      _load();
    }
  }

  Future<void> _load() async {
    final api = AuthScope.of(context).api;
    setState(() {
      _loading = true;
      _error = null;
    });
    try {
      final results = await Future.wait([
        api.get('/shipment-declarations', query: {'page': 1, 'pageSize': 200}),
        api.get('/inventory-batches', query: {'page': 1, 'pageSize': 200}),
      ]);
      if (!mounted) return;
      setState(() {
        _shipments = List<Map<String, dynamic>>.from((results[0] as Map)['items'] as List? ?? []);
        _batches = List<Map<String, dynamic>>.from((results[1] as Map)['items'] as List? ?? []);
        _loading = false;
      });
    } on ApiException catch (e) {
      if (!mounted) return;
      setState(() {
        _error = e.message;
        _loading = false;
      });
    }
  }

  Future<void> _open(Widget screen) async {
    final changed = await Navigator.of(context).push<bool>(MaterialPageRoute(builder: (_) => screen));
    if (changed == true) await _load();
  }

  /// Khai báo và lô là hai đầu của cùng một lần gửi hàng, màn chi tiết hiện cả hai.
  void _openDetail({Map<String, dynamic>? shipment, Map<String, dynamic>? batch}) {
    final s = shipment ?? _shipments.where((x) => x['id'] == batch?['sourceDeclarationId']).firstOrNull;
    final b = batch ?? _batches.where((x) => x['sourceDeclarationId'] == shipment?['id']).firstOrNull;
    _open(ShipmentDetailScreen(shipment: s, batch: b));
  }

  @override
  Widget build(BuildContext context) {
    final items = _segment == 0 ? _shipments : _batches;
    return RefreshIndicator(
      onRefresh: _load,
      child: ListView(
        padding: const EdgeInsets.all(AppTheme.pagePad),
        children: [
          SegmentedButton<int>(
            showSelectedIcon: false,
            segments: const [
              ButtonSegment(value: 0, label: Text('Hàng gửi tới')),
              ButtonSegment(value: 1, label: Text('Lô trong kho')),
            ],
            selected: {_segment},
            onSelectionChanged: (s) => setState(() => _segment = s.first),
          ),
          const SizedBox(height: 8),
          OutlinedButton.icon(
            onPressed: () => _open(const EmptyBottleIssuesScreen()),
            icon: const Icon(Icons.inventory_2_outlined),
            label: const Text('Cấp chai rỗng cho thương hiệu'),
          ),
          const SizedBox(height: 12),
          if (_loading)
            const LoadingBlock()
          else if (_error != null)
            ErrorBlock(message: _error!, onRetry: _load)
          else if (items.isEmpty)
            EmptyBlock(_segment == 0 ? 'Chưa có thương hiệu nào khai báo gửi hàng' : 'Chưa có lô hàng nào')
          else
            ...items.map(_segment == 0 ? _buildShipmentCard : _buildBatchCard),
        ],
      ),
    );
  }

  Widget _buildShipmentCard(Map<String, dynamic> s) {
    final status = s['status'] as String?;
    final photoCount = (s['photos'] as List?)?.length ?? 0;
    return AppCard(
      onTap: () => _openDetail(shipment: s),
      children: [
        CardHeader(
          s['productName'] as String? ?? 'Khai báo gửi hàng',
          trailing: StatusBadge.shipment(status),
          chevron: true,
        ),
        const SizedBox(height: 4),
        InfoRow('Khai báo', '${s['declaredQuantity']} chai × ${formatMl(s['declaredBottleVolumeMl'])}'),
        InfoRow('Hạn sử dụng', expiryText(s['expiryDate'] as String?)),
        if (s['expectedShipDate'] != null)
          InfoRow('Dự kiến gửi', formatDate(s['expectedShipDate'] as String?)),
        if (s['receivedQuantity'] != null) InfoRow('Thực nhận', '${s['receivedQuantity']} chai'),
        InfoRow('Ảnh', photoCount == 0 ? 'Chưa có' : '$photoCount ảnh'),
        if (status == 'DECLARED') ...[
          const SizedBox(height: 14),
          ButtonGroup(
            children: [
              FilledButton(
                onPressed: () => _open(ReceiveShipmentScreen(shipment: s)),
                child: const Text('Tiếp nhận'),
              ),
            ],
          ),
        ],
      ],
    );
  }

  Widget _buildBatchCard(Map<String, dynamic> b) {
    return AppCard(
      onTap: () => _openDetail(batch: b),
      children: [
        CardHeader(
          'Lô ${b['batchNumber'] ?? '—'}',
          trailing: StatusBadge.authenticity(b['authenticityStatus'] as String?),
          chevron: true,
        ),
        const SizedBox(height: 4),
        if (b['productName'] != null) InfoRow('Sản phẩm', b['productName'] as String),
        InfoRow('Số lượng nhập', '${b['quantityReceived']} chai'),
        InfoRow('Hạn sử dụng', expiryText(b['expiresAt'] as String?)),
        InfoRow('Ngày nhập', formatDate(b['receivedAt'] as String?)),
      ],
    );
  }
}
