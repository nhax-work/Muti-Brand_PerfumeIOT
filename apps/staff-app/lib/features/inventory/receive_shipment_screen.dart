import 'package:flutter/material.dart';
import '../../core/api/api_exception.dart';
import '../../core/auth/auth_scope.dart';
import '../../core/theme/app_theme.dart';
import '../../core/utils/formatters.dart';
import '../../core/widgets/common.dart';
import '../../core/widgets/photos.dart';

/// Tiếp nhận và đối chiếu khai báo gửi hàng (FR-INV-24 tới 26). Trả `true` khi đã tiếp nhận.
/// Lệch số chai thì máy chủ đòi ít nhất một ảnh bằng chứng (ADR-0055).
class ReceiveShipmentScreen extends StatefulWidget {
  final Map<String, dynamic> shipment;

  const ReceiveShipmentScreen({super.key, required this.shipment});

  @override
  State<ReceiveShipmentScreen> createState() => _ReceiveShipmentScreenState();
}

class _ReceiveShipmentScreenState extends State<ReceiveShipmentScreen> {
  late final _declaredQty = widget.shipment['declaredQuantity'] as int? ?? 0;
  late final _declaredMl = (widget.shipment['declaredBottleVolumeMl'] as num?)?.toDouble();
  late final _qty = TextEditingController(text: '$_declaredQty');
  late final _ml = TextEditingController(
    text: _declaredMl == null ? '' : formatNumber(_declaredMl, maxDigits: 2).replaceAll('.', ''),
  );
  final _batch = TextEditingController(
    text: 'LOT-${DateTime.now().toIso8601String().substring(0, 10).replaceAll('-', '')}',
  );
  final _sealCodes = TextEditingController();
  final _notes = TextEditingController();

  /// Ảnh chụp trên máy, chờ gửi. Gửi xong ảnh nào thì ảnh đó chuyển sang [_evidence].
  final _pending = <PendingPhoto>[];

  /// Bằng chứng máy chủ đã giữ: gửi từ lần thử trước hoặc từ web. Có thể gồm video.
  late List<Map<String, dynamic>> _evidence = _evidenceOf(widget.shipment);
  bool _saving = false;
  String? _error;

  @override
  void dispose() {
    for (final c in [_qty, _ml, _batch, _sealCodes, _notes]) {
      c.dispose();
    }
    super.dispose();
  }

  /// `SHIPMENT_EVIDENCE_MAX_FILES` của máy chủ.
  static const _maxEvidence = 3;

  static List<Map<String, dynamic>> _evidenceOf(Map<String, dynamic> shipment) =>
      List<Map<String, dynamic>>.from(shipment['discrepancyEvidence'] as List? ?? []);

  /// Ghi cả vào khai báo mà màn danh sách đang giữ, để thoát ra vào lại vẫn thấy ảnh đã gửi.
  void _keepEvidence(Object? response) {
    if (response is! Map<String, dynamic>) return;
    _evidence = _evidenceOf(response);
    widget.shipment['discrepancyEvidence'] = _evidence;
  }

  bool get _quantityDiffers {
    final qty = int.tryParse(_qty.text.trim());
    return qty != null && qty != _declaredQty;
  }

  bool get _receivingBottles => (int.tryParse(_qty.text.trim()) ?? 0) > 0;

  /// Lệch số chai hoặc lệch dung tích đều phải ghi lý do (ADR-0038 mục 4.2).
  bool get _differs {
    final qty = int.tryParse(_qty.text.trim());
    if (qty == null) return false;
    final ml = parseDecimal(_ml.text);
    return qty != _declaredQty || (qty > 0 && ml != null && ml != _declaredMl);
  }

