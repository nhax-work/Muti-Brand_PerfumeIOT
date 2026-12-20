import 'dart:convert';
import 'dart:io';

import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:scentstation_kiosk/core/api/models.dart';
import 'package:scentstation_kiosk/core/i18n.dart';
import 'package:scentstation_kiosk/flow/order_flow.dart';
import 'package:scentstation_kiosk/ui/screens/catalog_rail.dart';
import 'package:scentstation_kiosk/ui/screens/catalog_screen.dart';
import 'package:scentstation_kiosk/ui/screens/payment_page.dart';
import 'package:scentstation_kiosk/ui/screens/product_detail_page.dart';
import 'package:shared_preferences/shared_preferences.dart';

import 'helpers.dart';

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();
  late I18n i18n;
  setUpAll(() async => i18n = await I18n.load());
  setUp(() {
    SharedPreferences.setMockInitialValues({});
    i18n.locale = I18n.defaultLocale;
  });

  Future<void> useKioskScreen(WidgetTester tester) async {
    tester.view.physicalSize = const Size(1280, 800);
    tester.view.devicePixelRatio = 1;
    addTearDown(tester.view.reset);
  }

  testWidgets(
    'test_FR_ORD_40_kiosk_allergy_warning_before_qr — cảnh báo dị ứng ở trang chi tiết, chưa có điều khoản QR',
    (tester) async {
      await useKioskScreen(tester);
      final s = testServices(i18n);
      var paid = false;
      await tester.pumpWidget(
        harness(
          s,
          ProductDetailPage(
            item: chanel,
            onPay: () => paid = true,
            onBack: () {},
          ),
        ),
      );

      expect(find.text(s.i18n.t('kiosk.allergyWarning')), findsOneWidget);
      expect(find.text('Chanel No 5'), findsOneWidget);
      expect(find.bySemanticsLabel('Nút số 1'), findsOneWidget);
      // Điều khoản bấm nút không còn ở trang chi tiết — nó nằm ở màn QR (FR-ORD-25).
      expect(find.textContaining('Quá giờ không hoàn tiền'), findsNothing);
      expect(paid, isFalse);
    },
  );

  testWidgets(
    'test_FR_PRD_07_kiosk_undeclared_allergens — chưa khai thì ghi chưa có thông tin',
    (tester) async {
      await useKioskScreen(tester);
      await tester.pumpWidget(
        harness(
          testServices(i18n),
          ProductDetailPage(item: chanel, onPay: () {}, onBack: () {}),
        ),
      );
      expect(
        find.text('Chất dễ gây dị ứng đã khai: Chưa có thông tin'),
        findsOneWidget,
      );
    },
  );

  testWidgets(
    'test_FR_PRD_07_kiosk_declared_allergens — đủ 26 chất ở màn thấp vẫn bấm được nút thanh toán',
    (tester) async {
      tester.view.physicalSize = const Size(1024, 600);
      tester.view.devicePixelRatio = 1;
      addTearDown(tester.view.reset);
      final catalog =
          jsonDecode(File('assets/i18n/vi.json').readAsStringSync())
              as Map<String, dynamic>;
      final codes = [
        for (final key in catalog.keys)
          if (key.startsWith('allergen.')) key.substring('allergen.'.length),
      ];
      expect(codes, hasLength(26));
      var paid = false;
      await tester.pumpWidget(
        harness(
          testServices(i18n),
          ProductDetailPage(
            item: KioskCatalogItem(
              slotId: 'slot-1',
              slotNumber: 1,
              available: true,
              brandName: 'Maison Aurore',
              product: KioskProduct.fromJson({
                'id': 'p1',
                'name': 'Chanel No 5',
                'allergenCodes': codes,
                'otherAllergens': ' Nhựa thơm Peru ',
              }),
              pricePerSpray: '35000.0000',
              currency: 'VND',
            ),
            onPay: () => paid = true,
            onBack: () {},
          ),
        ),
      );
      expect(tester.takeException(), isNull);
      expect(
        find.textContaining('Chất dễ gây dị ứng đã khai: Linalool, Limonene'),
        findsOneWidget,
      );
      expect(find.textContaining('Nhựa thơm Peru'), findsOneWidget);
      await tester.tap(find.textContaining('Thanh toán'));
      expect(paid, isTrue);
    },
  );

  testWidgets(
    'test_FR_ORD_40_kiosk_allergy_warning_follows_language — đổi sang tiếng Anh thì cảnh báo đổi ngay',
    (tester) async {
      await useKioskScreen(tester);
      final s = testServices(i18n);
      await tester.pumpWidget(
        harness(
          s,
          ProductDetailPage(item: chanel, onPay: () {}, onBack: () {}),
        ),
      );
      s.i18n.locale = KioskLocale.en;
      await tester.pump();

      expect(
        find.textContaining('May irritate skin if you are allergic'),
        findsOneWidget,
      );
    },
  );

  testWidgets(
    'test_FR_ORD_02_kiosk_detail_back_returns_to_catalog — nút quay lại đóng trang chi tiết',
    (tester) async {
      await useKioskScreen(tester);
      final s = testServices(i18n);
      s.catalog.data = const KioskCatalog(
        machineSerial: 'M001',
        machineStatus: 'ONLINE',
        operatingMode: 'NORMAL',
        items: [chanel],
      );

      await tester.pumpWidget(harness(s, CatalogScreen(onHome: () {})));
      await tester.pump();

      await tester.tap(find.text('Chanel No 5').first);
      await tester.pump();
      await tester.pump(const Duration(milliseconds: 600));
      expect(find.byType(ProductDetailPage), findsOneWidget);

      await tester.tap(find.text(s.i18n.t('kiosk.backToCatalog')));
      await tester.pump();
      await tester.pump(const Duration(milliseconds: 600));
      expect(find.byType(ProductDetailPage), findsNothing);
      expect(find.byType(CatalogRail), findsOneWidget);

      await tester.pumpWidget(const SizedBox());
    },
  );

  testWidgets(
    'test_FR_ORD_25_show_press_terms_before_payment — màn QR hiện điều khoản bấm nút cạnh mã',
    (tester) async {
      await useKioskScreen(tester);
      final s = testServices(i18n);
      final flow = OrderFlowController(
        api: s.api,
        session: s.session,
        pendingOrders: s.pendingOrders,
        onExit: (_) {},
      );
      flow.item = chanel;
      flow.startPayment();

      await tester.pumpWidget(
        harness(
          s,
          ListenableBuilder(
            listenable: flow,
            builder: (_, _) => PaymentPage(item: chanel, flow: flow),
          ),
        ),
      );
      await tester.pump(const Duration(milliseconds: 600));

      expect(
        find.text(
          'Thanh toán xong, bấm nút số 1 trong 60 giây. Quá giờ không hoàn tiền.',
        ),
        findsOneWidget,
      );
      expect(find.bySemanticsLabel('Quét mã để thanh toán'), findsWidgets);
      expect(find.text('Hủy'), findsOneWidget);

      // Đã có mã QR thì bấm Hủy phải hỏi lại trước (FR-ORD-33).
      await tester.tap(find.text('Hủy'));
      await tester.pump();
      expect(find.text(s.i18n.t('kiosk.cancelAnyway')), findsOneWidget);

      flow.dispose();
      await tester.pumpWidget(const SizedBox());
    },
  );

  testWidgets(
    'test_FR_ORD_01_suspended_rented_slot_keeps_info_and_is_disabled — slot đã thuê tạm ngừng vẫn hiện thông tin nhưng bôi mờ và không bấm được',
    (tester) async {
      await useKioskScreen(tester);
      final s = testServices(i18n);
      const suspended = KioskCatalogItem(
        slotId: 'slot-susp',
        slotNumber: 3,
        available: false,
        brandName: 'Maison Aurore',
        product: KioskProduct(id: 'prd-susp', name: 'Aurore Mist'),
        pricePerSpray: '30000.0000',
        currency: 'VND',
      );
      s.catalog.data = const KioskCatalog(
        machineSerial: 'M001',
        machineStatus: 'ONLINE',
        operatingMode: 'NORMAL',
        items: [suspended],
      );

      await tester.pumpWidget(harness(s, CatalogScreen(onHome: () {})));
      await tester.pump();

      expect(find.text('Aurore Mist'), findsWidgets);
      expect(find.text('MAISON AURORE'), findsWidgets);
      expect(find.text('TẠM NGỪNG'), findsWidgets);

      await tester.tap(find.text('Aurore Mist').first);
      await tester.pump();
      expect(find.byType(ProductDetailPage), findsNothing);

      await tester.pumpWidget(const SizedBox());
    },
  );
}
