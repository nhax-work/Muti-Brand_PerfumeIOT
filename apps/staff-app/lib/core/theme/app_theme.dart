import 'package:flutter/material.dart';

/// Giá trị giao diện lấy theo web quản trị (`docs/QUY_TAC_GIAO_DIEN.md` mục 2.1): đen trắng, nền xám
/// trung tính. Màu chỉ dùng cho trạng thái và cảnh báo ([Tone]). Màn hình không tự viết mã màu.
class AppTheme {
  static const Color ink = Color(0xFF111111);
  static const Color onInk = Colors.white;
  static const Color background = Color(0xFFF4F4F5);
  static const Color surface = Colors.white;
  static const Color line = Color(0xFFE4E4E7);
  static const Color border = Color(0xFFD4D4D8);
  static const Color textPrimary = Color(0xFF18181B);
  static const Color textSecondary = Color(0xFF71717A);
  static const Color danger = Color(0xFFCF1322);
  static const Color scrim = Colors.black54;

  static const double radius = 8;
  static const double radiusCard = 12;
  static const double pagePad = 16;

  static const String fontSans = 'PlusJakartaSans';
  static const String fontSerif = 'PlayfairDisplay';

  /// Chữ phụ dưới tiêu đề thẻ.
  static const TextStyle secondary = TextStyle(fontSize: 13, height: 1.45, color: textSecondary);

  /// Tiêu đề một thẻ trong danh sách.
  static const TextStyle cardTitle = TextStyle(fontSize: 15, height: 1.35, fontWeight: FontWeight.w700);

  static ButtonStyle get dangerOutlined => OutlinedButton.styleFrom(
        foregroundColor: danger,
        side: BorderSide(color: Tone.red.border),
      );

  static ButtonStyle get dangerFilled => FilledButton.styleFrom(backgroundColor: danger);

  /// Material 3 giãn chữ thân bài; bỏ giãn để chữ giống web quản trị.
  static const _flat = TextStyle(letterSpacing: 0);
  static const _textTheme = TextTheme(
    titleMedium: _flat,
    titleSmall: _flat,
    bodyLarge: _flat,
    bodyMedium: _flat,
    bodySmall: _flat,
    labelLarge: _flat,
    labelMedium: _flat,
    labelSmall: _flat,
  );

