import 'dart:convert';
import 'package:flutter/material.dart';
import '../device_test/device_test_screen.dart';
import '../device_test/machine_test_confirmation.dart';
import '../../core/api/api_exception.dart';
import '../../core/auth/auth_scope.dart';
import '../../core/theme/app_theme.dart';
import '../../core/utils/formatters.dart';
import '../../core/widgets/common.dart';
import '../../core/widgets/sales_stops_banner.dart';
import '../../core/widgets/status_badge.dart';
import '../../core/widgets/photos.dart';
import 'open_refill_screen.dart';

class RefillWorklistTab extends StatefulWidget {
  const RefillWorklistTab({super.key});

  @override
  State<RefillWorklistTab> createState() => _RefillWorklistTabState();
}

class _RefillWorklistTabState extends State<RefillWorklistTab> {
  bool _loading = true;
  String? _error;
  List<Map<String, dynamic>> _worklist = [];
  List<Map<String, dynamic>> _sessions = [];
  List<SalesStopItem> _salesStops = [];
  List<Map<String, dynamic>> _machines = [];

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    if (_loading && _worklist.isEmpty && _sessions.isEmpty && _error == null) {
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
        api.get('/refill-worklist'),
        api.get('/refill-sessions', query: {'page': 1, 'pageSize': 50}),
        api.get('/machine-sales-stops'),
        api.get('/machines', query: {'page': 1, 'pageSize': 200}),
      ]);
      if (!mounted) return;
      setState(() {
        _worklist = List<Map<String, dynamic>>.from(
          (results[0] as Map)['items'] as List? ?? [],
        );
        _sessions = List<Map<String, dynamic>>.from(
          (results[1] as Map)['items'] as List? ?? [],
        );
        _salesStops = ((results[2] as Map)['items'] as List? ?? [])
            .map((e) => SalesStopItem.fromJson(e as Map<String, dynamic>))
            .toList();
        _machines = List<Map<String, dynamic>>.from(
          (results[3] as Map)['items'] as List? ?? [],
        );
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

  /// [work] là việc vừa bấm; không có thì nhân viên tự chọn máy và slot.
  Future<void> _openTicket([Map<String, dynamic>? work]) async {
    final opened = await Navigator.of(context).push<bool>(
      MaterialPageRoute(
        builder: (_) => OpenRefillScreen(
          machines: _machines,
          worklist: _worklist,
          work: work,
        ),
      ),
    );
    if (opened == true && mounted) await _load();
  }

  Future<void> _closeSessionDialog(Map<String, dynamic> session) async {
    final machineId = session['machineId'] as String?;
    if (machineId == null) return;
    final tested = await confirmMachineTest(
      context,
      machineId: machineId,
      contextKind: 'REFILL',
      contextId: session['id'] as String,
      title: session['machineName'] as String? ?? 'Máy nạp',
      initialSlot: session['slotNumber'] as int?,
    );
    if (!mounted || !tested) return;
    final api = AuthScope.of(context).api;
    final sessionId = session['id'] as String;
    final slotId = session['slotId'] as String?;
    final productId = session['fragranceProductId'] as String?;

    // Tìm chai gợi ý từ worklist nếu khớp slot
    Map<String, dynamic>? matchingWork;
    for (final w in _worklist) {
      if (w['slotId'] == slotId) {
        matchingWork = w;
        break;
      }
    }
    final suggestedId =
        (matchingWork?['suggestedBottle'] as Map?)?['id'] as String?;

    List<Map<String, dynamic>> eligibleBottles = [];
    String? selectedBottleId = suggestedId;
    bool loadingBottles = true;
    String? loadError;

    final checks = [false, false, false, false];
    final completionPhotos = <PendingPhoto>[];
    const checklistItems = [
      'Đã mở cửa máy an toàn, không còn khách đang dùng',
      'Đã tháo chai cũ (nếu có) và đối chiếu mã chai',
      'Đã lắp chai mới đúng khớp nối, kiểm tra không rò rỉ',
      'Đã đóng kín cửa máy và kiểm tra đèn sẵn sàng',
    ];
    final notesCtrl = TextEditingController();
    // ADR-0038 mục 5.5: gõ mã trên tem niêm phong của chai sắp lắp và xác nhận tem còn nguyên vẹn.
    final sealCtrl = TextEditingController();
    bool sealIntact = false;
    bool dialogOpen = true;

    Future<void> fetchEligibleBottles(StateSetter setDialogState) async {
      try {
        final results = await Future.wait([
          api.get(
            '/bottles',
            query: {
              'page': 1,
              'pageSize': 200,
              'status': 'IN_STOCK',
              'kind': 'PLATFORM',
              'fragranceProductId': ?productId,
            },
          ),
          api.get(
            '/inventory-batches',
            query: {
              'page': 1,
              'pageSize': 200,
              'authenticityStatus': 'APPROVED',
            },
          ),
        ]);
        final bottleItems = List<Map<String, dynamic>>.from(
          (results[0] as Map)['items'] as List? ?? [],
        );
        final batchItems = List<Map<String, dynamic>>.from(
          (results[1] as Map)['items'] as List? ?? [],
        );
        final approvedBatchIds = batchItems
            .map((b) => b['id'] as String)
            .toSet();
        final now = DateTime.now();

        final filtered =
            bottleItems.where((b) {
              if (b['status'] != 'IN_STOCK') return false;
              // Chai gốc chỉ để chiết, không lắp lên máy (FR-INV-41).
              if (b['kind'] != 'PLATFORM') return false;
              if (!approvedBatchIds.contains(b['batchId'])) return false;
              // Loại bỏ chai đã qua sử dụng (từng lắp vào máy / tháo ra / đã tiêu hao dung tích)
              if (b['installedAt'] != null || b['removedAt'] != null) {
                return false;
              }
              final currentMl =
                  double.tryParse('${b['currentEstimatedMl'] ?? ''}') ?? 0;
              final initialMl = double.tryParse(
                '${b['initialVolumeMl'] ?? ''}',
              );
              if (currentMl <= 0) return false;
              if (initialMl != null && currentMl < initialMl) return false;
              // Loại bỏ chai đã hết hạn
              final exp = b['expiresAt'] as String?;
              if (exp != null) {
                final dt = DateTime.tryParse(exp);
                if (dt != null && !dt.isAfter(now)) return false;
              }
              return true;
            }).toList()..sort((a, b) {
              final ea = a['expiresAt'] as String?;
              final eb = b['expiresAt'] as String?;
              if (ea == null && eb == null) return 0;
              if (ea == null) return 1;
              if (eb == null) return -1;
              return ea.compareTo(eb);
            });

        if (!dialogOpen) return;
        setDialogState(() {
          eligibleBottles = filtered;
          if (selectedBottleId == null ||
              !filtered.any((b) => b['id'] == selectedBottleId)) {
            selectedBottleId = filtered.isNotEmpty
                ? filtered.first['id'] as String
                : null;
          }
          loadingBottles = false;
        });
      } on ApiException catch (e) {
        if (!dialogOpen) return;
        setDialogState(() {
          loadError = e.message;
          loadingBottles = false;
        });
      }
    }

    final ok = await showDialog<bool>(
      context: context,
      barrierDismissible: false,
      builder: (ctx) {
        bool initialized = false;
        bool saving = false;
        String? submitError;
        return StatefulBuilder(
          builder: (ctx, setDialogState) {
            if (!initialized) {
              initialized = true;
              Future.microtask(() => fetchEligibleBottles(setDialogState));
            }
            final allChecked =
                checks.every((c) => c) &&
                sealIntact &&
                sealCtrl.text.trim().isNotEmpty &&
                completionPhotos.isNotEmpty;
            return PopScope(
              canPop: !saving,
              child: AlertDialog(
                title: const Text('Lắp chai mới'),
                content: SingleChildScrollView(
                  child: Column(
                    mainAxisSize: MainAxisSize.min,
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      if (loadingBottles)
                        const Center(
                          child: Padding(
                            padding: EdgeInsets.all(12),
                            child: CircularProgressIndicator(),
                          ),
                        )
                      else if (loadError != null)
                        NoticeBox.text(loadError!)
                      else if (eligibleBottles.isEmpty)
                        NoticeBox.text(
                          'Kho chưa có chai lắp được. Cần chai nền tảng đã chiết, dán tem, còn hạn và thuộc lô đã duyệt giấy tờ.',
                          icon: Icons.error_outline,
                        )
                      else
                        DropdownButtonFormField<String>(
                          initialValue: selectedBottleId,
                          isExpanded: true,
                          decoration: const InputDecoration(
                            labelText: 'Chai mới *',
                          ),
                          items: eligibleBottles.map((b) {
                            final exp = b['expiresAt'] as String?;
                            return DropdownMenuItem<String>(
                              value: b['id'] as String,
                              child: Text(
                                '${b['identifier']} · ${formatMl(b['currentEstimatedMl'])}${exp != null ? ' · hạn ${formatDate(exp)}' : ''}',
                                overflow: TextOverflow.ellipsis,
                              ),
                            );
                          }).toList(),
                          onChanged: (v) =>
                              setDialogState(() => selectedBottleId = v),
                        ),
                      const SizedBox(height: 12),
                      const Text(
                        'Các bước đã làm',
                        style: TextStyle(
                          fontSize: 14,
                          fontWeight: FontWeight.w700,
                        ),
                      ),
                      for (int i = 0; i < checklistItems.length; i++)
                        CheckboxListTile(
                          controlAffinity: ListTileControlAffinity.leading,
                          contentPadding: EdgeInsets.zero,
                          dense: true,
                          value: checks[i],
                          title: Text(
                            checklistItems[i],
                            style: const TextStyle(fontSize: 13),
                          ),
                          onChanged: (v) =>
                              setDialogState(() => checks[i] = v ?? false),
                        ),
                      const SizedBox(height: 8),
                      TextField(
                        controller: sealCtrl,
                        textCapitalization: TextCapitalization.characters,
                        autocorrect: false,
                        maxLength: 32,
                        onChanged: (_) => setDialogState(() {}),
                        decoration: const InputDecoration(
                          labelText: 'Mã tem trên nắp chai *',
                          hintText: 'XXXXX-XXXXX',
                          counterText: '',
                        ),
                      ),
                      CheckboxListTile(
                        controlAffinity: ListTileControlAffinity.leading,
                        contentPadding: EdgeInsets.zero,
                        dense: true,
                        value: sealIntact,
                        title: const Text(
                          'Tem còn nguyên vẹn, không có chữ VOID',
                          style: TextStyle(fontSize: 13),
                        ),
                        subtitle: const Text(
                          'Tem rách hoặc hiện VOID thì không lắp, báo hỏng chai đó.',
                          style: AppTheme.secondary,
                        ),
                        onChanged: (v) =>
                            setDialogState(() => sealIntact = v ?? false),
                      ),
                      const SizedBox(height: 8),
                      PhotoPickerSection(
                        label:
                            'Ảnh chứng minh đã nạp * (1–3 ảnh, tối đa 5 MB/ảnh)',
                        photos: completionPhotos,
                        max: 3,
                        enabled: !saving,
                        onChanged: () => setDialogState(() {}),
                      ),
                      const SizedBox(height: 8),
                      TextField(
                        controller: notesCtrl,
                        maxLines: 2,
                        decoration: const InputDecoration(
                          labelText: 'Ghi chú (không bắt buộc)',
                        ),
                      ),
                      if (submitError != null) ...[
                        const SizedBox(height: 8),
                        NoticeBox.text(submitError!),
                      ],
                    ],
                  ),
                ),
                actions: [
                  TextButton(
                    onPressed: saving ? null : () => Navigator.pop(ctx, false),
                    child: const Text('Hủy'),
                  ),
                  FilledButton(
                    onPressed:
                        (selectedBottleId == null || !allChecked || saving)
                        ? null
                        : () async {
                            setDialogState(() {
                              saving = true;
                              submitError = null;
                            });
                            try {
                              await api.uploadForm(
                                '/refill-sessions/$sessionId/close',
                                fileField: 'photos',
                                files: completionPhotos
                                    .map((p) => (name: p.name, bytes: p.bytes))
                                    .toList(),
                                fields: {
                                  'payload': jsonEncode({
                                    'newBottleId': selectedBottleId,
                                    'checklistCompleted': true,
                                    'machineTestConfirmed': true,
                                    'sealCode': sealCtrl.text.trim(),
                                    'sealIntact': true,
                                    if (notesCtrl.text.trim().isNotEmpty)
                                      'notes': notesCtrl.text.trim(),
                                  }),
                                },
                              );
                              if (ctx.mounted) Navigator.pop(ctx, true);
                            } on ApiException catch (e) {
                              if (!ctx.mounted) return;
                              setDialogState(() {
                                saving = false;
                                submitError = e.message;
                              });
                            }
                          },
                    child: const Text('Lắp chai và mở bán'),
                  ),
                ],
              ),
            );
          },
        );
      },
    );
    dialogOpen = false;

    if (ok == true) {
      if (mounted) {
        showMessage(context, 'Đã lắp chai mới. Máy bán trở lại.');
      }
      await _load();
    }
  }

  Future<void> _cancelSessionDialog(String sessionId) async {
    final ctrl = TextEditingController();
    final reason = await showDialog<String>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: const Text('Hủy phiếu nạp'),
        content: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            const Text(
              'Chai cũ giữ nguyên trên máy và máy nhận đơn trở lại ngay.',
              style: AppTheme.secondary,
            ),
            const SizedBox(height: 10),
            TextField(
              controller: ctrl,
              maxLines: 2,
              decoration: const InputDecoration(
                labelText: 'Lý do hủy *',
                hintText: 'Ví dụ: quên mang chai thay thế',
              ),
            ),
          ],
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(ctx),
            child: const Text('Đóng'),
          ),
          FilledButton(
            style: AppTheme.dangerFilled,
            onPressed: () {
              if (ctrl.text.trim().isEmpty) return;
              Navigator.pop(ctx, ctrl.text.trim());
            },
            child: const Text('Hủy phiếu nạp'),
          ),
        ],
      ),
    );
    if (reason == null || !mounted) return;
    try {
      await AuthScope.of(context).api.post(
        '/refill-sessions/$sessionId/cancel',
        body: {'reason': reason},
      );
      if (!mounted) return;
      showMessage(context, 'Đã hủy phiếu nạp. Máy bán trở lại.');
      await _load();
    } on ApiException catch (e) {
      if (!mounted) return;
      showMessage(context, e.message, error: true);
    }
  }

  @override
  Widget build(BuildContext context) {
    final openSessions = _sessions
        .where((s) => s['status'] == 'STARTED')
        .toList();
    final history = _sessions
        .where((s) => s['status'] != 'STARTED')
        .take(10)
        .toList();

    return RefreshIndicator(
      onRefresh: _load,
      child: ListView(
        padding: const EdgeInsets.all(AppTheme.pagePad),
        children: [
          SalesStopsBanner(items: _salesStops),
          if (_loading)
            const LoadingBlock()
          else if (_error != null)
            ErrorBlock(message: _error!, onRetry: _load)
          else ...[
            SizedBox(
              width: double.infinity,
              child: FilledButton.icon(
                onPressed: () => _openTicket(),
                icon: const Icon(Icons.add, size: 18),
                label: const Text('Mở phiếu nạp'),
              ),
            ),
            const SizedBox(height: 16),
            if (openSessions.isNotEmpty) ...[
              const SectionTitle('Phiếu đang mở'),
              ...openSessions.map(_buildOpenSessionCard),
            ],
            const SectionTitle('Việc cần nạp'),
            if (_worklist.isEmpty)
              const EmptyBlock('Không có slot nào cần nạp')
            else
              ..._worklist.map(_buildWorkCard),
            if (history.isNotEmpty) ...[
              const SectionTitle('Phiếu gần đây'),
              ...history.map(_buildHistoryCard),
            ],
          ],
        ],
      ),
    );
  }

  /// Tiêu đề phiếu nạp: tên máy và số slot.
  String _sessionTitle(Map<String, dynamic> session) {
    var name = 'Máy';
    for (final m in _machines) {
      if (m['id'] == session['machineId']) name = machineName(m);
    }
    final slotNumber = session['slotNumber'];
    return slotNumber == null ? name : '$name · Slot $slotNumber';
  }

  Widget _buildOpenSessionCard(Map<String, dynamic> s) {
    return AppCard(
      children: [
        CardHeader(
          _sessionTitle(s),
          trailing: StatusBadge.refillSession('STARTED'),
        ),
        const SizedBox(height: 4),
        if (s['productName'] != null)
          InfoRow('Sản phẩm', s['productName'] as String),
        InfoRow('Mở lúc', formatDateTime(s['startedAt'] as String?)),
        const SizedBox(height: 14),
        if (s['machineId'] is String &&
            (AuthScope.of(context).user?.hasPermission('machine.test') ??
                false)) ...[
          SizedBox(
            width: double.infinity,
            child: OutlinedButton.icon(
              icon: const Icon(Icons.science_outlined, size: 18),
              label: const Text('TEST thiết bị'),
              onPressed: () async {
                await openDeviceTest(
                  context,
                  machineId: s['machineId'] as String,
                  title: _sessionTitle(s),
                  contextKind: 'REFILL',
                  contextId: s['id'] as String,
                  initialSlot: (s['slotNumber'] as int?) ?? 1,
                );
                if (mounted) await _load();
              },
            ),
          ),
          const SizedBox(height: 8),
        ],
        Row(
          children: [
            Expanded(
              child: OutlinedButton(
                onPressed: () => _cancelSessionDialog(s['id'] as String),
                style: AppTheme.dangerOutlined,
                child: const Text('Hủy phiếu'),
              ),
            ),
            const SizedBox(width: 8),
            Expanded(
              child: FilledButton(
                onPressed: () => _closeSessionDialog(s),
                child: const Text('Đã nạp xong — Test máy'),
              ),
            ),
          ],
        ),
      ],
    );
  }

  Widget _buildWorkCard(Map<String, dynamic> w) {
    final blocker = w['blocker'] as String?;
    final suggested = w['suggestedBottle'] as Map<String, dynamic>?;
    final sprays = w['estimatedRemainingSprays'];
    // Slot đã có phiếu mở thì bấm vào là làm tiếp phiếu đó.
    final openSession = _sessions
        .where((s) => s['id'] == w['openRefillSessionId'])
        .firstOrNull;

    return AppCard(
      onTap: () => openSession == null
          ? _openTicket(w)
          : _closeSessionDialog(openSession),
      children: [
        CardHeader(
          '${w['machineName']} · Slot ${w['slotNumber']}',
          trailing: StatusBadge.refillWork(w['kind'] as String?),
          chevron: true,
        ),
        const SizedBox(height: 4),
        InfoRow(
          'Địa điểm',
          '${w['locationName'] ?? '—'} (${w['machineSerial'] ?? '—'})',
        ),
        InfoRow('Thương hiệu', w['brandName'] as String? ?? '—'),
        InfoRow('Sản phẩm', w['productName'] as String? ?? 'Chưa gán sản phẩm'),
        if (sprays != null)
          InfoRow('Còn trên máy', '${formatNumber(sprays)} lượt xịt'),
        if (w['scheduledAt'] != null)
          InfoRow('Lịch hẹn', formatDateTime(w['scheduledAt'] as String?)),
        if (suggested != null)
          InfoRow(
            'Chai gợi ý',
            '${suggested['identifier']} · ${formatMl(suggested['currentEstimatedMl'])}'
                '\nKho có ${w['availableBottleCount'] ?? 0} chai lắp được',
          ),
        if (blocker != null) ...[
          const SizedBox(height: 12),
          NoticeBox.text(
            refillBlockerLabel(blocker),
            tone: Tone.gold,
            icon: Icons.error_outline,
          ),
        ] else if (openSession != null) ...[
          const SizedBox(height: 12),
          NoticeBox.text(
            'Đang có phiếu mở. Bấm để lắp chai mới.',
            tone: Tone.blue,
            icon: Icons.info_outline,
          ),
        ],
      ],
    );
  }

  Widget _buildHistoryCard(Map<String, dynamic> s) {
    return AppCard(
      children: [
        CardHeader(
          _sessionTitle(s),
          trailing: StatusBadge.refillSession(s['status'] as String?),
        ),
        const SizedBox(height: 4),
        Text(
          'Mở lúc ${formatDateTime(s['startedAt'] as String?)}',
          style: AppTheme.secondary,
        ),
        if (s['notes'] != null)
          Text('${s['notes']}', style: AppTheme.secondary),
        if ((s['completionPhotoUrls'] as List?)?.isNotEmpty ?? false) ...[
          const SizedBox(height: 8),
          const Text('Ảnh chứng minh đã nạp', style: AppTheme.secondary),
          const SizedBox(height: 6),
          PhotoStrip(List<String>.from(s['completionPhotoUrls'] as List)),
        ],
        if (s['sameDecanterAndInstaller'] == true) ...[
          const SizedBox(height: 8),
          const StatusBadge('Cùng người chiết và lắp', tone: Tone.orange),
        ],
      ],
    );
  }
}
