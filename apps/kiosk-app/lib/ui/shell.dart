import 'dart:async';

import 'package:flutter/material.dart';

import '../app_scope.dart';
import '../core/config.dart';
import '../core/i18n.dart';
import 'screens/attract_screen.dart';
import 'screens/catalog_screen.dart';
import 'screens/out_of_service_screen.dart';
import 'screens/settings_screen.dart';
import 'theme.dart';

enum KioskRoute { attract, catalog }

/// Khung kiosk: header (logo, đổi ngôn ngữ), tự về màn chờ khi không thao tác (NFR-USA-02), màn tạm
/// ngưng khi mất liên lạc (FR-IOT-13), và lối vào màn cài đặt ẩn (giữ logo 5 giây, ADR-0033).
class KioskShell extends StatefulWidget {
  const KioskShell({super.key});

  @override
  State<KioskShell> createState() => _KioskShellState();
}

class _KioskShellState extends State<KioskShell> {
  KioskRoute _route = KioskRoute.attract;
  Timer? _idle;
  bool _settingsOpen = false;

  /// Giữ logo chừng này để mở cài đặt — đủ lâu để khách không mở nhầm.
  static const _settingsHold = Duration(seconds: 5);
  Timer? _holdTimer;
  late final AppServices _services;
  late final AppLifecycleListener _lifecycle;

  @override
  void initState() {
    super.initState();
    _services = AppScope.of(context);
    _services.session.addListener(_onSessionChanged);
    // Người lắp máy rời app (ví dụ sang Cài đặt Android sau khi tạm mở khóa): đóng màn cài đặt để
    // khách không gặp lại nó khi máy quay về kiosk — mở lại phải nhập PIN (ADR-0033).
    _lifecycle = AppLifecycleListener(onHide: _closeSettings);
    _restartIdle();
  }

  @override
  void dispose() {
    _lifecycle.dispose();
    _services.session.removeListener(_onSessionChanged);
    _idle?.cancel();
    _holdTimer?.cancel();
    super.dispose();
  }

  void _onSessionChanged() {
    _restartIdle();
    setState(() {});
  }

  /// Chỉ giữ màn khi thật sự có đơn (khách đang quét mã, chờ lượt, chờ bấm, xem kết quả). Ở màn chờ
  /// vẫn đếm để ngôn ngữ trả về tiếng Việt cho khách sau.
  void _restartIdle() {
    _idle?.cancel();
    if (_services.session.activeOrder != null) return;
    _idle = Timer(KioskConfig.idleTimeout, _resetSession);
  }

  void _resetSession() {
    final s = _services;
    final order = s.session.activeOrder;
    if (order != null) {
      s.api.cancelOrder(order.id).catchError((_) {});
    }
    s.i18n.locale = I18n.defaultLocale;
    s.session.startNewSession();
    _closeSettings();
    _go(KioskRoute.attract);
  }

  /// Máy chưa cài đặt thì giữ màn cài đặt — chưa có gì khác để hiện.
  void _closeSettings() {
    if (!_settingsOpen || !_services.config.isConfigured || !mounted) return;
    setState(() => _settingsOpen = false);
    _services.catalog.start();
  }

  void _go(KioskRoute route) {
    setState(() => _route = route);
    _restartIdle();
  }

  @override
  Widget build(BuildContext context) {
    final s = AppScope.of(context);
    return ListenableBuilder(
      listenable: Listenable.merge([s.catalog, s.config]),
      builder: (context, _) {
        if (_settingsOpen || !s.config.isConfigured) {
          // Để quên màn cài đặt thì cũng tự đóng sau KIOSK_IDLE_TIMEOUT_SEC như mọi màn (NFR-USA-02).
          return Listener(
            behavior: HitTestBehavior.translucent,
            onPointerDown: (_) => _restartIdle(),
            child: SettingsScreen(
              onDone: s.config.isConfigured
                  ? () {
                      setState(() => _settingsOpen = false);
                      s.catalog.start();
                    }
                  : null,
            ),
          );
        }

        // Khách đang có đơn chưa kết thúc thì không thay cả màn: giữ màn giao dịch (FR-IOT-13, FR-ORD-21).
        if (s.catalog.outOfService && s.session.activeOrder == null) {
          return OutOfServiceScreen(onLogoHold: _openSettingsGate);
        }

        return Listener(
          behavior: HitTestBehavior.translucent,
          onPointerDown: (_) => _restartIdle(),
          child: Scaffold(
            body: SafeArea(
              child: Column(
                children: [
                  _Header(
                    showBack:
                        _route == KioskRoute.catalog && s.session.atCatalogList,
                    onBack: () => _go(KioskRoute.attract),
                    onLogoDown: _startHold,
                    onLogoUp: _cancelHold,
                  ),
                  Expanded(
                    child: switch (_route) {
                      KioskRoute.attract => AttractScreen(
                        onStart: () => _go(KioskRoute.catalog),
                      ),
                      KioskRoute.catalog => CatalogScreen(
                        onHome: () {
                          s.session.startNewSession();
                          _go(KioskRoute.attract);
                        },
                      ),
                    },
                  ),
                ],
              ),
            ),
          ),
        );
      },
    );
  }

