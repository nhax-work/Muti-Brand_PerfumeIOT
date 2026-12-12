import 'dart:convert';
import 'package:flutter/material.dart';
import '../../core/api/api_exception.dart';
import '../../core/auth/auth_scope.dart';
import '../../core/theme/app_theme.dart';
import '../../core/utils/formatters.dart';
import '../../core/widgets/common.dart';
import '../../core/widgets/photos.dart';
import 'seal_labels_screen.dart';

// Giới hạn theo `spec/constraints.md`; máy chủ vẫn là nơi quyết định.
const _maxBottleMl = 500.0; // PLATFORM_BOTTLE_MAX_ML
const _maxLossPercent = 2.0; // DECANT_LOSS_MAX_PERCENT
const _maxPhotos = 3; // SHIPMENT_PHOTO_MAX_PER_KIND

/// Số chai tối đa máy chủ trả trong một lần hỏi.
const _pageSize = 200;

/// Mở màn tạo phiếu chiết, xong thì sang màn mã tem. Trả `true` khi đã tạo phiếu.
Future<bool> createDecantSession(BuildContext context, {String? batchId}) async {
  final navigator = Navigator.of(context);
  final id = await navigator.push<String>(
    MaterialPageRoute(builder: (_) => DecantCreateScreen(batchId: batchId)),
  );
  if (id == null) return false;
  await navigator.push<void>(MaterialPageRoute(builder: (_) => SealLabelsScreen(sessionId: id)));
  return true;
}

/// Trả id phiếu vừa tạo.
class DecantCreateScreen extends StatefulWidget {
  /// Lô chọn sẵn khi mở từ một chai gốc.
  final String? batchId;

  const DecantCreateScreen({super.key, this.batchId});

  @override
  State<DecantCreateScreen> createState() => _DecantCreateScreenState();
}

class _DecantCreateScreenState extends State<DecantCreateScreen> {
  List<Map<String, dynamic>>? _batches;
  String? _loadError;
  late String? _batchId = widget.batchId;

  /// Chai gốc còn trong kho của lô đang chọn, xếp theo mã như máy chủ lấy.
  List<Map<String, dynamic>>? _originals;

