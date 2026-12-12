import 'package:flutter/material.dart';
import '../theme/app_theme.dart';

/// Thông báo kết quả ở cuối màn hình.
void showMessage(BuildContext context, String text, {bool error = false}) {
  ScaffoldMessenger.of(context)
    ..hideCurrentSnackBar()
    ..showSnackBar(
      SnackBar(content: Text(text), backgroundColor: error ? AppTheme.danger : null),
    );
}

/// Thẻ trắng trong danh sách, có lề sẵn; truyền [onTap] thì cả thẻ bấm được.
class AppCard extends StatelessWidget {
  final List<Widget> children;
  final VoidCallback? onTap;
  final CrossAxisAlignment align;

  const AppCard({
    super.key,
    required this.children,
    this.onTap,
    this.align = CrossAxisAlignment.start,
  });

  @override
  Widget build(BuildContext context) {
    return Padding(
      padding: const EdgeInsets.only(bottom: 12),
      child: Card(
        child: InkWell(
          onTap: onTap,
          child: Padding(
            padding: const EdgeInsets.all(AppTheme.pagePad),
            child: SizedBox(
              width: double.infinity,
              child: Column(crossAxisAlignment: align, children: children),
            ),
          ),
        ),
      ),
    );
  }
}

/// Dòng đầu của thẻ: tiêu đề bên trái, nhãn trạng thái bên phải.
class CardHeader extends StatelessWidget {
  final String title;
  final Widget? trailing;

  /// Mũi tên báo thẻ bấm được để mở màn khác.
  final bool chevron;

  const CardHeader(this.title, {super.key, this.trailing, this.chevron = false});

  @override
  Widget build(BuildContext context) {
    return Row(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Expanded(child: Text(title, style: AppTheme.cardTitle)),
        if (trailing != null) ...[const SizedBox(width: 10), trailing!],
        if (chevron) const Icon(Icons.chevron_right, size: 20, color: AppTheme.textSecondary),
      ],
    );
  }
}

/// Cụm nút của thẻ, cân giữa; không đủ chỗ thì xuống hàng và hàng dưới cũng nằm giữa.
class ButtonGroup extends StatelessWidget {
  final List<Widget> children;

  const ButtonGroup({super.key, required this.children});

  @override
  Widget build(BuildContext context) {
    return SizedBox(
      width: double.infinity,
      child: Wrap(
        alignment: WrapAlignment.center,
        spacing: 8,
        runSpacing: 8,
        children: children,
      ),
    );
  }
}

/// Tiêu đề một nhóm thẻ, có thể kèm một thao tác phụ bên phải.
class SectionTitle extends StatelessWidget {
  final String text;
  final Widget? action;

  const SectionTitle(this.text, {super.key, this.action});

  @override
  Widget build(BuildContext context) {
    return Padding(
      padding: EdgeInsets.only(top: 4, bottom: action == null ? 10 : 2),
      child: Row(
        children: [
          Expanded(
            child: Text(text, style: const TextStyle(fontSize: 16, fontWeight: FontWeight.w700)),
          ),
          ?action,
        ],
      ),
    );
  }
}

/// Một dòng nhãn và giá trị.
class InfoRow extends StatelessWidget {
  final String label;
  final String value;

  const InfoRow(this.label, this.value, {super.key});

  @override
  Widget build(BuildContext context) {
    return Padding(
      padding: const EdgeInsets.only(top: 6),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          SizedBox(width: 120, child: Text(label, style: AppTheme.secondary)),
          Expanded(
            child: Text(
              value,
              style: const TextStyle(fontSize: 13, height: 1.45, fontWeight: FontWeight.w600),
            ),
          ),
        ],
      ),
    );
  }
}

/// Khung nhắc có màu theo nghĩa, tương ứng `Alert` của web quản trị.
class NoticeBox extends StatelessWidget {
  final Tone tone;
  final IconData? icon;
  final List<Widget> children;

  const NoticeBox({super.key, required this.tone, this.icon, required this.children});

  NoticeBox.text(String text, {super.key, this.tone = Tone.red, this.icon})
      : children = [Text(text, style: const TextStyle(fontSize: 13, height: 1.45))];

  @override
  Widget build(BuildContext context) {
    return Container(
      width: double.infinity,
      padding: const EdgeInsets.all(12),
      decoration: BoxDecoration(
        color: tone.background,
        borderRadius: BorderRadius.circular(AppTheme.radius),
        border: Border.all(color: tone.border),
      ),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          if (icon != null) ...[
            Icon(icon, size: 18, color: tone.text),
            const SizedBox(width: 8),
          ],
          Expanded(
            child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: children),
          ),
        ],
      ),
    );
  }
}

