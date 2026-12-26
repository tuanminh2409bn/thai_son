import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:thai_son/main.dart';

import 'widget_test.dart' show FakeApi;

Future<void> tapLabel(WidgetTester t, String label) async {
  final item = find.text(label).last;
  await t.ensureVisible(item);
  await t.tap(item);
  await t.pumpAndSettle();
}

void main() {
  for (final role in ['cashier', 'finance']) {
    testWidgets('D4 giới hạn $role giữ kho, phiên bản và quyền đã khóa', (
      t,
    ) async {
      final api = FakeApi();
      api.sent.add({});
      final keys = role == 'cashier'
          ? ['sell', 'reserve', 'openShift', 'closeShift', 'deliver']
          : ['deliver', 'collect', 'cod', 'report', 'viewCost', 'exportFile'];
      api.data.addAll({
        'actions': ['users'],
        'roleOptions': {role: keys},
        'requires': {},
        'users': [
          <String, dynamic>{
            'login': 'staff',
            'name': 'Nhân viên mẫu',
            'role': role,
            'scope': ['A'],
            'active': 1,
            'rev': 4,
            'disabled': [role == 'cashier' ? 'reserve' : 'exportFile'],
          },
        ],
      });
      await t.pumpWidget(ThaiSon(connection: api));
      for (final label in [
        'Đăng nhập',
        'Khác',
        'Phân quyền nhân viên',
        'Nhân viên mẫu',
      ]) {
        await tapLabel(t, label);
      }
      expect(find.textContaining('Giới hạn cho '), findsNothing);
      expect(find.text('Điều phối giao hàng'), findsOneWidget);
      await tapLabel(t, 'Điều phối giao hàng');
      await tapLabel(t, 'Lưu quyền');
      expect(
        api.sent.last['disabled'],
        unorderedEquals(
          role == 'cashier'
              ? ['reserve', 'deliver']
              : ['exportFile', 'deliver'],
        ),
      );
      expect(api.sent.last['scope'], ['A']);
      expect(api.sent.last['rev'], 4);
      expect(api.sent.last['role'], role);
    });
  }
  testWidgets('D4.1 vai trò không hợp lệ cần gán lại trên Web, không tự nâng quyền', (
    t,
  ) async {
    final api = FakeApi();
    api.data.addAll({
      'user': {
        'role': 'admin',
        'login': 'owner',
        'scope': ['A'],
      },
      'actions': ['users'],
      'roleOptions': {
        'finance': ['deliver'],
      },
      'users': [
        <String, dynamic>{
          'role': 'unknown',
          'name': 'Mẫu cũ',
          'login': 'legacy',
          'scope': ['A'],
        },
      ],
    });
    await t.pumpWidget(ThaiSon(connection: api));
    await tapLabel(t, 'Đăng nhập');
    await tapLabel(t, 'Khác');
    expect(find.text('Giám đốc'), findsOneWidget);
    expect(find.text('Giám đốc (admin)'), findsNothing);
    await tapLabel(t, 'Phân quyền nhân viên');
    expect(find.textContaining('Cần gán lại vai trò trên Web'), findsOneWidget);
    await tapLabel(t, 'Mẫu cũ');
    expect(find.text('Lưu quyền'), findsNothing);
    expect(api.sent, isEmpty);
  });

  testWidgets(
    'D4.1 Kế toán vào giao hàng và COD, không có phân quyền hoặc bán',
    (t) async {
      final api = FakeApi();
      api.data.addAll({
        'user': {
          'role': 'finance',
          'login': 'office',
          'scope': ['A'],
        },
        'actions': ['deliver', 'cod', 'report', 'collect'],
        'delivery': [],
        'version': 1,
      });
      await t.pumpWidget(ThaiSon(connection: api));
      await tapLabel(t, 'Đăng nhập');
      await tapLabel(t, 'Khác');
      expect(find.text('Kế toán'), findsOneWidget);
      for (final label in ['Bán hàng', 'Phân quyền nhân viên', 'Lập phiếu']) {
        expect(find.text(label), findsNothing);
      }
      await tapLabel(t, 'Giao hàng và COD');
      expect(find.byType(TextField), findsWidgets);
      expect(api.sent, isEmpty);
    },
  );
  for (final enabled in [true, false]) {
    testWidgets('D4 tài khoản giới hạn, giao hàng $enabled', (t) async {
      final api = FakeApi();
      api.data.addAll({
        'user': {
          'role': 'cashier',
          'login': 'dispatch',
          'scope': ['A'],
        },
        'actions': <String>[if (enabled) 'deliver'],
        'version': 2,
        'customers': [],
        'products': [],
        'delivery': [],
      });
      await t.pumpWidget(ThaiSon(connection: api));
      await tapLabel(t, 'Đăng nhập');
      expect(find.byTooltip('Đăng xuất'), findsOneWidget);
      for (final label in ['Bán hàng', 'Hàng hóa', 'Đại lý', 'Báo cáo']) {
        expect(find.text(label), findsNothing);
      }
      if (enabled) {
        expect(find.text('Hóa đơn'), findsNothing);
        await tapLabel(t, 'Giao hàng và COD');
        expect(find.byType(TextField), findsWidgets);
      } else {
        expect(find.text('Giao hàng và COD'), findsNothing);
        await tapLabel(t, 'Hóa đơn');
        expect(
          find.text('Bạn chưa được cấp quyền xem hóa đơn.'),
          findsOneWidget,
        );
      }
      expect(api.sent, isEmpty);
    });
  }

  testWidgets('D4 hướng dẫn khôi phục không gửi thông tin đăng nhập', (
    t,
  ) async {
    final api = FakeApi();
    await t.pumpWidget(ThaiSon(connection: api));
    await tapLabel(t, 'Quên mật khẩu?');
    expect(find.textContaining('Liên hệ Giám đốc'), findsOneWidget);
    await tapLabel(t, 'Đóng');
    expect(find.text('Đăng nhập'), findsOneWidget);
    expect(api.sent, isEmpty);
  });
}
