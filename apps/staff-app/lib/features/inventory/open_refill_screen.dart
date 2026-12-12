import 'package:flutter/material.dart';
import '../../core/api/api_exception.dart';
import '../../core/auth/auth_scope.dart';
import '../../core/theme/app_theme.dart';
import '../../core/utils/formatters.dart';
import '../../core/widgets/common.dart';
import '../../core/widgets/status_badge.dart';
import 'decant_screen.dart';

/// Mở phiếu nạp cho một slot (FR-INV-29). Có [work] thì slot đã xác định từ việc cần nạp; không có thì
/// nhân viên chọn máy và slot. Trả `true` khi danh sách việc cần tải lại.
class OpenRefillScreen extends StatefulWidget {
  final List<Map<String, dynamic>> machines;
  final List<Map<String, dynamic>> worklist;
  final Map<String, dynamic>? work;

  const OpenRefillScreen({
    super.key,
    this.machines = const [],
    this.worklist = const [],
    this.work,
  });

  @override
  State<OpenRefillScreen> createState() => _OpenRefillScreenState();
}

class _OpenRefillScreenState extends State<OpenRefillScreen> {
  String? _machineId;
  String? _slotId;
  List<Map<String, dynamic>>? _slots;
  bool _saving = false;
  String? _error;

  /// Slot đang chọn có trong việc cần nạp thì hiện đủ thông tin và gắn đúng yêu cầu bổ sung.
  Map<String, dynamic>? get _work =>
      widget.work ?? widget.worklist.where((w) => w['slotId'] == _slotId).firstOrNull;

  Future<void> _loadSlots(String machineId) async {
    final api = AuthScope.of(context).api;
    setState(() {
      _machineId = machineId;
      _slotId = null;
      _slots = null;
      _error = null;
    });
    try {
      final res = await api.get('/machines/$machineId/slots');
      if (!mounted || _machineId != machineId) return;
      setState(() => _slots = List<Map<String, dynamic>>.from(res as List));
    } on ApiException catch (e) {
      if (!mounted || _machineId != machineId) return;
      setState(() => _error = e.message);
    }
  }

  Future<void> _submit() async {
    final work = _work;
    final requestStatus = work?['refillRequestStatus'];
    final requestId = requestStatus == 'ACCEPTED' || requestStatus == 'SCHEDULED'
        ? work!['refillRequestId'] as String?
        : null;
    setState(() {
      _saving = true;
      _error = null;
    });
    try {
      await AuthScope.of(context).api.post('/refill-sessions', body: {
        'slotId': work?['slotId'] ?? _slotId,
        'refillRequestId': ?requestId,
      });
      if (!mounted) return;
      showMessage(context, 'Đã mở phiếu nạp. Máy tạm dừng bán.');
      Navigator.pop(context, true);
    } on ApiException catch (e) {
      if (!mounted) return;
      setState(() {
        _saving = false;
        _error = e.message;
      });
    }
  }

  Future<void> _goToDecant() async {
    await Navigator.of(context).push(MaterialPageRoute<void>(builder: (_) => const DecantScreen()));
    // Chiết xong thì việc này có thể đã nạp được: quay về danh sách và tải lại.
    if (mounted) Navigator.pop(context, true);
  }

