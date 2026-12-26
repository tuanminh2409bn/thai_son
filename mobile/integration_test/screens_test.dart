import 'package:flutter_test/flutter_test.dart';
import 'package:integration_test/integration_test.dart';
import 'package:thai_son/main.dart';

import '../test/mobile_flow_test.dart' show Shop, addFirstVisibleProduct, hit;

import 'capture.dart';

void main() {
  IntegrationTestWidgetsFlutterBinding.ensureInitialized();
  testWidgets('A0–A4 · Sáu màn trên thiết bị với sổ thử trong bộ nhớ', (
    t,
  ) async {
    final shop = Shop();
    await t.pumpWidget(ThaiSon(connection: shop));
    await t.pumpAndSettle();
    Future<void> screen(String id, Finder content) async {
      await t.pumpAndSettle();
      expect(content, findsWidgets);
      await captureScreen(id);
    }

    await hit(t, find.text('Đăng nhập'));
    await screen('01', find.text('Doanh thu thuần'));
    await hit(t, find.text('Hóa đơn'));
    await screen('06', find.text('09:00 · HD0'));
    await hit(t, find.text('Hàng hóa'));
    await screen('02', find.text('6 mã hàng'));
    await hit(t, find.text('Bán hàng'));
    await addFirstVisibleProduct(t);
    await screen('03', find.textContaining('Xem giỏ'));
    await hit(t, find.textContaining('Xem giỏ'));
    await screen('04', find.text('Giỏ hàng'));
    await hit(t, find.text('Thanh toán'));
    await screen('05', find.text('Cần thu lần này'));
    expect(shop.sent, isEmpty);
  });
}
