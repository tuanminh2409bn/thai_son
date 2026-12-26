import "dart:async";
import "dart:convert";
import 'dart:io';
import 'dart:ui' as ui;

import 'package:flutter/material.dart';
import 'package:flutter/rendering.dart';
import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:thai_son/api.dart';
import 'package:thai_son/main.dart';

import 'widget_test.dart' show FakeApi, product, customer;

Data invoice(int i) => {
  'warehouse': 'A',
  'id': 'HD$i',
  'opening': 0,
  'name': 'Đại lý An Phú',
  'customer': 'KH',
  'issued': '2026-12-15T02:00:00Z',
  'net': 1250000,
  'total': 1250000,
  'due': 250000,
  'paidNet': 1000000,
  'credited': 0,
  'lines': [
    <String, dynamic>{
      'sku': 'X',
      'name': 'Đạm Phú Mỹ',
      'unit': 'bao',
      'qty': 2,
      'price': 625000,
      'policy': 'Giá lẻ',
      'subtotal': 1250000,
    },
  ],
};

class Shop extends FakeApi {
  Shop() {
    const names = [
      'Đạm Phú Mỹ',
      'NPK 16-16-8 + TE',
      'Kali hạt đỏ',
      'DAP 18-46-0',
      'Lân nung chảy',
      'NPK 20-20-15',
    ];
    final items = [
      for (int i = 0; i < names.length; i++)
        <String, dynamic>{
          ...product,
          'sku': i == 0 ? 'X' : 'PB00${i + 1}',
          'name': names[i],
          'group': names[i].split(' ').first,
          'price': [625000, 795000, 685000, 1120000, 255000, 925000][i],
        },
    ];
    data.addAll({
      'version': 7,
      'businessDate': '2026-12-15',
      'user': {
        'scope': ['A'],
        'login': 'owner',
        'role': 'admin',
        'rev': 1,
      },
      'actions': [
        'report',
        'sell',
        'quote',
        'reserve',
        'deliver',
        'overrideCredit',
      ],
      'products': items,
      'customers': [
        customer,
        <String, dynamic>{
          ...customer,
          'id': 'KH',
          'name': 'Đại lý An Phú',
          'tier': 'Vàng',
          'discount': 5,
        },
      ],
      'stock': {
        'A': {for (final p in items) p['sku']: 24},
      },
      'base': {
        'A': {for (final p in items) p['sku']: 1200},
      },
      'orders': [
        for (int i = 0; i < 7; i++)
          {
            ...invoice(i),
            'issued': '2026-12-${15 - i < 10 ? '0' : ''}${15 - i}T02:00:00Z',
            'net': 625000 * (i + 2),
            'total': 625000 * (i + 2),
            'paidNet': 625000 * (i + 2) - 250000,
            'lines': [
              <String, dynamic>{
                ...invoice(i)['lines'][0],
                'qty': i + 2,
                'subtotal': 625000 * (i + 2),
              },
            ],
          },
      ],
      'delivery': [
        <String, dynamic>{
          'id': 'HD0',
          'stage': 1,
          'warehouse': 'A',
          'run': 'TS-15',
          'cod': 250000,
          'settled': 0,
        },
      ],
    });
    data['events'] = [
      for (final d in records(data['orders']))
        <String, dynamic>{
          'type': 'sell',
          'warehouse': 'A',
          'time': d['issued'],
          'actor': 'Quầy',
          'id': d['id'],
          'amount': d['paidNet'],
          'cash': d['paidNet'],
        },
    ];
  }
  @override
  Future<Data> request(String path, [Data? body]) async {
    if (path != '/page') return super.request(path, body);
    final rows = records(data['orders'])
        .where(
          (d) =>
              d['warehouse'] == body!['warehouse'] &&
              d['id'].toString().contains(body['query']),
        )
        .toList();
    final int size = body!['limit'], page = body['page'];
    return {
      'version': data['version'],
      'page': page,
      'total': rows.length,
      'rows': [
        for (final d in rows.skip(page * size).take(size))
          <String, dynamic>{'key': d['id']},
      ],
    };
  }
}

