import 'package:flutter/material.dart';
import '../../core/api/api_exception.dart';
import '../../core/auth/auth_scope.dart';
import '../../core/theme/app_theme.dart';
import '../../core/utils/formatters.dart';
import '../../core/widgets/common.dart';
import '../../core/widgets/status_badge.dart';
import 'machine_detail_screen.dart';

class MachinesTab extends StatefulWidget {
  const MachinesTab({super.key});

  @override
  State<MachinesTab> createState() => _MachinesTabState();
}

class _MachinesTabState extends State<MachinesTab> {
  bool _loading = true;
  String? _error;
  String _modeFilter = 'ALL';
  List<Map<String, dynamic>> _machines = [];

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    if (_loading && _machines.isEmpty && _error == null) {
      _load();
    }
  }

  Future<void> _load() async {
    final api = AuthScope.of(context).api;
    setState(() {
      _loading = true;
      _error = null;
    });
    try {
      final res = await api.get('/machines', query: {
        'page': 1,
        'pageSize': 100,
        if (_modeFilter != 'ALL') 'operatingMode': _modeFilter,
      }) as Map<String, dynamic>;
      if (!mounted) return;
      setState(() {
        _machines = List<Map<String, dynamic>>.from(res['items'] as List? ?? []);
        _loading = false;
      });
    } on ApiException catch (e) {
      if (!mounted) return;
      setState(() {
        _error = e.message;
        _loading = false;
      });
    }
  }

  @override
  Widget build(BuildContext context) {
    return RefreshIndicator(
      onRefresh: _load,
      child: ListView(
        padding: const EdgeInsets.all(AppTheme.pagePad),
        children: [
          FilterChips(
            options: const [
              ('ALL', 'Tất cả'),
              ('NORMAL', 'Bình thường'),
              ('DRAINING', 'Chờ bảo trì'),
              ('MAINTENANCE', 'Bảo trì'),
              ('TEST', 'Thử thiết bị'),
              ('DISABLED', 'Vô hiệu hóa'),
            ],
            value: _modeFilter,
            onChanged: (v) {
              setState(() => _modeFilter = v);
              _load();
            },
          ),
          if (_loading)
            const LoadingBlock()
          else if (_error != null)
            ErrorBlock(message: _error!, onRetry: _load)
          else if (_machines.isEmpty)
            const EmptyBlock('Không có máy nào ở chế độ này')
          else
            ..._machines.map(_buildMachineCard),
        ],
      ),
    );
  }

  Widget _buildMachineCard(Map<String, dynamic> m) {
    final name = m['displayName'] as String? ?? 'Máy';
    return AppCard(
      onTap: () async {
        await Navigator.of(context).push(
          MaterialPageRoute(
            builder: (_) => MachineDetailScreen(
              machineId: m['id'] as String,
              initialTitle: name,
            ),
          ),
        );
        await _load();
      },
      children: [
        CardHeader(
          name,
          trailing: StatusBadge.machineStatus(m['status'] as String?),
          chevron: true,
        ),
        const SizedBox(height: 4),
        Text('${m['serialNumber'] ?? '—'} · ${m['slotCount'] ?? 0} slot', style: AppTheme.secondary),
        const SizedBox(height: 10),
        Row(
          children: [
            StatusBadge.machineMode(m['operatingMode'] as String?),
            const SizedBox(width: 10),
            Expanded(
              child: Text(
                'Kết nối lần cuối ${formatDateTime(m['lastSeenAt'] as String?)}',
                textAlign: TextAlign.right,
                style: AppTheme.secondary,
              ),
            ),
          ],
        ),
      ],
    );
  }
}
