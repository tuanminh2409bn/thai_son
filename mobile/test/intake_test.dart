import 'dart:convert';
import 'dart:io';

import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:thai_son/api.dart';
import 'package:thai_son/main.dart';

class IntakeApi extends Api {
  IntakeApi({
    bool local = true,
    this.role = 'giamdoc',
    this.lock = false,
    this.link = false,
    this.missing = false,
    this.held = false,
    this.opening = false,
    this.stocked = false,
  }) : super(local ? Uri.parse('http://127.0.0.1:4181') : configuredEndpoint());
  final String role;
  final bool lock, link, missing, held, opening, stocked;
  final writes = <Data>[];
  @override
  Future<Data> request(String path, [Data? body]) async {
    if (path == '/state') {
      final data =
          jsonDecode(File('test/$role.json').readAsStringSync()) as Data;
      data['reference']['version'] =
          'cef6ca2a37eba89a824be7b4cb1aeddf642d86bd8768da2526c447c2dfbc5e3e';
      data['reference']['products'][0]['C'] = 'NEW1';
      final list = data['reference']['products'] as List;
      if (link) {
        list.add(<String, dynamic>{
          'C': 'BASE',
          'E': 'Mã cơ bản',
          'J': '35000',
          'L': '0',
        });
      }
      if (held) {
        list.insertAll(
          0,
          List.generate(
            782,
            (i) => <String, dynamic>{
              'C': 'X$i',
              'E': 'Demo',
              'L': '0',
              'J': '0',
            },
          ),
        );
      }
      data['suppliers'] = [
        {'id': 'TEST', 'name': 'Nhà cung cấp thử', 'active': 1},
      ];
      data['stockLocked'] = lock;
      if (opening) data['actions'] = [...data['actions'], 'stockOpening'];
      data['stocked'] = {
        'A': stocked ? ['NEW1'] : <String>[],
      };
      return data;
    }
    if (path == '/detail') {
      return {
        'headers': <String, dynamic>{'C': 'Mã hàng', 'L': 'Tồn kho'},
        'row': <String, dynamic>{
          'C': 'NEW1',
          'E': 'Phân bón',
          'L': '900',
          'K': '879',
          'Q': missing ? '' : 'kg',
          'Z': '1',
          'AA': '1',
          'S': link ? '5' : '1',
          'W': missing ? '0' : '1',
          'A': 'Hàng hóa',
          if (link) 'R': 'BASE',
        },
        'units': link || missing ? <String, dynamic>{} : {'bao': 25},
      };
    }
    if (path == '/action') {
      writes.add(body!);
      if (writes.length == 1) throw const SocketException('lost');
      return {'id': 'TEST'};
    }
    return {};
  }
}

Future<void> open(WidgetTester t, IntakeApi api) async {
  t.view.physicalSize = const Size(360, 740);
  t.view.devicePixelRatio = 1;
  addTearDown(t.view.resetPhysicalSize);
  addTearDown(t.view.resetDevicePixelRatio);
  await t.pumpWidget(ThaiSon(connection: api));
  await t.pumpAndSettle();
  await t.enterText(find.byType(TextField).first, 'giamdoc');
  await t.enterText(find.byType(TextField).last, 'tester');
  await t.ensureVisible(find.text('Đăng nhập'));
  await t.tap(find.text('Đăng nhập'));
  await t.pumpAndSettle();
  await t.tap(find.text('Hàng hóa').last);
  await t.pumpAndSettle();
  if (api.held) {
    await t.enterText(find.byType(TextField), 'NEW1');
    await t.pumpAndSettle();
  }
  await t.tap(find.text('Phân bón'));
  await t.pumpAndSettle();
}

