import 'package:flutter/material.dart';
import '../../core/api/api_exception.dart';
import '../../core/auth/auth_scope.dart';
import '../../core/theme/app_theme.dart';
import '../../core/utils/formatters.dart';
import '../../core/widgets/common.dart';
import '../../core/widgets/sales_stops_banner.dart';
import '../../core/widgets/status_badge.dart';

class AlertsTab extends StatefulWidget {
  const AlertsTab({super.key});

  @override
  State<AlertsTab> createState() => _AlertsTabState();
}

class _AlertsTabState extends State<AlertsTab> {
  bool _loading = true;
  String? _error;
  String _statusFilter = 'OPEN';
  List<Map<String, dynamic>> _alerts = [];
  List<Map<String, dynamic>> _periodicReminders = [];
  List<Map<String, dynamic>> _periodicTickets = [];
  List<SalesStopItem> _salesStops = [];
  Map<String, String> _machineNames = {};

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    if (_loading && _alerts.isEmpty && _error == null) {
      _load();
    }
  }

  Future<void> _load() async {
    final auth = AuthScope.of(context);
    final api = auth.api;
    final userId = auth.user?.id;
    setState(() {
      _loading = true;
      _error = null;
    });
    try {
      final results = await Future.wait([
        api.get('/alerts', query: {
          'page': 1,
          'pageSize': 50,
          if (_statusFilter != 'ALL') 'status': _statusFilter,
        }),
        api.get('/machine-sales-stops'),
        api.get('/machines', query: {'page': 1, 'pageSize': 200}),
        api.get('/notifications', query: {'page': 1, 'pageSize': 20}),
        if (userId != null)
          api.get('/maintenance-tickets', query: {
            'page': 1,
            'pageSize': 100,
            'assignedTo': userId,
          }),
      ]);
      final alertRes = results[0] as Map<String, dynamic>;
      final stopsRes = results[1] as Map<String, dynamic>;
      final machinesRes = results[2] as Map<String, dynamic>;
      final notifRes = results[3] as Map<String, dynamic>;
      final ticketRes = results.length > 4 ? results[4] as Map<String, dynamic> : null;

      final mMap = <String, String>{};
      for (final m in (machinesRes['items'] as List? ?? [])) {
        final mm = m as Map<String, dynamic>;
        mMap[mm['id'] as String] = machineName(mm);
      }

      // Máy chủ tự tạo phiếu kiểm tra định kỳ trước hạn (FR-MNT-19), app chỉ hiện phiếu chưa xong.
      final periodicTickets = <Map<String, dynamic>>[];
      for (final t in (ticketRes?['items'] as List? ?? [])) {
        final tm = t as Map<String, dynamic>;
        if (tm['category'] == 'PERIODIC_INSPECTION' &&
            tm['postTestResult'] != 'PASS' &&
            tm['status'] != 'CLOSED') {
          periodicTickets.add(tm);
        }
      }

      final reminders = <Map<String, dynamic>>[];
      for (final n in (notifRes['items'] as List? ?? [])) {
        final nm = n as Map<String, dynamic>;
        if (nm['type'] == 'PERIODIC_MAINTENANCE_REMINDER' && nm['readAt'] == null) {
          reminders.add(nm);
        }
      }

      if (!mounted) return;
      setState(() {
        _alerts = List<Map<String, dynamic>>.from(alertRes['items'] as List? ?? []);
        _periodicReminders = reminders;
        _periodicTickets = periodicTickets;
        _salesStops = (stopsRes['items'] as List? ?? [])
            .map((e) => SalesStopItem.fromJson(e as Map<String, dynamic>))
            .toList();
        _machineNames = mMap;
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

  Future<void> _markReminderRead(String notifId) async {
    try {
      await AuthScope.of(context).api.post('/notifications/$notifId/read');
      await _load();
    } on ApiException catch (e) {
      if (!mounted) return;
      showMessage(context, e.message, error: true);
    }
  }

  Future<void> _runAction(String id, String action, {Map<String, dynamic>? body}) async {
    final api = AuthScope.of(context).api;
    try {
      await api.post('/alerts/$id/$action', body: body);
      if (!mounted) return;
      showMessage(context, 'Đã cập nhật cảnh báo');
      await _load();
    } on ApiException catch (e) {
      if (!mounted) return;
      showMessage(context, e.message, error: true);
    }
  }

  Future<void> _resolveDialog(String id) async {
    final ctrl = TextEditingController();
    final res = await showDialog<String>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: const Text('Xử lý xong cảnh báo'),
        content: TextField(
          controller: ctrl,
          maxLines: 3,
          decoration: const InputDecoration(
            labelText: 'Đã xử lý thế nào *',
            hintText: 'Ví dụ: đã khởi động lại bơm xịt',
          ),
        ),
        actions: [
          TextButton(onPressed: () => Navigator.pop(ctx), child: const Text('Hủy')),
          FilledButton(
            onPressed: () {
              if (ctrl.text.trim().isEmpty) return;
              Navigator.pop(ctx, ctrl.text.trim());
            },
            child: const Text('Xử lý xong'),
          ),
        ],
      ),
    );
    if (res != null && res.isNotEmpty) {
      await _runAction(id, 'resolve', body: {'resolution': res});
    }
  }

  @override
  Widget build(BuildContext context) {
    return RefreshIndicator(
      onRefresh: _load,
      child: ListView(
        padding: const EdgeInsets.all(AppTheme.pagePad),
        children: [
          SalesStopsBanner(items: _salesStops),
          if (_periodicReminders.isNotEmpty || _periodicTickets.isNotEmpty) _buildPeriodicCard(),
          FilterChips(
            options: const [
              ('OPEN', 'Đang mở'),
              ('ACKNOWLEDGED', 'Đã tiếp nhận'),
              ('IN_PROGRESS', 'Đang xử lý'),
              ('RESOLVED', 'Đã xử lý'),
              ('ALL', 'Tất cả'),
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
          else if (_alerts.isEmpty)
            const EmptyBlock('Không có cảnh báo nào ở trạng thái này')
          else
            ..._alerts.map(_buildAlertCard),
        ],
      ),
    );
  }

  Widget _buildPeriodicCard() {
    return AppCard(
      children: [
        const Text('Bảo trì định kỳ', style: AppTheme.cardTitle),
        for (final n in _periodicReminders)
          Padding(
            padding: const EdgeInsets.only(top: 8),
            child: Row(
              children: [
                Expanded(
                  child: Text(
                    n['content'] as String? ?? n['subject'] as String? ?? 'Sắp tới hạn kiểm tra máy',
                    style: AppTheme.secondary,
                  ),
                ),
                TextButton(
                  onPressed: () => _markReminderRead(n['id'] as String),
                  child: const Text('Đã xem'),
                ),
              ],
            ),
          ),
        for (final t in _periodicTickets)
          Padding(
            padding: const EdgeInsets.only(top: 8),
            child: Text(
              '${_machineNames[t['machineId']] ?? 'Máy'} · hạn ${formatDateTime(t['dueAt'] as String?)}'
              '\n${t['ticketNumber']}',
              style: AppTheme.secondary,
            ),
          ),
      ],
    );
  }

  Widget _buildAlertCard(Map<String, dynamic> a) {
    final user = AuthScope.of(context).user;
    final id = a['id'] as String;
    final status = a['status'] as String?;
    final desc = a['description'] as String?;
    final repeat = a['occurrenceCount'] as int? ?? 1;
    final isNew = status == 'OPEN' || status == 'ACKNOWLEDGED';

    return AppCard(
      children: [
        CardHeader(
          a['title'] as String? ?? 'Cảnh báo',
          trailing: StatusBadge.alertSeverity(a['severity'] as String?),
        ),
        const SizedBox(height: 6),
        Text(_machineNames[a['machineId']] ?? 'Máy không còn trong danh sách', style: AppTheme.secondary),
        if (desc != null && desc.isNotEmpty) Text(desc, style: AppTheme.secondary),
        const SizedBox(height: 10),
        Row(
          children: [
            StatusBadge.alertStatus(status),
            const SizedBox(width: 10),
            Expanded(
              child: Text(
                '${formatDateTime(a['lastOccurredAt'] as String?)}${repeat > 1 ? ' · $repeat lần' : ''}',
                textAlign: TextAlign.right,
                style: AppTheme.secondary,
              ),
            ),
          ],
        ),
        if (isNew || status == 'IN_PROGRESS' || status == 'RESOLVED') ...[
          const SizedBox(height: 14),
          ButtonGroup(
            children: [
              if (status == 'RESOLVED')
                FilledButton(
                  onPressed: () => _runAction(id, 'close'),
                  child: const Text('Đóng cảnh báo'),
                )
              else
                FilledButton(
                  onPressed: () => _resolveDialog(id),
                  child: const Text('Xử lý xong'),
                ),
              if (isNew && user != null)
                OutlinedButton(
                  onPressed: () => _runAction(id, 'assign', body: {'assignedTo': user.id}),
                  child: const Text('Nhận xử lý'),
                ),
              if (status == 'OPEN')
                OutlinedButton(
                  onPressed: () => _runAction(id, 'acknowledge'),
                  child: const Text('Tiếp nhận'),
                ),
            ],
          ),
        ],
      ],
    );
  }
}
