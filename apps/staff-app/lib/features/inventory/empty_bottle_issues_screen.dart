import 'package:flutter/material.dart';
import '../../core/api/api_exception.dart';
import '../../core/auth/auth_scope.dart';
import '../../core/theme/app_theme.dart';
import '../../core/utils/formatters.dart';
import '../../core/widgets/common.dart';
import '../../core/widgets/photos.dart';

/// Màn hình cấp chai nền tảng rỗng cho thương hiệu (ADR-0061).
class EmptyBottleIssuesScreen extends StatefulWidget {
  const EmptyBottleIssuesScreen({super.key});

  @override
  State<EmptyBottleIssuesScreen> createState() => _EmptyBottleIssuesScreenState();
}

class _EmptyBottleIssuesScreenState extends State<EmptyBottleIssuesScreen> {
  List<Map<String, dynamic>> _items = [];
  bool _loading = true;
  String? _error;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) => _load());
  }

  Future<void> _load() async {
    setState(() {
      _loading = true;
      _error = null;
    });
    try {
      final res = await AuthScope.of(context).api.get(
        '/empty-bottle-issues',
        query: {'page': 1, 'pageSize': 50},
      );
      if (!mounted) return;
      setState(() {
        _loading = false;
        _items = List<Map<String, dynamic>>.from(res['items'] as List? ?? []);
      });
    } on ApiException catch (e) {
      if (!mounted) return;
      setState(() {
        _loading = false;
        _error = e.message;
      });
    }
  }

  Future<void> _issue(Map<String, dynamic> item) async {
    final suggested = item['suggestedQuantity'] ?? item['requestedQuantity'] ?? 1;
    final plannedMl = item['plannedVolumeMl'];
    final qtyCtrl = TextEditingController(text: '$suggested');
    final photos = <PendingPhoto>[];
    final ok = await showDialog<bool>(
      context: context,
      builder: (ctx) => StatefulBuilder(
        builder: (ctx, setDialogState) => AlertDialog(
          title: Text('Xuất chai rỗng cho ${item['brandName'] ?? ''}'),
          content: SingleChildScrollView(
            child: Column(
              mainAxisSize: MainAxisSize.min,
              children: [
                if (plannedMl != null) ...[
                  NoticeBox.text(
                    'Brand dự kiến gửi ${formatMl(plannedMl)} → Gợi ý xuất $suggested chai (500 ml/chai).',
                    tone: Tone.blue,
                    icon: Icons.info_outline,
                  ),
                  const SizedBox(height: 12),
                ],
                TextField(
                  controller: qtyCtrl,
                  keyboardType: TextInputType.number,
                  decoration: const InputDecoration(labelText: 'Số lượng xuất *'),
                ),
                const SizedBox(height: 12),
                PhotoPickerSection(
                  label: 'Ảnh đóng gói chai rỗng * (1–3 ảnh)',
                  photos: photos,
                  max: 3,
                  onChanged: () => setDialogState(() {}),
                ),
              ],
            ),
          ),
          actions: [
            TextButton(onPressed: () => Navigator.pop(ctx, false), child: const Text('Hủy')),
            FilledButton(
              onPressed: photos.isEmpty ? null : () => Navigator.pop(ctx, true),
              child: const Text('Xác nhận xuất'),
            ),
          ],
        ),
      ),
    );
    final qty = int.tryParse(qtyCtrl.text.trim());
    qtyCtrl.dispose();
    if (ok != true || qty == null || qty <= 0 || photos.isEmpty || !mounted) return;
    try {
      final api = AuthScope.of(context).api;
      for (final p in photos) {
        await api.uploadFile(
          '/empty-bottle-issues/${item['id']}/packing-photos',
          fieldName: 'file',
          bytes: p.bytes,
          filename: p.name,
        );
      }
      await api.post(
        '/empty-bottle-issues/${item['id']}/issue',
        body: {'issuedQuantity': qty},
      );
      if (!mounted) return;
      showMessage(context, 'Đã xác nhận xuất chai rỗng');
      await _load();
    } on ApiException catch (e) {
      if (mounted) showMessage(context, e.message);
    }
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(title: const Text('Cấp chai rỗng')),
      body: RefreshIndicator(
        onRefresh: _load,
        child: ListView(
          padding: const EdgeInsets.all(AppTheme.pagePad),
          children: [
            if (_loading)
              const LoadingBlock()
            else if (_error != null)
              ErrorBlock(message: _error!, onRetry: _load)
            else if (_items.isEmpty)
              const EmptyBlock('Chưa có phiếu cấp chai rỗng nào')
            else
              ..._items.map((item) {
                final status = item['status'] as String? ?? '';
                return AppCard(
                  children: [
                    CardHeader(item['brandName'] as String? ?? 'Thương hiệu'),
                    const SizedBox(height: 4),
                    InfoRow('Trạng thái', status),
                    InfoRow('Yêu cầu', '${item['requestedQuantity']} chai'),
                    if (item['plannedVolumeMl'] != null)
                      InfoRow(
                        'Dự kiến gửi',
                        '${formatMl(item['plannedVolumeMl'])} (gợi ý ${item['suggestedQuantity'] ?? item['requestedQuantity']} chai 500 ml)',
                      ),
                    if (item['shippingAddress'] != null && '${item['shippingAddress']}'.trim().isNotEmpty)
                      InfoRow('Địa chỉ nhận', item['shippingAddress'] as String),
                    if (item['issuedQuantity'] != null)
                      InfoRow('Đã xuất', '${item['issuedQuantity']} chai'),
                    if (item['boxSealCode'] != null)
                      InfoRow('Tem thùng', item['boxSealCode'] as String),
                    if (item['receivedQuantity'] != null)
                      InfoRow('Brand nhận', '${item['receivedQuantity']} chai'),
                    InfoRow('Ngày tạo', formatDateTime(item['createdAt'] as String?)),
                    if ((item['packingPhotoUrls'] as List? ?? []).isNotEmpty) ...[
                      const SizedBox(height: 8),
                      PhotoStrip(
                        [
                          for (final u in item['packingPhotoUrls'] as List)
                            AuthScope.of(context).api.resolveMediaUrl(u as String),
                        ],
                        size: 64,
                      ),
                    ],
                    if (status == 'REQUESTED') ...[
                      const SizedBox(height: 8),
                      Align(
                        alignment: Alignment.centerRight,
                        child: FilledButton(
                          onPressed: () => _issue(item),
                          child: const Text('Xuất chai rỗng'),
                        ),
                      ),
                    ],
                  ],
                );
              }),
          ],
        ),
      ),
    );
  }
}