void main() {
  testWidgets('Nhập kho A, kiểm tiền, hạn và gửi lại cùng khóa', (t) async {
    final api = IntakeApi();
    await open(t, api);
    expect(find.text('Nhập hàng tại kho A'), findsOneWidget);
    await t.tap(find.text('Nhập hàng tại kho A'));
    await t.pumpAndSettle();
    await t.tap(find.text('Nhà cung cấp'));
    await t.pumpAndSettle();
    await t.tap(find.text('Nhà cung cấp thử').last);
    await t.pumpAndSettle();
    Future<void> fill(String k, String value) async {
      final f = find.byKey(ValueKey(k));
      await t.ensureVisible(f);
      await t.enterText(f, value);
      await t.pumpAndSettle();
    }

    Future<void> submit() async {
      final f = find.text('Ghi phiếu nhập');
      await t.ensureVisible(f);
      await t.tap(f);
      await t.pumpAndSettle();
    }

    for (final e in {
      'qty': '3',
      'price': '25000',
      'cost': '12000',
      'fee': '3',
      'paid': '40000',
      'lot': 'TEST',
      'expiry': '2099-02-30',
    }.entries) {
      await fill(e.key, e.value);
    }
    await submit();
    expect(api.writes, isEmpty);
    await fill('paid', '10000');
    await submit();
    expect(api.writes, isEmpty);
    await fill('expiry', '2099-01-01');
    await submit();
    expect(api.writes.single['lines'], [
      {
        'sku': 'NEW1',
        'unit': 'kg',
        'qty': 3,
        'price': 25000,
        'cost': 12000,
        'lot': 'TEST',
        'expiry': '2099-01-01',
      },
    ]);
    expect(api.writes.single['fee'], 3);
    expect(api.writes.single['paid'], 10000);
    await t.tap(find.text('Gửi lại cùng mã đơn'));
    await t.pumpAndSettle();
    expect(api.writes.length, 2);
    expect(api.writes.first, api.writes.last);
    await t.pumpWidget(const SizedBox());
  });
  testWidgets('Thiếu đơn vị phải xác nhận quy cách bao, không thêm lô giả', (
    t,
  ) async {
    final api = IntakeApi(missing: true);
    await open(t, api);
    Future<void> tap(String label) async {
      final target = find.text(label).last;
      await t.ensureVisible(target);
      await t.tap(target);
      await t.pumpAndSettle();
    }

    await tap('Nhập hàng tại kho A');
    expect(find.byKey(const ValueKey('lot')), findsNothing);
    expect(find.byKey(const ValueKey('expiry')), findsNothing);
    await tap('Nhà cung cấp');
    await tap('Nhà cung cấp thử');
    for (final k in ['qty', 'cost', 'price', 'paid']) {
      final field = find.byKey(ValueKey(k));
      await t.ensureVisible(field);
      await t.enterText(field, '1');
      await t.pumpAndSettle();
    }
    await tap('Ghi phiếu nhập');
    expect(api.writes, isEmpty);
    await tap('Đơn vị cơ bản theo chứng từ');
    await tap('bao');
    await tap('Ghi phiếu nhập');
    expect(api.writes, isEmpty);
    final kg = find.byKey(const ValueKey('kg'));
    await t.ensureVisible(kg);
    await t.enterText(kg, '25');
    await t.pumpAndSettle();
    await tap('Ghi phiếu nhập');
    expect(api.writes.single['lines'], [
      {
        'sku': 'NEW1',
        'unit': 'bao',
        'baseUnit': 'bao',
        'kg': 25,
        'qty': 1,
        'cost': 1,
        'price': 1,
      },
    ]);
    await t.pumpWidget(const SizedBox());
  });
  for (final e in {
    'held': () => IntakeApi(held: true),
    'keeper': () => IntakeApi(role: 'keeper'),
    'locked': () => IntakeApi(lock: true),
    'linked': () => IntakeApi(link: true),
  }.entries) {
    testWidgets('Chặn nhập trực tiếp ${e.key}', (t) async {
      final api = e.value();
      await open(t, api);
      expect(find.text('Nhập hàng tại kho A'), findsNothing);
      if (e.key == 'linked') {
        await t.tap(find.text('Mở mã cơ bản'));
        await t.pumpAndSettle();
        expect(find.text('Mã cơ bản'), findsOneWidget);
      }
      if (e.key == 'held') {
        expect(find.textContaining('Chỉ tra cứu'), findsOneWidget);
      }
      expect(api.writes, isEmpty);
      await t.pumpWidget(const SizedBox());
    });
  }
  testWidgets('Production cho Giám đốc nhập hàng như bản cục bộ', (t) async {
    final api = IntakeApi(local: false);
    await open(t, api);
    expect(find.text('Nhập hàng tại kho A'), findsOneWidget);
    expect(find.text('Ghi tồn đầu kỳ'), findsNothing);
    await t.pumpWidget(const SizedBox());
  });
  testWidgets('Tồn đầu kỳ theo lô, đơn vị quy đổi và lô hết hạn', (t) async {
    final api = IntakeApi(opening: true);
    await open(t, api);
    Future<void> tap(String label) async {
      final target = find.text(label).last;
      await t.ensureVisible(target);
      await t.tap(target);
      await t.pumpAndSettle();
    }

    Future<void> fill(String k, String value) async {
      final f = find.byKey(ValueKey(k));
      await t.ensureVisible(f);
      await t.enterText(f, value);
      await t.pumpAndSettle();
    }

    expect(find.text('Ghi tồn đầu kỳ'), findsOneWidget);
    expect(find.text('Nhập hàng tại kho A'), findsOneWidget);
    await tap('Ghi tồn đầu kỳ');
    expect(find.textContaining('1 bao = 25 kg'), findsOneWidget);
    await fill('price', '20000');
    await t.tap(find.byKey(const ValueKey('unit0kgbao')));
    await t.pumpAndSettle();
    await tap('bao');
    await fill('qty', '2');
    await fill('cost', '400000');
    await fill('lot', 'L1');
    await fill('expiry', '2099-01-01');
    await tap('Thêm lô');
    await fill('qty1', '3');
    await fill('cost1', '0');
    await fill('lot1', 'L2');
    await fill('expiry1', '2020-01-01');
    expect(find.textContaining('800.000'), findsOneWidget);
    await tap('Ghi tồn đầu kỳ');
    expect(api.writes.single['type'], 'stockOpening');
    expect(api.writes.single['lines'], [
      {
        'sku': 'NEW1',
        'unit': 'bao',
        'qty': 2,
        'cost': 400000,
        'price': 20000,
        'lot': 'L1',
        'expiry': '2099-01-01',
      },
      {
        'sku': 'NEW1',
        'unit': 'kg',
        'qty': 3,
        'cost': 0,
        'lot': 'L2',
        'expiry': '2020-01-01',
      },
    ]);
    await t.pumpWidget(const SizedBox());
  });
  testWidgets('Mã đã có tồn không ghi tồn đầu kỳ lần hai', (t) async {
    final api = IntakeApi(opening: true, stocked: true);
    await open(t, api);
    expect(find.text('Ghi tồn đầu kỳ'), findsNothing);
    expect(find.text('Nhập hàng tại kho A'), findsOneWidget);
    await t.pumpWidget(const SizedBox());
  });
}
