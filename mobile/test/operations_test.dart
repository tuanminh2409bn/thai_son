import 'dart:async';

import 'package:thai_son/api.dart';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:thai_son/main.dart';

import 'mobile_flow_test.dart' show start, hit, revealRow;
import 'round_b_test.dart' show Branch;

class _DelayedPage extends Branch {
  final response = Completer<ApiError>();
  bool requested = false;
  @override
  Future<Data> request(String path, [Data? body]) async {
    if (path != '/page') return super.request(path, body);
    requested = true;
    // Throw in the request's async zone after the originating route is gone.
    throw await response.future;
  }
}

void main() {
  testWidgets('M05 B2 hết phiên sau khi đóng giao hàng', (t) async {
    final api = _DelayedPage();
    await start(t, api);
    await t.tap(find.text('Giao hàng'));
    await t.pump();
    await t.pump(const Duration(milliseconds: 550));
    expect(find.byType(CircularProgressIndicator), findsOneWidget);
    await t.binding.handlePopRoute();
    await t.pumpAndSettle();
    expect(find.text('Doanh thu thuần'), findsOneWidget);
    expect(api.requested, isTrue);
    api.response.complete(ApiError(403, 'Hết phiên thử'));
    await t.pumpAndSettle();
    expect(find.text('Đăng nhập'), findsOneWidget);
    expect(find.text('Doanh thu thuần'), findsNothing);
  });
  testWidgets('M05 B2 phản hồi cũ không khóa tài khoản mới', (t) async {
    final api = _DelayedPage();
    await start(t, api);
    await t.tap(find.text('Giao hàng'));
    await t.pump();
    await t.pump(const Duration(milliseconds: 550));
    expect(find.byType(CircularProgressIndicator), findsOneWidget);
    await t.binding.handlePopRoute();
    await t.pumpAndSettle();
    await hit(t, find.text('Khác'));
    await hit(t, find.byTooltip('Đăng xuất'));
    final other = Branch();
    other.data['user']['login'] = 'next';
    await t.pumpWidget(ThaiSon(connection: other));
    await t.pumpAndSettle();
    await hit(t, find.text('Đăng nhập'));
    expect(api.requested, isTrue);
    api.response.complete(ApiError(403, 'Phiên cũ'));
    await t.pumpAndSettle();
    expect(find.text('Doanh thu thuần'), findsOneWidget);
    expect(find.text('Đăng nhập'), findsNothing);
  });
  testWidgets('M02 B1 hai giỏ, tra đơn cũ rồi giữ đại lý và năm bao', (
    t,
  ) async {
    final api = Branch();
    await start(t, api);
    await hit(t, find.text('Bán hàng').last);
    await hit(t, find.text('Khách lẻ'));
    await hit(t, find.text('Đại lý An Phú'));
    for (int i = 0; i < 5; i++) {
      await hit(t, find.byTooltip('Thêm X'));
    }
    await hit(t, find.byTooltip('Chuyển hóa đơn'));
    await hit(t, find.text('+ Thêm hóa đơn'));
    await hit(t, find.text('Hóa đơn'));
    await t.enterText(find.byType(TextField), 'HD6');
    await t.pump(const Duration(milliseconds: 400));
    await t.pumpAndSettle();
    await hit(t, find.text('09:00 · HD6'));
    expect(find.text('X · Đạm Phú Mỹ'), findsOneWidget);
    await t.binding.handlePopRoute();
    await t.pumpAndSettle();
    await hit(t, find.text('Bán hàng'));
    await hit(t, find.byTooltip('Chuyển hóa đơn'));
    await hit(t, find.text('Hóa đơn 1 · 1 mã'));
    expect(find.text('Đại lý An Phú'), findsOneWidget);
    expect(find.textContaining('Vàng −5%'), findsWidgets);
    expect(find.text('5'), findsOneWidget);
    expect(find.textContaining('2.968.750 ₫'), findsOneWidget);
    expect(api.sent, isEmpty);
  });
  testWidgets('B2 M07 hai trang cùng chuyến và lọc COD, giao lại, kiểm hoàn', (
    t,
  ) async {
    final api = Branch();
    final rows = records(api.data['delivery']);
    api.data['delivery'] = [
      rows.first,
      ...rows.skip(2),
      for (int i = 0; i < 5; i++) <String, dynamic>{...rows.last, 'id': 'R$i'},
      rows[1],
    ];
    await start(t, api);
    await hit(t, find.text('Giao hàng'));
    expect(find.text('250 / 1.200 kg'), findsOneWidget);
    await hit(t, find.byTooltip('Trang sau'));
    expect(find.text('250 / 1.200 kg'), findsOneWidget);
    expect(find.text('HD1 · Đang giao'), findsOneWidget);
    for (final entry in {
      'Chờ đối soát': ['Thu hộ', 'Chờ đối soát'],
      'Giao lại': ['Trạng thái', 'Giao thất bại'],
      'Chờ duyệt': ['Trạng thái', 'Đã kiểm nhận'],
      'Thiếu hoặc hỏng': ['Chênh lệch', 'Thiếu hoặc hỏng'],
    }.entries) {
      await hit(t, find.widgetWithText(ChoiceChip, entry.key));
      expect(api.pages.last['facets'], {entry.value.first: entry.value.last});
      expect(api.pages.last['page'], 0);
      expect(api.pages.last['warehouse'], 'A');
    }
  });

  test('B4 nhãn cấu hình, không suy đoán kết nối', () {
    expect(
      environmentLabel(Uri.parse('https://shop--uat-local.web.app')),
      contains('chưa hợp lệ'),
    );
    expect(
      environmentLabel(Uri.parse('https://sample.example')),
      contains('chưa hợp lệ'),
    );
    expect(environmentLabel(null), contains('chưa hợp lệ'));
  });
  testWidgets('B1 hạn mức bằng 0, công nợ theo kho và tra không dấu', (
    t,
  ) async {
    final api = Branch();
    api.data['creditRules'][0]['limit'] = 0;
    await start(t, api);
    await hit(t, find.text('Đại lý'));
    await t.enterText(find.byType(TextField), 'an phu');
    await t.pumpAndSettle();
    expect(find.text('1 khách hàng'), findsOneWidget);
    await hit(t, find.text('Đại lý An Phú'));
    expect(find.textContaining('Quá hạn 5 ngày'), findsOneWidget);
    expect(find.text('0 ₫'), findsOneWidget);
    expect(find.text('Chưa thiết lập'), findsNothing);
    expect(find.text('Thu nợ HD0'), findsNothing);
    await t.binding.handlePopRoute();
    await t.pumpAndSettle();
    await hit(t, find.text('Kho chính'));
    await hit(t, find.text('Kho phụ'));
    expect(find.text('Còn nợ 0 ₫'), findsOneWidget);
    await hit(t, find.text('Đại lý An Phú'));
    expect(find.text('Chưa thiết lập'), findsOneWidget);
    expect(find.text('HD0'), findsNothing);
    expect(api.sent, isEmpty);
  });
  testWidgets('B1 thu nợ theo hóa đơn, không thu khi COD chưa xong', (t) async {
    final api = Branch()..sent.add({});
    api.data['orders'] = [api.data['orders'][0]];
    api.data['delivery'][0]['stage'] = 2;
    await start(t, api);
    await hit(t, find.text('Đại lý'));
    await hit(t, find.text('Đại lý An Phú'));
    expect(find.textContaining('đối soát COD trước'), findsOneWidget);
    expect(find.text('Thu nợ HD0'), findsNothing);
    await t.binding.handlePopRoute();
    await t.pumpAndSettle();
    api.data['delivery'][0]['closed'] = true;
    await hit(t, find.text('Đại lý An Phú'));
    await hit(t, find.text('Thu nợ HD0'));
    await t.enterText(find.byType(TextFormField), '150000');
    await hit(t, find.text('Xác nhận'));
    final body = api.sent.last;
    expect(
      [
        body['type'],
        body['before'],
        body['paid'],
        body['warehouse'],
        body['ref'],
      ],
      ['collect', 250000, 150000, 'A', 'HD0'],
    );
  });
  testWidgets('B3 thu chi và chuyển, nhận thiếu bắt buộc lý do', (t) async {
    final api = Branch()..sent.add({});
    api.data['transfers'] = [
      <String, dynamic>{
        'id': 'VC1',
        'sku': 'X',
        'warehouse': 'B',
        'to': 'A',
        'unit': 'bao',
        'qty': 2,
        'accepted': 0,
        'received': false,
        'cancelled': 0,
      },
    ];
    await start(t, api);
    await hit(t, find.text('Khác'));
    await hit(t, find.text('Thu chi'));
    await hit(t, find.text('Phiếu chi'));
    await t.enterText(find.byType(TextFormField), '30000');
    await t.enterText(find.widgetWithText(TextField, 'Lý do'), 'Cước xe');
    await hit(t, find.text('Xác nhận'));
    expect(api.sent.last['direction'], 'out');
    expect(api.sent.last['paid'], 30000);
    await hit(t, find.text('Chuyển kho'));
    await hit(t, find.text('Kho phụ'));
    await hit(t, find.textContaining('X · Đạm Phú Mỹ'));
    await hit(t, find.text('bao'));
    await hit(t, find.text('Xác nhận'));
    expect(api.sent.last['type'], 'transfer');
    expect(api.sent.last['to'], 'B');
    await hit(t, find.text('Nhận hàng (1)'));
    await hit(t, find.textContaining('VC1'));
    await t.enterText(find.byType(TextFormField), '1');
    await hit(t, find.text('Xác nhận'));
    expect(find.textContaining('ghi lý do nếu nhận thiếu'), findsOneWidget);
    expect(api.sent, hasLength(3));
  });
  for (final width in [320.0, 360.0, 390.0, 430.0]) {
    testWidgets('M10 B1–B4 $width chữ 200%, bàn phím và điều hướng', (t) async {
      if (t.binding is LiveTestWidgetsFlutterBinding) {
        await t.binding.setSurfaceSize(Size(width, 740));
        addTearDown(() => t.binding.setSurfaceSize(null));
      }
      t.view.devicePixelRatio = 1;
      t.view.physicalSize = Size(width, 740);
      t.view.padding = const FakeViewPadding(top: 36, bottom: 24);
      t.platformDispatcher.textScaleFactorTestValue = 2;
      addTearDown(t.view.reset);
      addTearDown(t.platformDispatcher.clearTextScaleFactorTestValue);
      final api = Branch();
      await t.pumpWidget(ThaiSon(connection: api));
      await t.pumpAndSettle();
      expect(t.getSize(find.byType(Scaffold)).width, width);
      await hit(t, find.byTooltip('Hiện mật khẩu'));
      await hit(t, find.byTooltip('Ẩn mật khẩu'));
      t.view.viewInsets = const FakeViewPadding(bottom: 290);
      await t.pumpAndSettle();
      await hit(t, find.text('Đăng nhập'));
      t.view.resetViewInsets();
      await t.pumpAndSettle();
      await hit(t, find.text('Khác'));
      await hit(t, find.text('Đại lý'));
      await t.enterText(find.byType(TextField), 'DL01');
      t.view.viewInsets = const FakeViewPadding(bottom: 290);
      await t.pumpAndSettle();
      t.view.resetViewInsets();
      await t.pumpAndSettle();
      await revealRow(t, find.text('Vật tư Bình Minh'));
      await hit(t, find.text('Vật tư Bình Minh'));
      await t.binding.handlePopRoute();
      await t.pumpAndSettle();
      await hit(t, find.text('Khác'));
      await hit(t, find.text('Giao hàng và COD'));
      await hit(t, find.text('HD0 · Đang giao'));
      await t.binding.handlePopRoute();
      await t.pumpAndSettle();
      await t.binding.handlePopRoute();
      await t.pumpAndSettle();
      await hit(t, find.text('Lập phiếu'));
      expect(find.textContaining('Phiếu kho ·'), findsOneWidget);
      await hit(t, find.text('Hủy'));
      await hit(t, find.byTooltip('Đăng xuất'));
      expect(find.text('Đăng nhập'), findsOneWidget);
      expect(api.sent, isEmpty);
    });
  }
}
