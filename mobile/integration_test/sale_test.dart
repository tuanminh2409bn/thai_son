import 'dart:convert';
import 'dart:io';

import 'package:thai_son/api.dart';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:integration_test/integration_test.dart';
import 'package:thai_son/main.dart';

import 'usb.dart';

// Simulate losing only the first confirmation after the real local commit.
// The replay still traverses HTTP and the server's idempotency check.
class _LostConfirmation extends Api {
  _LostConfirmation(super.origin);
  final attempts = <String>[];
  final completed = <String>[];
  int inFlight = 0;
  int? stage;
  @override
  Future<Data> request(String path, [Data? body]) async {
    final sale = path == '/action' && body?['type'] == 'sell';
    if (sale) attempts.add(jsonEncode(body));
    inFlight++;
    try {
      final result = await super.request(path, body);
      if (path == '/state') {
        final shipments = records(result['delivery']);
        if (shipments.isNotEmpty) stage = shipments.single['stage'] as int;
      }
      completed.add(path);
      if (sale && attempts.length == 1) {
        throw const SocketException('Mất phản hồi thử');
      }
      return result;
    } on ApiError catch (error) {
      completed.add('$path HTTP ${error.status}');
      rethrow;
    } catch (error) {
      completed.add('$path ${error.runtimeType}');
      rethrow;
    } finally {
      inFlight--;
    }
  }
}

