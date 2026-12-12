import 'dart:async';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import '../../core/auth/auth_scope.dart';
import '../../core/widgets/reauth_dialog.dart';
import '../../core/utils/formatters.dart';
import '../../core/theme/app_theme.dart';
import '../../core/widgets/common.dart';
import '../../core/widgets/status_badge.dart';
import 'device_test_controller.dart';

Future<void> openDeviceTest(
  BuildContext context, {
  required String machineId,
  required String title,
  String contextKind = 'MACHINE',
  String? contextId,
  int initialSlot = 1,
}) => Navigator.of(context).push<void>(
  MaterialPageRoute(
    builder: (_) => DeviceTestScreen(
      machineId: machineId,
      title: title,
      contextKind: contextKind,
      contextId: contextId,
      initialSlot: initialSlot,
    ),
  ),
);

class DeviceTestScreen extends StatefulWidget {
  const DeviceTestScreen({
    super.key,
    required this.machineId,
    required this.title,
    this.contextKind = 'MACHINE',
    this.contextId,
    this.initialSlot = 1,
  });
  final String machineId;
  final String title;
  final String contextKind;
  final String? contextId;
  final int initialSlot;
  @override
  State<DeviceTestScreen> createState() => _DeviceTestScreenState();
}

class _DeviceTestScreenState extends State<DeviceTestScreen>
    with WidgetsBindingObserver {
  DeviceTestController? _controller;
  final _reason = TextEditingController();
  final _sprayPulse = TextEditingController(text: '0');
  final _repeatPulse = TextEditingController(text: '0');
  final _repeatTotal = TextEditingController(text: '0');
  final _prime = TextEditingController(text: '0');
  late int _slot = widget.initialSlot;
  bool _forever = false;
  bool _leaving = false;
  bool _allowPop = false;
  bool _authorizing = false;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addObserver(this);
  }

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    if (_controller != null) return;
    final auth = AuthScope.of(context);
    _controller = DeviceTestController(
      api: auth.api,
      machineId: widget.machineId,
      hasPermission: auth.user?.hasPermission('machine.test') ?? false,
      contextKind: widget.contextKind,
      contextId: widget.contextId,
    )..addListener(_changed);
    unawaited(_controller!.initialize());
  }

  void _changed() {
    if (mounted) setState(() {});
  }

  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    _controller?.setForeground(state == AppLifecycleState.resumed);
  }

  @override
  void dispose() {
    WidgetsBinding.instance.removeObserver(this);
    _controller?.removeListener(_changed);
    _controller?.dispose();
    for (final input in [
      _reason,
      _sprayPulse,
      _repeatPulse,
      _repeatTotal,
      _prime,
    ]) {
      input.dispose();
    }
    super.dispose();
  }

  Future<void> _begin() async {
    if (_authorizing) return;
    setState(() => _authorizing = true);
    try {
      final token = await promptReauthToken(
        context,
        actionDescription: 'Bắt đầu TEST sẽ tạm dừng bán hàng trên máy này.',
      );
      if (!mounted || token == null) return;
      await _controller!.open(token, reason: _reason.text);
    } finally {
      if (mounted) setState(() => _authorizing = false);
    }
  }

  Future<void> _leave() async {
    if (_leaving) return;
    setState(() => _leaving = true);
    // Yêu cầu backend STOP/TEST OFF trước khi đóng. Nếu mất mạng, ngừng gia hạn;
    // lease tại backend/ESP vẫn tự dừng, không tự tiếp tục khi app mở lại.
    if (_controller!.owner) await _controller!.end();
    if (!mounted) return;
    setState(() => _allowPop = true);
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (mounted) Navigator.of(context).pop();
    });
  }

  Future<void> _continuous() async {
    final confirmed = await showDialog<bool>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: const Text('Giữ bơm chạy đến Dừng'),
        content: const Text(
          'Bơm và van giữ ON liên tục, không có khoảng nghỉ. Bấm DỪNG TẢI để kết thúc. Chỉ chạy khi quan sát trực tiếp thiết bị.',
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(ctx, false),
            child: const Text('Hủy'),
          ),
          FilledButton(
            onPressed: () => Navigator.pop(ctx, true),
            child: const Text('Xác nhận'),
          ),
        ],
      ),
    );
    if (mounted && confirmed == true) {
      await _controller!.command('CONTINUOUS', slot: _slot);
    }
  }

  Widget _notice(String text, {bool warning = false}) => Padding(
    padding: const EdgeInsets.only(bottom: 10),
    child: NoticeBox.text(text, tone: warning ? Tone.gold : Tone.blue),
  );
  Widget _number(
    TextEditingController input,
    String label, {
    String? hint,
    String? error,
    bool enabled = true,
  }) => Focus(
    onFocusChange: (focused) {
      if (!focused) {
        final value = double.tryParse(input.text);
        if (value != null) {
          input.text = value == value.truncateToDouble()
              ? value.toInt().toString()
              : value.toStringAsFixed(1);
        }
      }
    },
    child: TextField(
      controller: input,
      enabled: enabled,
      keyboardType: const TextInputType.numberWithOptions(decimal: true),
      inputFormatters: [
        TextInputFormatter.withFunction((oldValue, newValue) {
          final text = newValue.text.replaceAll(',', '.');
          if (!RegExp(r'^\d*(?:\.\d*)?$').hasMatch(text)) return oldValue;
          final limited = text.replaceFirstMapped(
            RegExp(r'(\.\d)\d+'),
            (m) => m[1]!,
          );
          return TextEditingValue(
            text: limited,
            selection: TextSelection.collapsed(offset: limited.length),
          );
        }),
      ],
      onEditingComplete: () {
        final value = double.tryParse(input.text);
        if (value != null) {
          input.text = value == value.truncateToDouble()
              ? value.toInt().toString()
              : value.toStringAsFixed(1);
        }
        FocusScope.of(context).unfocus();
      },
      onChanged: (_) => setState(() {}),
      decoration: InputDecoration(
        labelText: label,
        helperText: hint,
        errorText: error,
      ),
    ),
  );

  @override
  Widget build(BuildContext context) {
    final c = _controller!;
    final session = c.session;
    final device = c.device;
    final fixedSlot =
        session?['restrictedSlot'] as int? ??
        (widget.contextKind == 'REFILL' ? widget.initialSlot : null);
    final available = c.allowedSlots
        .where((slot) => fixedSlot == null || slot['slotNumber'] == fixedSlot)
        .toList();
    if (available.isNotEmpty &&
        !available.any((s) => s['slotNumber'] == _slot)) {
      _slot = available.first['slotNumber'] as int;
    }
    TestJson? selected;
    for (final s in available) {
      if (s['slotNumber'] == _slot) selected = s;
    }
    final enabled = c.canControl && selected != null && !_leaving;
    final sprayMs = testSeconds(_sprayPulse.text, maxMs: 3400, minMs: 100);
    final badSpray = sprayMs == null;
    final pulseMs = testSeconds(_repeatPulse.text, maxMs: 3400, minMs: 100);
    final badPulse = pulseMs == null;
    final repeatMs = testSeconds(_repeatTotal.text, maxMs: 3600000, minMs: 100);
    final primeMs = testSeconds(_prime.text, maxMs: 60000, minMs: 100);
    const stages = {
      'PREPARING': 'Đang kiểm tra firmware',
      'STARTING': 'Đang bật TEST',
      'ACTIVE': 'Phiên TEST đang mở',
      'STOPPING': 'Đang dừng và thoát TEST',
      'ENDED': 'Đã kết thúc TEST',
      'FAILED': 'Phiên TEST lỗi',
    };
    const results = {
      'QUEUED': 'Đang chờ gửi',
      'SENT': 'Đã gửi, chờ ESP',
      'ACCEPTED': 'ESP đã nhận',
      'REJECTED': 'ESP từ chối',
      'EXPIRED': 'Quá hạn',
      'FAILED': 'Gửi lỗi',
    };
    final remaining =
        device?['continuousRunning'] == true && device?['targetMs'] == 0
        ? 'Đến khi bấm Dừng'
        : '${formatNumber(((device?['remainingMs'] as num?) ?? 0) / 1000, maxDigits: 3)} giây';
    const actionNames = {
      'SPRAY': 'Xịt một lượt',
      'BUTTON': 'Thử trọn luồng',
      'LIGHT': 'Thử đèn',
      'REPEAT': 'Lặp xịt',
      'PRIME': 'Mồi liên tục',
      'CONTINUOUS': 'Chạy liên tục',
      'STOP': 'Dừng tải',
      'STATUS': 'Đọc trạng thái',
      'PROBE': 'Kiểm tra thiết bị',
      'ENTER': 'Bắt đầu TEST',
      'EXIT': 'Thoát TEST',
    };
    return PopScope<void>(
      canPop: _allowPop,
      onPopInvokedWithResult: (didPop, _) {
        if (!didPop) unawaited(_leave());
      },
      child: Scaffold(
        appBar: AppBar(
          title: Text('TEST · ${widget.title}'),
          leading: IconButton(
            onPressed: _leaving ? null : _leave,
            icon: const Icon(Icons.arrow_back),
          ),
          actions: [
            IconButton(
              tooltip: 'Cập nhật trạng thái',
              onPressed: c.refresh,
              icon: const Icon(Icons.refresh),
            ),
          ],
        ),
        bottomNavigationBar: DecoratedBox(
          decoration: const BoxDecoration(
            color: AppTheme.surface,
            border: Border(top: BorderSide(color: AppTheme.line)),
          ),
          child: SafeArea(
            child: Padding(
              padding: const EdgeInsets.all(AppTheme.pagePad),
              child: Column(
                mainAxisSize: MainAxisSize.min,
                children: [
                  SizedBox(
                    width: double.infinity,
                    child: FilledButton.icon(
                      style: AppTheme.dangerFilled,
                      onPressed: c.canStop ? () => c.command('STOP') : null,
                      icon: const Icon(Icons.stop, size: 18),
                      label: const Text('DỪNG TẢI'),
                    ),
                  ),
                  if (c.canStop)
                    TextButton(
                      onPressed: _leaving ? null : () => c.end(),
                      child: const Text('Dừng và thoát TEST'),
                    ),
                ],
              ),
            ),
          ),
        ),
        body: c.loading
            ? const LoadingBlock()
            : ListView(
                padding: const EdgeInsets.all(AppTheme.pagePad),
                children: [
                  if (c.error != null) _notice(c.error!, warning: true),
                  if (!c.hasPermission)
                    _notice(
                      'Tài khoản chưa được cấp quyền TEST thiết bị. Liên hệ quản trị viên.',
                      warning: true,
                    ),
                  if (c.interrupted && c.live)
                    _notice(
                      'Đã yêu cầu dừng phiên. Không tự tiếp tục chạy khi trở lại app.',
                      warning: true,
                    ),
                  AppCard(
                    align: CrossAxisAlignment.stretch,
                    children: [
                      CardHeader(
                        'Phiên thử thiết bị',
                        trailing: session == null
                            ? null
                            : StatusBadge(
                                stages[session['status']] ??
                                    'Chưa rõ trạng thái',
                                tone: session['status'] == 'FAILED'
                                    ? Tone.red
                                    : session['status'] == 'ACTIVE'
                                    ? Tone.purple
                                    : Tone.neutral,
                              ),
                      ),
                      const SizedBox(height: 8),
                      const Text(
                        'TEST giữ mở đến khi chọn Dừng và thoát TEST. Dừng tải không thoát TEST; mất kết nối chỉ dừng tải.',
                        style: AppTheme.secondary,
                      ),
                      if (c.owner && c.paused) ...[
                        _notice(
                          'TEST vẫn mở; điều khiển tạm dừng. Không tự chạy lại lượt xịt cũ.',
                        ),
                        TextButton(
                          onPressed: c.fresh ? c.resume : null,
                          child: const Text('Tiếp tục điều khiển TEST'),
                        ),
                      ],
                      if (!c.owner && c.live)
                        _notice(
                          'Phiên do nhân viên khác điều khiển. Chỉ được dừng tải khi có quyền.',
                        ),
                      if (session?['failureReason'] != null)
                        _notice(
                          'Phiên TEST chưa hoàn tất. Kiểm tra kết nối và thiết bị trước khi thử lại.',
                          warning: true,
                        ),
                      if (c.canStart) ...[
                        const SizedBox(height: 12),
                        TextField(
                          controller: _reason,
                          maxLength: 255,
                          decoration: const InputDecoration(
                            labelText: 'Lý do TEST (tùy chọn)',
                          ),
                        ),
                        FilledButton(
                          onPressed: _authorizing || _leaving ? null : _begin,
                          child: const Text('Bắt đầu phiên TEST'),
                        ),
                      ],
                      if (!c.live && !c.canStart) ...[
                        const SizedBox(height: 8),
                        const Text(
                          'Máy cần trực tuyến, đang rảnh và có quyền hoặc phiếu đang xử lý phù hợp.',
                          style: AppTheme.secondary,
                        ),
                        TextButton(
                          onPressed: () => c.initialize(),
                          child: const Text('Thử tải lại'),
                        ),
                      ],
                    ],
                  ),
                  const SectionTitle('Thử một lượt'),
                  AppCard(
                    align: CrossAxisAlignment.stretch,
                    children: [
                      DropdownButtonFormField<int>(
                        key: ValueKey(
                          'slot-$_slot-${session?['restrictedSlot']}',
                        ),
                        initialValue: selected == null ? null : _slot,
                        isExpanded: true,
                        decoration: const InputDecoration(
                          labelText: 'Slot thử',
                        ),
                        items: available
                            .map(
                              (s) => DropdownMenuItem(
                                value: s['slotNumber'] as int,
                                child: Text('Slot ${s['slotNumber']}'),
                              ),
                            )
                            .toList(),
                        onChanged:
                            c.busy ||
                                c.pending ||
                                c.sending ||
                                _leaving ||
                                fixedSlot != null
                            ? null
                            : (value) {
                                if (value != null) {
                                  setState(() => _slot = value);
                                }
                              },
                      ),
                      const SizedBox(height: 12),
                      _number(
                        _sprayPulse,
                        'Thời gian xịt một lượt (giây)',
                        hint:
                            'Nhập 0,1–3,4 giây; chỉ áp dụng cho lượt thử này.',
                        error: badSpray ? 'Nhập từ 0,1 đến 3,4 giây.' : null,
                        enabled: enabled,
                      ),
                      const SizedBox(height: 10),
                      const Text(
                        'Chỉ áp dụng cho nút Xịt một lượt, không đổi cấu hình slot.',
                        style: AppTheme.secondary,
                      ),
                      const SizedBox(height: 12),
                      ButtonGroup(
                        children: [
                          FilledButton(
                            onPressed: enabled && !badSpray
                                ? () =>
                                      c.spray(slot: _slot, durationMs: sprayMs)
                                : null,
                            child: const Text('Xịt một lượt'),
                          ),
                          OutlinedButton(
                            onPressed: enabled
                                ? () => c.command(
                                    'LIGHT',
                                    slot: _slot,
                                    durationMs: 1000,
                                  )
                                : null,
                            child: const Text('Thử đèn 1 giây'),
                          ),
                        ],
                      ),
                    ],
                  ),
                  AppCard(
                    align: CrossAxisAlignment.stretch,
                    children: [
                      const CardHeader('Thử từ nút nhấn'),
                      const SizedBox(height: 8),
                      const Text(
                        'Đèn sáng chờ → nhả rồi nhấn đúng nút trong 60 giây → van mở, bơm chạy → bơm dừng, van đóng, đèn tắt. Mỗi lần thử chỉ nhận một lượt nhấn.',
                        style: AppTheme.secondary,
                      ),
                      const SizedBox(height: 12),
                      OutlinedButton(
                        onPressed: enabled
                            ? () => c.command('BUTTON', slot: _slot)
                            : null,
                        child: const Text('Thử trọn luồng: nút → van → bơm'),
                      ),
                      if (device?['cycleState'] == 'WAITING')
                        _notice(
                          'Nhả rồi nhấn nút ${device?['cycleSlot']} trong 60 giây.',
                        ),
                      if (device?['cycleState'] == 'RUNNING')
                        _notice(
                          'Đang chạy bơm và van của slot ${device?['cycleSlot']}.',
                        ),
                      if (device?['cycleState'] == 'FINISHED')
                        _notice(
                          'Lượt thử đã kết thúc. Kiểm tra tia xịt thực tế rồi bật thử để chạy lượt mới.',
                        ),
                    ],
                  ),
                  const SectionTitle('Lặp và đếm lượt'),
                  AppCard(
                    align: CrossAxisAlignment.stretch,
                    children: [
                      _number(
                        _repeatPulse,
                        'Thời gian một lượt REPEAT (giây)',
                        hint: 'Nhập 0,1–3,4 giây; tối đa một chữ số thập phân.',
                        error: badPulse ? 'Nhập từ 0,1 đến 3,4 giây.' : null,
                        enabled: enabled,
                      ),
                      const SizedBox(height: 12),
                      _number(
                        _repeatTotal,
                        'Tổng thời gian REPEAT (giây)',
                        hint: '0,1–3600 giây. Ví dụ: 0,1 hoặc 1 giây.',
                        error: !_forever && repeatMs == null
                            ? 'Nhập từ 0,1 đến 3600 giây.'
                            : null,
                        enabled: enabled && !_forever,
                      ),
                      CheckboxListTile(
                        contentPadding: EdgeInsets.zero,
                        controlAffinity: ListTileControlAffinity.leading,
                        value: _forever,
                        title: const Text('Lặp xịt đến khi bấm Dừng'),
                        onChanged: enabled
                            ? (value) =>
                                  setState(() => _forever = value ?? false)
                            : null,
                      ),
                      OutlinedButton(
                        onPressed:
                            enabled &&
                                !badPulse &&
                                (_forever || repeatMs != null)
                            ? () => c.command(
                                'REPEAT',
                                slot: _slot,
                                durationMs: pulseMs,
                                runForMs: _forever ? 0 : repeatMs,
                              )
                            : null,
                        child: const Text('Lặp xịt và đếm lượt'),
                      ),
                      const SizedBox(height: 12),
                      Text(
                        'Số lượt REPEAT: ${formatNumber(device?['repeatCompleted'])}',
                        style: AppTheme.cardTitle,
                      ),
                    ],
                  ),
                  const SectionTitle('Mồi và chạy liên tục'),
                  AppCard(
                    align: CrossAxisAlignment.stretch,
                    children: [
                      _number(
                        _prime,
                        'Thời gian PRIME liên tục (giây)',
                        hint: 'Tối đa 60 giây, bơm chạy không nghỉ.',
                        error: primeMs == null
                            ? 'Nhập từ 0,1 đến 60 giây.'
                            : null,
                        enabled: enabled,
                      ),
                      const SizedBox(height: 12),
                      OutlinedButton(
                        onPressed: enabled && primeMs != null
                            ? () => c.command(
                                'PRIME',
                                slot: _slot,
                                durationMs: primeMs,
                              )
                            : null,
                        child: const Text('PRIME liên tục theo thời gian'),
                      ),
                      const SizedBox(height: 8),
                      OutlinedButton(
                        onPressed: enabled ? _continuous : null,
                        child: const Text('Giữ bơm chạy đến Dừng'),
                      ),
                    ],
                  ),
                  const SectionTitle('Trạng thái thiết bị'),
                  AppCard(
                    children: [
                      Wrap(
                        spacing: 8,
                        runSpacing: 8,
                        children: [
                          StatusBadge(
                            device == null
                                ? 'Chưa có phản hồi'
                                : device['pumpRunning'] == true
                                ? 'Bơm đang chạy'
                                : 'Bơm đang tắt',
                            tone: device?['pumpRunning'] == true
                                ? Tone.orange
                                : Tone.neutral,
                          ),
                          StatusBadge(
                            device?['driverHealthy'] == true
                                ? 'Thiết bị sẵn sàng'
                                : 'Thiết bị chưa sẵn sàng',
                            tone: device?['driverHealthy'] == true
                                ? Tone.green
                                : Tone.gold,
                          ),
                        ],
                      ),
                      if (device?['doorOpen'] == true) ...[
                        const SizedBox(height: 10),
                        _notice(
                          'Cửa đang mở. Trong TEST vẫn cho phép chạy thiết bị.',
                        ),
                      ],
                      if (device?['doorOpen'] == false)
                        const InfoRow('Cửa hộp', 'Đang đóng'),
                      InfoRow('ON còn lại', remaining),
                      InfoRow(
                        'Phản hồi lúc',
                        formatDateTime(session?['lastDeviceAt'] as String?),
                      ),
                    ],
                  ),
                  const AppCard(
                    children: [
                      Text(
                        'Giữ màn hình này mở khi thử. Chuyển app, khóa màn hình hoặc rời trang sẽ yêu cầu dừng TEST. Khi mất kết nối, thiết bị tự dừng và không tự chạy lại.',
                        style: AppTheme.secondary,
                      ),
                    ],
                  ),
                  if ((session?['commands'] as List? ?? []).isNotEmpty)
                    AppCard(
                      children: [
                        const CardHeader('Lệnh gần nhất'),
                        for (final item
                            in (session?['commands'] as List? ?? []).take(8))
                          InfoRow(
                            actionNames[item['action']] ?? 'Lệnh thiết bị',
                            results[item['status']] ?? 'Chưa rõ kết quả',
                          ),
                      ],
                    ),
                ],
              ),
      ),
    );
  }
}
