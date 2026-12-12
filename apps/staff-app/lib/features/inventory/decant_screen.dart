import 'package:flutter/material.dart';
import '../../core/api/api_exception.dart';
import '../../core/auth/auth_scope.dart';
import '../../core/theme/app_theme.dart';
import '../../core/utils/formatters.dart';
import '../../core/widgets/common.dart';
import '../../core/widgets/photos.dart';
import '../../core/widgets/reauth_dialog.dart';
import '../../core/widgets/status_badge.dart';
import 'decant_create_screen.dart';
import 'seal_labels_screen.dart';

/// Phiếu chiết: chai gốc của thương hiệu đổ sang chai nền tảng có tem (FR-INV-40, ADR-0038 mục 5).
class DecantScreen extends StatefulWidget {
  const DecantScreen({super.key});

  @override
  State<DecantScreen> createState() => _DecantScreenState();
}

class _DecantScreenState extends State<DecantScreen> {
  bool _loading = true;
  String? _error;
  List<Map<String, dynamic>> _sessions = [];

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    if (_loading && _sessions.isEmpty && _error == null) _load();
  }

  Future<void> _load() async {
    final api = AuthScope.of(context).api;
    setState(() {
      _loading = true;
      _error = null;
    });
    try {
      final res = await api.get('/decant-sessions', query: {'page': 1, 'pageSize': 50});
      if (!mounted) return;
      setState(() {
        _sessions = List<Map<String, dynamic>>.from((res as Map)['items'] as List? ?? []);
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

  Future<void> _create() async {
    if (await createDecantSession(context) && mounted) await _load();
  }

  Future<void> _cancel(Map<String, dynamic> session) async {
    final ctrl = TextEditingController();
    final originals = _identifiers(session['originalBottles']);
    final platform = _identifiers(session['platformBottles']);
    final reason = await showDialog<String>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: const Text('Hủy phiếu chiết'),
        content: SingleChildScrollView(
          child: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Text(
                'Dùng khi nhập sai phiếu. Chai gốc $originals trở lại kho với số ml cũ. '
                'Chai nền tảng $platform bị xóa khỏi hệ thống, nhớ bóc bỏ tem đã in.',
                style: AppTheme.secondary,
              ),
              const SizedBox(height: 12),
              TextField(
                controller: ctrl,
                maxLines: 2,
                decoration: const InputDecoration(labelText: 'Lý do hủy *'),
              ),
            ],
          ),
        ),
        actions: [
          TextButton(onPressed: () => Navigator.pop(ctx), child: const Text('Đóng')),
          FilledButton(
            style: AppTheme.dangerFilled,
            onPressed: () {
              if (ctrl.text.trim().isEmpty) return;
              Navigator.pop(ctx, ctrl.text.trim());
            },
            child: const Text('Tiếp tục'),
          ),
        ],
      ),
    );
    if (reason == null || !mounted) return;
    final reauth = await promptReauthToken(
      context,
      actionDescription: 'Nhập mật khẩu để hủy phiếu chiết.',
    );
    if (reauth == null || !mounted) return;
    try {
      await AuthScope.of(context).api.post(
            '/decant-sessions/${session['id']}/cancel',
            body: {'reason': reason},
            reauthToken: reauth,
          );
      if (!mounted) return;
      showMessage(context, 'Đã hủy phiếu chiết');
      await _load();
    } on ApiException catch (e) {
      if (!mounted) return;
      showMessage(context, e.message, error: true);
    }
  }

  static String _identifiers(dynamic bottles) =>
      [for (final b in bottles as List? ?? const []) (b as Map)['identifier']].join(', ');

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(title: const Text('Chiết chai')),
      body: RefreshIndicator(
        onRefresh: _load,
        child: ListView(
          padding: const EdgeInsets.all(AppTheme.pagePad),
          children: [
            const Text(
              'Đổ nước hoa từ chai gốc của thương hiệu sang chai nền tảng. '
              'Chỉ chai nền tảng có tem mới lắp được lên máy.',
              style: AppTheme.secondary,
            ),
            const SizedBox(height: 16),
            if (_loading)
              const LoadingBlock()
            else if (_error != null)
              ErrorBlock(message: _error!, onRetry: _load)
            else if (_sessions.isEmpty)
              const EmptyBlock('Chưa có phiếu chiết nào')
            else
              ..._sessions.map(_buildCard),
          ],
        ),
      ),
      bottomNavigationBar: BottomAction(label: 'Tạo phiếu chiết', onPressed: _create),
    );
  }

  Widget _buildCard(Map<String, dynamic> s) {
    final api = AuthScope.of(context).api;
    final cancelled = s['cancelledAt'] != null;
    final platform = List<Map<String, dynamic>>.from(s['platformBottles'] as List? ?? []);
    // Chai nền tảng đã rời kho thì không hủy được nữa (ADR-0041).
    final cancellable = !cancelled && platform.every((b) => b['status'] == 'IN_STOCK');
    final photos = [
      for (final p in s['photos'] as List? ?? const [])
        api.resolveMediaUrl((p as Map)['url'] as String),
    ];
    return AppCard(
      children: [
        CardHeader(
          'Lô ${s['batchNumber']}',
          trailing: cancelled ? const StatusBadge('Đã hủy') : null,
        ),
        const SizedBox(height: 4),
        InfoRow('Sản phẩm', '${s['productName']} · ${s['brandName']}'),
        InfoRow('Chai gốc', '${s['originalCount']} chai · ${formatMl(s['volumeInMl'])}'),
        InfoRow(
          'Chai nền tảng',
          cancelled
              ? formatMl(s['volumeOutMl'])
              : platform.map((b) => '${b['identifier']} · ${formatMl(b['volumeMl'])}').join('\n'),
        ),
        InfoRow(
          'Hao hụt',
          '${formatMl(s['lossMl'])} (${formatNumber(s['lossPercent'], maxDigits: 2)}%)',
        ),
        InfoRow('Người chiết', s['performedByName'] as String? ?? '—'),
        InfoRow('Thời điểm', formatDateTime(s['createdAt'] as String?)),
        if (s['notes'] != null) InfoRow('Ghi chú', s['notes'] as String),
        if (cancelled)
          InfoRow(
            'Đã hủy',
            '${formatDateTime(s['cancelledAt'] as String?)} bởi ${s['cancelledByName'] ?? '—'}\n'
                '${s['cancelReason'] ?? ''}',
          ),
        if (photos.isNotEmpty) ...[const SizedBox(height: 12), PhotoStrip(photos, size: 64)],
        if (!cancelled) ...[
          const SizedBox(height: 14),
          ButtonGroup(
            children: [
              OutlinedButton(
                onPressed: () => Navigator.of(context).push(
                  MaterialPageRoute<void>(
                    builder: (_) => SealLabelsScreen(sessionId: s['id'] as String),
                  ),
                ),
                child: const Text('Xem mã tem'),
              ),
              if (cancellable)
                OutlinedButton(
                  onPressed: () => _cancel(s),
                  style: AppTheme.dangerOutlined,
                  child: const Text('Hủy phiếu'),
                ),
            ],
          ),
        ],
      ],
    );
  }
}
