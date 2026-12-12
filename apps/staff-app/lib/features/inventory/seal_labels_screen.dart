import 'package:flutter/material.dart';
import '../../core/api/api_exception.dart';
import '../../core/auth/auth_scope.dart';
import '../../core/theme/app_theme.dart';
import '../../core/utils/formatters.dart';
import '../../core/widgets/common.dart';

/// Mã tem niêm phong của từng chai nền tảng trong một phiếu chiết (ADR-0038 mục 5.3).
class SealLabelsScreen extends StatefulWidget {
  final String sessionId;

  const SealLabelsScreen({super.key, required this.sessionId});

  @override
  State<SealLabelsScreen> createState() => _SealLabelsScreenState();
}

class _SealLabelsScreenState extends State<SealLabelsScreen> {
  String? _error;
  List<Map<String, dynamic>>? _labels;

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    if (_labels == null && _error == null) _load();
  }

  Future<void> _load() async {
    final api = AuthScope.of(context).api;
    try {
      final res = await api.get('/decant-sessions/${widget.sessionId}/seal-labels');
      if (!mounted) return;
      setState(() {
        _labels = List<Map<String, dynamic>>.from(res as List);
        _error = null;
      });
    } on ApiException catch (e) {
      if (!mounted) return;
      setState(() => _error = e.message);
    }
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(title: const Text('Tem niêm phong')),
      body: ListView(
        padding: const EdgeInsets.all(AppTheme.pagePad),
        children: [
          NoticeBox.text(
            'Dán tem lên nắp đúng chai trước khi cất kho. In tem ở web quản trị, mục Chiết chai.',
            tone: Tone.blue,
            icon: Icons.info_outline,
          ),
          const SizedBox(height: 12),
          if (_error != null)
            ErrorBlock(message: _error!, onRetry: _load)
          else if (_labels == null)
            const LoadingBlock()
          else
            for (final l in _labels!)
              AppCard(
                children: [
                  Text(
                    l['sealCode'] as String? ?? '—',
                    style: const TextStyle(fontSize: 22, fontWeight: FontWeight.w700, letterSpacing: 1),
                  ),
                  const SizedBox(height: 4),
                  InfoRow('Chai', l['identifier'] as String? ?? '—'),
                  InfoRow('Sản phẩm', '${l['productName']} · ${l['brandName']}'),
                  InfoRow('Dung tích', formatMl(l['volumeMl'])),
                  InfoRow('Hạn sử dụng', expiryText(l['expiresAt'] as String?)),
                ],
              ),
        ],
      ),
    );
  }
}
