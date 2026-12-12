import 'package:flutter/material.dart';
import '../../core/api/api_exception.dart';
import '../../core/auth/auth_scope.dart';
import '../../core/theme/app_theme.dart';
import '../../core/utils/formatters.dart';
import '../../core/widgets/common.dart';

class ProfileTab extends StatelessWidget {
  const ProfileTab({super.key});

  Future<void> _showChangePassword(BuildContext context) async {
    final currentCtrl = TextEditingController();
    final newCtrl = TextEditingController();
    final confirmCtrl = TextEditingController();
    final formKey = GlobalKey<FormState>();

    await showDialog<void>(
      context: context,
      builder: (ctx) {
        bool saving = false;
        String? error;
        return StatefulBuilder(
          builder: (ctx, setState) => AlertDialog(
            title: const Text('Đổi mật khẩu'),
            content: Form(
              key: formKey,
              child: Column(
                mainAxisSize: MainAxisSize.min,
                children: [
                  if (error != null)
                    Padding(
                      padding: const EdgeInsets.only(bottom: 10),
                      child: NoticeBox.text(error!),
                    ),
                  TextFormField(
                    controller: currentCtrl,
                    obscureText: true,
                    decoration: const InputDecoration(labelText: 'Mật khẩu hiện tại'),
                    validator: (v) => (v == null || v.isEmpty) ? 'Bắt buộc nhập' : null,
                  ),
                  const SizedBox(height: 10),
                  TextFormField(
                    controller: newCtrl,
                    obscureText: true,
                    decoration: const InputDecoration(labelText: 'Mật khẩu mới'),
                    validator: (v) => (v == null || v.length < 8) ? 'Tối thiểu 8 ký tự' : null,
                  ),
                  const SizedBox(height: 10),
                  TextFormField(
                    controller: confirmCtrl,
                    obscureText: true,
                    decoration: const InputDecoration(labelText: 'Nhập lại mật khẩu mới'),
                    validator: (v) => v != newCtrl.text ? 'Mật khẩu không khớp' : null,
                  ),
                ],
              ),
            ),
            actions: [
              TextButton(onPressed: () => Navigator.pop(ctx), child: const Text('Hủy')),
              FilledButton(
                onPressed: saving
                    ? null
                    : () async {
                        if (!(formKey.currentState?.validate() ?? false)) return;
                        setState(() {
                          saving = true;
                          error = null;
                        });
                        try {
                          await AuthScope.of(context).changePassword(
                            currentCtrl.text,
                            newCtrl.text,
                          );
                          if (ctx.mounted) Navigator.pop(ctx);
                          if (context.mounted) {
                            showMessage(context, 'Đã đổi mật khẩu');
                          }
                        } on ApiException catch (e) {
                          setState(() {
                            saving = false;
                            error = e.message;
                          });
                        }
                      },
                child: const Text('Đổi mật khẩu'),
              ),
            ],
          ),
        );
      },
    );
  }

  @override
  Widget build(BuildContext context) {
    final auth = AuthScope.of(context);
    final user = auth.user;
    if (user == null) return const SizedBox.shrink();

    final canSwitchWorkspace =
        user.isSuperAdmin || (user.isOperationsStaff && user.isInventoryStaff);

    return ListView(
      padding: const EdgeInsets.all(AppTheme.pagePad),
      children: [
        AppCard(
          children: [
            Row(
              children: [
                CircleAvatar(
                  radius: 26,
                  backgroundColor: AppTheme.ink,
                  child: Text(
                    user.fullName.isNotEmpty ? user.fullName[0].toUpperCase() : 'S',
                    style: const TextStyle(
                      color: AppTheme.onInk,
                      fontSize: 20,
                      fontWeight: FontWeight.w700,
                    ),
                  ),
                ),
                const SizedBox(width: 14),
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(
                        user.fullName,
                        style: const TextStyle(fontSize: 16, height: 1.4, fontWeight: FontWeight.w700),
                      ),
                      Text(user.roles.map(roleLabel).join(', '), style: AppTheme.secondary),
                      Text(user.email, style: AppTheme.secondary),
                    ],
                  ),
                ),
              ],
            ),
          ],
        ),
        if (canSwitchWorkspace)
          AppCard(
            align: CrossAxisAlignment.stretch,
            children: [
              const Text('Công việc', style: AppTheme.cardTitle),
              const SizedBox(height: 12),
              SegmentedButton<String>(
                showSelectedIcon: false,
                segments: const [
                  ButtonSegment(value: 'OPERATIONS_STAFF', label: Text('Vận hành máy')),
                  ButtonSegment(value: 'INVENTORY_STAFF', label: Text('Kho vận')),
                ],
                selected: {auth.activeRoleMode},
                onSelectionChanged: (set) => auth.setActiveRoleMode(set.first),
              ),
            ],
          ),
        Card(
          child: Column(
            children: [
              ListTile(
                leading: const Icon(Icons.lock_outline),
                title: const Text('Đổi mật khẩu'),
                trailing: const Icon(Icons.chevron_right, color: AppTheme.textSecondary),
                onTap: () => _showChangePassword(context),
              ),
              const Divider(),
              ListTile(
                leading: const Icon(Icons.logout),
                title: const Text('Đăng xuất'),
                onTap: () => auth.logout(),
              ),
            ],
          ),
        ),
      ],
    );
  }
}
