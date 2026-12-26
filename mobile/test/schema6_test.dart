import 'dart:typed_data';
import 'dart:ui' as ui;

import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:thai_son/main.dart' hide group;

import 'mobile_flow_test.dart' show start, hit;
import 'widget_test.dart' show FakeApi;

Future<void> tapLabel(WidgetTester t, String label) async {
  final item = find.text(label).last;
  await t.ensureVisible(item);
  await t.tap(item);
  await t.pumpAndSettle();
}

void main() {
  group('VietQR', () {
    test('CRC-16/CCITT-FALSE check value', () {
      expect(vietQrCrc('123456789'), '29B1');
    });
    test('same payload as the Web (public/vietqr.js)', () {
      expect(
        vietQrPayload(
          bin: '970436',
          account: '0123456789',
          amount: 125000,
          note: 'TS000123 Thái Sơn đơn hàng',
        ),
        '00020101021238540010A00000072701240006970436011001234567890208QRIBFTTA530370454061250005802VN62290825TS000123 THAI SON DON HAN630433EF',
      );
      expect(
        vietQrPayload(bin: '970415', account: '1234567'),
        '00020101021138510010A00000072701210006970415010712345670208QRIBFTTA53037045802VN63049799',
      );
    });
    test('parse round trip and rejects a damaged code', () {
      final p = vietQrPayload(
        bin: '970436',
        account: '0123456789',
        amount: 5000,
        note: 'Đặt cọc #12',
      );
      final d = vietQrParse(p);
      expect(d['bin'], '970436');
      expect(d['account'], '0123456789');
      expect(d['amount'], 5000);
      expect(d['note'], 'DAT COC 12');
      expect(
        () => vietQrParse('${p.substring(0, p.length - 1)}0'),
        throwsFormatException,
      );
      expect(
        () => vietQrPayload(bin: '97043', account: '0123456789'),
        throwsFormatException,
      );
    });
    test('transfer account prefers the branch, then the company', () {
      final state = <String, dynamic>{
        'branches': {'A': 1, 'B': 2},
        'settings': {
          'bank:0': {'bin': '970436', 'account': '111111', 'holder': 'CONG TY', 'active': true},
          'bank:2': {'bin': '970415', 'account': '222222', 'holder': 'CHI NHANH', 'active': true},
        },
      };
      expect(transferAccount(state, 'A')!['account'], '111111');
      expect(transferAccount(state, 'B')!['account'], '222222');
      (state['settings'] as Map)['bank:0']['active'] = false;
      expect(transferAccount(state, 'A'), isNull);
      expect(transferAccount({'branches': {'A': 1}}, 'A'), isNull);
    });
  });

  group('ESC/POS raster', () {
    test('GS v 0 header, packed bits, feed and cut', () {
      // 10 x 2 pixels: first row black for x < 9, second row white.
      final rgba = List<int>.filled(10 * 2 * 4, 255);
      for (var x = 0; x < 9; x++) {
        rgba[x * 4] = 0;
        rgba[x * 4 + 1] = 0;
        rgba[x * 4 + 2] = 0;
      }
      final bytes = escPosRaster(Uint8List.fromList(rgba), 10, 2);
      expect(bytes.sublist(0, 2), [0x1b, 0x40]);
      expect(bytes.sublist(2, 10), [0x1d, 0x76, 0x30, 0x00, 2, 0, 2, 0]);
      expect(bytes.sublist(10, 14), [0xff, 0x80, 0x00, 0x00]);
      expect(bytes.sublist(14), [0x1b, 0x64, 0x04, 0x1d, 0x56, 0x42, 0x00]);
    });
    test('tall images are sent in bands of 128 rows', () {
      final bytes = escPosRaster(Uint8List(8 * 300 * 4), 8, 300);
      final headers = <int>[];
      for (var i = 0; i + 3 < bytes.length; i++) {
        if (bytes[i] == 0x1d && bytes[i + 1] == 0x76 && bytes[i + 2] == 0x30) headers.add(i);
      }
      expect(headers.length, 3);
    });
  });

  test('slip layout defaults match the Web and saved layouts apply', () {
    final sale = defaultSlipLayout('sale', 'K80');
    final blocks = {for (final b in sale['blocks']) b['id']: b['on']};
    expect(blocks['signatures'], false);
    expect(blocks['qr'], true);
    expect(sale['footer'], 'Cảm ơn quý khách!');
    final cash = defaultSlipLayout('cash', 'A4');
    expect({for (final b in cash['blocks']) b['id']: b['on']}['totals'], false);
    final saved = slipLayout({
      'settings': {
        'print:sale:K58': {'title': 'HÓA ĐƠN', 'blocks': sale['blocks']},
      },
    }, 'sale', 'K58');
    expect(saved['title'], 'HÓA ĐƠN');
    expect(saved['footer'], 'Cảm ơn quý khách!');
  });

  testWidgets('slip draws at the printer width', (t) async {
    final image = await t.runAsync(() async {
      return drawSlip(
        SlipModel(
          kind: 'sale',
          title: 'Hóa đơn bán hàng',
          shop: const {'name': 'Thái Sơn', 'address': 'Ấp 1', 'phone': '0900', 'note': ''},
          meta: const [['Số phiếu', 'TS000001']],
          lines: const [SlipLine('Phân NPK', '2 bao', price: 460000, amount: 920000)],
          totals: const [['Tổng tiền', '920.000 ₫', 'due']],
          qr: vietQrPayload(bin: '970436', account: '0123456789', amount: 920000, note: 'TS000001'),
          qrInfo: const ['Quét mã để chuyển khoản'],
        ),
        defaultSlipLayout('sale', 'K58'),
        384,
      );
    });
    expect(image!.width, 384);
    expect(image.height, greaterThan(400));
    final data = await t.runAsync(() => image.toByteData(format: ui.ImageByteFormat.rawRgba));
    expect(data!.lengthInBytes, 384 * image.height * 4);
  });

  testWidgets('payment by transfer shows the VietQR code', (t) async {
    await t.pumpWidget(
      const MaterialApp(
        home: Payment(
          total: 250000,
          name: 'Khách lẻ',
          location: 'Kho chính',
          method: 'Chuyển khoản',
          deposit: 0,
          available: 0,
          allowBenefit: false,
          bankAccount: {'bin': '970436', 'account': '0123456789', 'holder': 'THAI SON', 'active': true},
          qrNote: 'THAI SON ABCD1234',
        ),
      ),
    );
    await t.pumpAndSettle();
    expect(find.byType(QrBox), findsOneWidget);
    expect(find.textContaining('Khách quét mã để chuyển'), findsOneWidget);
    expect(find.text('Nội dung: THAI SON ABCD1234'), findsOneWidget);
  });

  testWidgets('payment in cash or without an account shows no QR', (t) async {
    await t.pumpWidget(
      const MaterialApp(
        home: Payment(
          total: 250000,
          name: 'Khách lẻ',
          location: 'Kho chính',
          method: 'Chuyển khoản',
          deposit: 0,
          available: 0,
          allowBenefit: false,
        ),
      ),
    );
    await t.pumpAndSettle();
    expect(find.byType(QrBox), findsNothing);
  });

  testWidgets('self clock-in from the menu sends one clock action', (t) async {
    final api = FakeApi();
    api.sent.add({});
    api.data.addAll({
      'user': {'role': 'cashier', 'login': 'nv1', 'name': 'Lan', 'scope': ['A'], 'rev': 1},
      'actions': ['sell', 'clock'],
      'myStaff': {'id': 'NV001', 'name': 'Lan', 'branch': 1, 'pay': 'month'},
      'attendance': [],
      'payslips': [],
    });
    await t.pumpWidget(ThaiSon(connection: api));
    await tapLabel(t, 'Đăng nhập');
    await tapLabel(t, 'Khác');
    expect(find.text('Chấm công vào'), findsOneWidget);
    expect(find.text('Công và lương của tôi'), findsOneWidget);
    expect(find.text('Máy in Bluetooth'), findsOneWidget);
    await tapLabel(t, 'Chấm công vào');
    await tapLabel(t, 'Chấm vào');
    expect(api.sent.last['type'], 'clock');
    expect(api.sent.last['op'], 'in');
    expect(api.sent.where((a) => a['type'] == 'clock').length, 1);
  });

  testWidgets('Từ chối chấm công khi chọn sai chi nhánh', (t) async {
    final api = FakeApi();
    api.sent.add({});
    api.data.addAll({
      'user': {'role': 'cashier', 'login': 'nv1', 'name': 'Lan', 'scope': ['A'], 'rev': 1},
      'actions': ['sell', 'clock'],
      'branches': {'A': 1},
      'myStaff': {'id': 'NV001', 'name': 'Lan', 'branch': 2, 'pay': 'month'},
      'attendance': [],
      'payslips': [],
    });
    await t.pumpWidget(ThaiSon(connection: api));
    await tapLabel(t, 'Đăng nhập');
    await tapLabel(t, 'Khác');
    await tapLabel(t, 'Chấm công vào');
    expect(find.text('Hãy chọn kho thuộc chi nhánh của bạn.'), findsOneWidget);
    expect(api.sent.where((a) => a['type'] == 'clock'), isEmpty);
  });

  testWidgets('cash entry asks for a category', (t) async {
    final api = FakeApi();
    api.sent.add({});
    api.data.addAll({
      'user': {'role': 'finance', 'login': 'kt', 'name': 'Kế toán', 'scope': ['A'], 'rev': 1},
      'actions': ['cash', 'report'],
      'cashTypes': [
        {'id': 'RENT', 'name': 'Tiền thuê mặt bằng', 'direction': 'out', 'pnl': 'operating', 'system': 0, 'active': 1},
        {'id': 'SALARY', 'name': 'Trả lương theo bảng lương', 'direction': 'out', 'pnl': 'payroll', 'system': 1, 'active': 1},
      ],
    });
    await start(t, api);
    await hit(t, find.text('Khác'));
    await hit(t, find.text('Thu chi'));
    expect(find.text('Chi · Trả lương theo bảng lương'), findsNothing);
    await hit(t, find.text('Chi · Tiền thuê mặt bằng'));
    await t.enterText(find.byType(TextFormField), '3000000');
    await t.enterText(find.widgetWithText(TextField, 'Lý do'), 'Thuê kho');
    await hit(t, find.text('Xác nhận'));
    expect(api.sent.last['type'], 'cash');
    expect(api.sent.last['category'], 'RENT');
    expect(api.sent.last['direction'], 'out');
    expect(api.sent.last['paid'], 3000000);
  });
}