void main() {
  final binding = IntegrationTestWidgetsFlutterBinding.ensureInitialized();
  setUp(binding.testTextInput.register);
  tearDown(binding.testTextInput.unregister);
  useUsbLedger();
  testWidgets('U06 chọn kho, khách, bán năm bao và kiểm tra tồn', (
    tester,
  ) async {
    const url = String.fromEnvironment('THAI_SON_URL');
    expect(Uri.parse(url).host, '127.0.0.1');
    final api = _LostConfirmation(endpoint(url, debug: true));
    await tester.pumpWidget(ThaiSon(connection: api));
    await tester.pumpAndSettle();
    Future<void> press(Finder finder) async {
      await tester.pumpAndSettle();
      await tester.ensureVisible(finder);
      await tester.pumpAndSettle();
      expect(finder.hitTestable(), findsOneWidget);
      await tester.tap(finder);
      await tester.pumpAndSettle();
      // A quiet frame does not imply that login, a write or its subsequent
      // state read has finished, especially over a fresh USB connection.
      final timer = Stopwatch()..start();
      while (api.inFlight > 0 && timer.elapsed < const Duration(seconds: 25)) {
        await tester.pump(const Duration(milliseconds: 100));
        if (api.inFlight == 0) await tester.pumpAndSettle();
      }
      expect(api.inFlight, 0, reason: 'Chưa hoàn tất HTTP sau khi bấm $finder');
    }

    const password = String.fromEnvironment('SAMPLE');
    expect(password.isNotEmpty, isTrue);
    final fields = find.byType(TextField);
    await tester.enterText(fields.first, 'mobile');
    await tester.enterText(fields.last, password);
    expect(tester.widget<TextField>(fields.first).controller?.text, 'mobile');
    expect(
      tester.widget<TextField>(fields.last).controller?.text == password,
      isTrue,
    );
    await press(find.text('Đăng nhập'));
    expect(api.completed, ['/login', '/state']);
    expect(find.text('Đăng nhập'), findsNothing);
    expect(find.text('Kho B'), findsNothing);
    expect(find.text('Báo cáo'), findsNothing);
    expect(find.textContaining('Tồn 20 bao'), findsOneWidget);
    await press(find.text('Khách lẻ'));
    await press(find.text('Đại lý'));
    expect(find.textContaining('Vàng −5%'), findsOneWidget);
    for (var i = 0; i < 5; i++) {
      await press(find.byTooltip('Thêm X'));
    }
    await press(find.byTooltip('Chuyển hóa đơn'));
    await press(find.text('+ Thêm hóa đơn'));
    expect(find.text('HĐ 2'), findsOneWidget);
    await press(find.text('Hóa đơn'));
    expect(find.textContaining('0 chứng từ'), findsOneWidget);
    await press(find.text('Bán hàng'));
    await press(find.byTooltip('Chuyển hóa đơn'));
    await press(find.text('Hóa đơn 1 · 1 mã'));
    expect(find.textContaining('Vàng −5%'), findsOneWidget);
    await press(find.textContaining('Xem giỏ'));
    expect(find.text('2.375.000 ₫'), findsWidgets);
    // On a phone with larger text the cart footer may not be built yet.
    final reserve = find.widgetWithText(TextButton, 'Đặt hàng');
    if (reserve.evaluate().isEmpty) {
      await tester.scrollUntilVisible(
        reserve,
        240,
        scrollable: find.descendant(
          of: find.byType(ListView),
          matching: find.byWidgetPredicate(
            (w) => w is Scrollable && w.axisDirection == AxisDirection.down,
          ),
        ),
      );
    }
    await press(reserve);
    await tester.enterText(find.byType(TextFormField), '200000');
    await press(find.text('Xác nhận'));
    expect(find.textContaining('Tồn 20 bao'), findsOneWidget);
    await press(find.text('Hóa đơn'));
    await press(find.byTooltip('Đơn đặt và báo giá'));
    await press(find.text('Đặt hàng TS000001'));
    await press(find.byTooltip('Địa chỉ giao'));
    await tester.enterText(
      find.widgetWithText(TextField, 'Địa chỉ giao hàng'),
      'Điểm nhận thử',
    );
    await press(find.text('Xác nhận'));
    await press(find.textContaining('Thanh toán'));
    expect(find.textContaining('Đã cọc 200.000 ₫'), findsWidgets);
    await tester.enterText(find.byType(TextFormField), '800000');
    await tester.pumpAndSettle();
    expect(find.text('Còn nợ 1.375.000 ₫'), findsOneWidget);
    await press(find.text('Xác nhận'));
    expect(api.attempts.length, 1);
    await press(find.text('Gửi lại cùng mã đơn'));
    expect(api.attempts.length, 2);
    expect(api.attempts.first, api.attempts.last);
    final sale = jsonDecode(api.attempts.first);
    expect(sale['ticket'], 'TS000001');
    expect(sale['paid'], 1000000);
    expect(sale['total'], 2375000);
    expect(sale['lines'].single['qty'], 5);
    expect(sale['lines'].single['price'], 475000);
    expect(find.textContaining('Đã ghi đơn TS000002'), findsOneWidget);
    expect(find.textContaining('Tồn 15 bao'), findsOneWidget);
    Future<void> delivery(String stage, String action) async {
      await press(find.text('Khác').last);
      await press(find.text('Giao hàng và COD'));
      await press(find.text('TS000002 · $stage'));
      // The "Giao lại" filter remains behind the sheet.
      final command = find.widgetWithText(FilledButton, action);
      expect(command, findsOneWidget);
      await press(command);
    }

    Future<void> enter(String key, String value) async {
      final f = find.byKey(ValueKey(key));
      await tester.ensureVisible(f);
      await tester.enterText(f, value);
      await tester.pumpAndSettle();
    }

    Future<void> confirmDelivery(int expectedStage) async {
      final start = api.completed.length;
      await press(find.text('Xác nhận'));
      // A route can finish popping before the write starts. The bottom
      // navigation also stays hidden while the native IME is dismissing.
      final timer = Stopwatch()..start();
      final tab = find.text('Bán hàng').hitTestable();
      while ((api.completed.length < start + 2 ||
              api.inFlight > 0 ||
              tab.evaluate().isEmpty) &&
          timer.elapsed < const Duration(seconds: 25)) {
        await tester.pump(const Duration(milliseconds: 100));
      }
      await tester.pumpAndSettle();
      expect(api.completed.skip(start), ['/action', '/state']);
      expect(api.stage, expectedStage);
      expect(api.inFlight, 0);
      expect(
        tab,
        findsOneWidget,
        reason: 'Thanh điều hướng sau bước $expectedStage',
      );
    }

    await delivery('Chờ giao', 'Phân công giao');
    await enter('phone', '0900000000');
    await enter('run', 'TEST-01');
    await enter('vehicle', 'XE 01');
    await enter('route', 'Tuyến 1');
    await enter('driver', 'Tài xế thử');
    await press(find.text('Tiếp tục'));
    await enter('capacity', '2000');
    await confirmDelivery(1);
    await delivery('Đang giao', 'Báo giao thất bại');
    await enter('reason', 'Hẹn lại');
    await confirmDelivery(3);
    await delivery('Giao thất bại', 'Giao lại');
    await press(find.text('Tiếp tục'));
    await confirmDelivery(1);
    await delivery('Đang giao', 'Xác nhận đã giao');
    await confirmDelivery(2);
    await press(find.text('Bán hàng'));
    expect(find.textContaining('Tồn 15 bao'), findsOneWidget);
    await press(find.text('Hóa đơn'));
    await press(find.textContaining('TS000002'));
    expect(find.text('Đã giao'), findsWidgets);
    expect(find.text('1.375.000 ₫'), findsWidgets);
    expect(find.text('1.000.000 ₫'), findsWidgets);
    await tester.binding.handlePopRoute();
    await tester.pumpAndSettle();
    await press(find.text('Khác'));
    await press(find.byTooltip('Đăng xuất'));
    expect(find.text('Đăng nhập'), findsOneWidget);
  });
}