  void _startHold() {
    _holdTimer?.cancel();
    _holdTimer = Timer(_settingsHold, _openSettingsGate);
  }

  void _cancelHold() => _holdTimer?.cancel();

  Future<void> _openSettingsGate() async {
    final ok = await confirmSettingsPin(context);
    if (ok && mounted) {
      setState(() => _settingsOpen = true);
      _restartIdle();
    }
  }
}

class _Header extends StatelessWidget {
  const _Header({
    required this.showBack,
    required this.onBack,
    required this.onLogoDown,
    required this.onLogoUp,
  });

  final bool showBack;
  final VoidCallback onBack;
  final VoidCallback onLogoDown;
  final VoidCallback onLogoUp;

  @override
  Widget build(BuildContext context) {
    final s = AppScope.of(context);
    final i18n = context.i18n;
    final short = K.isShort(context);
    return Container(
      height: short ? 64 : 80,
      padding: const EdgeInsets.symmetric(horizontal: K.gutter),
      decoration: const BoxDecoration(
        color: K.bg,
        border: Border(bottom: BorderSide(color: K.line)),
      ),
      child: Stack(
        alignment: Alignment.center,
        children: [
          if (showBack)
            Align(
              alignment: Alignment.centerLeft,
              child: TextButton.icon(
                onPressed: onBack,
                icon: const Icon(Icons.arrow_back, size: 20),
                label: Text(i18n.t('kiosk.backToHome')),
                style: TextButton.styleFrom(
                  foregroundColor: K.textMuted,
                  textStyle: K.sansStyle(K.fsSmall),
                  minimumSize: const Size(0, K.touchMin),
                ),
              ),
            ),
          GestureDetector(
            onTapDown: (_) => onLogoDown(),
            onTapUp: (_) => onLogoUp(),
            onTapCancel: onLogoUp,
            child: Row(
              mainAxisSize: MainAxisSize.min,
              children: [
                LogoMark(height: short ? 30 : 36),
                const SizedBox(width: K.sp1),
                Text(
                  'ScentStation',
                  style: K
                      .serifStyle(short ? 28 : 34)
                      .copyWith(letterSpacing: 0.5),
                ),
              ],
            ),
          ),
          // Màn nhấn nút: khách chỉ cần nhìn nút số N — ẩn đổi ngôn ngữ để không chạm nhầm.
          if (!s.session.focus)
            Align(
              alignment: Alignment.centerRight,
              child: _LanguageToggle(i18n: i18n),
            ),
        ],
      ),
    );
  }
}

class _LanguageToggle extends StatelessWidget {
  const _LanguageToggle({required this.i18n});
  final I18n i18n;

  @override
  Widget build(BuildContext context) {
    return Semantics(
      label: i18n.t('kiosk.language'),
      child: Container(
        decoration: BoxDecoration(
          border: Border.all(color: K.line),
          borderRadius: BorderRadius.circular(K.radius),
        ),
        clipBehavior: Clip.antiAlias,
        child: Row(
          mainAxisSize: MainAxisSize.min,
          children: [
            for (final l in KioskLocale.values)
              InkWell(
                onTap: () => i18n.locale = l,
                child: Container(
                  width: K.touchMin,
                  height: K.touchMin,
                  alignment: Alignment.center,
                  color: l == i18n.locale ? K.action : K.bg,
                  child: Text(
                    l.name.toUpperCase(),
                    style: K
                        .sansStyle(
                          K.fsSmall,
                          color: l == i18n.locale ? K.onAction : K.textMuted,
                          weight: FontWeight.w600,
                        )
                        .copyWith(letterSpacing: 1.5),
                  ),
                ),
              ),
          ],
        ),
      ),
    );
  }
}