// A lazy list may not have built its last rows on a smaller viewport.
// Advance the vertical list itself, not the horizontal text field inside it.
Future<void> revealRow(WidgetTester t, Finder target) async {
  final vertical = find.byWidgetPredicate(
    (w) => w is Scrollable && w.axisDirection == AxisDirection.down,
  );
  for (int i = 0; i < 40 && target.evaluate().isEmpty; i++) {
    final position = t.state<ScrollableState>(vertical.first).position;
    if (position.extentAfter <= 0) break;
    position.jumpTo(position.pixels + position.viewportDimension * .75);
    await t.pumpAndSettle();
  }
  expect(target, findsOneWidget);
}

Future<void> hit(WidgetTester t, Finder target) async {
  await t.ensureVisible(target);
  await t.pumpAndSettle();
  expect(target.hitTestable(), findsOneWidget);
  await t.tap(target);
  await t.pumpAndSettle();
}

// A forced scroll to an already visible "+" crops the first product's name.
Future<void> addFirstVisibleProduct(WidgetTester t) async {
  final add = find.byTooltip('Thêm X');
  expect(add.hitTestable(), findsOneWidget);
  await t.tap(add);
  await t.pumpAndSettle();
  expect(find.text('Đạm Phú Mỹ').hitTestable(), findsOneWidget);
}

Future<void> start(
  WidgetTester t,
  FakeApi api, {
  double width = 390,
  double scale = 1,
}) async {
  if (t.binding is LiveTestWidgetsFlutterBinding) {
    await t.binding.setSurfaceSize(Size(width, width == 390 ? 844 : 740));
    addTearDown(() => t.binding.setSurfaceSize(null));
  }
  t.view.devicePixelRatio = 1;
  t.view.physicalSize = Size(width, width == 390 ? 844 : 740);
  t.platformDispatcher.textScaleFactorTestValue = scale;
  addTearDown(t.view.reset);
  addTearDown(t.platformDispatcher.clearTextScaleFactorTestValue);
  await t.pumpWidget(
    RepaintBoundary(
      key: const ValueKey('screen'),
      child: ThaiSon(connection: api),
    ),
  );
  await t.pumpAndSettle();
  await hit(t, find.text('Đăng nhập'));
}

