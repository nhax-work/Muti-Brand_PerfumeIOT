import 'package:flutter/material.dart';
import '../../core/api/api_exception.dart';
import '../../core/auth/auth_scope.dart';
import '../../core/theme/app_theme.dart';
import '../../core/utils/formatters.dart';
import '../../core/widgets/common.dart';
import '../../core/widgets/status_badge.dart';

class RefillRequestsTab extends StatefulWidget {
  const RefillRequestsTab({super.key});

  @override
  State<RefillRequestsTab> createState() => _RefillRequestsTabState();
}

class _RefillRequestsTabState extends State<RefillRequestsTab> {
  bool _loading = true;
  String? _error;
  String _statusFilter = 'ALL';
  List<Map<String, dynamic>> _requests = [];

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    if (_loading && _requests.isEmpty && _error == null) {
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
      final res = await api.get('/refill-requests', query: {
        'page': 1,
        'pageSize': 50,
        if (_statusFilter != 'ALL') 'status': _statusFilter,
      }) as Map<String, dynamic>;
      if (!mounted) return;
      setState(() {
        _requests = List<Map<String, dynamic>>.from(res['items'] as List? ?? []);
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

  Future<void> _runAction(String id, String action, {Map<String, dynamic>? body, String? okMsg}) async {
    try {
      await AuthScope.of(context).api.post('/refill-requests/$id/$action', body: body);
      if (!mounted) return;
      showMessage(context, okMsg ?? 'Thao tác thành công');
      await _load();
    } on ApiException catch (e) {
      if (!mounted) return;
      showMessage(context, e.message, error: true);
    }
  }

  Future<void> _rejectDialog(String id) async {
    final ctrl = TextEditingController();
    final reason = await showDialog<String>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: const Text('Từ chối yêu cầu bổ sung'),
        content: TextField(
          controller: ctrl,
          maxLines: 2,
          decoration: const InputDecoration(labelText: 'Lý do từ chối *'),
        ),
        actions: [
          TextButton(onPressed: () => Navigator.pop(ctx), child: const Text('Hủy')),
          FilledButton(
            style: AppTheme.dangerFilled,
            onPressed: () {
              if (ctrl.text.trim().isEmpty) return;
              Navigator.pop(ctx, ctrl.text.trim());
            },
            child: const Text('Từ chối'),
          ),
        ],
      ),
    );
    if (reason != null) {
      await _runAction(id, 'reject', body: {'reason': reason}, okMsg: 'Đã từ chối yêu cầu');
    }
  }

  Future<void> _scheduleDialog(String id) async {
    final now = DateTime.now().add(const Duration(hours: 2));
    final date = await showDatePicker(
      context: context,
      initialDate: now,
      firstDate: DateTime.now(),
      lastDate: DateTime.now().add(const Duration(days: 60)),
    );
    if (date == null || !mounted) return;
    final time = await showTimePicker(
      context: context,
      initialTime: TimeOfDay.fromDateTime(now),
    );
    if (time == null || !mounted) return;
    final scheduled = DateTime(date.year, date.month, date.day, time.hour, time.minute);
    await _runAction(
      id,
      'schedule',
      body: {'scheduledAt': scheduled.toUtc().toIso8601String()},
      okMsg: 'Đã lên lịch nạp',
    );
  }

  Future<void> _openRefill(Map<String, dynamic> req) async {
    final slotId = req['slotId'] as String?;
    final reqId = req['id'] as String;
    if (slotId == null) return;
    try {
      await AuthScope.of(context).api.post('/refill-sessions', body: {
        'slotId': slotId,
        'refillRequestId': reqId,
      });
      if (!mounted) return;
      showMessage(context, 'Đã mở phiếu nạp. Vào mục Việc nạp để hoàn tất.');
      await _load();
    } on ApiException catch (e) {
      if (!mounted) return;
      showMessage(context, e.message, error: true);
    }
  }

  @override
  Widget build(BuildContext context) {
    return RefreshIndicator(
      onRefresh: _load,
      child: ListView(
        padding: const EdgeInsets.all(AppTheme.pagePad),
        children: [
          FilterChips(
            options: const [
              ('ALL', 'Tất cả'),
              ('SUBMITTED', 'Chờ duyệt'),
              ('ACCEPTED', 'Đã chấp nhận'),
              ('SCHEDULED', 'Đã lên lịch'),
              ('COMPLETED', 'Hoàn tất'),
              ('REJECTED', 'Bị từ chối'),
            ],
            value: _statusFilter,
            onChanged: (v) {
              setState(() => _statusFilter = v);
              _load();
            },
          ),
          if (_loading)
            const LoadingBlock()
          else if (_error != null)
            ErrorBlock(message: _error!, onRetry: _load)
          else if (_requests.isEmpty)
            const EmptyBlock('Không có yêu cầu bổ sung nào')
          else
            ..._requests.map(_buildRequestCard),
        ],
      ),
    );
  }

  Widget _buildRequestCard(Map<String, dynamic> r) {
    final id = r['id'] as String;
    final status = r['status'] as String?;
    final note = r['note'] as String? ?? '';
    final planned = status == 'ACCEPTED' || status == 'SCHEDULED';
    return AppCard(
      children: [
        CardHeader(
          '${r['machineSerial'] ?? '—'} · Slot ${r['slotNumber'] ?? '—'}',
          trailing: StatusBadge.refillRequest(status),
        ),
        const SizedBox(height: 4),
        InfoRow('Thương hiệu', r['brandName'] as String? ?? '—'),
        InfoRow('Sản phẩm', r['productName'] as String? ?? '—'),
        InfoRow('Lý do', refillRequestReasonLabel(r['reason'] as String?)),
        if (note.isNotEmpty) InfoRow('Ghi chú', note),
        if (r['scheduledAt'] != null) InfoRow('Lịch hẹn', formatDateTime(r['scheduledAt'] as String?)),
        if (status == 'SUBMITTED' || planned) ...[
          const SizedBox(height: 14),
          ButtonGroup(
            children: [
              if (status == 'SUBMITTED') ...[
                FilledButton(
                  onPressed: () => _runAction(id, 'accept', okMsg: 'Đã chấp nhận yêu cầu'),
                  child: const Text('Chấp nhận'),
                ),
                OutlinedButton(
                  onPressed: () => _rejectDialog(id),
                  style: AppTheme.dangerOutlined,
                  child: const Text('Từ chối'),
                ),
              ],
              if (planned)
                FilledButton(onPressed: () => _openRefill(r), child: const Text('Mở phiếu nạp')),
              if (status == 'ACCEPTED')
                OutlinedButton(onPressed: () => _scheduleDialog(id), child: const Text('Lên lịch')),
              if (planned)
                OutlinedButton(
                  onPressed: () => _runAction(id, 'cancel', okMsg: 'Đã hủy yêu cầu'),
                  child: const Text('Hủy yêu cầu'),
                ),
            ],
          ),
        ],
      ],
    );
  }
}
