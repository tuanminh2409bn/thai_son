import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:thai_son/main.dart';

import 'round_b_test.dart' show Branch;
import 'mobile_flow_test.dart' show Shop, start, hit;

void main() {
  test('Nền dùng chung cho hộp thoại, bảng trượt và menu đều trắng', () {
    final colors = shopTheme().colorScheme;
    for (final color in [
      colors.surfaceContainerLow,
      colors.surfaceContainer,
      colors.surfaceContainerHigh,
    ]) {
      expect(color, Colors.white);
    }
  });
  Future<Shop> basket(WidgetTester t) async {
    final api = Shop();
    await start(t, api, width: 390);
    await hit(t, find.text('Bán hàng').last);
    await hit(t, find.byTooltip('Thêm X'));
    await hit(t, find.textContaining('Xem giỏ'));
    return api;
  }

  testWidgets('Đang nhập có dấu nghìn, giữ con trỏ và chặn sai nhóm', (
    t,
  ) async {
    final api = await basket(t);
    await hit(t, find.text('Thanh toán'));
    final paid = find.byKey(const ValueKey('paid'));
    final editor = find.descendant(
      of: paid,
      matching: find.byType(EditableText),
    );
    final c = t.widget<EditableText>(editor).controller;
    await t.showKeyboard(paid);
    expect(c.text, '625.000');
    for (final pair in {
      '1000': '1.000',
      '10000': '10.000',
      '100000': '100.000',
      '1000000': '1.000.000',
    }.entries) {
      await t.enterText(paid, pair.key);
      expect(c.text, pair.value);
    }
    await t.enterText(paid, '1234');
    c.selection = const TextSelection.collapsed(offset: 3);
    t.testTextInput.updateEditingValue(
      const TextEditingValue(
        text: '1.2534',
        selection: TextSelection.collapsed(offset: 4),
      ),
    );
    expect(c.text, '12.534');
    expect(c.selection.extentOffset, 4);
    c.selection = const TextSelection.collapsed(offset: 2);
    t.testTextInput.updateEditingValue(
      const TextEditingValue(
        text: '12534',
        selection: TextSelection.collapsed(offset: 2),
      ),
    );
    expect(c.text, '1.234');
    expect(c.selection.extentOffset, 3);
    await t.enterText(paid, '12000');
    c.selection = const TextSelection.collapsed(offset: 1);
    t.testTextInput.updateEditingValue(
      const TextEditingValue(
        text: '132.000',
        selection: TextSelection.collapsed(offset: 2),
      ),
    );
    expect(c.text, '132.000');
    expect(c.selection.extentOffset, 2);
    c.selection = const TextSelection.collapsed(offset: 4);
    t.testTextInput.updateEditingValue(
      const TextEditingValue(
        text: '132000',
        selection: TextSelection.collapsed(offset: 3),
      ),
    );
    expect(c.text, '13.000');
    expect(c.selection.extentOffset, 2);
    for (final bad in ['12.34', '1,5', '1e3', '-200', '1.000.000.000.001']) {
      await t.enterText(paid, bad);
      await t.pumpAndSettle();
      expect(
        t
            .widget<FilledButton>(find.widgetWithText(FilledButton, 'Xác nhận'))
            .onPressed,
        isNull,
      );
    }
    await t.enterText(paid, '100.000');
    await t.pumpAndSettle();
    expect(find.text('Còn nợ 525.000 ₫'), findsOneWidget);
    expect(api.sent, isEmpty);
  });

  testWidgets('Vượt tồn giữ nguyên ô nhập, sửa đúng rồi áp dụng một lần', (
    t,
  ) async {
    final api = await basket(t);
    await hit(t, find.text('1'));
    final field = find.byType(TextField).last;
    await t.enterText(field, '25');
    await t.pumpAndSettle();
    expect(find.text('Số lượng không hợp lệ.'), findsOneWidget);
    expect(find.text('Kho chính chỉ còn 24 bao.'), findsOneWidget);
    expect(
      t
          .widget<FilledButton>(find.widgetWithText(FilledButton, 'Áp dụng'))
          .onPressed,
      isNull,
    );
    await t.enterText(field, '4');
    await t.pumpAndSettle();
    expect(find.text('200 kg'), findsOneWidget);
    expect(find.text('2.500.000 ₫'), findsOneWidget);
    await hit(t, find.text('Áp dụng'));
    expect(find.text('4'), findsOneWidget);
    expect(api.sent, isEmpty);
  });
  testWidgets(
    'Nút bán hiện thực thu, thu đủ và đổi phương thức không giữ phần chia cũ',
    (t) async {
      final api = await basket(t);
      await hit(t, find.text('Thanh toán'));
      await t.enterText(find.byKey(const ValueKey('paid')), '100000');
      await t.pumpAndSettle();
      final button = find.widgetWithText(FilledButton, 'Xác nhận');
      expect(
        find.descendant(of: button, matching: find.text('Thu 100.000 ₫')),
        findsOneWidget,
      );
      expect(find.text('Còn nợ 525.000 ₫'), findsOneWidget);
      await t.enterText(find.byKey(const ValueKey('paid')), '0');
      await t.pumpAndSettle();
      expect(
        find.descendant(of: button, matching: find.text('bán chịu')),
        findsOneWidget,
      );
      expect(find.text('Còn nợ 625.000 ₫'), findsOneWidget);
      await hit(t, find.text('Thu đủ'));
      expect(find.text('Thu 625.000 ₫'), findsOneWidget);
      await hit(t, find.text('Kết hợp'));
      await t.enterText(
        find.widgetWithText(TextFormField, 'Chuyển khoản (₫)'),
        '630000',
      );
      await t.pumpAndSettle();
      expect(t.widget<FilledButton>(button).onPressed, isNull);
      await hit(t, find.text('Thẻ'));
      await hit(t, find.text('Kết hợp'));
      expect(find.text('Tiền mặt 625.000 ₫'), findsOneWidget);
      expect(api.sent, isEmpty);
    },
  );

  testWidgets('Hủy chọn đại lý vẫn ở bước thu tiền và giữ số đã nhập', (
    t,
  ) async {
    final api = await basket(t);
    await hit(t, find.text('Thanh toán'));
    final field = find.byKey(const ValueKey('paid'));
    await t.enterText(field, '100000');
    await t.pumpAndSettle();
    await hit(t, find.text('Chọn khách để theo dõi nợ'));
    await t.binding.handlePopRoute();
    await t.pumpAndSettle();
    expect(find.text('Thu 100.000 ₫'), findsOneWidget);
    await hit(t, find.text('Chọn khách để theo dõi nợ'));
    await hit(t, find.text('Đại lý An Phú'));
    expect(find.text('Giỏ hàng'), findsOneWidget);
    expect(find.text('Đại lý An Phú'), findsOneWidget);
    expect(find.text('593.750 ₫'), findsWidgets);
    expect(api.sent, isEmpty);
  });

  testWidgets('Đổi số lượng khi chữ lớn, hủy không đổi giỏ', (t) async {
    final api = await basket(t);
    t.view.physicalSize = const Size(320, 740);
    t.platformDispatcher.textScaleFactorTestValue = 2;
    await t.pumpAndSettle();
    await hit(t, find.text('1'));
    await hit(t, find.byTooltip('Tăng số lượng'));
    expect(find.text('100 kg'), findsOneWidget);
    await hit(t, find.byTooltip('Giảm số lượng'));
    await t.enterText(find.byType(TextField).last, '24');
    t.view.viewInsets = const FakeViewPadding(bottom: 300);
    await t.pumpAndSettle();
    expect(find.text('Áp dụng').hitTestable(), findsOneWidget);
    expect(find.text('15.000.000 ₫'), findsOneWidget);
    t.view.resetViewInsets();
    await t.binding.handlePopRoute();
    await t.pumpAndSettle();
    expect(find.text('1'), findsOneWidget);
    expect(api.sent, isEmpty);
  });
  testWidgets(
    'Quay lại bước đầu giữ thông tin, chặn xe thiếu tải và COD vượt nợ',
    (t) async {
      final api = Branch();
      await start(t, api);
      await hit(t, find.text('Giao hàng').last);
      final invoice = find.text('HD6 · Chờ giao');
      await t.scrollUntilVisible(
        invoice,
        180,
        scrollable: find.byType(Scrollable).last,
      );
      await hit(t, invoice);
      await hit(t, find.text('Phân công giao'));
      for (final k in ['phone', 'driver', 'route']) {
        await t.enterText(
          find.byKey(ValueKey(k)),
          k == 'phone' ? '0900000000' : 'Mẫu',
        );
      }
      await hit(t, find.text('Tiếp tục'));
      await t.enterText(find.byKey(const ValueKey('capacity')), '399');
      await hit(t, find.text('Xác nhận'));
      expect(find.text('Kiểm tra khối lượng và tải trọng.'), findsOneWidget);
      await hit(t, find.text('Quay lại'));
      expect(find.text('0900000000'), findsOneWidget);
      await hit(t, find.text('Tiếp tục'));
      expect(find.text('399'), findsOneWidget);
      await t.enterText(find.byKey(const ValueKey('capacity')), '400');
      await t.enterText(find.byKey(const ValueKey('cod')), '250001');
      await hit(t, find.text('Xác nhận'));
      expect(find.text('Thu hộ vượt số nợ.'), findsOneWidget);
      expect(api.sent, isEmpty);
    },
  );
}
