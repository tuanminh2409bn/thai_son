import 'dart:io';
import 'dart:ui' as ui;

import 'package:flutter/material.dart';
import 'package:flutter/rendering.dart';
import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:thai_son/api.dart';
import 'package:thai_son/main.dart';

import 'mobile_flow_test.dart' show Shop, hit;

class Branch extends Shop {
  final pages = <Data>[];
  Branch() {
    data['actions'] = [
      'report',
      'sell',
      'quote',
      'reserve',
      'deliver',
      'cod',
      'collect',
      'return',
      'stockDraft',
      'stockDecision',
      'transfer',
      'receive',
      'cash',
      'users',
      'openShift',
    ];
    data['user']['name'] = 'Quản trị';
    data['user']['scope'] = ['A', 'B'];
    data['warehouses']['B'] = 'Kho phụ';
    for (final s in ['base', 'stock']) {
      data[s]['B'] = {...data[s]['A'] as Map<dynamic, int>};
    }
    final clients = records(data['customers']);
    data['customers'] = [
      for (final (i, name) in [
        'Đại lý An Phú',
        'Vật tư Bình Minh',
        'Nông nghiệp Tân Tiến',
        'Đại lý Hòa Bình',
        'Đại lý Nam Sơn',
      ].indexed)
        <String, dynamic>{
          ...clients.last,
          'name': name,
          'tier': i.isEven ? 'Vàng' : 'Bạc',
          'id': i == 0 ? 'KH' : 'DL0$i',
          'discount': i.isEven ? 5 : 3,
          'phone': '090000000$i',
        },
      <String, dynamic>{...clients.first, 'phone': ''},
    ];
    data['creditRules'] = [
      <String, dynamic>{
        'warehouse': 'A',
        'customer': 'KH',
        'active': true,
        'limit': 5000000,
        'days': 30,
        'rev': 1,
      },
    ];
    final orders = records(data['orders']);
    orders.first['dueDate'] = '2026-12-10';
    data['delivery'] = [
      for (final (i, d) in orders.indexed)
        <String, dynamic>{
          'warehouse': 'A',
          'name': d['name'],
          'address': 'Kho nhận thử',
          'id': d['id'],
          'stage': [1, 1, 2, 3, 4, 5, 0][i],
          'rev': 1,
          'lines': d['lines'],
          'due': d['due'],
          'settled': 0,
          'cod': i == 6 ? 0 : d['due'],
          'minimum': (i + 2) * 50,
          if (i < 6) ...{
            'route': 'An Giang',
            'driver': 'Tài xế thử',
            'weight': (i + 2) * 50,
            'capacity': 1200,
            'phone': '0900000000',
            'recipient': d['name'],
          },
          if (i < 2) ...{'run': 'TS-15', 'vehicle': 'XE 01', 'loaded': 250},
          if (i == 4)
            'hold': {
              'reason': 'Thiếu một bao',
              'items': [
                {'sku': 'X', 'qty': 5, 'damaged': 0},
              ],
            },
        },
    ];
  }
  @override
  Uri get origin => Uri.parse('http://127.0.0.1:4181');
  @override
  Future<Data> request(String path, [Data? body]) async {
    if (path != '/page' || body?['list'] != 'delivery') {
      return super.request(path, body);
    }
    pages.add(body!);
    final int page = body['page'], size = body['limit'];
    final rows = records(data['delivery'])
        .where((d) => d['warehouse'] == body['warehouse'])
        .toList();
    return {
      'page': page,
      'total': rows.length,
      'version': data['version'],
      'rows': [
        for (final d in rows.skip(page * size).take(size)) {'key': d['id']},
      ],
    };
  }
}

Future<void> visitB(
  WidgetTester t,
  Future<void> Function(String id) snap,
) async {
  final api = Branch();
  await t.pumpWidget(
    RepaintBoundary(
      key: const ValueKey('frame'),
      child: ThaiSon(connection: api),
    ),
  );
  await t.pumpAndSettle();
  await snap('10');
  await hit(t, find.text('Đăng nhập'));
  await hit(t, find.text('Khác'));
  await snap('09');
  await hit(t, find.text('Đại lý'));
  expect(find.text('Đại lý An Phú'), findsOneWidget);
  await snap('07');
  await hit(t, find.text('Khác'));
  await hit(t, find.text('Giao hàng và COD'));
  expect(find.text('HD0 · Đang giao'), findsOneWidget);
  await snap('08');
  expect(api.sent, isEmpty);
}

void main() {
  const folder = String.fromEnvironment('CAPTURE');
  if (folder.isNotEmpty) {
    testWidgets('B1–B4 · 390 × 844', (t) async {
      final fonts =
          Platform.environment['FLUTTER_ROOT'] ??
          File(Platform.resolvedExecutable).parent.parent.parent.parent.path;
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
          final f = File('$fonts/bin/cache/artifacts/material_fonts/$name');
          loader.addFont(
            Future.value(ByteData.sublistView(f.readAsBytesSync())),
          );
        }
        await loader.load();
      }
      t.view.devicePixelRatio = 1;
      t.view.physicalSize = const Size(390, 844);
      addTearDown(t.view.reset);
      await visitB(t, (id) async {
        final box = t.renderObject<RenderRepaintBoundary>(
          find.byKey(const ValueKey('frame')),
        );
        await t.runAsync(() async {
          final frame = await box.toImage(pixelRatio: 2);
          final bytes = await frame.toByteData(format: ui.ImageByteFormat.png);
          File('$folder/$id.png').writeAsBytesSync(bytes!.buffer.asUint8List());
          frame.dispose();
        });
      });
    });
  }
  testWidgets('B2 tải chuyến không nhân theo đơn', (t) async {
    await visitB(t, (id) async {});
    expect(find.text('250 / 1.200 kg'), findsOneWidget);
  });
}
