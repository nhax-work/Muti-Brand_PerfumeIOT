import 'package:flutter/material.dart';
import '../api/api_exception.dart';
import '../auth/auth_scope.dart';
import '../theme/app_theme.dart';
import 'common.dart';

/// Hộp thoại xác thực lại mật khẩu theo FR-AUTH-09 để lấy `X-Reauth-Token` cho thao tác nhạy cảm.
Future<String?> promptReauthToken(BuildContext context, {String? actionDescription}) {
  return showDialog<String>(
    context: context,
    barrierDismissible: false,
    builder: (ctx) => _ReauthDialog(actionDescription: actionDescription),
  );
}

class _ReauthDialog extends StatefulWidget {
  final String? actionDescription;

  const _ReauthDialog({this.actionDescription});

  @override
  State<_ReauthDialog> createState() => _ReauthDialogState();
}

class _ReauthDialogState extends State<_ReauthDialog> {
  final _controller = TextEditingController();
  bool _submitting = false;
  bool _obscure = true;
  String? _error;

  @override
  void dispose() {
    _controller.dispose();
    super.dispose();
  }

  Future<void> _submit() async {
    final pwd = _controller.text;
    if (pwd.isEmpty) {
      setState(() => _error = 'Bắt buộc nhập mật khẩu');
      return;
    }
    setState(() {
      _submitting = true;
      _error = null;
    });
    try {
      final token = await AuthScope.of(context).reauthenticate(pwd);
      if (mounted) Navigator.of(context).pop(token);
    } on ApiException catch (e) {
      if (mounted) {
        setState(() {
          _submitting = false;
          _error = e.message;
        });
      }
    } catch (_) {
      if (mounted) {
        setState(() {
          _submitting = false;
          _error = 'Đã có lỗi. Thử lại sau ít phút.';
        });
      }
    }
  }

  @override
  Widget build(BuildContext context) {
    return AlertDialog(
      title: const Text('Xác thực lại mật khẩu'),
      content: Column(
        mainAxisSize: MainAxisSize.min,
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text(
            widget.actionDescription ?? 'Thao tác này cần nhập lại mật khẩu để tiếp tục.',
            style: AppTheme.secondary,
          ),
          const SizedBox(height: 14),
          TextField(
            controller: _controller,
            obscureText: _obscure,
            autofocus: true,
            onSubmitted: (_) => _submit(),
            decoration: InputDecoration(
              labelText: 'Mật khẩu',
              errorText: _error,
              suffixIcon: IconButton(
                icon: Icon(_obscure ? Icons.visibility_off_outlined : Icons.visibility_outlined),
                onPressed: () => setState(() => _obscure = !_obscure),
              ),
            ),
          ),
        ],
      ),
      actions: [
        TextButton(
          onPressed: _submitting ? null : () => Navigator.of(context).pop(null),
          child: const Text('Hủy'),
        ),
        FilledButton(
          onPressed: _submitting ? null : _submit,
          child: _submitting
              ? const ButtonSpinner()
              : const Text('Xác nhận'),
        ),
      ],
    );
  }
}