  final _count = TextEditingController(text: '1');
  final _outputs = [TextEditingController()];
  final _notes = TextEditingController();
  final _photos = <PendingPhoto>[];
  bool _saving = false;
  String? _error;

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    if (_batches == null && _loadError == null) _load();
  }

  @override
  void dispose() {
    for (final c in [_count, _notes, ..._outputs]) {
      c.dispose();
    }
    super.dispose();
  }

  Future<void> _load() async {
    final api = AuthScope.of(context).api;
    try {
      final res = await api.get('/inventory-batches', query: {'page': 1, 'pageSize': _pageSize});
      if (!mounted) return;
      final items = List<Map<String, dynamic>>.from((res as Map)['items'] as List? ?? []);
      setState(() {
        _loadError = null;
        // Lô đã chiết hết thì không còn chai gốc, bỏ khỏi danh sách chọn.
        _batches = items.where((b) {
          num ml(String key) => b[key] as num? ?? 0;
          return b['id'] == widget.batchId ||
              ml('decantedVolumeMl') + ml('decantLossMl') < ml('receivedVolumeMl');
        }).toList();
        if (!_batches!.any((b) => b['id'] == _batchId)) _batchId = null;
      });
      if (_batchId != null) await _loadOriginals(_batchId!);
    } on ApiException catch (e) {
      if (!mounted) return;
      setState(() => _loadError = e.message);
    }
  }

  Future<void> _loadOriginals(String batchId) async {
    final api = AuthScope.of(context).api;
    setState(() {
      _batchId = batchId;
      _originals = null;
      _error = null;
    });
    try {
      final res = await api.get('/bottles', query: {
        'page': 1,
        'pageSize': _pageSize,
        'batchId': batchId,
        'kind': 'ORIGINAL',
        'status': 'IN_STOCK',
      });
      if (!mounted || _batchId != batchId) return;
      setState(() {
        _originals = List<Map<String, dynamic>>.from((res as Map)['items'] as List? ?? [])
          ..sort((a, b) => '${a['identifier']}'.compareTo('${b['identifier']}'));
      });
    } on ApiException catch (e) {
      if (!mounted || _batchId != batchId) return;
      setState(() => _error = e.message);
    }
  }

  int get _countValue => int.tryParse(_count.text.trim()) ?? 0;

  /// Tổng ml của các chai sẽ mở; `null` khi chưa đếm được đủ số chai đã nhập.
  double? get _volumeIn {
    final originals = _originals;
    if (originals == null || _countValue < 1 || _countValue > originals.length) return null;
    return originals
        .take(_countValue)
        .fold<double>(0, (sum, b) => sum + (b['currentEstimatedMl'] as num? ?? 0));
  }

  double get _volumeOut => _outputs.fold(0, (sum, c) => sum + (parseDecimal(c.text) ?? 0));

  bool get _lossHigh {
    final volumeIn = _volumeIn;
    if (volumeIn == null || volumeIn <= 0 || _volumeOut <= 0) return false;
    return (volumeIn - _volumeOut) * 100 / volumeIn > _maxLossPercent;
  }

  String? _validate() {
    if (_batchId == null) return 'Chọn lô hàng đem chiết';
    if (_countValue < 1) return 'Nhập số chai gốc đem đổ';
    final available = _originals?.length;
    if (available != null && available < _pageSize && _countValue > available) {
      return 'Lô chỉ còn $available chai gốc trong kho';
    }
    for (final c in _outputs) {
      final ml = parseDecimal(c.text) ?? 0;
      if (ml <= 0) return 'Nhập số ml đã đổ vào từng chai nền tảng';
      if (ml > _maxBottleMl) return 'Mỗi chai nền tảng chứa tối đa ${formatMl(_maxBottleMl)}';
    }
    final volumeIn = _volumeIn;
    if (volumeIn != null && _volumeOut > volumeIn) return 'Số ml đổ ra nhiều hơn số ml trong chai gốc';
    if (_lossHigh && _notes.text.trim().isEmpty) {
      return 'Hao hụt trên ${formatNumber(_maxLossPercent)}%, cần ghi lý do';
    }
    if (_photos.isEmpty) return 'Cần ít nhất 1 ảnh chai gốc trước khi mở';
    return null;
  }

  Future<void> _submit() async {
    final invalid = _validate();
    setState(() => _error = invalid);
    if (invalid != null) return;
    setState(() => _saving = true);
    try {
      final res = await AuthScope.of(context).api.uploadForm(
        '/decant-sessions',
        fileField: 'photos',
        files: [for (final p in _photos) (name: p.name, bytes: p.bytes)],
        fields: {
          'payload': jsonEncode({
            'batchId': _batchId,
            'originalCount': _countValue,
            'outputVolumesMl': [for (final c in _outputs) parseDecimal(c.text)],
            if (_notes.text.trim().isNotEmpty) 'notes': _notes.text.trim(),
          }),
        },
      );
      if (!mounted) return;
      showMessage(context, 'Đã tạo phiếu chiết');
      Navigator.pop(context, (res as Map)['id'] as String);
    } on ApiException catch (e) {
      if (!mounted) return;
      setState(() {
        _saving = false;
        _error = e.message;
      });
    }
  }

  @override
  Widget build(BuildContext context) {
    final batches = _batches;
    final hasBatches = batches != null && batches.isNotEmpty;
    return Scaffold(
      appBar: AppBar(title: const Text('Tạo phiếu chiết')),
      body: ListView(
        padding: const EdgeInsets.all(AppTheme.pagePad),
        children: [
          if (_loadError != null)
            ErrorBlock(message: _loadError!, onRetry: _load)
          else if (batches == null)
            const LoadingBlock()
          else if (!hasBatches)
            const EmptyBlock('Kho không còn lô nào có chai gốc để chiết')
          else ...[
            _buildOriginals(batches),
            _buildOutputs(),
            _buildEvidence(),
          ],
        ],
      ),
      bottomNavigationBar: hasBatches
          ? BottomAction(
              label: 'Tạo phiếu chiết',
              busy: _saving,
              error: _error,
              onPressed: _submit,
            )
          : null,
    );
  }

  Widget _buildOriginals(List<Map<String, dynamic>> batches) {
    final originals = _originals;
    final volumeIn = _volumeIn;
    return AppCard(
      children: [
        const CardHeader('Chai gốc đem đổ'),
        const SizedBox(height: 12),
        DropdownButtonFormField<String>(
          initialValue: _batchId,
          isExpanded: true,
          decoration: const InputDecoration(labelText: 'Lô hàng *'),
          items: [
            for (final b in batches)
              DropdownMenuItem(
                value: b['id'] as String,
                child: Text(
                  '${b['batchNumber']} · ${b['productName'] ?? ''}',
                  overflow: TextOverflow.ellipsis,
                ),
              ),
          ],
          onChanged: (v) {
            if (v != null) _loadOriginals(v);
          },
        ),
        const SizedBox(height: 12),
        TextField(
          controller: _count,
          keyboardType: TextInputType.number,
          onChanged: (_) => setState(() {}),
          decoration: const InputDecoration(labelText: 'Số chai gốc *'),
        ),
        if (_batchId != null && originals != null) ...[
          const SizedBox(height: 8),
          Text(
            originals.isEmpty
                ? 'Lô này không còn chai gốc trong kho.'
                : 'Trong kho còn ${originals.length >= _pageSize ? 'ít nhất $_pageSize' : originals.length} chai gốc.'
                    '${volumeIn == null ? '' : ' Đem đổ ${formatMl(volumeIn)}.'}',
            style: AppTheme.secondary,
          ),
        ],
      ],
    );
  }

  Widget _buildOutputs() {
    final volumeIn = _volumeIn;
    final volumeOut = _volumeOut;
    return AppCard(
      children: [
        const CardHeader('Chai nền tảng nhận nước hoa'),
        const SizedBox(height: 4),
        Text(
          'Mỗi dòng là một chai, tối đa ${formatMl(_maxBottleMl)}. Mỗi chai được cấp một mã tem.',
          style: AppTheme.secondary,
        ),
        for (int i = 0; i < _outputs.length; i++) ...[
          const SizedBox(height: 12),
          Row(
            children: [
              Expanded(
                child: TextField(
                  key: ObjectKey(_outputs[i]),
                  controller: _outputs[i],
                  keyboardType: const TextInputType.numberWithOptions(decimal: true),
                  onChanged: (_) => setState(() {}),
                  decoration: InputDecoration(labelText: 'Chai ${i + 1} (ml) *'),
                ),
              ),
              if (_outputs.length > 1)
                IconButton(
                  tooltip: 'Bỏ chai này',
                  onPressed: () => setState(() => _outputs.removeAt(i)),
                  icon: const Icon(Icons.remove_circle_outline),
                ),
            ],
          ),
        ],
        const SizedBox(height: 12),
        ButtonGroup(
          children: [
            OutlinedButton.icon(
              onPressed: () => setState(() => _outputs.add(TextEditingController())),
              icon: const Icon(Icons.add, size: 18),
              label: const Text('Thêm chai nền tảng'),
            ),
          ],
        ),
        if (volumeIn != null && volumeOut > 0) ...[
          const SizedBox(height: 12),
          if (volumeOut > volumeIn)
            NoticeBox.text(
              'Đổ ra ${formatMl(volumeOut)}, nhiều hơn ${formatMl(volumeIn)} trong chai gốc. '
              'Kiểm tra lại số chai hoặc số ml.',
            )
          else
            NoticeBox.text(
              'Đổ vào ${formatMl(volumeIn)}, ra ${formatMl(volumeOut)}, '
              'hao hụt ${formatMl(volumeIn - volumeOut)}.',
              tone: _lossHigh ? Tone.gold : Tone.neutral,
            ),
        ],
      ],
    );
  }

  Widget _buildEvidence() {
    return AppCard(
      children: [
        PhotoPickerSection(
          label: 'Ảnh chai gốc trước khi mở *',
          photos: _photos,
          max: _maxPhotos,
          onChanged: () {
            if (mounted) setState(() {});
          },
        ),
        const SizedBox(height: 8),
        const Text(
          'Chụp chai gốc còn nguyên niêm phong của hãng, tối đa $_maxPhotos ảnh.',
          style: AppTheme.secondary,
        ),
        const SizedBox(height: 14),
        TextField(
          controller: _notes,
          maxLines: 2,
          decoration: InputDecoration(
            labelText: _lossHigh ? 'Lý do hao hụt *' : 'Ghi chú (không bắt buộc)',
          ),
        ),
      ],
    );
  }
}
