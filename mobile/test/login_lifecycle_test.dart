import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:thai_son/main.dart';

void main() {
  testWidgets('D1 · quay lại sau khi mất tiêu điểm phải che mật khẩu', (
    tester,
  ) async {
    await tester.pumpWidget(const ThaiSon());
    await tester.pumpAndSettle();
    final password = find.byType(TextField).last;
    await tester.enterText(password, 'Mẫu cục bộ');
    await tester.tap(find.byTooltip('Hiện mật khẩu'));
    await tester.pumpAndSettle();
    expect(tester.widget<TextField>(password).obscureText, isFalse);
    expect(find.byTooltip('Ẩn mật khẩu'), findsOneWidget);
    tester.binding.handleAppLifecycleStateChanged(AppLifecycleState.inactive);
    await tester.pumpAndSettle();
    expect(tester.widget<TextField>(password).obscureText, isTrue);
    tester.binding.handleAppLifecycleStateChanged(AppLifecycleState.resumed);
    await tester.pumpAndSettle();
    expect(tester.widget<TextField>(password).obscureText, isTrue);
    expect(find.byTooltip('Hiện mật khẩu'), findsOneWidget);
    expect(find.byTooltip('Ẩn mật khẩu'), findsNothing);
  });
}