  static ThemeData get light {
    const scheme = ColorScheme.light(
      primary: ink,
      onPrimary: onInk,
      primaryContainer: ink,
      onPrimaryContainer: onInk,
      secondary: ink,
      onSecondary: onInk,
      secondaryContainer: background,
      onSecondaryContainer: ink,
      tertiary: ink,
      onTertiary: onInk,
      surface: surface,
      onSurface: textPrimary,
      onSurfaceVariant: textSecondary,
      surfaceContainerHighest: background,
      surfaceTint: Colors.transparent,
      outline: border,
      outlineVariant: line,
      error: danger,
      onError: Colors.white,
    );
    final shape = RoundedRectangleBorder(borderRadius: BorderRadius.circular(radius));
    const buttonText = TextStyle(fontFamily: fontSans, fontSize: 14, fontWeight: FontWeight.w600);

    OutlineInputBorder inputBorder(Color color, [double width = 1]) => OutlineInputBorder(
          borderRadius: BorderRadius.circular(radius),
          borderSide: BorderSide(color: color, width: width),
        );

    return ThemeData(
      useMaterial3: true,
      colorScheme: scheme,
      fontFamily: fontSans,
      textTheme: _textTheme,
      scaffoldBackgroundColor: background,
      dividerTheme: const DividerThemeData(color: line, thickness: 1, space: 1),
      appBarTheme: const AppBarTheme(
        backgroundColor: surface,
        foregroundColor: textPrimary,
        elevation: 0,
        scrolledUnderElevation: 0,
        centerTitle: false,
        shape: Border(bottom: BorderSide(color: line)),
        titleTextStyle: TextStyle(
          fontFamily: fontSans,
          fontSize: 18,
          fontWeight: FontWeight.w700,
          color: textPrimary,
        ),
      ),
      cardTheme: CardThemeData(
        color: surface,
        elevation: 0,
        margin: EdgeInsets.zero,
        clipBehavior: Clip.antiAlias,
        shape: RoundedRectangleBorder(
          borderRadius: BorderRadius.circular(radiusCard),
          side: const BorderSide(color: line),
        ),
      ),
      dialogTheme: DialogThemeData(
        backgroundColor: surface,
        insetPadding: const EdgeInsets.symmetric(horizontal: 20, vertical: 24),
        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(radiusCard)),
        titleTextStyle: const TextStyle(
          fontFamily: fontSans,
          fontSize: 17,
          height: 1.35,
          fontWeight: FontWeight.w700,
          color: textPrimary,
        ),
      ),
      bottomSheetTheme: const BottomSheetThemeData(
        backgroundColor: surface,
        shape: RoundedRectangleBorder(
          borderRadius: BorderRadius.vertical(top: Radius.circular(16)),
        ),
      ),
      inputDecorationTheme: InputDecorationTheme(
        filled: true,
        fillColor: surface,
        contentPadding: const EdgeInsets.symmetric(horizontal: 12, vertical: 14),
        labelStyle: const TextStyle(color: textSecondary),
        hintStyle: const TextStyle(color: textSecondary),
        border: inputBorder(border),
        enabledBorder: inputBorder(border),
        focusedBorder: inputBorder(ink, 1.5),
        errorBorder: inputBorder(danger),
        focusedErrorBorder: inputBorder(danger, 1.5),
      ),
      filledButtonTheme: FilledButtonThemeData(
        style: FilledButton.styleFrom(
          backgroundColor: ink,
          foregroundColor: onInk,
          minimumSize: const Size(0, 44),
          padding: const EdgeInsets.symmetric(horizontal: 16),
          textStyle: buttonText,
          shape: shape,
        ),
      ),
      outlinedButtonTheme: OutlinedButtonThemeData(
        style: OutlinedButton.styleFrom(
          backgroundColor: surface,
          foregroundColor: textPrimary,
          minimumSize: const Size(0, 44),
          padding: const EdgeInsets.symmetric(horizontal: 16),
          textStyle: buttonText,
          side: const BorderSide(color: border),
          shape: shape,
        ),
      ),
      textButtonTheme: TextButtonThemeData(
        style: TextButton.styleFrom(
          foregroundColor: textPrimary,
          minimumSize: const Size(0, 44),
          textStyle: buttonText,
          shape: shape,
        ),
      ),
      floatingActionButtonTheme: FloatingActionButtonThemeData(
        backgroundColor: ink,
        foregroundColor: onInk,
        elevation: 2,
        extendedTextStyle: buttonText,
        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(radiusCard)),
      ),
      chipTheme: ChipThemeData(
        backgroundColor: surface,
        selectedColor: ink,
        showCheckmark: false,
        side: const BorderSide(color: line),
        shape: const StadiumBorder(),
        labelStyle: const TextStyle(fontFamily: fontSans, fontSize: 13, fontWeight: FontWeight.w600),
        secondaryLabelStyle: const TextStyle(
          fontFamily: fontSans,
          fontSize: 13,
          fontWeight: FontWeight.w600,
          color: onInk,
        ),
      ),
      segmentedButtonTheme: SegmentedButtonThemeData(
        style: SegmentedButton.styleFrom(
          backgroundColor: surface,
          foregroundColor: textPrimary,
          selectedBackgroundColor: ink,
          selectedForegroundColor: onInk,
          textStyle: buttonText,
          side: const BorderSide(color: border),
          shape: shape,
        ),
      ),
      checkboxTheme: CheckboxThemeData(
        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(4)),
        side: const BorderSide(color: border, width: 1.5),
      ),
      switchTheme: SwitchThemeData(
        thumbColor: const WidgetStatePropertyAll(surface),
        trackColor: WidgetStateProperty.resolveWith(
          (states) => states.contains(WidgetState.selected) ? ink : border,
        ),
        trackOutlineColor: const WidgetStatePropertyAll(Colors.transparent),
      ),
      listTileTheme: const ListTileThemeData(
        iconColor: textPrimary,
        titleTextStyle: TextStyle(
          fontFamily: fontSans,
          fontSize: 15,
          fontWeight: FontWeight.w500,
          color: textPrimary,
        ),
        subtitleTextStyle: TextStyle(fontFamily: fontSans, fontSize: 13, color: textSecondary),
      ),
      expansionTileTheme: const ExpansionTileThemeData(
        shape: Border(),
        collapsedShape: Border(),
        iconColor: textPrimary,
        collapsedIconColor: textSecondary,
      ),
      progressIndicatorTheme: const ProgressIndicatorThemeData(color: ink),
      snackBarTheme: SnackBarThemeData(
        behavior: SnackBarBehavior.floating,
        backgroundColor: ink,
        contentTextStyle: const TextStyle(fontFamily: fontSans, fontSize: 14, color: onInk),
        shape: shape,
      ),
      navigationBarTheme: NavigationBarThemeData(
        backgroundColor: surface,
        elevation: 0,
        height: 68,
        indicatorColor: ink,
        iconTheme: WidgetStateProperty.resolveWith(
          (states) => IconThemeData(
            size: 22,
            color: states.contains(WidgetState.selected) ? onInk : textSecondary,
          ),
        ),
        labelTextStyle: WidgetStateProperty.resolveWith((states) {
          final selected = states.contains(WidgetState.selected);
          return TextStyle(
            fontFamily: fontSans,
            fontSize: 12,
            fontWeight: selected ? FontWeight.w700 : FontWeight.w500,
            color: selected ? textPrimary : textSecondary,
          );
        }),
      ),
    );
  }
}

/// Bảy màu trạng thái của web quản trị (mục 2.4): cùng nghĩa thì cùng màu ở mọi màn. Giá trị lấy theo
/// `Tag` của Ant Design.
enum Tone {
  green(Color(0xFF389E0D), Color(0xFFF6FFED), Color(0xFFB7EB8F)),
  blue(Color(0xFF0958D9), Color(0xFFE6F4FF), Color(0xFF91CAFF)),
  gold(Color(0xFFAD6800), Color(0xFFFFFBE6), Color(0xFFFFE58F)),
  orange(Color(0xFFD46B08), Color(0xFFFFF7E6), Color(0xFFFFD591)),
  red(Color(0xFFCF1322), Color(0xFFFFF1F0), Color(0xFFFFA39E)),
  purple(Color(0xFF531DAB), Color(0xFFF9F0FF), Color(0xFFD3ADF7)),
  neutral(Color(0xFF3F3F46), Color(0xFFFAFAFA), Color(0xFFD9D9D9));

  const Tone(this.text, this.background, this.border);

  final Color text;
  final Color background;
  final Color border;
}
