import 'package:flutter/material.dart';
import '../device_test/device_test_screen.dart';
import '../device_test/machine_test_confirmation.dart';
import 'package:image_picker/image_picker.dart';
import '../../core/api/api_exception.dart';
import '../../core/auth/auth_scope.dart';
import '../../core/theme/app_theme.dart';
import '../../core/utils/formatters.dart';
import '../../core/widgets/common.dart';
import '../../core/widgets/photos.dart';
import '../../core/widgets/status_badge.dart';

class TicketDetailScreen extends StatefulWidget {
  final String ticketId;
  final String machineName;

  const TicketDetailScreen({
    super.key,
    required this.ticketId,
    required this.machineName,
  });

  @override
  State<TicketDetailScreen> createState() => _TicketDetailScreenState();
}

class _TicketDetailScreenState extends State<TicketDetailScreen> {
  bool _loading = true;
  bool _uploadingPhoto = false;
  String? _error;
  Map<String, dynamic>? _ticket;
  List<Map<String, dynamic>> _activities = [];

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    if (_loading && _ticket == null && _error == null) {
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
        api.get('/maintenance-tickets/${widget.ticketId}'),
        api.get('/maintenance-tickets/${widget.ticketId}/activities'),
      ]);
      if (!mounted) return;
      setState(() {
        _ticket = results[0] as Map<String, dynamic>;
        _activities = List<Map<String, dynamic>>.from(
          results[1] as List? ?? [],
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

  Future<void> _takeOver() async {
    final auth = AuthScope.of(context);
    if (auth.user == null) return;
    try {
      await auth.api.post(
        '/maintenance-tickets/${widget.ticketId}/assign',
        body: {'assignedTo': auth.user!.id},
      );
      if (!mounted) return;
      showMessage(context, 'Đã nhận xử lý phiếu bảo trì');
      await _load();
    } on ApiException catch (e) {
      if (!mounted) return;
      showMessage(context, e.message, error: true);
    }
  }

  Future<void> _startTicket() async {
    try {
      await AuthScope.of(
        context,
      ).api.post('/maintenance-tickets/${widget.ticketId}/start');
      if (!mounted) return;
      showMessage(
        context,
        'Đã mở phiếu. Máy phục vụ nốt khách đã trả tiền rồi vào bảo trì.',
      );
      await _load();
    } on ApiException catch (e) {
      if (!mounted) return;
      showMessage(context, e.message, error: true);
    }
  }

  /// Tải ảnh SAU khi đã lưu kết quả. Ảnh lỗi thì chỉ báo, không ném lỗi: nếu pop-up còn mở, bấm lưu lại
  /// sẽ gửi kết quả lần hai. Nhân viên tải lại ảnh trong chi tiết phiếu.
  Future<void> _uploadPendingPhotos(
    List<PendingPhoto> photos,
    String notes,
  ) async {
    if (photos.isEmpty) return;
    final api = AuthScope.of(context).api;
    final messenger = ScaffoldMessenger.of(context);
    try {
      for (final p in photos) {
        await api.uploadFile(
          '/maintenance-tickets/${widget.ticketId}/evidence',
          fieldName: 'file',
          bytes: p.bytes,
          filename: p.name,
          query: {'notes': notes},
        );
      }
    } on ApiException catch (e) {
      messenger.showSnackBar(
        SnackBar(
          content: Text(
            'Đã lưu kết quả, nhưng có ảnh chưa tải lên được. ${e.message}',
          ),
          backgroundColor: AppTheme.danger,
        ),
      );
    }
  }

  Future<void> _pickAndUploadSingleEvidence() async {
    final source = await showModalBottomSheet<ImageSource>(
      context: context,
      builder: (ctx) => SafeArea(
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            ListTile(
              leading: const Icon(Icons.camera_alt_outlined),
              title: const Text('Chụp ảnh mới'),
              onTap: () => Navigator.pop(ctx, ImageSource.camera),
            ),
            ListTile(
              leading: const Icon(Icons.photo_library_outlined),
              title: const Text('Chọn ảnh từ thư viện'),
              onTap: () => Navigator.pop(ctx, ImageSource.gallery),
            ),
          ],
        ),
      ),
    );
    if (source == null || !mounted) return;
    final photo = await pickPhoto(source);
    if (photo == null || !mounted) return;

    setState(() => _uploadingPhoto = true);
    try {
      await AuthScope.of(context).api.uploadFile(
        '/maintenance-tickets/${widget.ticketId}/evidence',
        fieldName: 'file',
        bytes: photo.bytes,
        filename: photo.name,
      );
      if (!mounted) return;
      showMessage(context, 'Đã thêm ảnh bằng chứng');
      await _load();
    } on ApiException catch (e) {
      if (!mounted) return;
      showMessage(context, e.message, error: true);
    } finally {
      if (mounted) setState(() => _uploadingPhoto = false);
    }
  }

  Future<void> _openResolveDialog() async {
    final diagCtrl = TextEditingController(
      text: _ticket?['diagnosis'] as String? ?? '',
    );
    final actionCtrl = TextEditingController(
      text: _ticket?['correctiveAction'] as String? ?? '',
    );
    final partsCtrl = TextEditingController(
      text: (_ticket?['replacementParts'] as List?)?.join(', ') ?? '',
    );
    final pendingPhotos = <PendingPhoto>[];

    final ok = await showDialog<bool>(
      context: context,
      builder: (ctx) {
        bool saving = false;
        String? error;
        return StatefulBuilder(
          builder: (ctx, setDialogState) => AlertDialog(
            title: const Text('Ghi kết quả xử lý'),
            content: SingleChildScrollView(
              child: Column(
                mainAxisSize: MainAxisSize.min,
                children: [
                  if (error != null)
                    Padding(
                      padding: const EdgeInsets.only(bottom: 10),
                      child: NoticeBox.text(error!),
                    ),
                  TextField(
                    controller: diagCtrl,
                    maxLines: 2,
                    decoration: const InputDecoration(
                      labelText: 'Nguyên nhân *',
                      hintText: 'Ví dụ: Nghẹt đầu vòi phun slot 2',
                    ),
                  ),
                  const SizedBox(height: 12),
                  TextField(
                    controller: actionCtrl,
                    maxLines: 2,
                    decoration: const InputDecoration(
                      labelText: 'Cách xử lý *',
                      hintText: 'Ví dụ: Thay van phun mới và sục rửa ống dẫn',
                    ),
                  ),
                  const SizedBox(height: 12),
                  TextField(
                    controller: partsCtrl,
                    decoration: const InputDecoration(
                      labelText: 'Linh kiện đã thay (cách nhau dấu phẩy)',
                      hintText: 'Ví dụ: Van phun v2, Gioăng cao su',
                    ),
                  ),
                  const SizedBox(height: 12),
                  PhotoPickerSection(
                    label: 'Ảnh bằng chứng xử lý (không bắt buộc)',
                    photos: pendingPhotos,
                    onChanged: () => setDialogState(() {}),
                  ),
                ],
              ),
            ),
            actions: [
              TextButton(
                onPressed: () => Navigator.pop(ctx, false),
                child: const Text('Hủy'),
              ),
              FilledButton(
                onPressed: saving
                    ? null
                    : () async {
                        if (diagCtrl.text.trim().isEmpty ||
                            actionCtrl.text.trim().isEmpty) {
                          setDialogState(
                            () => error = 'Nhập đủ nguyên nhân và cách xử lý',
                          );
                          return;
                        }
                        setDialogState(() {
                          saving = true;
                          error = null;
                        });
                        try {
                          final parts = partsCtrl.text
                              .split(',')
                              .map((e) => e.trim())
                              .where((e) => e.isNotEmpty)
                              .toList();
                          await AuthScope.of(context).api.post(
                            '/maintenance-tickets/${widget.ticketId}/resolve',
                            body: {
                              'diagnosis': diagCtrl.text.trim(),
                              'correctiveAction': actionCtrl.text.trim(),
                              if (parts.isNotEmpty) 'replacementParts': parts,
                            },
                          );
                          await _uploadPendingPhotos(
                            pendingPhotos,
                            'Ảnh bằng chứng xử lý bảo trì',
                          );
                          if (ctx.mounted) Navigator.pop(ctx, true);
                        } on ApiException catch (e) {
                          setDialogState(() {
                            saving = false;
                            error = e.message;
                          });
                        }
                      },
                child: const Text('Lưu kết quả'),
              ),
            ],
          ),
        );
      },
    );

    if (ok == true) {
      if (mounted) {
        showMessage(context, 'Đã ghi nhận kết quả xử lý');
      }
      await _load();
      if (mounted) await _openPostTestDialog();
    }
  }

  Future<void> _openPostTestDialog() async {
    final machineId = _ticket?['machineId'] as String?;
    if (machineId == null || _ticket?['correctiveAction'] == null) return;
    final tested = await confirmMachineTest(
      context,
      machineId: machineId,
      contextKind: 'MAINTENANCE',
      contextId: widget.ticketId,
      title: widget.machineName,
    );
    if (!mounted || !tested) return;
    final checks = [false, false, false, false];
    const labels = [
      'Nguồn điện và kết nối mạng ổn định',
      'Khoang máy khô ráo, cửa đóng kín',
      'Kiểm tra áp suất và xịt thử đạt chuẩn',
      'Vệ sinh đầu vòi xịt và khu vực xung quanh',
    ];
    String result = 'PASS';
    final notesCtrl = TextEditingController();
    final pendingPhotos = <PendingPhoto>[];

    final ok = await showDialog<bool>(
      context: context,
      builder: (ctx) {
        bool saving = false;
        String? error;
        return StatefulBuilder(
          builder: (ctx, setDialogState) {
            final allChecked = checks.every((c) => c);
            return AlertDialog(
              title: const Text('Kiểm tra sau bảo trì'),
              content: SingleChildScrollView(
                child: Column(
                  mainAxisSize: MainAxisSize.min,
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    const Text(
                      'Làm đủ các bước này thì máy mới bán lại được.',
                      style: AppTheme.secondary,
                    ),
                    const SizedBox(height: 8),
                    for (int i = 0; i < labels.length; i++)
                      CheckboxListTile(
                        controlAffinity: ListTileControlAffinity.leading,
                        contentPadding: EdgeInsets.zero,
                        dense: true,
                        value: checks[i],
                        title: Text(
                          labels[i],
                          style: const TextStyle(fontSize: 13),
                        ),
                        onChanged: (v) =>
                            setDialogState(() => checks[i] = v ?? false),
                      ),
                    const SizedBox(height: 10),
                    DropdownButtonFormField<String>(
                      initialValue: result,
                      isExpanded: true,
                      decoration: const InputDecoration(
                        labelText: 'Kết quả kiểm tra',
                      ),
                      items: const [
                        DropdownMenuItem(
                          value: 'PASS',
                          child: Text('Đạt, máy bán lại được'),
                        ),
                        DropdownMenuItem(
                          value: 'FAIL',
                          child: Text('Không đạt, cần sửa tiếp'),
                        ),
                      ],
                      onChanged: (v) =>
                          setDialogState(() => result = v ?? 'PASS'),
                    ),
                    const SizedBox(height: 10),
                    TextField(
                      controller: notesCtrl,
                      maxLines: 2,
                      decoration: const InputDecoration(
                        labelText: 'Ghi chú kiểm tra (không bắt buộc)',
                      ),
                    ),
                    const SizedBox(height: 12),
                    PhotoPickerSection(
                      label: 'Ảnh bằng chứng hoàn thành (không bắt buộc)',
                      photos: pendingPhotos,
                      onChanged: () => setDialogState(() {}),
                    ),
                    if (error != null) ...[
                      const SizedBox(height: 8),
                      NoticeBox.text(error!),
                    ],
                  ],
                ),
              ),
              actions: [
                TextButton(
                  onPressed: () => Navigator.pop(ctx, false),
                  child: const Text('Hủy'),
                ),
                FilledButton(
                  onPressed: (!allChecked || saving)
                      ? null
                      : () async {
                          setDialogState(() {
                            saving = true;
                            error = null;
                          });
                          try {
                            await AuthScope.of(context).api.post(
                              '/maintenance-tickets/${widget.ticketId}/post-test',
                              body: {
                                'checklistCompleted': true,
                                'machineTestConfirmed': true,
                                'result': result,
                                if (notesCtrl.text.trim().isNotEmpty)
                                  'notes': notesCtrl.text.trim(),
                              },
                            );
                            await _uploadPendingPhotos(
                              pendingPhotos,
                              'Ảnh bằng chứng kiểm tra sau bảo trì',
                            );
                            if (ctx.mounted) Navigator.pop(ctx, true);
                          } on ApiException catch (e) {
                            setDialogState(() {
                              saving = false;
                              error = e.message;
                            });
                          }
                        },
                  child: const Text('Gửi kết quả'),
                ),
              ],
            );
          },
        );
      },
    );

    if (ok == true) {
      if (mounted) {
        showMessage(context, 'Đã ghi kết quả kiểm tra');
      }
      await _load();
    }
  }

  @override
  Widget build(BuildContext context) {
    final t = _ticket;
    return Scaffold(
      appBar: AppBar(
        title: Text(t?['ticketNumber'] as String? ?? 'Phiếu bảo trì'),
      ),
      body: RefreshIndicator(
        onRefresh: _load,
        child: ListView(
          padding: const EdgeInsets.all(AppTheme.pagePad),
          children: [
            if (_loading)
              const LoadingBlock()
            else if (_error != null)
              ErrorBlock(message: _error!, onRetry: _load)
            else if (t != null) ...[
              _buildSummary(t),
              if (t['status'] != 'CLOSED') _buildActions(t),
              _buildEvidenceCard(),
              _buildActivities(),
            ],
          ],
        ),
      ),
    );
  }

  Widget _buildSummary(Map<String, dynamic> t) {
    final parts = t['replacementParts'] as List? ?? const [];
    final postTest = t['postTestResult'] as String?;
    return AppCard(
      children: [
        Wrap(
          spacing: 8,
          runSpacing: 8,
          children: [
            StatusBadge.ticketStatus(t['status'] as String?),
            StatusBadge.ticketPriority(t['priority'] as String?),
          ],
        ),
        const SizedBox(height: 8),
        InfoRow('Máy', widget.machineName),
        InfoRow('Nhóm sự cố', ticketCategoryLabel(t['category'] as String?)),
        InfoRow('Mức độ', severityLabel(t['severity'] as String?)),
        InfoRow('Tạo lúc', formatDateTime(t['createdAt'] as String?)),
        InfoRow('Hạn xử lý', formatDateTime(t['dueAt'] as String?)),
        if (t['warrantyProvider'] != null)
          InfoRow('Bảo hành', t['warrantyProvider'] as String),
        if (t['diagnosis'] != null)
          InfoRow('Nguyên nhân', t['diagnosis'] as String),
        if (t['correctiveAction'] != null)
          InfoRow('Cách xử lý', t['correctiveAction'] as String),
        if (parts.isNotEmpty) InfoRow('Linh kiện thay', parts.join(', ')),
        if (postTest != null)
          InfoRow('Kiểm tra sau sửa', postTestResultLabel(postTest)),
      ],
    );
  }

  /// Bước kế tiếp của phiếu là nút đen, các việc khác là nút viền.
  Widget _buildActions(Map<String, dynamic> t) {
    final status = t['status'] as String?;
    final canStart =
        status == 'OPEN' ||
        status == 'ASSIGNED' ||
        status == 'REOPENED' ||
        status == 'WAITING_PART';
    final canPostTest =
        t['correctiveAction'] != null &&
        (status == 'POST_TEST' || status == 'RESOLVED');
    final isMine = t['assignedTo'] == AuthScope.of(context).user?.id;

    Widget action(
      String label,
      VoidCallback onPressed, {
      bool primary = false,
    }) => Padding(
      padding: const EdgeInsets.only(top: 8),
      child: primary
          ? FilledButton(onPressed: onPressed, child: Text(label))
          : OutlinedButton(onPressed: onPressed, child: Text(label)),
    );

    return AppCard(
      align: CrossAxisAlignment.stretch,
      children: [
        const Text('Xử lý', style: AppTheme.cardTitle),
        const SizedBox(height: 4),
        if (canStart) action('Mở phiếu tại máy', _startTicket, primary: true),
        if ((status == 'IN_PROGRESS' || status == 'POST_TEST') &&
            t['machineId'] is String &&
            (AuthScope.of(context).user?.hasPermission('machine.test') ??
                false))
          action('TEST thiết bị', () async {
            await openDeviceTest(
              context,
              machineId: t['machineId'] as String,
              title: widget.machineName,
              contextKind: 'MAINTENANCE',
              contextId: widget.ticketId,
            );
            if (mounted) await _load();
          }),
        if (canPostTest)
          action(
            'Test máy & checklist',
            _openPostTestDialog,
            primary: !canStart,
          ),
        if (status == 'IN_PROGRESS' || status == 'POST_TEST')
          action(
            'Ghi kết quả xử lý',
            _openResolveDialog,
            primary: !canPostTest,
          ),
        if (!isMine &&
            (AuthScope.of(context).user?.isSuperAdmin ?? false) &&
            status != 'CLOSED' &&
            status != 'RESOLVED')
          action('Nhận xử lý phiếu này', _takeOver),
        Padding(
          padding: const EdgeInsets.only(top: 8),
          child: OutlinedButton(
            onPressed: _uploadingPhoto ? null : _pickAndUploadSingleEvidence,
            child: _uploadingPhoto
                ? const ButtonSpinner(color: AppTheme.ink)
                : const Text('Thêm ảnh bằng chứng'),
          ),
        ),
      ],
    );
  }

  Widget _buildActivities() {
    return AppCard(
      children: [
        const Text('Nhật ký', style: AppTheme.cardTitle),
        if (_activities.isEmpty)
          const Padding(
            padding: EdgeInsets.only(top: 8),
            child: Text('Chưa có hoạt động nào', style: AppTheme.secondary),
          ),
        for (final act in _activities) _buildActivity(act),
      ],
    );
  }

  Widget _buildActivity(Map<String, dynamic> act) {
    final notes = act['notes'] as String? ?? '';
    return Padding(
      padding: const EdgeInsets.only(top: 12),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          const Padding(
            padding: EdgeInsets.only(top: 6),
            child: Icon(Icons.circle, size: 8, color: AppTheme.ink),
          ),
          const SizedBox(width: 10),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  maintenanceActivityLabel(act['activityType'] as String?),
                  style: const TextStyle(
                    fontSize: 14,
                    height: 1.4,
                    fontWeight: FontWeight.w600,
                  ),
                ),
                if (notes.isNotEmpty) Text(notes, style: AppTheme.secondary),
                Text(
                  formatDateTime(act['createdAt'] as String?),
                  style: AppTheme.secondary,
                ),
              ],
            ),
          ),
        ],
      ),
    );
  }

  Widget _buildEvidenceCard() {
    final api = AuthScope.of(context).api;
    final urls = [
      for (final act in _activities)
        for (final att in act['attachments'] as List? ?? const [])
          if (att is Map && att['url'] is String)
            api.resolveMediaUrl(att['url'] as String),
    ];
    return AppCard(
      children: [
        const Text('Ảnh bằng chứng', style: AppTheme.cardTitle),
        const SizedBox(height: 10),
        if (urls.isEmpty)
          const Text('Chưa có ảnh nào', style: AppTheme.secondary)
        else
          PhotoStrip(urls),
      ],
    );
  }
}
