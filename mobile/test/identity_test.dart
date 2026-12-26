import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:thai_son/main.dart';

void main() {
  for (final size in [
    const Size(320, 568),
    const Size(390, 844),
    const Size(412, 915),
  ]) {
    testWidgets('Logo and keyboard on ${size.width}', (tester) async {
      tester.view.devicePixelRatio = 1;
      tester.view.physicalSize = size;
      addTearDown(tester.view.reset);
      await tester.pumpWidget(const ThaiSon());
      await tester.pumpAndSettle();
      expect(find.bySemanticsLabel('Thái Sơn'), findsOneWidget);
      expect(find.textContaining('DEV.ONE'), findsNothing);
      expect(find.textContaining('Phát triển bởi'), findsNothing);
      expect(
        find.image(const AssetImage('assets/thaison.png')),
        findsOneWidget,
      );
      expect(find.image(const AssetImage('assets/fields.png')), findsOneWidget);
      for (final name in ['user', 'lock-key', 'eye']) {
        final glyph = find.image(AssetImage('assets/phosphor/$name.png'));
        expect(glyph, findsOneWidget);
        expect(tester.getSize(glyph).width, inInclusiveRange(20, 26));
      }
      await tester.enterText(find.byType(TextField).last, 'test');
      tester.view.viewInsets = const FakeViewPadding(bottom: 260);
      await tester.pumpAndSettle();
      expect(find.byType(TextField), findsNWidgets(2));
      expect(
        tester.widget<TextField>(find.byType(TextField).last).obscureText,
        isTrue,
      );
      await tester.ensureVisible(find.text('Đăng nhập'));
      await tester.pumpAndSettle();
      expect(find.text('Đăng nhập').hitTestable(), findsOneWidget);
    });
  }
}
