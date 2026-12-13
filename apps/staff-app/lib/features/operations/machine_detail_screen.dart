import 'package:flutter/material.dart';
import '../device_test/device_test_screen.dart';
import '../../core/api/api_exception.dart';
import '../../core/auth/auth_scope.dart';
import '../../core/theme/app_theme.dart';
import '../../core/utils/formatters.dart';
import '../../core/widgets/common.dart';
import '../../core/widgets/reauth_dialog.dart';
import '../../core/widgets/status_badge.dart';

class MachineDetailScreen extends StatefulWidget {
  final String machineId;
  final String initialTitle;

  const MachineDetailScreen({super.key, required this.machineId, required this.initialTitle});

  @override
  State<MachineDetailScreen> createState() => _MachineDetailScreenState();
}

class _MachineDetailScreenState extends State<MachineDetailScreen> {
  bool _loading = true;
  String? _error;
  Map<String, dynamic>? _machine;
  List<Map<String, dynamic>> _slots = [];
  List<Map<String, dynamic>> _events = [];
  List<Map<String, dynamic>> _readings = [];

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    if (_loading && _machine == null && _error == null) {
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
        api.get('/machines/${widget.machineId}'),
        api.get('/machines/${widget.machineId}/slots'),
        api.get('/machines/${widget.machineId}/device-events', query: {'page': 1, 'pageSize': 15}),
        api.get('/machines/${widget.machineId}/sensor-readings', query: {'page': 1, 'pageSize': 15}),
      ]);
      if (!mounted) return;
      setState(() {
        _machine = results[0] as Map<String, dynamic>;
        _slots = List<Map<String, dynamic>>.from(results[1] as List? ?? []);
        _events = List<Map<String, dynamic>>.from((results[2] as Map)['items'] as List? ?? []);
        _readings = List<Map<String, dynamic>>.from((results[3] as Map)['items'] as List? ?? []);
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

  Future<void> _changeMode({bool initialForce = false}) async {
    final canTest = AuthScope.of(context).user?.hasPermission('machine.test') ?? false;
    final currentMode = _machine?['operatingMode'] as String? ?? 'NORMAL';
    // DRAINING không được gửi trực tiếp; TEST mở bảng phiên riêng thay vì PUT mode.
    String selectedMode = initialForce || currentMode == 'DRAINING'
        ? 'MAINTENANCE'
        : (currentMode == 'TEST' && !canTest ? 'NORMAL' : currentMode);
    bool force = initialForce;
    final reasonCtrl = TextEditingController();

    final payload = await showDialog<Map<String, dynamic>>(
      context: context,
      builder: (ctx) => StatefulBuilder(
        builder: (ctx, setDialogState) {
          final isForceMaint = selectedMode == 'MAINTENANCE' && force;
          return AlertDialog(
            title: const Text('Đổi chế độ máy'),
            content: SingleChildScrollView(
              child: Column(
                mainAxisSize: MainAxisSize.min,
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  DropdownButtonFormField<String>(
                    initialValue: selectedMode,
                    isExpanded: true,
                    decoration: const InputDecoration(labelText: 'Chế độ mới'),
                    items: [
                      const DropdownMenuItem(value: 'NORMAL', child: Text('Bình thường')),
                      const DropdownMenuItem(value: 'MAINTENANCE', child: Text('Bảo trì')),
                      const DropdownMenuItem(value: 'DISABLED', child: Text('Vô hiệu hóa')),
                      if (canTest) const DropdownMenuItem(value: 'TEST', child: Text('Thử thiết bị')),
                    ],
                    onChanged: (v) => setDialogState(() => selectedMode = v ?? selectedMode),
                  ),
                  if (selectedMode == 'MAINTENANCE') ...[
                    const SizedBox(height: 10),
                    CheckboxListTile(
                      controlAffinity: ListTileControlAffinity.leading,
                      contentPadding: EdgeInsets.zero,
                      value: force,
                      title: const Text(
                        'Ép bảo trì ngay (khẩn cấp)',
                        style: TextStyle(fontSize: 14, fontWeight: FontWeight.w600, color: AppTheme.danger),
                      ),
                      subtitle: Text(
                        force
                            ? 'Máy dừng ngay. Đơn đã trả tiền đang chờ lượt sẽ chuyển sang hoàn tiền.'
                            : 'Để trống thì máy phục vụ nốt đơn đang dở rồi mới vào bảo trì.',
                        style: AppTheme.secondary,
                      ),
                      onChanged: (v) => setDialogState(() => force = v ?? false),
                    ),
                  ],
                  const SizedBox(height: 10),
                  TextField(
                    controller: reasonCtrl,
                    maxLines: 2,
                    decoration: InputDecoration(labelText: isForceMaint ? 'Lý do *' : 'Lý do (không bắt buộc)'),
                  ),
                ],
              ),
            ),
            actions: [
              TextButton(onPressed: () => Navigator.pop(ctx), child: const Text('Hủy')),
              FilledButton(
                onPressed: () {
                  if (isForceMaint && reasonCtrl.text.trim().isEmpty) {
                    showMessage(ctx, 'Nhập lý do khi ép bảo trì');
                    return;
                  }
                  Navigator.pop(ctx, {
                    'operatingMode': selectedMode,
                    if (reasonCtrl.text.trim().isNotEmpty) 'reason': reasonCtrl.text.trim(),
                    if (isForceMaint) 'force': true,
                  });
                },
                child: const Text('Tiếp tục'),
              ),
            ],
          );
        },
      ),
    );

    if (payload == null || !mounted) return;
    if (payload['operatingMode'] == 'TEST') {
      await _openTest();
      return;
    }
    final reauth = await promptReauthToken(context, actionDescription: 'Nhập mật khẩu để đổi chế độ máy.');
    if (reauth == null || !mounted) return;

    try {
      await AuthScope.of(context).api.put('/machines/${widget.machineId}/mode', body: payload, reauthToken: reauth);
      if (!mounted) return;
      showMessage(context, 'Đã cập nhật chế độ máy');
      await _load();
    } on ApiException catch (e) {
      if (!mounted) return;
      showMessage(context, e.message, error: true);
    }
  }

  Future<void> _openTest() async {
    await openDeviceTest(context, machineId: widget.machineId, title: widget.initialTitle);
    if (mounted) await _load();
  }

  Future<void> _pushConfig() async {
    final reauth = await promptReauthToken(context, actionDescription: 'Nhập mật khẩu để gửi lại cấu hình xuống máy.');
    if (reauth == null || !mounted) return;
    try {
      await AuthScope.of(context).api.post('/machines/${widget.machineId}/config/push', reauthToken: reauth);
      if (!mounted) return;
      showMessage(context, 'Đã gửi lại cấu hình xuống máy');
      await _load();
    } on ApiException catch (e) {
      if (!mounted) return;
      showMessage(context, e.message, error: true);
    }
  }

  Future<void> _toggleSlot(Map<String, dynamic> slot) async {
    final slotId = slot['id'] as String;
    final slotNo = slot['slotNumber'];
    final currentStatus = slot['status'] as String?;
    final nextEnabled =
        !((slot['adminEnabled'] as bool? ?? currentStatus == 'AVAILABLE') && currentStatus != 'MAINTENANCE');
    final reasonCtrl = TextEditingController();

    final confirmed = await showDialog<bool>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: Text(nextEnabled ? 'Bật slot $slotNo' : 'Tắt slot $slotNo'),
        content: TextField(
          controller: reasonCtrl,
          decoration: const InputDecoration(labelText: 'Lý do (không bắt buộc)'),
        ),
        actions: [
          TextButton(onPressed: () => Navigator.pop(ctx, false), child: const Text('Hủy')),
          FilledButton(onPressed: () => Navigator.pop(ctx, true), child: Text(nextEnabled ? 'Bật slot' : 'Tắt slot')),
        ],
      ),
    );
    if (confirmed != true || !mounted) return;

    try {
      await AuthScope.of(context).api.put(
        '/slots/$slotId/enabled',
        body: {'enabled': nextEnabled, if (reasonCtrl.text.trim().isNotEmpty) 'reason': reasonCtrl.text.trim()},
      );
      if (!mounted) return;
      showMessage(context, nextEnabled ? 'Đã bật slot $slotNo' : 'Đã tắt slot $slotNo');
      await _load();
    } on ApiException catch (e) {
      if (!mounted) return;
      showMessage(context, e.message, error: true);
    }
  }

  Future<void> _diagnosticDispense(Map<String, dynamic> slot) async {
    final slotId = slot['id'] as String;
    final slotNo = slot['slotNumber'];
    final noteCtrl = TextEditingController();

    final ok = await showDialog<bool>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: Text('Xịt chẩn đoán slot $slotNo'),
        content: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            const Text(
              'Máy xịt thử một lượt, không tính tiền. Lượng nước hoa đã xịt vẫn trừ vào chai.',
              style: AppTheme.secondary,
            ),
            const SizedBox(height: 12),
            TextField(
              controller: noteCtrl,
              decoration: const InputDecoration(labelText: 'Ghi chú (không bắt buộc)'),
            ),
          ],
        ),
        actions: [
          TextButton(onPressed: () => Navigator.pop(ctx, false), child: const Text('Hủy')),
          FilledButton(onPressed: () => Navigator.pop(ctx, true), child: const Text('Xịt thử')),
        ],
      ),
    );

    if (ok != true || !mounted) return;
    final reauth = await promptReauthToken(context, actionDescription: 'Nhập mật khẩu để gửi lệnh xịt chẩn đoán.');
    if (reauth == null || !mounted) return;

    try {
      await AuthScope.of(context).api.post(
        '/machines/${widget.machineId}/diagnostic-dispense',
        body: {'slotId': slotId, if (noteCtrl.text.trim().isNotEmpty) 'note': noteCtrl.text.trim()},
        reauthToken: reauth,
      );
      if (!mounted) return;
      showMessage(context, 'Đã gửi lệnh xịt tới slot $slotNo. Quan sát vòi xịt để kiểm tra.');
    } on ApiException catch (e) {
      if (!mounted) return;
      showMessage(context, e.message, error: true);
    }
  }

  @override
  Widget build(BuildContext context) {
    final m = _machine;
    return Scaffold(
      appBar: AppBar(title: Text(m?['displayName'] as String? ?? widget.initialTitle)),
      body: RefreshIndicator(
        onRefresh: _load,
        child: ListView(
          padding: const EdgeInsets.all(AppTheme.pagePad),
          children: [
            if (_loading)
              const LoadingBlock()
            else if (_error != null)
              ErrorBlock(message: _error!, onRetry: _load)
            else if (m != null) ...[
              _buildSummary(m),
              const SectionTitle('Slot'),
              if (_slots.isEmpty) const EmptyBlock('Máy chưa có slot nào') else ..._slots.map(_buildSlotCard),
              _buildEvents(),
              _buildReadings(),
            ],
          ],
        ),
      ),
    );
  }

  Widget _buildSummary(Map<String, dynamic> m) {
    final mode = m['operatingMode'] as String?;
    final nextCheck = m['nextPeriodicMaintenanceAt'] as String?;
    return AppCard(
      children: [
        Wrap(
          spacing: 8,
          runSpacing: 8,
          children: [StatusBadge.machineStatus(m['status'] as String?), StatusBadge.machineMode(mode)],
        ),
        const SizedBox(height: 8),
        InfoRow('Số serial', '${m['serialNumber'] ?? '—'}'),
        InfoRow('Kết nối lần cuối', formatDateTime(m['lastSeenAt'] as String?)),
        if (nextCheck != null) InfoRow('Kiểm tra định kỳ', formatDateTime(nextCheck)),
        const SizedBox(height: 16),
        ButtonGroup(
          children: [
            FilledButton(onPressed: () => _changeMode(), child: const Text('Đổi chế độ')),
            OutlinedButton(onPressed: _pushConfig, child: const Text('Đẩy lại cấu hình')),
            if (AuthScope.of(context).user?.hasPermission('machine.test') ?? false)
              OutlinedButton.icon(
                onPressed: _openTest,
                icon: const Icon(Icons.science_outlined, size: 18),
                label: const Text('TEST thiết bị'),
              ),
            if (mode == 'DRAINING' || mode == 'NORMAL')
              OutlinedButton(
                onPressed: () => _changeMode(initialForce: true),
                style: AppTheme.dangerOutlined,
                child: const Text('Ép bảo trì'),
              ),
          ],
        ),
      ],
    );
  }

  Widget _buildSlotCard(Map<String, dynamic> slot) {
    final status = slot['status'] as String?;
    final remaining = slot['estimatedRemainingMl'] as num? ?? 0;
    final threshold = slot['lowStockThresholdMl'] as num?;
    final hasBottle = slot['activeBottleId'] != null;
    final isLow = hasBottle && threshold != null && remaining <= threshold;
    final canDiagnose = status != 'DISABLED' && (slot['calibratedDosageMl'] as num? ?? 0) > 0;

    return AppCard(
      children: [
        CardHeader('Slot ${slot['slotNumber']}', trailing: StatusBadge.slot(status)),
        const SizedBox(height: 6),
        if (!hasBottle)
          const Text('Chưa lắp chai', style: AppTheme.secondary)
        else
          Text(
            'Còn ${formatMl(remaining)} · ${formatNumber(slot['estimatedRemainingSprays'] ?? 0)} lượt xịt'
            '${isLow ? ' · sắp hết' : ''}',
            style: isLow
                ? AppTheme.secondary.copyWith(color: AppTheme.danger, fontWeight: FontWeight.w600)
                : AppTheme.secondary,
          ),
        if (status != 'DISABLED') ...[
          const SizedBox(height: 14),
          Row(
            children: [
              Expanded(
                child: OutlinedButton(
                  onPressed: () => _toggleSlot(slot),
                  child: Text(
                    ((slot['adminEnabled'] as bool? ?? status == 'AVAILABLE') && status != 'MAINTENANCE')
                        ? 'Tắt slot'
                        : 'Bật slot',
                  ),
                ),
              ),
              const SizedBox(width: 8),
              Expanded(
                child: OutlinedButton(
                  onPressed: canDiagnose ? () => _diagnosticDispense(slot) : null,
                  child: const Text('Xịt chẩn đoán'),
                ),
              ),
            ],
          ),
        ],
      ],
    );
  }

  Widget _buildEvents() {
    return _HistoryCard(
      title: 'Sự kiện gần đây',
      empty: 'Chưa có sự kiện nào',
      rows: [
        for (final e in _events)
          (deviceEventLabel(e['eventType'] as String?), '', formatDateTime(e['occurredAt'] as String?)),
      ],
    );
  }

  Widget _buildReadings() {
    final slotNumbers = {for (final s in _slots) s['id']: s['slotNumber']};
    final rows = <(String, String, String)>[];
    for (final r in _readings) {
      final text = sensorReadingText(r);
      if (text == null) continue;
      final slotNo = slotNumbers[r['slotId']];
      rows.add((
        '${slotNo != null ? 'Slot $slotNo · ' : ''}${text.$1}',
        text.$2,
        formatDateTime(r['measuredAt'] as String?),
      ));
    }
    return _HistoryCard(title: 'Số đo cảm biến', empty: 'Chưa có số đo nào', rows: rows);
  }
}

/// Danh sách gập lại được: (nội dung, giá trị, thời điểm).
class _HistoryCard extends StatelessWidget {
  final String title;
  final String empty;
  final List<(String, String, String)> rows;

  const _HistoryCard({required this.title, required this.empty, required this.rows});

  @override
  Widget build(BuildContext context) {
    return Padding(
      padding: const EdgeInsets.only(bottom: 12),
      child: Card(
        child: ExpansionTile(
          title: Text(title, style: AppTheme.cardTitle),
          childrenPadding: const EdgeInsets.fromLTRB(16, 0, 16, 16),
          expandedCrossAxisAlignment: CrossAxisAlignment.start,
          children: [
            if (rows.isEmpty) Text(empty, style: AppTheme.secondary),
            for (final (label, value, time) in rows)
              Padding(
                padding: const EdgeInsets.only(top: 8),
                child: Row(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Expanded(
                      child: Text(
                        value.isEmpty ? label : '$label: $value',
                        style: const TextStyle(fontSize: 13, height: 1.45),
                      ),
                    ),
                    const SizedBox(width: 12),
                    Text(time, style: AppTheme.secondary),
                  ],
                ),
              ),
          ],
        ),
      ),
    );
  }
}
