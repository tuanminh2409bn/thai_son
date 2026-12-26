import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:thai_son/api.dart';
import 'package:thai_son/main.dart';

final product = <String, dynamic>{
  'sku': 'X',
  'name': 'Đạm Phú Mỹ',
  'group': 'Đạm',
  'unit': 'bao',
  'kg': 50,
  'price': 625000,
  'rev': 1,
  'active': 1,
};
final customer = <String, dynamic>{
  'id': 'retail',
  'active': 1,
  'name': 'Khách lẻ',
  'prices': {},
  'discount': 0,
  'tier': 'Thường',
  'rev': 1,
};

class FakeApi implements Api {
  final List<Data> sent = [];
  final data = <String, dynamic>{
    'user': {
      'scope': ['A'],
    },
    'warehouses': {'A': 'Kho chính'},
    'epoch': 'demo',
    'actions': ['sell', 'report'],
    'policy': {'rev': 1},
    'base': {
      'A': {'X': 500},
    },
    'stock': {
      'A': {'X': 10},
    },
    'products': [product],
    'customers': [customer],
    'orders': [],
    'purchases': [],
    'events': [],
  };
  @override
  Uri get origin => Uri.parse('https://example.invalid');
  @override
  Future<Data> login(String login, String password) async => data;
  @override
  Future<Data> request(String path, [Data? body]) async {
    if (path == '/page') {
      return {
        'rows': [
          for (final d in records(data['delivery'])) {'key': d['id']},
        ],
        'total': 1,
        'page': 0,
      };
    }
    if (path != '/action' && path != '/users') return data;
    sent.add(body!);
    if (sent.length == 1) throw const FormatException();
    return {'id': 'TS01'};
  }

  @override
  void close() {}
}

