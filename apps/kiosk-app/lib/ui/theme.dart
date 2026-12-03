import 'package:flutter/material.dart';

import '../core/config.dart';

/// Design token của kiosk — cùng giá trị với `apps/kiosk/src/styles/global.css` và
/// `docs/QUY_TAC_GIAO_DIEN.md`. Mọi màn chỉ dùng token ở đây, không viết màu hay cỡ chữ rời rạc.
/// Thiết kế cho màn ngang 1280×800, chạm bằng tay, đọc ở 60cm.
abstract final class K {
  // --- Màu: nền sáng, trắng đen; accent CHỈ cho thứ gắn với đèn nút vật lý.
  static const bg = Color(0xFFFFFFFF);
  static const surface2 = Color(0xFFF3F3F3);
  static const text = Color(0xFF111111);
  static const textMuted = Color(0xFF5C5C5C);
  static const line = Color(0x1F000000);
  static const action = Color(0xFF111111);
  static const onAction = Color(0xFFFFFFFF);
  static const accent = Color(0xFFC9A46A);
  static const onAccent = Color(0xFF111111);
  static const accentInk = Color(0xFF7A5A28);
  static const scrim = Color(0x66000000);

  // --- Chữ.
  static const serif = 'PlayfairDisplay';
  static const sans = 'BeVietnamPro';
  static const fsDisplay = 56.0;
  static const fsH1 = 40.0;
  static const fsH2 = 28.0;
  static const fsBody = 22.0;

  /// NFR-USA-04: hai cỡ nhỏ nhất bám đúng KIOSK_MIN_FONT_PX.
  static const fsSmall = KioskConfig.minFontPx;
  static const lhTight = 1.15;
  static const lhBody = 1.5;
  static const trackingCaps = 0.12;

  // --- Lưới 8px.
  static const sp1 = 8.0;
  static const sp2 = 16.0;
  static const sp3 = 24.0;
  static const sp4 = 32.0;
  static const sp5 = 40.0;
  static const sp6 = 48.0;
  static const gutter = sp6;

  static const radius = 4.0;
  static const touchMin = 56.0;

  /// Màn ngắn (≤ 680px, vd 1024×600) thu chữ và khoảng cách để không màn nào phải cuộn.
  static bool isShort(BuildContext context) =>
      MediaQuery.sizeOf(context).height <= 680;

  static const motion = Duration(milliseconds: 320);
  static const ease = Cubic(0.2, 0, 0, 1);

  static TextStyle serifStyle(double size, {Color color = text}) => TextStyle(
    fontFamily: serif,
    fontSize: size,
    height: lhTight,
    color: color,
    fontWeight: FontWeight.w400,
  );

  static TextStyle sansStyle(
    double size, {
    Color color = text,
    FontWeight weight = FontWeight.w400,
    double height = lhBody,
  }) => TextStyle(
    fontFamily: sans,
    fontSize: size,
    color: color,
    fontWeight: weight,
    height: height,
  );

  /// Chữ in hoa giãn chữ (tên thương hiệu, nhãn nhỏ).
  static TextStyle caps({Color color = textMuted}) => TextStyle(
    fontFamily: sans,
    fontSize: fsSmall,
    color: color,
    fontWeight: FontWeight.w500,
    letterSpacing: fsSmall * trackingCaps,
  );

  static ThemeData theme() => ThemeData(
    useMaterial3: true,
    scaffoldBackgroundColor: bg,
    fontFamily: sans,
    colorScheme: const ColorScheme.light(
      primary: action,
      onPrimary: onAction,
      surface: bg,
      onSurface: text,
    ),
    splashFactory: NoSplash.splashFactory,
    textTheme: const TextTheme(
      bodyMedium: TextStyle(fontSize: fsBody, color: text, height: lhBody),
    ),
  );
}

/// Nút chính: đen, chữ trắng, cao tối thiểu [K.touchMin].
class PrimaryButton extends StatelessWidget {
  const PrimaryButton({
    super.key,
    required this.label,
    required this.onPressed,
    this.height = K.touchMin + K.sp2,
    this.expand = false,
  });

  final String label;
  final VoidCallback? onPressed;
  final double height;
  final bool expand;

  @override
  Widget build(BuildContext context) {
    final button = FilledButton(
      onPressed: onPressed,
      style: FilledButton.styleFrom(
        backgroundColor: K.action,
        foregroundColor: K.onAction,
        minimumSize: Size(K.touchMin * 3, height),
        padding: const EdgeInsets.symmetric(horizontal: K.sp4),
        shape: RoundedRectangleBorder(
          borderRadius: BorderRadius.circular(K.radius),
        ),
        textStyle: K.sansStyle(K.fsBody, weight: FontWeight.w500),
      ),
      child: Text(label),
    );
    return expand ? SizedBox(width: double.infinity, child: button) : button;
  }
}

/// Nút viền: lối thoát (Hủy, Chọn hương khác).
class OutlineButton extends StatelessWidget {
  const OutlineButton({
    super.key,
    required this.label,
    required this.onPressed,
  });

  final String label;
  final VoidCallback? onPressed;

  @override
  Widget build(BuildContext context) => OutlinedButton(
    onPressed: onPressed,
    style: OutlinedButton.styleFrom(
      foregroundColor: K.text,
      minimumSize: const Size(K.touchMin * 3, K.touchMin),
      padding: const EdgeInsets.symmetric(horizontal: K.sp4),
      side: const BorderSide(color: K.text),
      shape: RoundedRectangleBorder(
        borderRadius: BorderRadius.circular(K.radius),
      ),
      textStyle: K.sansStyle(K.fsBody),
    ),
    child: Text(label),
  );
}

/// Logo chữ SS, tô theo màu chữ.
class LogoMark extends StatelessWidget {
  const LogoMark({super.key, this.height = 28, this.color = K.text});
  final double height;
  final Color color;

  @override
  Widget build(BuildContext context) => Image.asset(
    'assets/images/logo-mark.webp',
    height: height,
    color: color,
    colorBlendMode: BlendMode.srcIn,
  );
}

/// Vòng tròn số nút — màu đèn, chỉ dùng cho thứ gắn với nút vật lý (ADR-0007).
class ButtonNumber extends StatelessWidget {
  const ButtonNumber({
    super.key,
    required this.number,
    this.size = K.touchMin,
    this.fontSize = K.fsH2,
    this.halo = true,
  });

  final int number;
  final double size;
  final double fontSize;
  final bool halo;

  @override
  Widget build(BuildContext context) => Container(
    width: size,
    height: size,
    alignment: Alignment.center,
    decoration: BoxDecoration(
      color: K.accent,
      shape: BoxShape.circle,
      boxShadow: halo
          ? [
              BoxShadow(
                color: K.accent.withValues(alpha: 0.25),
                spreadRadius: K.sp1,
              ),
            ]
          : null,
    ),
    child: Text(
      '$number',
      style: K.sansStyle(
        fontSize,
        color: K.onAccent,
        weight: FontWeight.w600,
        height: 1,
      ),
    ),
  );
}
