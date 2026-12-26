import 'dart:io';

import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:integration_test/integration_test.dart';
import 'package:thai_son/api.dart';
import 'package:thai_son/main.dart';

class _Pilot extends Api {
  _Pilot() : super(endpoint('http://127.0.0.1:18412', debug: true));
  Data? latest;
  int active = 0;
  final keys = <String>[];
  @override
  Future<Data> request(String path, [Data? body]) async {
    active++;
    try {
      final data = await super.request(path, body);
      if (path == '/state') latest = data;
      if (path == '/action') {
        keys.add(body!['key']);
        if (keys.length == 1) throw const SocketException('Mất phản hồi thử');
      }
      return data;
    } finally {
      active--;
    }
  }
}

void main() {
  IntegrationTestWidgetsFlutterBinding.ensureInitialized();
  testWidgets('Nhập từ danh mục và khôi phục phản hồi', (t) async {
    const password = String.fromEnvironment('SAMPLE');
    const index = int.fromEnvironment('ROW', defaultValue: -1);
    expect(password.isNotEmpty && index >= 0, isTrue);
    final api = _Pilot();
    await t.pumpWidget(ThaiSon(connection: api));
    await t.pumpAndSettle();
    Future<void> press(Finder f) async {
      await t.ensureVisible(f);
      await t.pumpAndSettle();
      await t.tap(f);
      await t.pumpAndSettle();
      final timer = Stopwatch()..start();
      while (api.active > 0 && timer.elapsed.inSeconds < 25) {
        await t.pump(const Duration(milliseconds: 100));
      }
      expect(api.active, 0);
      await t.pumpAndSettle();
    }

    await t.enterText(find.byType(TextField).first, 'giamdoc');
    await t.enterText(find.byType(TextField).last, password);
    // The software keyboard may cover the button on small emulators.
    FocusManager.instance.primaryFocus?.unfocus();
    await t.pumpAndSettle();
    await press(find.text('Đăng nhập'));
    final rows = records(api.latest!['reference']['products']);
    expect(rows.length, 5301);
    final sku = rows[index]['C'] as String;
    expect(api.latest!['stock']['A'][sku], isNull);
    await press(find.text('Hàng hóa').last);
    await t.enterText(find.byType(TextField), sku);
    await t.pumpAndSettle();
    await press(
      find.descendant(of: find.byType(ListTile), matching: find.text(sku)),
    );
    await press(find.text('Nhập hàng tại kho A'));
    await press(find.text('Nhà cung cấp'));
    await press(find.text('Test').last);
    for (final e in {
      'qty': '3',
      'cost': '12000',
      'price': '25000',
      'lot': 'TEST',
      'expiry': '2099-01-01',
      'fee': '3',
      'paid': '10000',
    }.entries) {
      final f = find.byKey(ValueKey(e.key));
      await t.ensureVisible(f);
      await t.enterText(f, e.value);
      await t.pumpAndSettle();
    }
    expect(find.textContaining('26.003'), findsOneWidget);
    await press(find.text('Ghi phiếu nhập'));
    await press(find.text('Gửi lại cùng mã đơn'));
    expect(api.keys.length, 2);
    expect(api.keys.first == api.keys.last, isTrue);
    expect(api.latest!['stock']['A'][sku], 3);
    expect(records(api.latest!['purchases']).single['due'], 26003);
    await press(find.text('Bán hàng').last);
    await t.enterText(find.byType(TextField).first, sku);
    await t.pumpAndSettle();
    await press(find.byTooltip('Thêm $sku'));
    await press(find.textContaining('Xem giỏ'));
    await press(find.text('Thanh toán'));
    await press(find.text('Xác nhận'));
    expect(api.latest!['stock']['A'][sku], 2);
    expect(records(api.latest!['orders']).single['net'], 25000);
    await t.pumpWidget(const SizedBox());
  });
}
