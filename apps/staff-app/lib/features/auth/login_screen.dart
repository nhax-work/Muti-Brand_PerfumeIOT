import 'package:flutter/material.dart';
import '../../core/auth/auth_scope.dart';
import '../../core/theme/app_theme.dart';
import '../../core/widgets/common.dart';

/// Đăng nhập — cùng nhận diện với trang đăng nhập web quản trị: nền trắng, chữ có chân, góc vuông.
class LoginScreen extends StatefulWidget {
  const LoginScreen({super.key});

  @override
  State<LoginScreen> createState() => _LoginScreenState();
}

class _LoginScreenState extends State<LoginScreen> {
  final _formKey = GlobalKey<FormState>();
  final _emailCtrl = TextEditingController();
  final _passwordCtrl = TextEditingController();
  bool _obscure = true;

  @override
  void dispose() {
    _emailCtrl.dispose();
    _passwordCtrl.dispose();
    super.dispose();
  }

  Future<void> _submit() async {
    if (!(_formKey.currentState?.validate() ?? false)) return;
    FocusScope.of(context).unfocus();
    await AuthScope.of(context).login(_emailCtrl.text, _passwordCtrl.text);
  }

  static const _square = OutlineInputBorder(
    borderRadius: BorderRadius.zero,
    borderSide: BorderSide(color: AppTheme.border),
  );

  static final _fieldDecoration = InputDecoration(
    enabledBorder: _square,
    focusedBorder: _square.copyWith(borderSide: const BorderSide(color: AppTheme.ink, width: 1.5)),
    errorBorder: _square.copyWith(borderSide: const BorderSide(color: AppTheme.danger)),
    focusedErrorBorder: _square.copyWith(
      borderSide: const BorderSide(color: AppTheme.danger, width: 1.5),
    ),
  );

  Widget _label(String text) => Padding(
        padding: const EdgeInsets.only(bottom: 8),
        child: Text(text, style: const TextStyle(fontSize: 14, fontWeight: FontWeight.w500)),
      );

  @override
  Widget build(BuildContext context) {
    final auth = AuthScope.of(context);

    return Scaffold(
      backgroundColor: AppTheme.surface,
      body: SafeArea(
        child: Center(
          child: SingleChildScrollView(
            padding: const EdgeInsets.symmetric(horizontal: 24, vertical: 32),
            child: ConstrainedBox(
              constraints: const BoxConstraints(maxWidth: 420),
              child: Form(
                key: _formKey,
                child: AutofillGroup(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.stretch,
                    children: [
                      const Row(
                        mainAxisAlignment: MainAxisAlignment.center,
                        children: [
                          BrandLogo(height: 34),
                          SizedBox(width: 12),
                          Text(
                            'SCENTSTATION',
                            style: TextStyle(
                              fontFamily: AppTheme.fontSerif,
                              fontSize: 24,
                              fontWeight: FontWeight.w500,
                            ),
                          ),
                        ],
                      ),
                      const SizedBox(height: 56),
                      const Text(
                        'Đăng nhập nhân viên',
                        style: TextStyle(
                          fontFamily: AppTheme.fontSerif,
                          fontSize: 26,
                          fontWeight: FontWeight.w600,
                        ),
                      ),
                      const SizedBox(height: 28),
                      if (auth.error != null) ...[
                        NoticeBox.text(auth.error!, icon: Icons.error_outline),
                        const SizedBox(height: 20),
                      ],
                      _label('Email'),
                      TextFormField(
                        controller: _emailCtrl,
                        keyboardType: TextInputType.emailAddress,
                        textInputAction: TextInputAction.next,
                        autocorrect: false,
                        autofillHints: const [AutofillHints.username],
                        decoration: _fieldDecoration,
                        validator: (v) =>
                            (v?.trim() ?? '').contains('@') ? null : 'Nhập địa chỉ email hợp lệ',
                      ),
                      const SizedBox(height: 20),
                      _label('Mật khẩu'),
                      TextFormField(
                        controller: _passwordCtrl,
                        obscureText: _obscure,
                        textInputAction: TextInputAction.done,
                        autofillHints: const [AutofillHints.password],
                        onFieldSubmitted: (_) => _submit(),
                        decoration: _fieldDecoration.copyWith(
                          suffixIcon: IconButton(
                            tooltip: _obscure ? 'Hiện mật khẩu' : 'Ẩn mật khẩu',
                            icon: Icon(
                              _obscure ? Icons.visibility_off_outlined : Icons.visibility_outlined,
                            ),
                            onPressed: () => setState(() => _obscure = !_obscure),
                          ),
                        ),
                        validator: (v) => (v ?? '').isEmpty ? 'Bắt buộc nhập mật khẩu' : null,
                      ),
                      const SizedBox(height: 32),
                      FilledButton(
                        onPressed: auth.loading ? null : _submit,
                        style: FilledButton.styleFrom(
                          minimumSize: const Size(0, 52),
                          shape: const RoundedRectangleBorder(),
                        ),
                        child: auth.loading ? const ButtonSpinner() : const Text('Đăng nhập'),
                      ),
                    ],
                  ),
                ),
              ),
            ),
          ),
        ),
      ),
    );
  }
}
