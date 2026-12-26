import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:thai_son/api.dart';
import 'package:thai_son/main.dart';

import 'lookup_test.dart' show DemoApi;

class OpenApi extends DemoApi {
  OpenApi(super.loginName);
  final sent = <Data>[];
  @override
  Future<Data> request(String path, [Data? body]) async {
    if (path == '/action') {
      sent.add(body!);
      return {'id': 'TEST_RECEIPT'};
    }
    return super.request(path, body);
  }
}

void main() {
  for (final sku in ['TEST1', 'TEST3']) {
    for (final width in [390, 412]) {
      testWidgets('Open A cashier checkout $sku $width', (t) async {
        final api = OpenApi(sku == 'TEST1' ? 'opened' : 'extended');
        t.view.devicePixelRatio = 1;
        t.view.physicalSize = Size(width.toDouble(), 844);
        addTearDown(t.view.reset);
        await t.pumpWidget(ThaiSon(connection: api));
        await t.pumpAndSettle();
        await t.enterText(find.byType(TextField).first, 'cashier');
        await t.enterText(find.byType(TextField).last, 'tester');
        Future<void> hit(Finder f) async {
          await t.ensureVisible(f);
          await t.pumpAndSettle();
          await t.tap(f);
          await t.pumpAndSettle();
        }

        await hit(find.text('Đăng nhập'));
        await hit(find.byTooltip('Thêm $sku'));
        await hit(find.textContaining('Xem giỏ'));
        await hit(find.text('Thanh toán'));
        await hit(find.text('Xác nhận'));
        final sale = api.sent.single;
        expect(sale['warehouse'], 'A');
        expect(sale['type'], 'sell');
        expect(sale['paid'], 25000);
        expect(sale['total'], 25000);
        expect(sale['lines'].single['sku'], sku);
        expect(sale['lines'].single['qty'], 1);
        await t.pumpWidget(const SizedBox());
      });
    }
  }
}
