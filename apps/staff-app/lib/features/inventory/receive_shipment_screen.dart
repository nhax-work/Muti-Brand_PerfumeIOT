import 'package:flutter/material.dart';
import '../../core/api/api_exception.dart';
import '../../core/auth/auth_scope.dart';
import '../../core/theme/app_theme.dart';
import '../../core/utils/formatters.dart';
import '../../core/widgets/common.dart';

/// Tiếp nhận và đối chiếu khai báo gửi hàng (FR-INV-24 tới 26). Trả `true` khi đã tiếp nhận.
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
  final _notes = TextEditingController();
  bool _saving = false;
  String? _error;

  @override
  void dispose() {
    for (final c in [_qty, _ml, _batch, _notes]) {
      c.dispose();
    }
    super.dispose();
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
    return null;
  }

  Future<void> _submit() async {
    final invalid = _validate();
    setState(() => _error = invalid);
    if (invalid != null) return;
    setState(() => _saving = true);
    try {
      await AuthScope.of(context).api.post(
        '/shipment-declarations/${widget.shipment['id']}/receive',
        body: {
          'receivedQuantity': int.parse(_qty.text.trim()),
          if (_receivingBottles) 'receivedBottleVolumeMl': parseDecimal(_ml.text),
          'batchNumber': _batch.text.trim(),
          if (_differs) 'discrepancyNotes': _notes.text.trim(),
        },
      );
      if (!mounted) return;
      showMessage(
        context,
        _receivingBottles ? 'Đã tiếp nhận lô hàng và tạo chai vào kho' : 'Đã ghi nhận không nhận được chai nào',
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
              if (_differs) ...[
                const SizedBox(height: 12),
                NoticeBox.text(
                  'Số chai hoặc dung tích khác khai báo. Ghi rõ lý do chênh lệch.',
                  tone: Tone.gold,
                  icon: Icons.error_outline,
                ),
                const SizedBox(height: 12),
                TextField(
                  controller: _notes,
                  maxLines: 2,
                  decoration: const InputDecoration(labelText: 'Lý do chênh lệch *'),
                ),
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
