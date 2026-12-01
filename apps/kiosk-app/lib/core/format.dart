import 'package:intl/intl.dart';

import 'i18n.dart';

const _localeTags = {KioskLocale.vi: 'vi_VN', KioskLocale.en: 'en_US'};

/// Số tiền máy chủ trả (chuỗi thập phân, NFR-DAT-02) theo ngôn ngữ đang chọn: vi → "35.000 ₫",
/// en → "₫35,000". Chuỗi hỏng thì in nguyên văn kèm mã tiền tệ — không đoán giá.
String formatPrice(String? amount, String currency, KioskLocale locale) {
  if (amount == null || amount.isEmpty) return '';
  final value = num.tryParse(amount);
  if (value == null) return '$amount $currency';
  final tag = _localeTags[locale]!;
  final f = NumberFormat.simpleCurrency(locale: tag, name: currency);
  return f.format(value);
}
