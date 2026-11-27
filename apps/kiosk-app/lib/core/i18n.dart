import 'dart:convert';

import 'package:flutter/services.dart';
import 'package:flutter/widgets.dart';

/// Ngôn ngữ của kiosk. Mặc định tiếng Việt, và kiosk trả về tiếng Việt mỗi khi về màn chờ.
enum KioskLocale { vi, en }

typedef MessageParams = Map<String, Object>;

/// Chuỗi hướng người dùng (NFR-USA-07), đọc từ `assets/i18n/{vi,en}.json` do
/// `npm run kiosk-app:i18n` sinh từ `packages/i18n` (ADR-0033). Không viết chuỗi thẳng trong widget.
class I18n extends ChangeNotifier {
  I18n(this._catalogs);

  static const defaultLocale = KioskLocale.vi;

  static Future<I18n> load([AssetBundle? bundle]) async {
    final b = bundle ?? rootBundle;
    final catalogs = <KioskLocale, Map<String, String>>{};
    for (final locale in KioskLocale.values) {
      final raw = await b.loadString('assets/i18n/${locale.name}.json');
      catalogs[locale] = (jsonDecode(raw) as Map<String, dynamic>).map(
        (k, v) => MapEntry(k, v as String),
      );
    }
    return I18n(catalogs);
  }

  final Map<KioskLocale, Map<String, String>> _catalogs;
  KioskLocale _locale = defaultLocale;

  KioskLocale get locale => _locale;

  set locale(KioskLocale value) {
    if (value == _locale) return;
    _locale = value;
    notifyListeners();
  }

  /// Khóa có trong catalog không — dùng để tra `details.messageKey` máy chủ trả.
  bool hasKey(String key) => _catalogs[defaultLocale]!.containsKey(key);

  /// Tra khóa `<vùng>.<tên>` và thay `{tham_số}`. Thiếu bản dịch thì rơi về tiếng Việt, rồi về khóa.
  String t(String key, [MessageParams? params]) {
    final template =
        _catalogs[_locale]![key] ?? _catalogs[defaultLocale]![key] ?? key;
    return format(template, params);
  }
}

/// Thay chỗ giữ `{ten}`; tham số thiếu thì giữ nguyên chỗ giữ (giống `format` của packages/i18n).
String format(String template, [MessageParams? params]) {
  if (params == null) return template;
  return template.replaceAllMapped(RegExp(r'\{(\w+)\}'), (m) {
    final value = params[m.group(1)];
    return value == null ? m.group(0)! : value.toString();
  });
}

/// Cho widget con đọc [I18n] và tự dựng lại khi đổi ngôn ngữ.
class I18nScope extends InheritedNotifier<I18n> {
  const I18nScope({super.key, required I18n i18n, required super.child})
    : super(notifier: i18n);

  static I18n of(BuildContext context) =>
      context.dependOnInheritedWidgetOfExactType<I18nScope>()!.notifier!;
}

extension I18nContext on BuildContext {
  I18n get i18n => I18nScope.of(this);
  String t(String key, [MessageParams? params]) => i18n.t(key, params);
}
