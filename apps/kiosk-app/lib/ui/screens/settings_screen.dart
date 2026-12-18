import 'package:flutter/material.dart';

import '../../app_scope.dart';
import '../../core/config.dart';
import '../../core/i18n.dart';
import '../../core/kiosk_lock.dart';
import '../theme.dart';
import '../widgets/door_status_panel.dart';
import '../widgets/bottle_status_panel.dart';
import '../widgets/machine_status_panel.dart';

/// Hỏi mã PIN trước khi mở màn cài đặt. Bản build không đặt KIOSK_SETTINGS_PIN thì không hỏi.
Future<bool> confirmSettingsPin(BuildContext context) async {
  if (KioskConfig.settingsPin.isEmpty) return true;
  final i18n = context.i18n;
  final ctrl = TextEditingController();
  String? error;
  final ok = await showDialog<bool>(
    context: context,
    builder: (context) => StatefulBuilder(
      builder: (context, setState) => AlertDialog(
        title: Text(i18n.t('kiosk.settingsPinPrompt')),
        content: TextField(
          controller: ctrl,
          autofocus: true,
          obscureText: true,
          keyboardType: TextInputType.number,
          decoration: InputDecoration(errorText: error),
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(context, false),
            child: Text(i18n.t('kiosk.cancel')),
          ),
          FilledButton(
            onPressed: () {
              if (ctrl.text == KioskConfig.settingsPin) {
                Navigator.pop(context, true);
              } else {
                setState(() => error = i18n.t('kiosk.settingsPinWrong'));
              }
            },
            child: Text(i18n.t('kiosk.settingsSave')),
          ),
        ],
      ),
    ),
  );
  ctrl.dispose();
  return ok ?? false;
}

/// Màn cài đặt ẩn — chỉ người lắp máy dùng (ADR-0033): số serial, địa chỉ API, kênh hỗ trợ, trang
/// khiếu nại, và mở khóa máy (Lock Task Mode). Máy chưa cài đặt thì mở thẳng màn này và không có nút
/// đóng.
class SettingsScreen extends StatefulWidget {
  const SettingsScreen({
    super.key,
    required this.onDone,
    this.lock = const KioskLock(),
  });

  /// `null` khi máy chưa cài đặt — phải lưu mới ra được.
  final VoidCallback? onDone;

  final KioskLock lock;

  @override
  State<SettingsScreen> createState() => _SettingsScreenState();
}

class _SettingsScreenState extends State<SettingsScreen> {
  late final TextEditingController _serial;
  late final TextEditingController _api;
  late final TextEditingController _support;
  late final TextEditingController _claim;

  /// `null` khi chưa đọc xong trạng thái khóa máy.
  KioskLockStatus? _lock;

  @override
  void initState() {
    super.initState();
    final c = AppScope.of(context).config;
    _serial = TextEditingController(text: c.machineSerial);
    _api = TextEditingController(text: c.apiBaseUrl);
    _support = TextEditingController(text: c.supportContact ?? '');
    _claim = TextEditingController(text: c.claimPageUrl ?? '');
    _refreshLock();
  }

  Future<void> _refreshLock() async {
    final status = await widget.lock.status();
    if (mounted) setState(() => _lock = status);
  }

  Future<void> _unlock() async {
    await widget.lock.unlock();
    await _refreshLock();
  }

