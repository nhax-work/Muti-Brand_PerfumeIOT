import 'package:flutter/material.dart';
import '../../core/api/api_exception.dart';
import '../../core/auth/auth_scope.dart';
import '../../core/theme/app_theme.dart';
import '../../core/utils/formatters.dart';
import '../../core/widgets/common.dart';
import '../../core/widgets/status_badge.dart';
import 'ticket_detail_screen.dart';

class TicketsTab extends StatefulWidget {
  const TicketsTab({super.key});

  @override
  State<TicketsTab> createState() => _TicketsTabState();
}

class _TicketsTabState extends State<TicketsTab> {
  bool _loading = true;
  String? _error;
  String _statusFilter = 'ALL';
  bool _onlyMine = false;
  List<Map<String, dynamic>> _tickets = [];
  List<Map<String, dynamic>> _machines = [];
  Map<String, String> _machineNames = {};

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    if (_loading && _tickets.isEmpty && _error == null) {
      _load();
    }
  }

  Future<void> _load() async {
    final auth = AuthScope.of(context);
    setState(() {
      _loading = true;
      _error = null;
    });
    try {
      final results = await Future.wait([
        auth.api.get('/maintenance-tickets', query: {
          'page': 1,
          'pageSize': 50,
          if (_statusFilter != 'ALL') 'status': _statusFilter,
          if (_onlyMine && auth.user != null) 'assignedTo': auth.user!.id,
        }),
        auth.api.get('/machines', query: {'page': 1, 'pageSize': 200}),
      ]);
      final tRes = results[0] as Map<String, dynamic>;
      final mRes = results[1] as Map<String, dynamic>;
      final mList = List<Map<String, dynamic>>.from(mRes['items'] as List? ?? []);
      final mMap = <String, String>{
        for (final m in mList) m['id'] as String: machineName(m),
      };

      if (!mounted) return;
      setState(() {
        _tickets = List<Map<String, dynamic>>.from(tRes['items'] as List? ?? []);
        _machines = mList;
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

  Future<void> _createTicketDialog() async {
    if (_machines.isEmpty) return;
    String selectedMachineId = _machines.first['id'] as String;
    String category = 'REPAIR';
    String severity = 'HIGH';
    String priority = 'HIGH';
    final descCtrl = TextEditingController();
    final warrantyCtrl = TextEditingController();

    final created = await showDialog<bool>(
      context: context,
      builder: (ctx) {
        bool saving = false;
        String? error;
        return StatefulBuilder(
          builder: (ctx, setDialogState) => AlertDialog(
            title: const Text('Tạo phiếu bảo trì'),
            content: SingleChildScrollView(
              child: Column(
                mainAxisSize: MainAxisSize.min,
                children: [
                  if (error != null)
                    Padding(
                      padding: const EdgeInsets.only(bottom: 10),
                      child: NoticeBox.text(error!),
                    ),
                  DropdownButtonFormField<String>(
                    initialValue: selectedMachineId,
                    isExpanded: true,
                    decoration: const InputDecoration(labelText: 'Máy cần bảo trì'),
                    items: _machines
                        .map(
                          (m) => DropdownMenuItem<String>(
                            value: m['id'] as String,
                            child: Text(machineName(m), overflow: TextOverflow.ellipsis),
                          ),
                        )
                        .toList(),
                    onChanged: (v) => setDialogState(() => selectedMachineId = v ?? selectedMachineId),
                  ),
                  const SizedBox(height: 12),
                  DropdownButtonFormField<String>(
                    initialValue: category,
                    isExpanded: true,
                    decoration: const InputDecoration(labelText: 'Nhóm sự cố'),
                    items: const [
                      DropdownMenuItem(value: 'REPAIR', child: Text('Sửa chữa')),
                      DropdownMenuItem(value: 'WARRANTY', child: Text('Bảo hành')),
                      DropdownMenuItem(value: 'OTHER', child: Text('Khác')),
                    ],
                    onChanged: (v) => setDialogState(() => category = v ?? category),
                  ),
                  if (category == 'WARRANTY') ...[
                    const SizedBox(height: 12),
                    TextField(
                      controller: warrantyCtrl,
                      decoration: const InputDecoration(labelText: 'Nhà cung cấp bảo hành *'),
                    ),
                  ],
                  const SizedBox(height: 12),
                  Row(
                    children: [
                      Expanded(
                        child: DropdownButtonFormField<String>(
                          initialValue: severity,
                          isExpanded: true,
                          decoration: const InputDecoration(labelText: 'Mức độ'),
                          items: const [
                            DropdownMenuItem(value: 'CRITICAL', child: Text('Nghiêm trọng', overflow: TextOverflow.ellipsis)),
                            DropdownMenuItem(value: 'HIGH', child: Text('Cao', overflow: TextOverflow.ellipsis)),
                            DropdownMenuItem(value: 'WARNING', child: Text('Cảnh báo', overflow: TextOverflow.ellipsis)),
                            DropdownMenuItem(value: 'INFO', child: Text('Thông tin', overflow: TextOverflow.ellipsis)),
                          ],
                          onChanged: (v) => setDialogState(() => severity = v ?? severity),
                        ),
                      ),
                      const SizedBox(width: 10),
                      Expanded(
                        child: DropdownButtonFormField<String>(
                          initialValue: priority,
                          isExpanded: true,
                          decoration: const InputDecoration(labelText: 'Ưu tiên'),
                          items: const [
                            DropdownMenuItem(value: 'CRITICAL', child: Text('Khẩn cấp', overflow: TextOverflow.ellipsis)),
                            DropdownMenuItem(value: 'HIGH', child: Text('Cao', overflow: TextOverflow.ellipsis)),
                            DropdownMenuItem(value: 'MEDIUM', child: Text('Trung bình', overflow: TextOverflow.ellipsis)),
                            DropdownMenuItem(value: 'LOW', child: Text('Thấp', overflow: TextOverflow.ellipsis)),
                          ],
                          onChanged: (v) => setDialogState(() => priority = v ?? priority),
                        ),
                      ),
                    ],
                  ),
                  const SizedBox(height: 12),
                  TextField(
                    controller: descCtrl,
                    maxLines: 3,
                    decoration: const InputDecoration(
                      labelText: 'Mô tả sự cố',
                    ),
                  ),
                ],
              ),
            ),
            actions: [
              TextButton(onPressed: () => Navigator.pop(ctx, false), child: const Text('Hủy')),
              FilledButton(
                onPressed: saving
                    ? null
                    : () async {
                        if (category == 'WARRANTY' && warrantyCtrl.text.trim().isEmpty) {
                          setDialogState(() => error = 'Nhập nhà cung cấp bảo hành');
                          return;
                        }
                        setDialogState(() {
                          saving = true;
                          error = null;
                        });
                        try {
                          await AuthScope.of(context).api.post('/maintenance-tickets', body: {
                            'machineId': selectedMachineId,
                            'category': category,
                            'severity': severity,
                            'priority': priority,
                            if (category == 'WARRANTY') 'warrantyProvider': warrantyCtrl.text.trim(),
                            if (descCtrl.text.trim().isNotEmpty) 'description': descCtrl.text.trim(),
                          });
                          if (ctx.mounted) Navigator.pop(ctx, true);
                        } on ApiException catch (e) {
                          setDialogState(() {
                            saving = false;
                            error = e.message;
                          });
                        }
                      },
                child: const Text('Tạo phiếu'),
              ),
            ],
          ),
        );
      },
    );

    if (created == true) {
      if (mounted) {
        showMessage(context, 'Đã tạo phiếu bảo trì');
      }
      await _load();
    }
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      backgroundColor: Colors.transparent,
      floatingActionButton: FloatingActionButton.extended(
        onPressed: _createTicketDialog,
        icon: const Icon(Icons.add),
        label: const Text('Tạo phiếu'),
      ),
      body: RefreshIndicator(
        onRefresh: _load,
        child: ListView(
          padding: const EdgeInsets.fromLTRB(16, 16, 16, 88),
          children: [
            FilterChips(
              options: const [
                ('ALL', 'Tất cả'),
                ('OPEN', 'Mới tạo'),
                ('ASSIGNED', 'Đã phân công'),
                ('IN_PROGRESS', 'Đang xử lý'),
                ('RESOLVED', 'Đã xử lý'),
                ('CLOSED', 'Đã đóng'),
              ],
              value: _statusFilter,
              onChanged: (v) {
                setState(() => _statusFilter = v);
                _load();
              },
            ),
            SwitchListTile(
              contentPadding: EdgeInsets.zero,
              title: const Text(
                'Chỉ phiếu giao cho tôi',
                style: TextStyle(fontSize: 14, fontWeight: FontWeight.w500),
              ),
              value: _onlyMine,
              onChanged: (v) {
                setState(() => _onlyMine = v);
                _load();
              },
            ),
            const SizedBox(height: 4),
            if (_loading)
              const LoadingBlock()
            else if (_error != null)
              ErrorBlock(message: _error!, onRetry: _load)
            else if (_tickets.isEmpty)
              const EmptyBlock('Không có phiếu bảo trì nào')
            else
              ..._tickets.map(_buildTicketCard),
          ],
        ),
      ),
    );
  }

  Widget _buildTicketCard(Map<String, dynamic> t) {
    final postTestResult = t['postTestResult'] as String?;
    final name = _machineNames[t['machineId']] ?? 'Máy không còn trong danh sách';
    return AppCard(
      onTap: () async {
        await Navigator.of(context).push(
          MaterialPageRoute(
            builder: (_) => TicketDetailScreen(ticketId: t['id'] as String, machineName: name),
          ),
        );
        await _load();
      },
      children: [
        CardHeader(
          t['ticketNumber'] as String? ?? 'Phiếu bảo trì',
          trailing: StatusBadge.ticketStatus(t['status'] as String?),
          chevron: true,
        ),
        const SizedBox(height: 4),
        Text('$name\n${ticketCategoryLabel(t['category'] as String?)}', style: AppTheme.secondary),
        const SizedBox(height: 10),
        Wrap(
          spacing: 8,
          runSpacing: 8,
          children: [
            StatusBadge.ticketPriority(t['priority'] as String?),
            if (postTestResult != null)
              StatusBadge(
                'Kiểm tra: ${postTestResultLabel(postTestResult).toLowerCase()}',
                tone: postTestResult == 'PASS' ? Tone.green : Tone.red,
              ),
          ],
        ),
        const SizedBox(height: 8),
        Text('Tạo lúc ${formatDateTime(t['createdAt'] as String?)}', style: AppTheme.secondary),
      ],
    );
  }
}
