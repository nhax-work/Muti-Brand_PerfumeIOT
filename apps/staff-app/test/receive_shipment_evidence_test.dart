import 'dart:convert';
import 'dart:io';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:scentstation_staff/core/widgets/photos.dart';
import 'package:scentstation_staff/features/inventory/receive_shipment_screen.dart';
import 'package:scentstation_staff/features/inventory/shipment_detail_screen.dart';
import 'device_test_screen_test.dart' show mountTest, unmount;
import 'support/device_test_backend.dart';

const _receive = '/shipment-declarations/d1/receive';
const _evidence = '/shipment-declarations/d1/discrepancy-evidence';

Map<String, dynamic> _image(String id) => {
  'id': id,
  'url': 'https://media.example.test/$id.webp',
  'mediaType': 'IMAGE',
  'contentType': 'image/webp',
};

Map<String, dynamic> _shipment([List<Map<String, dynamic>> evidence = const []]) => {
  'id': 'd1',
  'status': 'DECLARED',
  'productName': 'Aurore Nocturne',
  'declaredQuantity': 10,
  'declaredBottleVolumeMl': 500,
  'expiryDate': '2028-01-01',
  'discrepancyEvidence': evidence,
};

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();
  const channel = MethodChannel('plugins.flutter.io/image_picker');
  late Directory temp;
  late TestBackend backend;

  setUp(() async {
    temp = await Directory.systemTemp.createTemp('receive-photo-test-');
    final photo = File('${temp.path}/lech.png');
    await photo.writeAsBytes(
      base64Decode(
        'iVBORw0KGgoAAAANSUhEUgAAAAwAAAAMCAIAAADZF8uwAAAACXBIWXMAAAPoAAAD6AG1e1JrAAAAFUlEQVQYlWNIK3chiBhGFTEMwiAAABX/opEcsOIPAAAAAElFTkSuQmCC',
      ),
    );
    TestDefaultBinaryMessengerBinding.instance.defaultBinaryMessenger.setMockMethodCallHandler(
      channel,
      (call) async => call.method == 'pickImage' ? photo.path : null,
    );
    backend = TestBackend();
    backend.routes['POST $_receive'] = {'declaration': _shipment(), 'batch': null};
    backend.routes['POST $_evidence'] = _shipment([_image('e1')]);
  });
  tearDown(() async {
    TestDefaultBinaryMessengerBinding.instance.defaultBinaryMessenger.setMockMethodCallHandler(
      channel,
      null,
    );
    await temp.delete(recursive: true);
  });

  Future<void> open(WidgetTester tester, Map<String, dynamic> shipment) async {
    tester.view.physicalSize = const Size(400, 1800);
    tester.view.devicePixelRatio = 1;
    addTearDown(tester.view.reset);
    await mountTest(tester, backend, home: ReceiveShipmentScreen(shipment: shipment));
  }

  Future<void> type(WidgetTester tester, String label, String text) async {
    await tester.enterText(find.widgetWithText(TextField, label), text);
    await tester.pumpAndSettle();
  }

  Future<void> takePhoto(WidgetTester tester) async {
    await tester.runAsync(() async {
      await tester.tap(find.text('Chụp ảnh'));
      await Future<void>.delayed(const Duration(milliseconds: 200));
    });
    await tester.pumpAndSettle();
  }

  Future<void> submit(WidgetTester tester) async {
    await tester.tap(find.widgetWithText(FilledButton, 'Tiếp nhận'));
    await tester.pumpAndSettle();
  }

  List<String> sent(String path) => [
    for (final r in backend.requests)
      if (r.url.path.endsWith(path)) r.method,
  ];

  testWidgets('test_FR_INV_25 lệch số chai phải có ảnh; gửi ảnh trước rồi mới tiếp nhận', (
    tester,
  ) async {
    await open(tester, _shipment());
    expect(find.byType(PhotoPickerSection), findsNothing);
    await type(tester, 'Số chai thực nhận *', '8');
    await type(tester, 'Lý do chênh lệch *', 'Vỡ 2 chai');
    expect(find.byType(PhotoPickerSection), findsOneWidget);

    await submit(tester);
    expect(find.text('Chụp hoặc chọn ít nhất 1 ảnh làm bằng chứng chênh lệch'), findsOneWidget);
    expect(sent(_receive), isEmpty);

    await takePhoto(tester);
    await submit(tester);
    final paths = [
      for (final r in backend.requests)
        if (r.url.path.contains('/shipment-declarations/')) r.url.path.split('/').last,
    ];
    expect(paths, ['discrepancy-evidence', 'receive']);
    final upload = backend.requests.firstWhere((r) => r.url.path.endsWith(_evidence));
    expect(upload.headers['content-type'], contains('multipart/form-data'));
    expect(utf8.decode(upload.bodyBytes, allowMalformed: true), contains('name="file"'));
    final body = jsonDecode(backend.requests.last.body) as Map;
    expect(body['receivedQuantity'], 8);
    expect(body['discrepancyNotes'], 'Vỡ 2 chai');
    await unmount(tester);
  });

  testWidgets('nhận 0 chai cũng cần ảnh, đúng số chai thì không', (tester) async {
    await open(tester, _shipment());
    await type(tester, 'Số chai thực nhận *', '0');
    expect(find.byType(PhotoPickerSection), findsOneWidget);
    await type(tester, 'Số chai thực nhận *', '10');
    expect(find.byType(PhotoPickerSection), findsNothing);
    await submit(tester);
    expect(sent(_receive), ['POST']);
    expect(sent(_evidence), isEmpty);
    await unmount(tester);
  });

  testWidgets('chỉ lệch dung tích thì cần lý do, không cần ảnh', (tester) async {
    await open(tester, _shipment());
    await type(tester, 'Dung tích ghi trên nhãn chai (ml) *', '450');
    expect(find.byType(PhotoPickerSection), findsNothing);
    await type(tester, 'Lý do chênh lệch *', 'Nhãn ghi 450 ml');
    await submit(tester);
    expect(sent(_receive), ['POST']);
    await unmount(tester);
  });

  testWidgets('tiếp nhận lỗi rồi bấm lại không gửi trùng ảnh, mở lại màn vẫn thấy ảnh', (
    tester,
  ) async {
    final shipment = _shipment();
    backend.receiveFailures = 1;
    await open(tester, shipment);
    await type(tester, 'Số chai thực nhận *', '8');
    await type(tester, 'Lý do chênh lệch *', 'Vỡ 2 chai');
    await takePhoto(tester);
    await submit(tester);
    expect(find.text('Số lô đã có'), findsOneWidget);
    expect(find.text('Ảnh đã gửi'), findsOneWidget);
    expect((shipment['discrepancyEvidence'] as List).single['id'], 'e1');
    await submit(tester);
    expect(sent(_evidence), ['POST']);
    expect(sent(_receive), ['POST', 'POST']);
    await unmount(tester);
  });

  testWidgets('xóa được ảnh đã gửi trước khi tiếp nhận', (tester) async {
    backend.routes['DELETE $_evidence/e1'] = _shipment();
    await open(tester, _shipment([_image('e1')]));
    await type(tester, 'Số chai thực nhận *', '8');
    await tester.tap(find.descendant(of: find.byType(PhotoStrip), matching: find.byIcon(Icons.close)));
    await tester.pumpAndSettle();
    expect(sent('$_evidence/e1'), ['DELETE']);
    expect(find.text('Ảnh đã gửi'), findsNothing);
    await unmount(tester);
  });

  testWidgets('chi tiết lô hiện bằng chứng chênh lệch', (tester) async {
    final shipment = _shipment([
      _image('e1'),
      {..._image('e2'), 'mediaType': 'VIDEO'},
    ])..['status'] = 'DISCREPANCY';
    tester.view.physicalSize = const Size(400, 1800);
    tester.view.devicePixelRatio = 1;
    addTearDown(tester.view.reset);
    await mountTest(tester, backend, home: ShipmentDetailScreen(shipment: shipment));
    expect(find.text('Bằng chứng chênh lệch'), findsOneWidget);
    expect(tester.widget<PhotoStrip>(find.byType(PhotoStrip)).urls, [
      'https://media.example.test/e1.webp',
    ]);
    expect(find.text('Có 1 video, xem trên web quản trị.'), findsOneWidget);
    await unmount(tester);
  });
}
