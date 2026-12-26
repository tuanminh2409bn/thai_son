import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:integration_test/integration_test.dart';
import 'package:thai_son/api.dart';
import 'package:thai_son/main.dart';

class _Pilot extends Api {
  _Pilot() : super(endpoint('http://127.0.0.1:18412', debug: true));
  Data? latest;
  int active = 0;
  @override
  Future<Data> request(String path, [Data? body]) async {
    active++;
    try {
      final data = await super.request(path, body);
      if (path == '/state') latest = data;
      return data;
    } finally {
      active--;
    }
  }
}

// Opening balance in two lots (one by conversion unit, one expired), then a
// sale by the conversion unit. Runs only against the local isolated server.
void main() {
  IntegrationTestWidgetsFlutterBinding.ensureInitialized();
  testWidgets('Tồn đầu kỳ theo lô, bán theo thùng', (t) async {
    const password = String.fromEnvironment('SAMPLE');
    const index = int.fromEnvironment('ROW', defaultValue: -1);
    const factor = int.fromEnvironment('FACTOR', defaultValue: 0);
    expect(password.isNotEmpty && index >= 0 && factor > 1, isTrue);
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

    Future<void> fill(String key, String value) async {
      final f = find.byKey(ValueKey(key));
      await t.ensureVisible(f);
      await t.enterText(f, value);
      await t.pumpAndSettle();
    }

    await t.enterText(find.byType(TextField).first, 'giamdoc');
    await t.enterText(find.byType(TextField).last, password);
    FocusManager.instance.primaryFocus?.unfocus();
    await t.pumpAndSettle();
    await press(find.text('Đăng nhập'));
    final rows = records(api.latest!['reference']['products']);
    final sku = rows[index]['C'] as String;
    expect(api.latest!['stock']['A'][sku], isNull);
    await press(find.text('Hàng hóa').last);
    await t.enterText(find.byType(TextField), sku);
    await t.pumpAndSettle();
    await press(
      find.descendant(of: find.byType(ListTile), matching: find.text(sku)),
    );
    await press(find.text('Ghi tồn đầu kỳ'));
    expect(find.textContaining('1 thùng = $factor chai'), findsOneWidget);
    await fill('price', '131000');
    await press(find.byKey(const ValueKey('unit0chaithùng')));
    await press(find.text('thùng').last);
    await fill('qty', '2');
    await fill('cost', '3000000');
    await fill('lot', 'L1');
    await fill('expiry', '2099-01-01');
    await press(find.text('Thêm lô'));
    await fill('qty1', '5');
    await fill('cost1', '125000');
    await fill('lot1', 'L2');
    await fill('expiry1', '2020-01-01');
    expect(find.textContaining('6.625.000'), findsOneWidget);
    FocusManager.instance.primaryFocus?.unfocus();
    await t.pumpAndSettle();
    await press(find.text('Ghi tồn đầu kỳ').last);
    expect(api.latest!['stock']['A'][sku], 2 * factor + 5);
    final product = records(api.latest!['products'])
        .firstWhere((p) => p['sku'] == sku);
    expect(product['units'], {'thùng': factor});

    await press(find.text('Bán hàng').last);
    await t.enterText(find.byType(TextField).first, sku);
    await t.pumpAndSettle();
    await press(find.byTooltip('Thêm $sku'));
    await press(find.textContaining('Xem giỏ'));
    await press(find.text('chai').last);
    await press(find.text('thùng').last);
    expect(find.text(money(131000 * factor)), findsWidgets);
    await press(find.text('Thanh toán'));
    await press(find.text('Xác nhận'));
    expect(api.latest!['stock']['A'][sku], factor + 5);
    final order = records(api.latest!['orders']).single;
    expect(order['net'], 131000 * factor);
    expect(order['lines'][0]['unit'], 'thùng');
    await t.pumpWidget(const SizedBox());
  });
}