void main() {
  testWidgets('Thủ kho ghi thiếu và hỏng, chặn hỏng vượt thực nhận', (
    tester,
  ) async {
    final api = FakeApi();
    api.sent.add({});
    api.data['version'] = 12;
    api.data['actions'] = ['inspectBack'];
    api.data['delivery'] = [
      <String, dynamic>{
        'warehouse': 'A',
        'id': 'HD02',
        'stage': 4,
        'rev': 5,
        'lines': [
          <String, dynamic>{
            'sku': 'Y',
            'name': 'Kali',
            'qty': 3,
            'unit': 'bao',
          },
        ],
      },
    ];
    await tester.pumpWidget(ThaiSon(connection: api));
    Future<void> tap(String name) async {
      // Wait for keyboard insets and any previous route animation before
      // locating the confirmation button on a physical phone.
      await tester.pumpAndSettle();
      final target = find.text(name);
      expect(target, findsOneWidget);
      await tester.ensureVisible(target);
      await tester.pumpAndSettle();
      expect(target.hitTestable(), findsOneWidget);
      await tester.tap(target);
      await tester.pumpAndSettle();
    }

    for (final name in [
      'Đăng nhập',
      'Khác',
      'Giao hàng và COD',
      'HD02 · Đang chuyển hoàn',
      'Ghi thiếu hoặc hỏng',
    ]) {
      await tap(name);
    }
    await tester.enterText(find.byKey(const ValueKey('qty-Y')), '2');
    await tester.enterText(find.byKey(const ValueKey('damaged-Y')), '3');
    await tester.enterText(find.byKey(const ValueKey('reason')), 'Rách bao');
    await tap('Xác nhận');
    expect(api.sent.length, 1);
    await tester.enterText(find.byKey(const ValueKey('damaged-Y')), '1');
    await tap('Xác nhận');
    expect(api.sent.last['type'], 'inspectBack');
    expect(api.sent.last['op'], 'hold');
    expect(api.sent.last['items'], [
      {'sku': 'Y', 'qty': 2, 'damaged': 1},
    ]);
  });
  for (final role in ['keeper', 'finance', 'admin']) {
    testWidgets('Giao hàng, kiểm hoàn và đối soát theo vai trò $role', (
      tester,
    ) async {
      final api = FakeApi();
      api.sent.add({});
      tester.view.physicalSize = const Size(375, 760);
      tester.view.devicePixelRatio = 1;
      addTearDown(tester.view.reset);
      final stage = {'keeper': 4, 'finance': 2, 'admin': 5}[role]!;
      final actions = {
        'keeper': 'inspectBack',
        'finance': 'cod',
        'admin': 'return',
      };
      final title = {
        'keeper': 'Đang chuyển hoàn',
        'finance': 'Đã giao',
        'admin': 'Đã kiểm nhận',
      }[role]!;
      final op = {
        'keeper': 'Kiểm nhận hàng hoàn',
        'finance': 'Đối soát COD',
        'admin': 'Duyệt nhập và hoàn tiền',
      }[role]!;
      api.data['version'] = 9;
      api.data['actions'] = [actions[role]];
      api.data['delivery'] = [
        <String, dynamic>{
          'warehouse': 'A',
          'id': 'HD01',
          'stage': stage,
          'rev': 3,
          'handover': 'KT01',
          'lines': [
            <String, dynamic>{
              'sku': 'X',
              'name': 'Đạm',
              'qty': 2,
              'unit': 'bao',
            },
          ],
          if (role != 'keeper') ...{
            'due': 600000,
            'refund': 650000,
            'cod': 600000,
            'settled': 0,
            'closed': false,
          },
        },
      ];
      await tester.pumpWidget(ThaiSon(connection: api));
      Future<void> tap(String v) async {
        final t = find.text(v);
        await tester.ensureVisible(t);
        await tester.tap(t);
        await tester.pumpAndSettle();
      }

      for (final s in [
        'Đăng nhập',
        'Khác',
        'Giao hàng và COD',
        'HD01 · $title',
      ]) {
        await tap(s);
      }
      expect(find.text('Phân công giao'), findsNothing);
      await tap(op);
      if (role == 'keeper') {
        await tester.enterText(find.byKey(const ValueKey('qty-X')), '1');
        await tester.enterText(find.byKey(const ValueKey('reason')), 'Kiểm đủ');
        await tap('Xác nhận');
        expect(api.sent.length, 1);
        await tester.enterText(find.byKey(const ValueKey('qty-X')), '2');
      }
      if (role == 'finance') {
        await tester.enterText(find.byKey(const ValueKey('paid')), '400000');
        await tap('Xác nhận');
        expect(api.sent.length, 1);
        await tester.enterText(
          find.byKey(const ValueKey('reason')),
          'Hẹn thêm một ngày',
        );
      }
      await tap('Xác nhận');
      expect(api.sent.last['type'], actions[role]);
      expect(api.sent.last['ref'], 'HD01');
      if (role == 'admin') {
        expect(api.sent.last['handover'], 'KT01');
        expect(api.sent.last['refund'], 650000);
      }
      if (role == 'finance') {
        expect(api.sent.last['paid'], 400000);
        expect(api.sent.last['before'], 600000);
      }
      if (role == 'keeper') {
        expect(api.sent.last['items'], [
          {'sku': 'X', 'qty': 2},
        ]);
      }
    });
  }
  testWidgets(
    'Quản trị đặt giới hạn trên điện thoại và giữ nguyên kho của nhân viên',
    (tester) async {
      final api = FakeApi();
      api.sent.add({});
      api.data.addAll({
        'actions': ['users'],
        'roleOptions': {
          'cashier': ['sell', 'reserve'],
        },
        'requires': {
          'reserve': ['sell'],
        },
        'users': [
          <String, dynamic>{
            'login': 'sales',
            'name': 'Thu ngân A',
            'active': 1,
            'role': 'cashier',
            'rev': 2,
            'scope': ['A'],
            'disabled': [],
          },
        ],
      });
      await tester.pumpWidget(ThaiSon(connection: api));
      for (final label in [
        'Đăng nhập',
        'Khác',
        'Phân quyền nhân viên',
        'Thu ngân A',
        'Bán hàng',
        'Lưu quyền',
      ]) {
        await tester.tap(find.text(label).last);
        await tester.pumpAndSettle();
      }
      expect(api.sent.last['disabled'], ['sell']);
      expect(api.sent.last['scope'], ['A']);
      expect(api.sent.last['active'], true);
      expect(api.sent.last['rev'], 2);
    },
  );
  testWidgets(
    'Cuối ngày theo người thu, loại kho khác, trừ tiền hoàn và tách cọc',
    (tester) async {
      final api = FakeApi();
      api.data['businessDate'] = '2026-12-15';
      api.data['events'] = [
        for (final e in [
          {
            'amount': 500000,
            'bank': 150000,
            'cash': 250000,
            'card': 100000,
            'deposit': 200000,
          },
          {'amount': 200000},
          {'amount': -50000},
          {'amount': 70000, 'warehouse': 'B'},
          {'amount': 110000, 'time': '2026-12-15T17:00:00Z'},
        ])
          <String, dynamic>{
            'actor': 'Thu ngân',
            'warehouse': 'A',
            'time': '2026-12-14T17:00:00Z',
            ...e,
          },
      ];
      await tester.pumpWidget(ThaiSon(connection: api));
      for (final label in ['Đăng nhập', 'Báo cáo', 'Đối chiếu cuối ngày']) {
        await tester.tap(find.text(label));
        await tester.pumpAndSettle();
      }
      for (final label in [
        'Thu ngân',
        '650.000 ₫',
        '400.000 ₫',
        '150.000 ₫',
        '100.000 ₫',
      ]) {
        expect(find.text(label), findsOneWidget);
      }
    },
  );
  for (final approver in [false, true]) {
    testWidgets('Bán chịu khi quá hạn, quyền duyệt $approver', (tester) async {
      Data? result;
      await tester.pumpWidget(
        MaterialApp(
          home: Scaffold(
            body: Builder(
              builder: (context) => TextButton(
                onPressed: () async {
                  result = await showDialog<Data>(
                    context: context,
                    builder: (_) => Payment(
                      total: 625000,
                      name: 'Đại lý',
                      location: 'A',
                      method: 'Tiền mặt',
                      deposit: 0,
                      available: 0,
                      allowBenefit: false,
                      canOverride: approver,
                      balance: 1000000,
                      late: 1,
                      rule: const {'limit': 2000000, 'rev': 3},
                    ),
                  );
                },
                child: const Text('Mở'),
              ),
            ),
          ),
        ),
      );
      await tester.tap(find.text('Mở'));
      await tester.pumpAndSettle();
      Future<void> paid(String value) async {
        await tester.enterText(find.byKey(const ValueKey('paid')), value);
        await tester.pumpAndSettle();
      }

      bool enabled() =>
          tester.widget<FilledButton>(find.byType(FilledButton)).onPressed !=
          null;
      await paid('624999');
      expect(find.text('Có nợ quá hạn'), findsOneWidget);
      expect(enabled(), isFalse);
      if (approver) {
        final reason = find.widgetWithText(TextField, 'Lý do duyệt ngoại lệ');
        await tester.enterText(reason, '    ');
        await tester.pumpAndSettle();
        expect(enabled(), isFalse);
        await tester.enterText(reason, 'Đối chiếu lần này');
        await tester.pumpAndSettle();
        expect(enabled(), isTrue);
        await tester.tap(find.text('Duyệt và bán'));
        await tester.pumpAndSettle();
        expect(result?['exception'], {
          'rev': 3,
          'before': 1000000,
          'reason': 'Đối chiếu lần này',
        });
      } else {
        expect(find.text('Lý do duyệt ngoại lệ'), findsNothing);
        await paid('625000');
        expect(enabled(), isTrue);
        await tester.tap(find.text('Xác nhận'));
        await tester.pumpAndSettle();
        expect(result?['paid'], 625000);
        expect(result?.containsKey('exception'), isFalse);
      }
    });
    testWidgets('Phiếu kho và quyền duyệt $approver', (tester) async {
      tester.view.physicalSize = const Size(360, 740);
      tester.view.devicePixelRatio = 1;
      addTearDown(tester.view.reset);
      final api = FakeApi();
      api.sent.add({});
      api.data['customers'] = [];
      api.data['actions'] = [
        'receive',
        'stockDraft',
        if (approver) 'stockDecision',
      ];
      api.data['version'] = 8;
      api.data['events'] = [
        {
          'type': 'stockDraft',
          'id': 'PK1',
          'warehouse': 'A',
          'actor': 'Kho',
          'kind': 'waste',
          'reason': 'Ẩm',
          'recipient': '',
          'entries': [
            {
              'sku': 'X',
              'qty': 1,
              'unit': 'bao',
              'before': 500,
              'delta': -50,
              'baseUnit': 'kg',
              'lot': 'ABC',
            },
          ],
        },
      ];
      await tester.pumpWidget(ThaiSon(connection: api));
      Future<void> press(String text) async {
        final t = find.text(text);
        await tester.ensureVisible(t);
        await tester.tap(t);
        await tester.pumpAndSettle();
      }

      await press('Đăng nhập');
      await press('Khác');
      await press('Xuất hủy · PK1');
      expect(find.textContaining('Lô ABC'), findsOneWidget);
      if (approver) {
        await press('Duyệt và cập nhật tồn');
        expect(api.sent.last['ref'], 'PK1');
        expect(api.sent.last['decision'], 'approve');
        expect(api.sent.last['type'], 'stockDecision');
      } else {
        expect(find.text('Duyệt và cập nhật tồn'), findsNothing);
        expect(find.text('Từ chối'), findsNothing);
        await press('Đóng');
        await press('Lập phiếu');
        await tester.enterText(
          find.widgetWithText(TextField, 'Lý do'),
          'Cuối tháng',
        );
        await tester.enterText(find.widgetWithText(TextField, 'Thực đếm'), '9');
        await tester.pumpAndSettle();
        await press('Thêm vào phiếu');
        await press('Lưu nháp');
        expect(api.sent.last['type'], 'stockDraft');
        expect(api.sent.last['reason'], 'Cuối tháng');
        expect(api.sent.last['version'], 8);
        expect(api.sent.last['warehouse'], 'A');
        expect(api.sent.last['lines'], [
          {'sku': 'X', 'unit': 'bao', 'qty': 9, 'before': 500, 'lot': ''},
        ]);
      }
    });
  }
  testWidgets('Thanh toán kết hợp chặn cộng ưu đãi và tiền vượt số đã thu', (
    tester,
  ) async {
    Data? saved;
    await tester.pumpWidget(
      MaterialApp(
        home: Scaffold(
          body: Builder(
            builder: (ctx) => FilledButton(
              onPressed: () async {
                saved = await showDialog<Data>(
                  context: ctx,
                  builder: (_) => const Payment(
                    total: 625000,
                    name: 'Đại lý',
                    location: 'A',
                    method: 'Kết hợp',
                    deposit: 0,
                    available: 12,
                    allowBenefit: true,
                  ),
                );
              },
              child: const Text('Mở'),
            ),
          ),
        ),
      ),
    );
    Future<void> press(String label) async {
      await tester.ensureVisible(find.text(label));
      await tester.tap(find.text(label));
      await tester.pumpAndSettle();
    }

    Future<void> enter(String label, String text) async {
      final field = find.widgetWithText(TextFormField, label);
      await tester.ensureVisible(field);
      await tester.enterText(field, text);
      await tester.pumpAndSettle();
    }

    bool enabled() =>
        tester
            .widget<FilledButton>(find.widgetWithText(FilledButton, 'Xác nhận'))
            .onPressed !=
        null;
    await press('Mở');
    await press('Voucher hoặc điểm');
    await enter('Mã voucher', 'km01');
    await enter('Giá trị voucher (₫)', '25000');
    await enter('Đã thu (₫)', '550000');
    await enter('Dùng điểm (có 12)', '1');
    expect(enabled(), isFalse);
    await enter('Dùng điểm (có 12)', '0');
    await enter('Chuyển khoản (₫)', '450000');
    await enter('Thẻ (₫)', '120000');
    expect(enabled(), isFalse);
    await enter('Thẻ (₫)', '50000');
    expect(find.text('Tiền mặt 50.000 ₫'), findsOneWidget);
    expect(find.text('Còn nợ 50.000 ₫'), findsOneWidget);
    await press('Xác nhận');
    expect(saved, {
      'total': 600000,
      'paid': 550000,
      'bank': 450000,
      'card': 50000,
      'voucher': 'KM01',
    });
  });

  test('Chỉ cho phép HTTP loopback khi debug', () {
    for (final url in [
      'http://localhost:4181',
      'http://127.0.0.1:4181',
      'https://x@site.example',
      'https://site.example/path',
    ]) {
      expect(() => endpoint(url, debug: false), throwsA(isA<ApiError>()));
    }
    expect(endpoint('http://127.0.0.1:4181', debug: true).port, 4181);
  });
  test('Giá riêng ưu tiên, nhóm thay hạng, quy đổi kg và tấn', () {
    final c = {
      ...customer,
      'discount': 5,
      'groups': {'Đạm': 8},
    };
    final l = Line(product, qty: 3, unit: 'kg');
    expect(l.total(c), 34500);
    l.unit = 'tấn';
    expect(l.total(c), 34500000);
    c['prices'] = {'X': 550000};
    expect(l.total(c), 33000000);
    expect(
      () => order(FakeApi().data, 'A', c, [l], 1),
      throwsA(isA<ApiError>()),
    );
  });
  testWidgets(
    'Bán trên màn hình nhỏ, trả một phần và gửi lại đúng mã sau mất phản hồi',
    (tester) async {
      tester.view.physicalSize = const Size(360, 740);
      tester.view.devicePixelRatio = 1;
      addTearDown(tester.view.reset);
      final api = FakeApi();
      await tester.pumpWidget(ThaiSon(connection: api));
      Future<void> press(Finder finder) async {
        await tester.tap(finder);
        await tester.pumpAndSettle();
      }

      await press(find.text('Đăng nhập'));
      await press(find.text('Bán hàng').last);
      await press(find.byTooltip('Thêm X'));
      await press(find.textContaining('Xem giỏ'));
      await press(find.textContaining('Thanh toán'));
      await tester.enterText(find.byType(TextFormField), '400000');
      await tester.pumpAndSettle();
      expect(find.text('Còn nợ 225.000 ₫'), findsOneWidget);
      await press(find.text('Xác nhận'));
      await press(find.text('Gửi lại cùng mã đơn'));
      expect(api.sent.length, 2);
      expect(api.sent.first, api.sent.last);
      expect(api.sent.first['total'], 625000);
      expect(api.sent.first['paid'], 400000);
      expect(find.text('Đã ghi đơn TS01.'), findsOneWidget);
      await press(find.text('Tổng quan'));
      expect(find.text('Doanh thu thuần'), findsOneWidget);
    },
  );
}