  @override
  Widget build(BuildContext context) {
    final work = _work;
    final blocker = work?['blocker'] as String?;
    final alreadyOpen = work?['openRefillSessionId'] != null;
    final ready = (work != null || _slotId != null) && blocker == null && !alreadyOpen;
    return Scaffold(
      appBar: AppBar(title: const Text('Mở phiếu nạp')),
      body: ListView(
        padding: const EdgeInsets.all(AppTheme.pagePad),
        children: [
          if (widget.work == null) _buildPicker(),
          if (work != null) _buildWork(work),
          if (alreadyOpen)
            NoticeBox.text(
              'Slot này đang có phiếu nạp mở.',
              tone: Tone.gold,
              icon: Icons.error_outline,
            )
          else if (blocker != null) ...[
            NoticeBox.text(refillBlockerLabel(blocker), tone: Tone.gold, icon: Icons.error_outline),
            if (blocker == 'NEEDS_DECANT') ...[
              const SizedBox(height: 12),
              OutlinedButton(onPressed: _goToDecant, child: const Text('Đi tới chiết chai')),
            ],
          ] else
            NoticeBox.text(
              'Mở phiếu thì cả máy tạm dừng bán cho tới khi lắp xong chai mới hoặc hủy phiếu. '
              'Chỉ mở khi đã đứng ở máy.',
              tone: Tone.blue,
              icon: Icons.info_outline,
            ),
        ],
      ),
      bottomNavigationBar: BottomAction(
        label: 'Mở phiếu',
        busy: _saving,
        error: _error,
        onPressed: ready ? _submit : null,
      ),
    );
  }

  Widget _buildPicker() {
    final slots = _slots;
    return AppCard(
      children: [
        DropdownButtonFormField<String>(
          initialValue: _machineId,
          isExpanded: true,
          decoration: const InputDecoration(labelText: 'Máy *'),
          items: [
            for (final m in widget.machines)
              DropdownMenuItem(
                value: m['id'] as String,
                child: Text(machineName(m), overflow: TextOverflow.ellipsis),
              ),
          ],
          onChanged: (v) {
            if (v != null) _loadSlots(v);
          },
        ),
        if (_machineId != null && slots == null && _error == null) const LoadingBlock(),
        if (slots != null) ...[
          const SizedBox(height: 12),
          if (slots.isEmpty)
            const Text('Máy này chưa có slot nào.', style: AppTheme.secondary)
          else
            DropdownButtonFormField<String>(
              key: ValueKey(_machineId),
              initialValue: _slotId,
              isExpanded: true,
              decoration: const InputDecoration(labelText: 'Slot *'),
              items: [
                for (final s in slots)
                  DropdownMenuItem(
                    value: s['id'] as String,
                    child: Text(
                      'Slot ${s['slotNumber']} · ${slotStatusLabel(s['status'] as String?).toLowerCase()}'
                      ' · còn ${formatMl(s['estimatedRemainingMl'])}',
                      overflow: TextOverflow.ellipsis,
                    ),
                  ),
              ],
              onChanged: (v) => setState(() {
                _slotId = v;
                _error = null;
              }),
            ),
        ],
      ],
    );
  }

  Widget _buildWork(Map<String, dynamic> w) {
    final suggested = w['suggestedBottle'] as Map<String, dynamic>?;
    return AppCard(
      children: [
        CardHeader(
          '${w['machineName']} · Slot ${w['slotNumber']}',
          trailing: StatusBadge.refillWork(w['kind'] as String?),
        ),
        const SizedBox(height: 4),
        InfoRow('Địa điểm', '${w['locationName'] ?? '—'} (${w['machineSerial'] ?? '—'})'),
        InfoRow('Thương hiệu', w['brandName'] as String? ?? '—'),
        InfoRow('Sản phẩm', w['productName'] as String? ?? 'Chưa gán sản phẩm'),
        if (w['estimatedRemainingSprays'] != null)
          InfoRow('Còn trên máy', '${formatNumber(w['estimatedRemainingSprays'])} lượt xịt'),
        if (w['scheduledAt'] != null)
          InfoRow('Lịch hẹn', formatDateTime(w['scheduledAt'] as String?)),
        if (suggested != null) ...[
          InfoRow(
            'Chai mang theo',
            '${suggested['identifier']} · ${formatMl(suggested['currentEstimatedMl'])}',
          ),
          InfoRow('Hạn sử dụng', expiryText(suggested['expiresAt'] as String?)),
          InfoRow('Chai lắp được', '${w['availableBottleCount'] ?? 0} chai trong kho'),
        ],
      ],
    );
  }
}