/// Hàng chip lọc theo trạng thái, cuộn ngang khi không đủ chỗ.
class FilterChips extends StatelessWidget {
  final List<(String, String)> options;
  final String value;
  final ValueChanged<String> onChanged;

  const FilterChips({
    super.key,
    required this.options,
    required this.value,
    required this.onChanged,
  });

  @override
  Widget build(BuildContext context) {
    return Padding(
      padding: const EdgeInsets.only(bottom: 12),
      child: SingleChildScrollView(
        scrollDirection: Axis.horizontal,
        child: Row(
          children: [
            for (final (code, label) in options)
              Padding(
                padding: const EdgeInsets.only(right: 8),
                child: ChoiceChip(
                  label: Text(label),
                  // ChoiceChip không lấy màu chữ khi chọn từ theme.
                  labelStyle: TextStyle(
                    fontFamily: AppTheme.fontSans,
                    fontSize: 13,
                    fontWeight: FontWeight.w600,
                    color: code == value ? AppTheme.onInk : AppTheme.textPrimary,
                  ),
                  selected: code == value,
                  onSelected: (_) => onChanged(code),
                ),
              ),
          ],
        ),
      ),
    );
  }
}

class LoadingBlock extends StatelessWidget {
  const LoadingBlock({super.key});

  @override
  Widget build(BuildContext context) {
    return const Padding(
      padding: EdgeInsets.all(36),
      child: Center(child: CircularProgressIndicator()),
    );
  }
}

class ErrorBlock extends StatelessWidget {
  final String message;
  final VoidCallback onRetry;

  const ErrorBlock({super.key, required this.message, required this.onRetry});

  @override
  Widget build(BuildContext context) {
    return AppCard(
      align: CrossAxisAlignment.stretch,
      children: [
        NoticeBox.text(message, icon: Icons.error_outline),
        const SizedBox(height: 12),
        OutlinedButton(onPressed: onRetry, child: const Text('Thử lại')),
      ],
    );
  }
}

class EmptyBlock extends StatelessWidget {
  final String message;

  const EmptyBlock(this.message, {super.key});

  @override
  Widget build(BuildContext context) {
    return AppCard(
      align: CrossAxisAlignment.center,
      children: [
        const SizedBox(height: 12),
        const Icon(Icons.inbox_outlined, size: 32, color: AppTheme.border),
        const SizedBox(height: 8),
        Text(message, textAlign: TextAlign.center, style: AppTheme.secondary),
        const SizedBox(height: 12),
      ],
    );
  }
}

/// Vòng xoay nhỏ đặt trong nút đang gửi.
class ButtonSpinner extends StatelessWidget {
  final Color color;

  const ButtonSpinner({super.key, this.color = AppTheme.onInk});

  @override
  Widget build(BuildContext context) {
    return SizedBox(
      width: 18,
      height: 18,
      child: CircularProgressIndicator(strokeWidth: 2, color: color),
    );
  }
}

/// Logo chữ SS, tô theo [color] để dùng được trên cả nền sáng và nền tối.
class BrandLogo extends StatelessWidget {
  final double height;
  final Color color;

  const BrandLogo({super.key, required this.height, this.color = AppTheme.ink});

  @override
  Widget build(BuildContext context) {
    return Image.asset('assets/images/logo-mark.webp', height: height, color: color);
  }
}

/// Thanh nút chính ghim ở cuối màn hình biểu mẫu hoặc chi tiết.
class BottomAction extends StatelessWidget {
  final String label;
  final bool busy;

  /// Lỗi hiện ngay trên nút, để thấy được dù biểu mẫu dài phải cuộn.
  final String? error;
  final VoidCallback? onPressed;

  const BottomAction({
    super.key,
    required this.label,
    required this.onPressed,
    this.busy = false,
    this.error,
  });

  @override
  Widget build(BuildContext context) {
    return DecoratedBox(
      decoration: const BoxDecoration(
        color: AppTheme.surface,
        border: Border(top: BorderSide(color: AppTheme.line)),
      ),
      child: SafeArea(
        minimum: const EdgeInsets.all(12),
        child: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            if (error != null) ...[
              NoticeBox.text(error!, icon: Icons.error_outline),
              const SizedBox(height: 10),
            ],
            FilledButton(
              onPressed: busy ? null : onPressed,
              child: busy ? const ButtonSpinner(color: AppTheme.textSecondary) : Text(label),
            ),
          ],
        ),
      ),
    );
  }
}