  String? _validate() {
    final qty = int.tryParse(_qty.text.trim());
    if (qty == null || qty < 0) return 'Số chai thực nhận không hợp lệ';
    if (qty > 0 && (parseDecimal(_ml.text) ?? 0) <= 0) return 'Nhập dung tích ghi trên nhãn chai';
    if (_batch.text.trim().isEmpty) return 'Nhập số lô';
    if (_differs && _notes.text.trim().isEmpty) return 'Nhập lý do chênh lệch';
    if (_quantityDiffers && _evidence.isEmpty && _pending.isEmpty) {
      return 'Chụp hoặc chọn ít nhất 1 ảnh làm bằng chứng chênh lệch';
    }
    return null;
  }

  Future<void> _submit() async {
    final invalid = _validate();
    setState(() => _error = invalid);
    if (invalid != null) return;
    setState(() => _saving = true);
    final api = AuthScope.of(context).api;
    final path = '/shipment-declarations/${widget.shipment['id']}';
    // Chốt số liệu trước khi gửi ảnh: tải ảnh mất vài giây, ô nhập vẫn sửa được trong lúc đó.
    final receivingBottles = _receivingBottles;
    final quantityDiffers = _quantityDiffers;
    final sealCodes = _sealCodes.text
        .split(RegExp(r'[\r\n,;]+'))
        .map((e) => e.trim())
        .where((e) => e.isNotEmpty)
        .toList();
    final body = {
      'receivedQuantity': int.parse(_qty.text.trim()),
      if (receivingBottles) 'receivedBottleVolumeMl': parseDecimal(_ml.text),
      'batchNumber': _batch.text.trim(),
      if (receivingBottles && sealCodes.isNotEmpty) 'receivedSealCodes': sealCodes,
      if (_differs) 'discrepancyNotes': _notes.text.trim(),
    };
    try {
      // Gửi từng ảnh và bỏ khỏi danh sách chờ ngay, nên bấm lại sau khi lỗi không gửi trùng.
      while (quantityDiffers && _pending.isNotEmpty) {
        final photo = _pending.first;
        final saved = await api.uploadFile(
          '$path/discrepancy-evidence',
          fieldName: 'file',
          bytes: photo.bytes,
          filename: photo.name,
        );
        if (!mounted) return;
        setState(() {
          _pending.remove(photo);
          _keepEvidence(saved);
        });
      }
      await api.post('$path/receive', body: body);
      if (!mounted) return;
      showMessage(
        context,
        receivingBottles ? 'Đã tiếp nhận lô hàng và tạo chai vào kho' : 'Đã ghi nhận không nhận được chai nào',
      );
      Navigator.pop(context, true);
    } on ApiException catch (e) {
      if (!mounted) return;
      setState(() {
        _saving = false;
        _error = e.message;
      });
    }
  }

  Future<void> _removeEvidence(String evidenceId) async {
    setState(() {
      _saving = true;
      _error = null;
    });
    try {
      final saved = await AuthScope.of(context).api.delete(
        '/shipment-declarations/${widget.shipment['id']}/discrepancy-evidence/$evidenceId',
      );
      if (!mounted) return;
      setState(() {
        _saving = false;
        _keepEvidence(saved);
      });
    } on ApiException catch (e) {
      if (!mounted) return;
      setState(() {
        _saving = false;
        _error = e.message;
      });
    }
  }

