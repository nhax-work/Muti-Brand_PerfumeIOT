import 'package:flutter/material.dart';

import '../../app_scope.dart';
import '../../core/config.dart';
import '../../core/i18n.dart';
import '../theme.dart';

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
/// khiếu nại. Máy chưa cài đặt thì mở thẳng màn này và không có nút đóng.
class SettingsScreen extends StatefulWidget {
  const SettingsScreen({super.key, required this.onDone});

  /// `null` khi máy chưa cài đặt — phải lưu mới ra được.
  final VoidCallback? onDone;

  @override
  State<SettingsScreen> createState() => _SettingsScreenState();
}

class _SettingsScreenState extends State<SettingsScreen> {
  late final TextEditingController _serial;
  late final TextEditingController _api;
  late final TextEditingController _support;
  late final TextEditingController _claim;

  @override
  void initState() {
    super.initState();
    final c = AppScope.of(context).config;
    _serial = TextEditingController(text: c.machineSerial);
    _api = TextEditingController(text: c.apiBaseUrl);
    _support = TextEditingController(text: c.supportContact ?? '');
    _claim = TextEditingController(text: c.claimPageUrl ?? '');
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
                field(_api, 'kiosk.settingsApiBaseUrl'),
                field(_support, 'kiosk.settingsSupportContact'),
                field(_claim, 'kiosk.settingsClaimPageUrl'),
                const SizedBox(height: K.sp2),
                PrimaryButton(
                  label: i18n.t('kiosk.settingsSave'),
                  onPressed: _save,
                  expand: true,
                ),
              ],
            ),
          ),
        ),
      ),
    );
  }
}
