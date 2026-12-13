import 'dart:convert';
import 'dart:io';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:scentstation_staff/core/widgets/photos.dart';
import 'package:scentstation_staff/features/inventory/refill_worklist_tab.dart';
import 'device_test_screen_test.dart' show mountTest, reveal, unmount;
import 'support/device_test_backend.dart';

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();
  const channel = MethodChannel('plugins.flutter.io/image_picker');
  late Directory temp;
  late File photo;
  final sources = <int>[];
  setUp(() async {
    temp = await Directory.systemTemp.createTemp('refill-photo-test-');
    photo = File('${temp.path}/refill.png');
    await photo.writeAsBytes(
      base64Decode(
        'iVBORw0KGgoAAAANSUhEUgAAAAwAAAAMCAIAAADZF8uwAAAACXBIWXMAAAPoAAAD6AG1e1JrAAAAFUlEQVQYlWNIK3chiBhGFTEMwiAAABX/opEcsOIPAAAAAElFTkSuQmCC',
      ),
    );
    sources.clear();
    TestDefaultBinaryMessengerBinding.instance.defaultBinaryMessenger
        .setMockMethodCallHandler(channel, (call) async {
          if (call.method != 'pickImage') return null;
          sources.add((call.arguments as Map)['source'] as int);
          return photo.path;
        });
  });
  tearDown(() async {
    TestDefaultBinaryMessengerBinding.instance.defaultBinaryMessenger
        .setMockMethodCallHandler(channel, null);
    await temp.delete(recursive: true);
  });

  testWidgets('ảnh phiếu nạp chọn được từ camera và thư viện', (tester) async {
    final photos = <PendingPhoto>[];
    await tester.pumpWidget(
      MaterialApp(
        home: Scaffold(
          body: StatefulBuilder(
            builder: (context, update) => PhotoPickerSection(
              label: 'Ảnh nạp',
              photos: photos,
              max: 3,
              onChanged: () => update(() {}),
            ),
          ),
        ),
      ),
    );
    for (final label in ['Chụp ảnh', 'Thư viện']) {
      await tester.runAsync(() async {
        await tester.tap(find.text(label));
        await Future<void>.delayed(const Duration(milliseconds: 200));
      });
      await tester.pumpAndSettle();
    }
    expect(sources, [0, 1]);
    expect(photos.length, 2);
    await unmount(tester);
  });

  testWidgets(
    'hoàn tất nạp chỉ gửi sau checklist, tem và ảnh; gửi multipart có ảnh camera',
    (tester) async {
      tester.view.physicalSize = const Size(1200, 1800);
      tester.view.devicePixelRatio = 1;
      addTearDown(tester.view.resetPhysicalSize);
      addTearDown(tester.view.resetDevicePixelRatio);
      final backend = TestBackend();
      backend.routes.addAll({
        'GET /refill-worklist': {'items': <Object>[]},
        'GET /refill-sessions': {
          'items': [
            {
              'id': 'r1',
              'machineId': 'm1',
              'slotId': 's1',
              'slotNumber': 2,
              'status': 'STARTED',
              'fragranceProductId': 'p1',
            },
          ],
        },
        'GET /machine-sales-stops': {'items': <Object>[]},
        'GET /machines': {
          'items': [
            {'id': 'm1', 'serialNumber': 'M001', 'displayName': 'Máy thử'},
          ],
        },
        'GET /bottles': {
          'items': [
            {
              'id': 'b1',
              'batchId': 'batch1',
              'identifier': 'CHAI-001',
              'status': 'IN_STOCK',
              'kind': 'PLATFORM',
              'currentEstimatedMl': 500,
              'initialVolumeMl': 500,
            },
          ],
        },
        'GET /inventory-batches': {
          'items': [
            {'id': 'batch1'},
          ],
        },
        'POST /refill-sessions/r1/close': {'status': 'COMPLETED'},
      });
      await mountTest(
        tester,
        backend,
        home: const Scaffold(body: RefillWorklistTab()),
      );
      await reveal(tester, 'Đã nạp xong — Test máy');
      await tester.tap(find.text('Đã nạp xong — Test máy'));
      await tester.pumpAndSettle();
      await tester.tap(
        find.text(
          'Tôi xác nhận đã test máy thực tế và đã dừng tải, thoát TEST.',
        ),
      );
      await tester.pumpAndSettle();
      await tester.tap(find.text('Đã test — Tiếp tục checklist'));
      await tester.pumpAndSettle();
      for (final label in [
        'Đã mở cửa máy an toàn, không còn khách đang dùng',
        'Đã tháo chai cũ (nếu có) và đối chiếu mã chai',
        'Đã lắp chai mới đúng khớp nối, kiểm tra không rò rỉ',
        'Đã đóng kín cửa máy và kiểm tra đèn sẵn sàng',
        'Tem còn nguyên vẹn, không có chữ VOID',
      ]) {
        await tester.tap(find.text(label));
        await tester.pump();
      }
      await tester.enterText(
        find.widgetWithText(TextField, 'Mã tem trên nắp chai *'),
        'ABCDE-12345',
      );
      await tester.pumpAndSettle();
      final submit = find.widgetWithText(FilledButton, 'Lắp chai và mở bán');
      expect(tester.widget<FilledButton>(submit).onPressed, isNull);
      await tester.runAsync(() async {
        await tester.tap(find.text('Chụp ảnh'));
        await Future<void>.delayed(const Duration(milliseconds: 200));
      });
      await tester.pumpAndSettle();
      expect(tester.widget<FilledButton>(submit).onPressed, isNotNull);
      await tester.tap(submit);
      await tester.pumpAndSettle();
      final request = backend.requests.singleWhere(
        (r) => r.url.path.endsWith('/refill-sessions/r1/close'),
      );
      expect(request.headers['content-type'], contains('multipart/form-data'));
      final body = utf8.decode(request.bodyBytes, allowMalformed: true);
      expect(body, contains('name="photos"'));
      expect(body, contains('"newBottleId":"b1"'));
      expect(body, contains('"checklistCompleted":true'));
      expect(sources, [0]);
      await unmount(tester);
    },
  );
}