  Widget _evidenceSection(BuildContext context) {
    final api = AuthScope.of(context).api;
    final images = _evidence.where((e) => e['mediaType'] != 'VIDEO').toList();
    final videos = _evidence.length - images.length;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        if (images.isNotEmpty) ...[
          const Text('Ảnh đã gửi', style: TextStyle(fontSize: 13, fontWeight: FontWeight.w600)),
          const SizedBox(height: 8),
          PhotoStrip(
            [for (final e in images) api.resolveMediaUrl(e['url'] as String)],
            size: 72,
            onRemove: _saving ? null : (i) => _removeEvidence(images[i]['id'] as String),
          ),
          const SizedBox(height: 12),
        ],
        if (videos > 0) ...[
          Text('Đã có $videos video bằng chứng gửi từ web.', style: AppTheme.secondary),
          const SizedBox(height: 12),
        ],
        PhotoPickerSection(
          label: 'Ảnh bằng chứng chênh lệch * (1–$_maxEvidence ảnh, tối đa 5 MB/ảnh)',
          photos: _pending,
          max: _maxEvidence - _evidence.length,
          enabled: !_saving,
          onChanged: () => setState(() => _error = null),
        ),
      ],
    );
  }

  @override
  Widget build(BuildContext context) {
    final s = widget.shipment;
    final expiry = s['expiryDate'] as String?;
    return Scaffold(
      appBar: AppBar(title: const Text('Tiếp nhận lô hàng')),
      body: ListView(
        padding: const EdgeInsets.all(AppTheme.pagePad),
        children: [
          AppCard(
            children: [
              CardHeader(s['productName'] as String? ?? 'Khai báo gửi hàng'),
              const SizedBox(height: 4),
              InfoRow('Khai báo', '$_declaredQty chai × ${formatMl(_declaredMl)}'),
              InfoRow('Hạn sử dụng', expiryText(expiry)),
              const SizedBox(height: 12),
              if (expiry == null)
                NoticeBox.text(
                  'Vẫn tiếp nhận được. Thương hiệu sẽ bổ sung hạn khi nộp giấy tờ chính hãng.',
                  tone: Tone.gold,
                  icon: Icons.error_outline,
                )
              else
                NoticeBox.text(
                  'Hạn do thương hiệu khai. Nếu nhãn chai ghi ngày khác, báo thương hiệu sửa khi nộp giấy tờ chính hãng.',
                  tone: Tone.blue,
                  icon: Icons.info_outline,
                ),
            ],
          ),
          AppCard(
            children: [
              TextField(
                controller: _qty,
                keyboardType: TextInputType.number,
                onChanged: (_) => setState(() {}),
                decoration: const InputDecoration(labelText: 'Số chai thực nhận *'),
              ),
              if (_receivingBottles) ...[
                const SizedBox(height: 12),
                TextField(
                  controller: _ml,
                  keyboardType: const TextInputType.numberWithOptions(decimal: true),
                  onChanged: (_) => setState(() {}),
                  decoration: const InputDecoration(
                    labelText: 'Dung tích ghi trên nhãn chai (ml) *',
                  ),
                ),
              ],
              const SizedBox(height: 12),
              TextField(
                controller: _batch,
                maxLength: 100,
                decoration: const InputDecoration(labelText: 'Số lô *', counterText: ''),
              ),
              if (_receivingBottles) ...[
                const SizedBox(height: 12),
                TextField(
                  controller: _sealCodes,
                  maxLines: 4,
                  decoration: const InputDecoration(
                    labelText: 'Mã tem thực nhận trên chai vật lý',
                    helperText: 'Mỗi dòng một mã tem (đọc trực tiếp trên chai thực tế).',
                  ),
                ),
              ],
              if (_differs) ...[
                const SizedBox(height: 12),
                NoticeBox.text(
                  _quantityDiffers
                      ? 'Số chai thực nhận khác khai báo. Ghi rõ lý do và gửi ít nhất 1 ảnh làm bằng chứng.'
                      : 'Dung tích khác khai báo. Ghi rõ lý do chênh lệch.',
                  tone: Tone.gold,
                  icon: Icons.error_outline,
                ),
                const SizedBox(height: 12),
                TextField(
                  controller: _notes,
                  maxLines: 2,
                  decoration: const InputDecoration(labelText: 'Lý do chênh lệch *'),
                ),
                if (_quantityDiffers) ...[
                  const SizedBox(height: 12),
                  _evidenceSection(context),
                ],
              ],
            ],
          ),
        ],
      ),
      bottomNavigationBar: BottomAction(
        label: 'Tiếp nhận',
        busy: _saving,
        error: _error,
        onPressed: _submit,
      ),
    );
  }
}
