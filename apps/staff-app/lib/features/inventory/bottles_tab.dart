import 'dart:convert';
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
import 'decant_screen.dart';

class BottlesTab extends StatefulWidget {
  const BottlesTab({super.key});

  @override
  State<BottlesTab> createState() => _BottlesTabState();
}

class _BottlesTabState extends State<BottlesTab> {
  bool _loading = true;
  String? _error;
  String _statusFilter = 'ALL';
  List<Map<String, dynamic>> _bottles = [];
  List<Map<String, dynamic>> _machines = [];

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    if (_loading && _bottles.isEmpty && _error == null) {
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
        api.get('/bottles', query: {
          'page': 1,
          'pageSize': 80,
          if (_statusFilter != 'ALL') 'status': _statusFilter,
        }),
        api.get('/machines', query: {'page': 1, 'pageSize': 200}),
      ]);
      if (!mounted) return;
      setState(() {
        _bottles = List<Map<String, dynamic>>.from((results[0] as Map)['items'] as List? ?? []);
        _machines = List<Map<String, dynamic>>.from((results[1] as Map)['items'] as List? ?? []);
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

  Future<void> _removeBottleFromSlotDialog() async {
    if (_machines.isEmpty) return;
    final api = AuthScope.of(context).api;
    String selectedMachineId = _machines.first['id'] as String;
    List<Map<String, dynamic>> slots = [];
    String? selectedSlotId;
    bool loadingSlots = true;
    final notesCtrl = TextEditingController();

    Future<void> loadSlots(StateSetter setDialogState, String mId) async {
      setDialogState(() => loadingSlots = true);
      try {
        final list = List<Map<String, dynamic>>.from(await api.get('/machines/$mId/slots') as List);
        final withBottle = list.where((s) => s['activeBottleId'] != null).toList();
        setDialogState(() {
          slots = withBottle;
          selectedSlotId = withBottle.isNotEmpty ? withBottle.first['id'] as String : null;
          loadingSlots = false;
        });
      } catch (_) {
        setDialogState(() => loadingSlots = false);
      }
    }

    await showDialog<void>(
      context: context,
      builder: (ctx) {
        bool initialized = false;
        bool saving = false;
        String? error;
        return StatefulBuilder(
          builder: (ctx, setDialogState) {
            if (!initialized) {
              initialized = true;
              Future.microtask(() => loadSlots(setDialogState, selectedMachineId));
            }
            return AlertDialog(
              title: const Text('Tháo chai về kho'),
              content: Column(
                mainAxisSize: MainAxisSize.min,
                children: [
                  DropdownButtonFormField<String>(
                    initialValue: selectedMachineId,
                    isExpanded: true,
                    decoration: const InputDecoration(labelText: 'Máy'),
                    items: _machines
                        .map(
                          (m) => DropdownMenuItem<String>(
                            value: m['id'] as String,
                            child: Text(machineName(m), overflow: TextOverflow.ellipsis),
                          ),
                        )
                        .toList(),
                    onChanged: (v) {
                      if (v == null) return;
                      setDialogState(() => selectedMachineId = v);
                      loadSlots(setDialogState, v);
                    },
                  ),
                  const SizedBox(height: 10),
                  if (loadingSlots)
                    const Padding(padding: EdgeInsets.all(12), child: CircularProgressIndicator())
                  else if (slots.isEmpty)
                    const Text('Máy này không có slot nào đang lắp chai.', style: AppTheme.secondary)
                  else
                    DropdownButtonFormField<String>(
                      initialValue: selectedSlotId,
                      isExpanded: true,
                      decoration: const InputDecoration(labelText: 'Slot'),
                      items: slots
                          .map(
                            (s) => DropdownMenuItem<String>(
                              value: s['id'] as String,
                              child: Text('Slot ${s['slotNumber']} · còn ${formatMl(s['estimatedRemainingMl'])}'),
                            ),
                          )
                          .toList(),
                      onChanged: (v) => setDialogState(() => selectedSlotId = v),
                    ),
                  const SizedBox(height: 10),
                  TextField(
                    controller: notesCtrl,
                    decoration: const InputDecoration(labelText: 'Ghi chú (không bắt buộc)'),
                  ),
                  if (error != null) ...[
                    const SizedBox(height: 8),
                    NoticeBox.text(error!),
                  ],
                ],
              ),
              actions: [
                TextButton(onPressed: () => Navigator.pop(ctx), child: const Text('Hủy')),
                FilledButton(
                  onPressed: (selectedSlotId == null || saving)
                      ? null
                      : () async {
                          setDialogState(() {
                            saving = true;
                            error = null;
                          });
                          try {
                            await api.delete(
                              '/slots/$selectedSlotId/bottle',
                              body: {
                                if (notesCtrl.text.trim().isNotEmpty) 'notes': notesCtrl.text.trim(),
                              },
                            );
                            if (ctx.mounted) Navigator.pop(ctx);
                            if (mounted) {
                              showMessage(context, 'Đã tháo chai về kho');
                              await _load();
                            }
                          } on ApiException catch (e) {
                            setDialogState(() {
                              saving = false;
                              error = e.message;
                            });
                          }
                        },
                  child: const Text('Tháo chai'),
                ),
              ],
            );
          },
        );
      },
    );
  }

  Future<void> _markDamaged(Map<String, dynamic> bottle) async {
    final reasonCtrl = TextEditingController();
    final photos = <PendingPhoto>[];
    final reason = await showDialog<String>(
      context: context,
      builder: (ctx) => StatefulBuilder(
        builder: (ctx, setDialogState) {
          final canContinue = reasonCtrl.text.trim().isNotEmpty && photos.isNotEmpty;
          return AlertDialog(
            title: Text('Báo hư hỏng chai ${bottle['identifier']}'),
            content: SingleChildScrollView(
              child: Column(
                mainAxisSize: MainAxisSize.min,
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  TextField(
                    controller: reasonCtrl,
                    maxLines: 2,
                    onChanged: (_) => setDialogState(() {}),
                    decoration: const InputDecoration(
                      labelText: 'Lý do hư hỏng *',
                      hintText: 'Ví dụ: Vỡ chai trong kho / Rò rỉ vòi',
                    ),
                  ),
                  const SizedBox(height: 12),
                  PhotoPickerSection(
                    label: 'Ảnh hư hỏng *',
                    photos: photos,
                    max: 3, // SHIPMENT_PHOTO_MAX_PER_KIND
                    onChanged: () => setDialogState(() {}),
                  ),
                ],
              ),
            ),
            actions: [
              TextButton(onPressed: () => Navigator.pop(ctx), child: const Text('Hủy')),
              FilledButton(
                style: AppTheme.dangerFilled,
                onPressed: canContinue
                    ? () => Navigator.pop(ctx, reasonCtrl.text.trim())
                    : null,
                child: const Text('Tiếp tục'),
              ),
            ],
          );
        },
      ),
    );
    if (reason == null || photos.isEmpty || !mounted) return;
    final reauth = await promptReauthToken(
      context,
      actionDescription: 'Nhập mật khẩu để ghi nhận chai hư hỏng.',
    );
    if (reauth == null || !mounted) return;

    try {
      await AuthScope.of(context).api.uploadForm(
            '/bottles/${bottle['id']}/mark-damaged',
            fileField: 'photos',
            files: [for (final p in photos) (name: p.name, bytes: p.bytes)],
            fields: {'payload': jsonEncode({'reason': reason})},
            reauthToken: reauth,
          );
      if (!mounted) return;
      showMessage(context, 'Đã ghi nhận chai hư hỏng');
      await _load();
    } on ApiException catch (e) {
      if (!mounted) return;
      showMessage(context, e.message, error: true);
    }
  }

  Future<void> _adjustStock(Map<String, dynamic> bottle) async {
    final mlCtrl = TextEditingController(text: '${bottle['currentEstimatedMl'] ?? 0}');
    final reasonCtrl = TextEditingController();

    final payload = await showDialog<Map<String, dynamic>>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: Text('Điều chỉnh tồn kho ${bottle['identifier']}'),
        content: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            TextField(
              controller: mlCtrl,
              keyboardType: const TextInputType.numberWithOptions(decimal: true),
              decoration: const InputDecoration(labelText: 'Dung tích thực tế (ml) *'),
            ),
            const SizedBox(height: 10),
            TextField(
              controller: reasonCtrl,
              maxLines: 2,
              decoration: const InputDecoration(
                labelText: 'Lý do điều chỉnh *',
                hintText: 'Ví dụ: Hao hụt thực tế khi kiểm tra định kỳ',
              ),
            ),
          ],
        ),
        actions: [
          TextButton(onPressed: () => Navigator.pop(ctx), child: const Text('Hủy')),
          FilledButton(
            onPressed: () {
              final ml = double.tryParse(mlCtrl.text.trim());
              if (ml == null || ml < 0 || reasonCtrl.text.trim().isEmpty) return;
              Navigator.pop(ctx, {
                'bottleId': bottle['id'],
                'afterQuantityMl': ml,
                'reason': reasonCtrl.text.trim(),
              });
            },
            child: const Text('Tiếp tục'),
          ),
        ],
      ),
    );
    if (payload == null || !mounted) return;
    final reauth = await promptReauthToken(
      context,
      actionDescription: 'Nhập mật khẩu để điều chỉnh tồn kho.',
    );
    if (reauth == null || !mounted) return;

    try {
      await AuthScope.of(context).api.post(
            '/inventory-adjustments',
            body: payload,
            reauthToken: reauth,
          );
      if (!mounted) return;
      showMessage(context, 'Đã điều chỉnh tồn kho chai');
      await _load();
    } on ApiException catch (e) {
      if (!mounted) return;
      showMessage(context, e.message, error: true);
    }
  }

  Future<void> _showHistory(Map<String, dynamic> bottle) async {
    final api = AuthScope.of(context).api;
    showModalBottomSheet<void>(
      context: context,
      isScrollControlled: true,
      builder: (ctx) => FutureBuilder<dynamic>(
        future: api.get('/bottles/${bottle['id']}/history', query: {'page': 1, 'pageSize': 50}),
        builder: (ctx, snap) {
          return DraggableScrollableSheet(
            expand: false,
            initialChildSize: 0.6,
            builder: (ctx, scrollCtrl) {
              if (snap.connectionState == ConnectionState.waiting) {
                return const Center(child: CircularProgressIndicator());
              }
              if (snap.hasError) {
                return Padding(
                  padding: const EdgeInsets.all(AppTheme.pagePad),
                  child: NoticeBox.text('${snap.error}', icon: Icons.error_outline),
                );
              }
              final items = List<Map<String, dynamic>>.from(
                (snap.data as Map<String, dynamic>)['items'] as List? ?? [],
              );
              return ListView(
                controller: scrollCtrl,
                padding: const EdgeInsets.all(16),
                children: [
                  Text('Lịch sử chai ${bottle['identifier']}', style: AppTheme.cardTitle),
                  if (items.isEmpty)
                    const Padding(
                      padding: EdgeInsets.only(top: 12),
                      child: Text('Chai này chưa có sự kiện nào', style: AppTheme.secondary),
                    ),
                  for (final e in items)
                    Padding(
                      padding: const EdgeInsets.only(top: 12),
                      child: Row(
                        children: [
                          Expanded(
                            child: Text(
                              bottleHistoryLabel(e['action'] as String?),
                              style: const TextStyle(fontSize: 14, fontWeight: FontWeight.w600),
                            ),
                          ),
                          Text(formatDateTime(e['occurredAt'] as String?), style: AppTheme.secondary),
                        ],
                      ),
                    ),
                ],
              );
            },
          );
        },
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      backgroundColor: Colors.transparent,
      body: RefreshIndicator(
        onRefresh: _load,
        child: ListView(
          padding: const EdgeInsets.all(AppTheme.pagePad),
          children: [
            Row(
              children: [
                Expanded(
                  child: FilledButton.icon(
                    onPressed: () async {
                      await Navigator.of(context).push(
                        MaterialPageRoute<void>(builder: (_) => const DecantScreen()),
                      );
                      if (mounted) await _load();
                    },
                    icon: const Icon(Icons.water_drop_outlined, size: 18),
                    label: const Text('Chiết chai'),
                  ),
                ),
                const SizedBox(width: 8),
                Expanded(
                  child: OutlinedButton.icon(
                    onPressed: _removeBottleFromSlotDialog,
                    icon: const Icon(Icons.eject_outlined, size: 18),
                    label: const Text('Tháo về kho'),
                  ),
                ),
              ],
            ),
            const SizedBox(height: 12),
            FilterChips(
              options: const [
                ('ALL', 'Tất cả'),
                ('IN_STOCK', 'Trong kho'),
                ('INSTALLED', 'Đang lắp'),
                ('LOW', 'Sắp hết'),
                ('EMPTY', 'Đã hết'),
                ('DECANTED', 'Đã chiết'),
                ('DAMAGED', 'Hư hỏng'),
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
            else if (_bottles.isEmpty)
              const EmptyBlock('Không có chai nào ở trạng thái này')
            else
              ..._bottles.map(_buildBottleCard),
          ],
        ),
      ),
    );
  }

  Widget _buildBottleCard(Map<String, dynamic> b) {
    final status = b['status'] as String?;
    // ADR-0038 mục 5: chai gốc chỉ để chiết; chai nền tảng mang tem niêm phong.
    final kind = b['kind'] == 'PLATFORM' ? 'Chai nền tảng' : 'Chai gốc';
    final seal = b['sealCode'] != null ? ' · tem ${b['sealCode']}' : '';
    return AppCard(
      children: [
        CardHeader(b['identifier'] as String? ?? '—', trailing: StatusBadge.bottle(status)),
        const SizedBox(height: 4),
        Text(
          '$kind$seal\n'
          'Còn ${formatMl(b['currentEstimatedMl'])} / ${formatMl(b['initialVolumeMl'])}'
          ' · ${b['expiresAt'] == null ? 'chưa khai hạn dùng' : 'hạn dùng ${formatDate(b['expiresAt'] as String?)}'}',
          style: AppTheme.secondary,
        ),
        const SizedBox(height: 14),
        ButtonGroup(
          children: [
            // Chỉ chai gốc còn trong kho của thương hiệu mới đem chiết được.
            if (b['kind'] == 'ORIGINAL' && status == 'IN_STOCK' && b['owner'] == 'BRAND')
              OutlinedButton(
                onPressed: () async {
                  final done = await createDecantSession(context, batchId: b['batchId'] as String?);
                  if (done && mounted) await _load();
                },
                child: const Text('Chiết'),
              ),
            OutlinedButton(onPressed: () => _showHistory(b), child: const Text('Lịch sử')),
            if (status != 'DECANTED')
              OutlinedButton(onPressed: () => _adjustStock(b), child: const Text('Điều chỉnh')),
            if (status != 'DAMAGED' && status != 'RETURNED_TO_BRAND' && status != 'DECANTED')
              OutlinedButton(
                onPressed: () => _markDamaged(b),
                style: AppTheme.dangerOutlined,
                child: const Text('Báo hỏng'),
              ),
          ],
        ),
      ],
    );
  }
}