  Future<void> _relinquish() async {
    final i18n = context.i18n;
    final ok = await showDialog<bool>(
      context: context,
      builder: (context) => AlertDialog(
        title: Text(i18n.t('kiosk.settingsLockRemove')),
        content: Text(i18n.t('kiosk.settingsLockRemoveConfirm')),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(context, false),
            child: Text(i18n.t('kiosk.cancel')),
          ),
          FilledButton(
            onPressed: () => Navigator.pop(context, true),
            child: Text(i18n.t('kiosk.settingsLockRemove')),
          ),
        ],
      ),
    );
    if (ok != true) return;
    await widget.lock.relinquish();
    await _refreshLock();
  }

  /// Khối khóa máy: trạng thái và hai lối mở khóa cho người lắp máy.
  Widget _lockSection(I18n i18n) {
    final lock = _lock;
    if (lock == null) return const SizedBox.shrink();
    final statusKey = !lock.deviceOwner
        ? 'kiosk.settingsLockNotOwner'
        : lock.locked
        ? 'kiosk.settingsLockOn'
        : 'kiosk.settingsLockOff';
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        const SizedBox(height: K.sp4),
        Text(i18n.t('kiosk.settingsLockTitle'), style: K.sansStyle(K.fsH2)),
        const SizedBox(height: K.sp1),
        Text(
          i18n.t(statusKey),
          style: K.sansStyle(K.fsSmall, color: K.textMuted),
        ),
        if (lock.deviceOwner) ...[
          const SizedBox(height: K.sp2),
          Wrap(
            spacing: K.sp2,
            runSpacing: K.sp2,
            children: [
              if (lock.locked)
                OutlineButton(
                  label: i18n.t('kiosk.settingsLockUnlock'),
                  onPressed: _unlock,
                ),
              OutlineButton(
                label: i18n.t('kiosk.settingsLockRemove'),
                onPressed: _relinquish,
              ),
            ],
          ),
        ],
      ],
    );
  }

  @override
  void dispose() {
    for (final c in [_serial, _api, _support, _claim]) {
      c.dispose();
    }
    super.dispose();
  }

  Future<void> _save() async {
    final s = AppScope.of(context);
    await s.config.save(
      apiBaseUrl: _api.text,
      machineSerial: _serial.text,
      supportContact: _support.text,
      claimPageUrl: _claim.text,
    );
    if (!mounted) return;
    if (s.config.isConfigured) {
      s.catalog.start();
      widget.onDone?.call();
    }
  }

  @override
  Widget build(BuildContext context) {
    final i18n = context.i18n;
    final configured = AppScope.of(context).config.isConfigured;
    Widget field(TextEditingController c, String labelKey) => Padding(
      padding: const EdgeInsets.only(bottom: K.sp2),
      child: TextField(
        controller: c,
        style: K.sansStyle(K.fsBody),
        decoration: InputDecoration(
          labelText: i18n.t(labelKey),
          border: const OutlineInputBorder(),
        ),
      ),
    );

    return Scaffold(
      appBar: AppBar(
        title: Text(i18n.t('kiosk.settingsTitle')),
        automaticallyImplyLeading: false,
        actions: [
          if (widget.onDone != null)
            IconButton(icon: const Icon(Icons.close), onPressed: widget.onDone),
        ],
      ),
      body: SingleChildScrollView(
        padding: const EdgeInsets.all(K.gutter),
        child: Center(
          child: ConstrainedBox(
            constraints: const BoxConstraints(maxWidth: 720),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                if (!configured) ...[
                  Text(
                    i18n.t('kiosk.settingsRequired'),
                    style: K.sansStyle(K.fsBody),
                  ),
                  const SizedBox(height: K.sp3),
                ],
                field(_serial, 'kiosk.settingsMachineSerial'),
                const DoorStatusPanel(),
                if (configured) ...[
                  const SizedBox(height: K.sp2),
                  const BottleStatusPanel(),
                  const SizedBox(height: K.sp2),
                  const MachineStatusPanel(),
                ],
                const SizedBox(height: K.sp2),
                field(_api, 'kiosk.settingsApiBaseUrl'),
                field(_support, 'kiosk.settingsSupportContact'),
                field(_claim, 'kiosk.settingsClaimPageUrl'),
                const SizedBox(height: K.sp2),
                PrimaryButton(
                  label: i18n.t('kiosk.settingsSave'),
                  onPressed: _save,
                  expand: true,
                ),
                _lockSection(i18n),
              ],
            ),
          ),
        ),
      ),
    );
  }
}