void main() {
  const folder = String.fromEnvironment('CAPTURE');
  if (folder.isNotEmpty) {
    testWidgets('Ảnh Flutter 390 × 844', (t) async {
      final base = Platform.environment['FLUTTER_ROOT'];
      final fonts = base == null
          ? File(Platform.resolvedExecutable).parent.parent.parent
          : Directory('$base/bin/cache/artifacts');
      for (final family in ['Roboto', 'MaterialIcons']) {
        final loader = FontLoader(family);
        for (final name
            in (family == 'Roboto'
                ? [
                    'Roboto-Regular.ttf',
                    'Roboto-Medium.ttf',
                    'Roboto-Bold.ttf',
                    'Roboto-Black.ttf',
                  ]
                : ['MaterialIcons-Regular.otf'])) {
          final f = File('${fonts.path}/material_fonts/$name');
          loader.addFont(
            Future.value(ByteData.sublistView(f.readAsBytesSync())),
          );
        }
        await loader.load();
      }
      await start(t, Shop());
      Future<void> snap(String name) async {
        await t.pumpAndSettle();
        final box = t.renderObject<RenderRepaintBoundary>(
          find.byKey(const ValueKey('screen')),
        );
        await t.runAsync(() async {
          final frame = await box.toImage(pixelRatio: 2);
          final bytes = await frame.toByteData(format: ui.ImageByteFormat.png);
          File('$folder/$name.png')
              .writeAsBytesSync(bytes!.buffer.asUint8List());
          frame.dispose();
        });
      }

      await snap('01');
      await hit(t, find.text('Hóa đơn').last);
      await snap('06');
      await hit(t, find.text('Hàng hóa'));
      await snap('02');
      await hit(t, find.text('Bán hàng').last);
      await addFirstVisibleProduct(t);
      await snap('03');
      await hit(t, find.textContaining('Xem giỏ'));
      await snap('04');
      await hit(t, find.textContaining('Thanh toán'));
      await snap('05');
    });
  }
  testWidgets('M02 tra hóa đơn khi đang bán và giữ giỏ khi làm mới', (t) async {
    final api = Shop();
    await start(t, api);
    await hit(t, find.text('Bán hàng').last);
    await hit(t, find.byTooltip('Thêm X'));
    await hit(t, find.text('Hóa đơn').last);
    expect(find.textContaining('HD0'), findsWidgets);
    await hit(t, find.text('Bán hàng').last);
    await hit(t, find.byTooltip('Làm mới'));
    expect(find.textContaining('Xem giỏ'), findsOneWidget);
    expect(api.sent, isEmpty);
  });
  for (final width in [320.0, 360.0, 390.0, 430.0]) {
    for (final scale in [1.0, 1.3, 2.0]) {
      testWidgets('M10 $width × $scale, vùng an toàn và bàn phím', (t) async {
        final api = Shop();
        api.data['customers'][0] = {
          ...customer,
          'name': 'Khách thử với tên dài nhiều từ ở chi nhánh miền Tây',
        };
        api.data['products'][0]['price'] = 99999999;
        t.view.padding = const FakeViewPadding(top: 40, bottom: 24);
        await start(t, api, width: width, scale: scale);
        await hit(t, find.text('Hàng hóa').last);
        expect(find.text('6 mã hàng'), findsOneWidget);
        await hit(t, find.text('Bán hàng').last);
        final search = find.byType(TextField);
        await t.enterText(search, 'X');
        t.view.viewInsets = const FakeViewPadding(bottom: 300);
        await t.pumpAndSettle();
        expect(t.testTextInput.isVisible, isTrue);
        await t.testTextInput.receiveAction(TextInputAction.search);
        t.view.resetViewInsets();
        await t.pumpAndSettle();
        await hit(t, find.textContaining('Xem giỏ'));
        expect(find.text('99.999.999 ₫'), findsWidgets);
        await hit(t, find.text('Thanh toán'));
        await t.enterText(find.byKey(const ValueKey('paid')), '800000');
        t.view.viewInsets = const FakeViewPadding(bottom: 300);
        await t.pumpAndSettle();
        expect(find.text('Còn nợ 99.199.999 ₫'), findsOneWidget);
        expect(find.text('Xác nhận').hitTestable(), findsOneWidget);
        t.view.resetViewInsets();
        await t.pageBack();
        await t.pumpAndSettle();
        await t.binding.handlePopRoute();
        await t.pumpAndSettle();
        await hit(t, find.text('Hóa đơn').last);
        await t.scrollUntilVisible(
          find.textContaining("HD0"),
          150,
          scrollable: find.byType(Scrollable).first,
        );
        expect(find.textContaining('HD0'), findsWidgets);
        expect(api.sent, isEmpty);
      });
    }
  }
  testWidgets(
    'M01 thay quyền và đăng nhập lại không lộ giỏ, tồn hay tài chính',
    (t) async {
      final api = Probe();
      await start(t, api);
      await hit(t, find.text('Bán hàng').last);
      await hit(t, find.byTooltip('Thêm X'));
      api.stateError = 403;
      await hit(t, find.byTooltip('Làm mới'));
      expect(find.text('Đăng nhập'), findsOneWidget);
      api.data['user'] = {
        'role': 'keeper',
        'login': 'stock',
        'scope': ['A'],
      };
      api.data['actions'] = ['receive', 'stockDraft'];
      api.data['customers'] = [];
      api.data['orders'] = [];
      await hit(t, find.text('Đăng nhập'));
      expect(find.text('Hàng hóa'), findsWidgets);
      for (final k in [
        'Tổng quan',
        'Hóa đơn',
        'Bán hàng',
        'Xem giỏ',
        'Khách lẻ',
      ]) {
        expect(find.textContaining(k), findsNothing);
      }
      await hit(t, find.text('Khác'));
      expect(find.text('Lập phiếu'), findsOneWidget);
      expect(find.text('Báo cáo'), findsNothing);
      await hit(t, find.byTooltip('Đăng xuất'));
      api.data['user'] = {
        'role': 'finance',
        'login': 'money',
        'scope': ['A'],
      };
      api.data['actions'] = ['report'];
      await hit(t, find.text('Đăng nhập'));
      expect(find.text('Doanh thu thuần'), findsOneWidget);
      expect(find.text('Bán hàng'), findsNothing);
      await hit(t, find.text('Khác'));
      await hit(t, find.byTooltip('Đăng xuất'));
      api.data['user'] = {
        'role': 'cashier',
        'login': 'limited',
        'scope': ['A'],
      };
      api.data['actions'] = [];
      await hit(t, find.text('Đăng nhập'));
      expect(find.text('Hóa đơn'), findsOneWidget);
      expect(find.text('Bán hàng'), findsNothing);
      expect(api.sent, isEmpty);
    },
  );
  testWidgets(
    'M01/M02 đổi kho bị chặn khi có giỏ, giá chi nhánh và lô đúng kho',
    (t) async {
      final api = Shop();
      api.data['user']['scope'] = ['A', 'B'];
      api.data['warehouses']['B'] = 'Kho phụ';
      api.data['stock']['B'] = {
        ...api.data['stock']['A'] as Map<dynamic, int>,
        'X': 2,
      };
      api.data['base']['B'] = {
        ...api.data['base']['A'] as Map<dynamic, int>,
        'X': 100,
      };
      api.data['branches'] = {'A': 1, 'B': 2};
      api.data['specials'] = [
        <String, dynamic>{
          'branch': 2,
          'start': '2026-12-15',
          'end': '2026-12-15',
          'sku': 'X',
          'price': 510000,
        },
      ];
      api.data['batches'] = [
        for (final w in ['A', 'B'])
          <String, dynamic>{
            'warehouse': w,
            'sku': 'X',
            'lot': 'L$w',
            'amount': 100,
            'expiry': '2027-06-30',
          },
      ];
      await start(t, api);
      await hit(t, find.text('Bán hàng').last);
      await hit(t, find.byTooltip('Thêm X'));
      await hit(t, find.text('Hàng hóa'));
      await hit(t, find.text('Kho chính'));
      await hit(t, find.text('Kho phụ'));
      expect(find.textContaining('Hoàn tất hoặc xóa'), findsOneWidget);
      await hit(t, find.text('Bán hàng'));
      await hit(t, find.byTooltip('Giảm X'));
      await hit(t, find.text('Hàng hóa'));
      await hit(t, find.text('Kho chính'));
      await hit(t, find.text('Kho phụ'));
      expect(find.text('510.000 ₫'), findsOneWidget);
      await hit(t, find.text('Đạm Phú Mỹ'));
      expect(find.textContaining('Lô LB · 2027-06-30'), findsOneWidget);
      expect(find.textContaining('Lô LA'), findsNothing);
    },
  );
  testWidgets('M02 hai giỏ tách khách, giá, kg, phương thức và cọc từ phiếu', (
    t,
  ) async {
    final api = Shop();
    api.data['tickets'] = [
      <String, dynamic>{
        'id': 'R1',
        'warehouse': 'A',
        'kind': 'reserve',
        'customer': 'retail',
        'name': 'Khách lẻ',
        'total': 625000,
        'deposit': 200000,
        'lines': [
          <String, dynamic>{
            'sku': 'X',
            'price': 625000,
            'qty': 1,
            'unit': 'bao',
          },
        ],
      },
    ];
    await start(t, api);
    await hit(t, find.text('Bán hàng').last);
    await hit(t, find.text('Khách lẻ'));
    await hit(t, find.text('Đại lý An Phú'));
    await hit(t, find.byTooltip('Thêm X'));
    await hit(t, find.textContaining('Xem giỏ'));
    await hit(t, find.text('bao'));
    await hit(t, find.text('kg'));
    await hit(t, find.text('Tiền mặt'));
    await hit(t, find.text('Thẻ'));
    await t.binding.handlePopRoute();
    await t.pumpAndSettle();
    await hit(t, find.text('Hóa đơn'));
    await hit(t, find.byTooltip('Đơn đặt và báo giá'));
    await hit(t, find.text('Đặt hàng R1'));
    expect(find.text('HĐ 2'), findsOneWidget);
    expect(find.text('425.000 ₫'), findsWidgets);
    await hit(t, find.byTooltip('Chuyển hóa đơn'));
    await hit(t, find.text('Hóa đơn 1 · 1 mã'));
    await hit(t, find.textContaining('Xem giỏ'));
    expect(find.text('Đại lý An Phú'), findsOneWidget);
    expect(find.text('kg'), findsOneWidget);
    expect(find.text('Thẻ'), findsOneWidget);
    expect(find.text('11.875 ₫'), findsWidgets);
    expect(find.text('200.000 ₫'), findsNothing);
    expect(api.sent, isEmpty);
  });
  testWidgets('M05 gửi lặp, lỗi 503 giữ khóa, sau khi ghi chỉ tải lại', (
    t,
  ) async {
    final api = Probe()..writeError = 503;
    await start(t, api);
    await hit(t, find.text('Bán hàng').last);
    await hit(t, find.byTooltip('Thêm X'));
    await hit(t, find.textContaining('Xem giỏ'));
    await hit(t, find.text('Thanh toán'));
    final confirm = t.getCenter(find.text('Xác nhận').hitTestable());
    await t.tapAt(confirm);
    await t.tapAt(confirm);
    await t.pumpAndSettle();
    expect(api.sent.length, 1);
    expect(find.text('Khác'), findsNothing);
    api.stateError = 500;
    await hit(t, find.text('Gửi lại cùng mã đơn'));
    expect(api.sent.length, 2);
    expect(api.sent.first, api.sent.last);
    expect(find.text('Gửi lại cùng mã đơn'), findsNothing);
    expect(find.textContaining('Đã ghi đơn HD_TEST'), findsOneWidget);
    await hit(t, find.text('Tải lại dữ liệu'));
    expect(api.sent.length, 2);
    expect(find.textContaining('Xem giỏ'), findsNothing);
  });
  testWidgets('M05 lỗi 409 từ chối bán, làm mới vẫn giữ hàng', (t) async {
    final api = Probe()..writeError = 409;
    await start(t, api);
    await hit(t, find.text('Bán hàng').last);
    await hit(t, find.byTooltip('Thêm X'));
    await hit(t, find.textContaining('Xem giỏ'));
    await hit(t, find.text('Thanh toán'));
    await hit(t, find.text('Xác nhận'));
    await hit(t, find.text('Tải lại dữ liệu'));
    expect(find.text('Giỏ hàng'), findsOneWidget);
    expect(find.text('625.000 ₫'), findsWidgets);
    expect(api.sent.length, 1);
  });
  testWidgets('M05 phiên bản danh sách 409, sau đó 403 đóng phiên', (t) async {
    final api = Probe()..pageError = 409;
    await start(t, api);
    await hit(t, find.text('Hóa đơn'));
    expect(find.textContaining('HD0'), findsNothing);
    await hit(t, find.text('Tải lại dữ liệu'));
    expect(find.textContaining('HD0'), findsOneWidget);
    api.pageError = 403;
    await t.enterText(find.byType(TextField), 'HD0');
    await t.pump(const Duration(milliseconds: 400));
    await t.pumpAndSettle();
    expect(find.text('Đăng nhập'), findsOneWidget);
    expect(find.textContaining('HD0'), findsNothing);
  });
  testWidgets('M11 mốc 0 giờ VN, nợ đầu kỳ và trả hàng khác ngày', (t) async {
    final api = Shop();
    api.data['orders'] = [
      invoice(1),
      {...invoice(2), 'opening': 1, 'due': 340000},
      {...invoice(3), 'warehouse': 'B'},
    ];
    api.data['events'] = [
      {
        'type': 'sell',
        'id': 'HD1',
        'warehouse': 'A',
        'time': '2026-12-14T16:59:59Z',
        'amount': 1000000,
      },
      {
        'type': 'return',
        'ref': 'HD1',
        'credit': 400000,
        'warehouse': 'A',
        'time': '2026-12-14T17:00:00Z',
        'amount': -150000,
      },
      {
        'type': 'quickReturn',
        'credit': 10000,
        'warehouse': 'A',
        'time': '2026-12-14T17:00:01Z',
        'amount': -10000,
      },
      {
        'type': 'sell',
        'id': 'HD3',
        'warehouse': 'B',
        'time': '2026-12-14T17:00:00Z',
        'amount': 1000000,
      },
    ];
    api.data['orders'][0]['due'] = 0;
    await start(t, api);
    expect(find.text('-410.000 ₫'), findsOneWidget);
    expect(find.text('-160.000 ₫'), findsOneWidget);
    expect(find.text('340.000 ₫'), findsOneWidget);
    await hit(t, find.text('Hôm nay'));
    await hit(t, find.text('7 ngày qua'));
    expect(find.text('840.000 ₫'), findsNWidgets(2));
    expect(find.text('340.000 ₫'), findsOneWidget);
  });
  testWidgets('M11 trang 3, tìm ngoài 50 đơn, bỏ phản hồi cũ và lọc', (
    t,
  ) async {
    final api = Probe();
    api.data['orders'] = [for (int i = 0; i < 63; i++) invoice(i)];
    await start(t, api);
    await hit(t, find.text('Hóa đơn'));
    for (int i = 1; i <= 2; i++) {
      await revealRow(t, find.text('Trang sau'));
      await hit(t, find.text('Trang sau'));
      expect(api.pages.last['page'], i);
      expect(find.textContaining('HD${20 * i}'), findsOneWidget);
    }
    await t.enterText(find.byType(TextField), 'HD4');
    await t.pump(const Duration(milliseconds: 300));
    await t.enterText(find.byType(TextField), 'HD61');
    await t.pump(const Duration(milliseconds: 300));
    await t.pumpAndSettle();
    api.slow.complete({
      'rows': [
        <String, dynamic>{'key': 'HD4'},
      ],
      'version': 7,
      'total': 1,
      'page': 0,
    });
    await t.pumpAndSettle();
    await hit(t, find.text('09:00 · HD61'));
    expect(find.text('HD61'), findsNWidgets(2));
    expect(find.text('X · Đạm Phú Mỹ'), findsOneWidget);
    await t.binding.handlePopRoute();
    await t.pumpAndSettle();
    await hit(t, find.text('Tất cả ngày'));
    await hit(t, find.text('Hôm nay'));
    expect(api.pages.last['from'], '2026-12-15');
    expect(api.pages.last['to'], '2026-12-15');
    await hit(t, find.text('Mọi trạng thái'));
    await hit(t, find.text('Đã thanh toán'));
    expect(api.pages.last['facets'], {'Trạng thái': 'Đã thanh toán'});
    expect(find.text('Không có chứng từ phù hợp.'), findsOneWidget);
    await hit(t, find.text('Đã thanh toán'));
    await hit(t, find.text('Mọi trạng thái'));
    expect(find.text('09:00 · HD61'), findsOneWidget);
  });
  testWidgets('M02 ngừng mã khi làm mới vẫn giữ dòng đối chiếu và khóa bán', (
    t,
  ) async {
    final api = Probe();
    await start(t, api);
    await hit(t, find.text('Bán hàng').last);
    await hit(t, find.byTooltip('Thêm X'));
    api.data['products'][0]['active'] = 0;
    await hit(t, find.byTooltip('Làm mới'));
    expect(find.text('Giỏ tạm chưa thể tiếp tục'), findsOneWidget);
    expect(find.text('1 bao'), findsOneWidget);
    expect(find.text('Thanh toán'), findsNothing);
    api.data['products'][0]['active'] = 1;
    await hit(t, find.byTooltip('Làm mới'));
    expect(find.textContaining('Xem giỏ'), findsOneWidget);
    expect(api.sent, isEmpty);
  });
  testWidgets('Lọc hàng hết, chặn thêm và đổi sắp xếp giá', (t) async {
    final api = Shop();
    api.data['stock']['A']['X'] = 0;
    api.data['base']['A']['X'] = 0;
    await start(t, api);
    await hit(t, find.text('Bán hàng').last);
    await hit(t, find.byTooltip('Lọc hàng'));
    await hit(t, find.text('Hết hàng'));
    await hit(t, find.text('Áp dụng'));
    expect(find.text('Tồn 0 bao'), findsOneWidget);
    expect(find.text('Kali hạt đỏ'), findsNothing);
    expect(
      t
          .widget<IconButton>(
            find.ancestor(
              of: find.byTooltip('Thêm X'),
              matching: find.byType(IconButton),
            ),
          )
          .onPressed,
      isNull,
    );
    await hit(t, find.text('Hàng hóa'));
    await hit(t, find.byTooltip('Sắp xếp'));
    await hit(t, find.text('Giá tăng dần'));
    expect(
      t.getTopLeft(find.text('Lân nung chảy')).dy,
      lessThan(t.getTopLeft(find.text('Đạm Phú Mỹ')).dy),
    );
    expect(api.sent, isEmpty);
  });
  for (final approver in [false, true]) {
    testWidgets(
      'D0.1 tạm tắt hạn mức vẫn chặn nợ quá hạn, quyền duyệt $approver',
      (t) async {
        final api = Probe();
        api.data['creditRules'] = [
          <String, dynamic>{
            'warehouse': 'A',
            'customer': 'KH',
            'limit': 0,
            'days': 7,
            'rev': 4,
            'active': false,
          },
        ];
        if (!approver) api.data['actions'].remove('overrideCredit');
        api.data['orders'][0]['dueDate'] = '2026-12-14';
        await start(t, api, width: 360, scale: 1.15);
        await hit(t, find.text('Bán hàng').last);
        await hit(t, find.text('Khách lẻ'));
        await hit(t, find.text('Đại lý An Phú'));
        await hit(t, find.byTooltip('Thêm X'));
        await hit(t, find.textContaining('Xem giỏ'));
        await hit(t, find.text('Thanh toán'));
        expect(
          t.widget<FilledButton>(find.byType(FilledButton)).onPressed,
          isNotNull,
        );
        await t.enterText(find.byKey(const ValueKey('paid')), '593749');
        await t.pumpAndSettle();
        expect(find.text('Có nợ quá hạn'), findsOneWidget);
        expect(
          t.widget<FilledButton>(find.byType(FilledButton)).onPressed,
          isNull,
        );
        final reason = find.widgetWithText(TextField, 'Lý do duyệt ngoại lệ');
        if (approver) {
          await t.enterText(reason, 'Đã đối chiếu');
          await t.pumpAndSettle();
          await hit(t, find.text('Duyệt và bán'));
          expect(api.sent.single['exception'], {
            'rev': 4,
            'before': 1750000,
            'reason': 'Đã đối chiếu',
          });
        } else {
          expect(reason, findsNothing);
          expect(api.sent, isEmpty);
        }
        expect(t.takeException(), isNull);
      },
    );
  }
  testWidgets(
    'M04 hạn mức đúng ngưỡng, vượt một đồng, lý do từng lần và tiền sai',
    (t) async {
      final api = Probe();
      api.data['creditRules'] = [
        <String, dynamic>{
          'warehouse': 'A',
          'customer': 'KH',
          'limit': 1850000,
          'rev': 6,
          'active': true,
        },
      ];
      await start(t, api);
      await hit(t, find.text('Bán hàng').last);
      await hit(t, find.text('Khách lẻ'));
      await hit(t, find.text('Đại lý An Phú'));
      await hit(t, find.byTooltip('Thêm X'));
      await hit(t, find.textContaining('Xem giỏ'));
      await hit(t, find.text('Thanh toán'));
      Future<void> paid(String v) async {
        await t.enterText(find.byKey(const ValueKey('paid')), v);
        await t.pumpAndSettle();
      }

      for (final v in ['-1', '1.50', '999999999999999999999', '593751', '']) {
        await paid(v);
        expect(
          t.widget<FilledButton>(find.byType(FilledButton)).onPressed,
          isNull,
        );
      }
      await paid('493750');
      expect(find.text('Vượt hạn mức'), findsNothing);
      expect(
        t.widget<FilledButton>(find.byType(FilledButton)).onPressed,
        isNotNull,
      );
      await paid('493749');
      expect(find.text('Vượt hạn mức'), findsOneWidget);
      await t.enterText(
        find.widgetWithText(TextField, 'Lý do duyệt ngoại lệ'),
        'Lần một',
      );
      await t.pageBack();
      await t.pumpAndSettle();
      await hit(t, find.text('Thanh toán'));
      await paid('493749');
      expect(find.text('Lần một'), findsNothing);
      expect(
        t.widget<FilledButton>(find.byType(FilledButton)).onPressed,
        isNull,
      );
      await t.enterText(
        find.widgetWithText(TextField, 'Lý do duyệt ngoại lệ'),
        'Kiểm tra đơn này',
      );
      await t.pumpAndSettle();
      await hit(t, find.text('Duyệt và bán'));
      expect(api.sent.single['exception'], {
        'before': 1750000,
        'rev': 6,
        'reason': 'Kiểm tra đơn này',
      });
    },
  );
  testWidgets('M03 cọc vượt tổng không gửi, báo giá không mang cọc', (t) async {
    final api = Probe();
    await start(t, api);
    await hit(t, find.text('Bán hàng').last);
    await hit(t, find.byTooltip('Thêm X'));
    await hit(t, find.textContaining('Xem giỏ'));
    await revealRow(t, find.text('Đặt hàng'));
    await hit(t, find.text('Đặt hàng'));
    await t.enterText(find.byType(TextFormField), '625001');
    await hit(t, find.text('Xác nhận'));
    expect(find.text('Tiền cọc vượt tổng đơn.'), findsOneWidget);
    expect(find.byType(TextFormField), findsOneWidget);
    await hit(t, find.byTooltip('Đóng'));
    expect(api.sent, isEmpty);
    await revealRow(t, find.text('Lưu báo giá'));
    await hit(t, find.text('Lưu báo giá'));
    await hit(t, find.text('Xác nhận'));
    expect(api.sent.single['type'], 'quote');
    expect(api.sent.single['deposit'], 0);
  });
  testWidgets('M05 đã ghi nhưng 403 lúc tải lại xóa phiên và giỏ', (t) async {
    final api = Probe()..stateError = 403;
    await start(t, api);
    await hit(t, find.text('Bán hàng').last);
    await hit(t, find.byTooltip('Thêm X'));
    await hit(t, find.textContaining('Xem giỏ'));
    await hit(t, find.text('Thanh toán'));
    await hit(t, find.text('Xác nhận'));
    expect(find.text('Đăng nhập'), findsOneWidget);
    expect(find.text('Gửi lại cùng mã đơn'), findsNothing);
    await hit(t, find.text('Đăng nhập'));
    await hit(t, find.text('Bán hàng').last);
    expect(find.textContaining('Xem giỏ'), findsNothing);
    expect(api.sent.length, 1);
  });
  testWidgets('M11 máy chủ cũ không có page, tìm toàn bộ sổ đã tải', (t) async {
    final api = Probe()..pageError = 404;
    api.data['orders'] = [for (int i = 0; i < 63; i++) invoice(i)];
    await start(t, api);
    await hit(t, find.text('Hóa đơn'));
    expect(find.text('Tra cứu trên dữ liệu đã tải.'), findsOneWidget);
    api.pageError = 404;
    await t.enterText(find.byType(TextField), 'HD62');
    await t.pump(const Duration(milliseconds: 300));
    await t.pumpAndSettle();
    expect(find.text('09:00 · HD62'), findsOneWidget);
  });
  testWidgets('M05 phản hồi 403 đến sau khi rời tab vẫn khóa đúng phiên', (
    t,
  ) async {
    final api = Probe();
    await start(t, api);
    await hit(t, find.text('Hóa đơn'));
    await t.enterText(find.byType(TextField), 'HD4');
    await t.pump(const Duration(milliseconds: 300));
    expect(api.pages.last['query'], 'HD4');
    expect(find.byType(LinearProgressIndicator), findsOneWidget);
    await t.tap(find.text('Bán hàng').hitTestable());
    await t.pumpAndSettle();
    expect(find.byTooltip('Thêm X'), findsOneWidget);
    api.slow.completeError(ApiError(403, 'Phiên đã hết'));
    await t.pumpAndSettle();
    expect(find.text('Đăng nhập'), findsOneWidget);
    expect(find.text('Đạm Phú Mỹ'), findsNothing);
    expect(api.sent, isEmpty);
  });
}

class Probe extends Shop {
  final pages = <Data>[];
  int? stateError, writeError, pageError;
  final slow = Completer<Data>();
  @override
  Future<Data> request(String path, [Data? body]) async {
    if (path == '/action') {
      sent.add(jsonDecode(jsonEncode(body)) as Data);
      final error = writeError;
      writeError = null;
      if (error != null) throw ApiError(error, 'Lỗi ghi');
      return {'id': 'HD_TEST'};
    }
    if (path == '/state') {
      final error = stateError;
      stateError = null;
      if (error != null) throw ApiError(error, 'Lỗi tải');
      return jsonDecode(jsonEncode(data)) as Data;
    }
    if (path == '/page') {
      pages.add(body!);
      final error = pageError;
      pageError = null;
      if (error != null) throw ApiError(error, 'Lỗi danh sách');
      if (body['query'] == 'HD4') return slow.future;
      if (body['facets']['Trạng thái'] == 'Đã thanh toán') {
        return {'version': 7, 'rows': [], 'page': 0, 'total': 0};
      }
    }
    return super.request(path, body);
  }
}
