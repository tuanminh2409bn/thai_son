import 'dart:io';
import 'dart:convert';

import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:thai_son/api.dart';
import 'package:thai_son/main.dart';

class DemoApi extends Api {
  final String loginName;
  DemoApi(this.loginName) : super(configuredEndpoint());
  final calls = <String>[];
  @override
  Future<Data> request(String path, [Data? body]) async {
    calls.add(path);
    if (path == '/state') {
      final data =
          jsonDecode(File('test/$loginName.json').readAsStringSync()) as Data;
      data['stockLocked'] = false;
      return data;
    }
    if (path == '/detail') {
      if (loginName != 'giamdoc') {
        return {
          'headers': <String, dynamic>{'C': 'Mã sản phẩm'},
          'row': <String, dynamic>{'C': 'TEST1'},
        };
      }
      return {
        'headers': <String, dynamic>{'K': 'Giá vốn'},
        'row': <String, dynamic>{'K': '9.75'},
      };
    }
    return {};
  }
}

void main() {
  test('precision', () {
    expect(kvDisplay('J', '1000.00'), '1.000');
    expect(kvDisplay('K', '1.000000000001'), '1,000000000001');
    expect(kvDisplay('L', '-0.25'), '-0,25');
    expect(kvDisplay('K', '190310.4000'), '190.310,4');
    expect(kvDisplay('K', '40473.2800'), '40.473,28');
    expect(kvDisplay('J', '131000.0000'), '131.000');
    expect(kvDisplay('K', '-0.0000'), '0');
    expect(kvDisplay('C', '0007'), '0007');
  });
  test('audit log formatting hides JSON and technical codes', () {
    final st = <String, dynamic>{
      'users': [
        {'login': 'giamdoc', 'name': 'Giám đốc'},
        {'login': 'nv1', 'name': 'Nguyễn An'},
      ],
      'locations': [
        {'id': 'A', 'name': 'Kho trung tâm'},
      ],
      'products': [
        {'sku': 'SP01', 'name': 'Phân NPK'},
      ],
      'customers': [
        {'id': 'KH01', 'name': 'Đại lý Minh'},
      ],
      'suppliers': [
        {'id': 'NCC01', 'name': 'Công ty Phân Bón'},
      ],
    };
    final cases = <Data>[
      {
        'actor': 'giamdoc',
        'time': '2026-12-25T04:00:00.000Z',
        'kind': 'setup',
        'target': 'giamdoc',
        'details': '{}',
      },
      {
        'actor': 'giamdoc',
        'time': '2026-12-25T04:30:00.000Z',
        'kind': 'password',
        'target': 'giamdoc',
        'details': '{}',
      },
      {
        'actor': 'giamdoc',
        'time': '2026-12-25T05:00:00.000Z',
        'kind': 'createUser',
        'target': 'nv1',
        'details':
            '{"role":"cashier","scope":["A"],"active":true,"disabled":["sell"],"passwordReset":true}',
      },
      {
        'actor': 'giamdoc',
        'time': '2026-12-25T05:05:00.000Z',
        'kind': 'updateUser',
        'target': 'nv1',
        'details':
            '{"role":"finance","scope":["A"],"active":false,"disabled":[],"passwordReset":true}',
      },
      {
        'actor': 'giamdoc',
        'time': '2026-12-25T05:10:00.000Z',
        'kind': 'product',
        'target': 'SP01',
        'details':
            '{"active":true,"rev":2,"price":{"before":100000,"after":120000}}',
      },
      {
        'actor': 'giamdoc',
        'time': '2026-12-25T05:15:00.000Z',
        'kind': 'customer',
        'target': 'KH01',
        'details':
            '{"active":true,"rev":2,"discount":{"before":0,"after":5},"prices":[{"sku":"SP01","before":null,"after":115000}]}',
      },
      {
        'actor': 'giamdoc',
        'time': '2026-12-25T05:20:00.000Z',
        'kind': 'supplier',
        'target': 'NCC01',
        'details': '{"active":true,"rev":1}',
      },
      {
        'actor': 'giamdoc',
        'time': '2026-12-25T05:24:00.000Z',
        'kind': 'branch',
        'target': '3',
        'details': '{"active":true,"rev":1,"name":"Chi nhánh Bình Dương"}',
      },
      {
        'actor': 'giamdoc',
        'time': '2026-12-25T05:25:00.000Z',
        'kind': 'warehouse',
        'target': 'A',
        'details': '{"active":true,"rev":1}',
      },
      {
        'actor': 'giamdoc',
        'time': '2026-12-25T05:30:00.000Z',
        'kind': 'exportFile',
        'target': 'Báo cáo',
        'details': '{"scope":["A"],"format":"xlsx","version":12}',
      },
      {
        'actor': 'giamdoc',
        'time': '2026-12-25T05:35:00.000Z',
        'kind': 'policy',
        'target': 'P1',
        'details':
            '{"active":true,"months":12,"limits":{"admin":15,"cashier":5},"tiers":[{"name":"Vàng"}]}',
      },
      {
        'actor': 'nv1',
        'time': '2026-12-25T05:40:00.000Z',
        'kind': 'manual',
        'target': 'HD001',
        'details':
            '{"sku":"SP01","manual":5,"reason":"Khách quen","original":120000}',
      },
      {
        'actor': 'giamdoc',
        'time': '2026-12-25T05:45:00.000Z',
        'kind': 'overrideCredit',
        'target': 'HD002',
        'details':
            '{"reason":"Hẹn mai trả","before":5000000,"limit":3000000,"rev":1,"overdue":true,"remaining":1000000,"customer":"KH01"}',
      },
      {
        'actor': 'giamdoc',
        'time': '2026-12-25T05:50:00.000Z',
        'kind': 'import',
        'target': 'IMP1',
        'details': '{"warehouse":"A","counts":{"SP":10,"KH":5}}',
      },
      {
        'actor': 'giamdoc',
        'time': '2026-12-25T05:55:00.000Z',
        'kind': 'unknown',
        'target': 'X',
        'details': '{broken',
      },
    ];
    final results = cases.map((c) => formatAuditEntry(st, c)).toList();
    expect(results[0].action, 'Khởi tạo hệ thống');
    expect(results[0].detail, 'Tạo tài khoản Giám đốc đầu tiên');
    expect(results[1].action, 'Đổi mật khẩu');
    expect(results[1].detail, 'Đã cập nhật mật khẩu đăng nhập');
    expect(results[2].action, 'Tạo tài khoản');
    expect(results[2].target, 'Nguyễn An (nv1)');
    expect(results[2].detail, contains('Nhân viên kinh doanh'));
    expect(results[2].detail, contains('Kho trung tâm'));
    expect(results[2].detail, contains('Bán hàng'));
    expect(results[3].detail, contains('Đặt lại mật khẩu'));
    expect(results[4].action, 'Cập nhật hàng hóa');
    expect(results[4].detail, contains('100.000 ₫ → 120.000 ₫'));
    expect(results[5].detail, contains('Chiết khấu: 0% → 5%'));
    expect(results[7].action, 'Thêm chi nhánh');
    expect(results[7].target, 'Chi nhánh Bình Dương');
    expect(results[9].action, 'Xuất tệp');
    expect(results[9].detail, 'Định dạng XLSX · Kho: Kho trung tâm');
    expect(results[10].detail, contains('Kinh doanh 5%, Giám đốc 15%'));
    expect(results[11].detail, contains('Khách quen'));
    expect(results[12].target, 'Đại lý Minh · HD002');
    expect(results[13].detail, 'Hàng hóa: 10 · Khách hàng: 5');
    expect(results[14].detail, '—');
    for (final r in results) {
      final combined = '${r.actor} ${r.action} ${r.target} ${r.detail}';
      expect(combined, isNot(contains('{')));
      expect(combined, isNot(contains('}')));
      expect(combined, isNot(contains('passwordReset')));
      expect(combined, isNot(contains('createUser')));
      expect(combined, isNot(contains('exportFile')));
    }
  });
  for (final role in ["giamdoc", "keeper", "cashier", "finance"]) {
    for (final width in [320, 390, 412]) {
      testWidgets('catalog $role $width', (t) async {
        t.view.physicalSize = Size(width.toDouble(), 740);
        t.view.devicePixelRatio = 1;
        addTearDown(t.view.resetPhysicalSize);
        addTearDown(t.view.resetDevicePixelRatio);
        final api = DemoApi(role);
        await t.pumpWidget(ThaiSon(connection: api));
        await t.pumpAndSettle();
        await t.enterText(find.byType(TextField).first, 'giamdoc');
        await t.enterText(find.byType(TextField).last, 'tester');
        await t.ensureVisible(find.text('Đăng nhập'));
        await t.tap(find.text('Đăng nhập'));
        await t.pumpAndSettle();
        await t.tap(find.text('Hàng hóa').last);
        await t.pumpAndSettle();
        expect(find.text('Tồn -0,5 kg'), findsOneWidget);
        await t.enterText(find.byType(TextField), 'phan bon');
        await t.pumpAndSettle();
        await t.tap(find.text('Phân bón'));
        await t.pumpAndSettle();
        expect(
          find.text('Giá vốn'),
          role == 'giamdoc' ? findsOneWidget : findsNothing,
        );
        if (role != 'giamdoc') expect(find.text('TEST1'), findsNWidgets(2));
        await t.pageBack();
        await t.pumpAndSettle();
        await t.tap(find.text('Khác').last);
        await t.pumpAndSettle();
        if (role == 'giamdoc') {
          await t.scrollUntilVisible(
            find.text('Tạo nhân viên'),
            180,
            scrollable: find.byType(Scrollable).first,
          );
          await t.pumpAndSettle();
          await t.ensureVisible(find.text('Tạo nhân viên'));
          await t.pumpAndSettle();
          expect(find.text('Tạo nhân viên').hitTestable(), findsOneWidget);
          await t.tap(find.text('Tạo nhân viên'));
          await t.pumpAndSettle();
          expect(find.text('Tạo tài khoản'), findsOneWidget);
          await t.pageBack();
          await t.pumpAndSettle();
          await t.scrollUntilVisible(
            find.text('Thiết lập'),
            180,
            scrollable: find.byType(Scrollable).first,
          );
          await t.pumpAndSettle();
          await t.tap(find.text('Thiết lập'));
          await t.pumpAndSettle();
          expect(find.text('Nhật ký hoạt động'), findsOneWidget);
          expect(find.text('Tạo tài khoản'), findsWidgets);
          expect(find.textContaining('setup'), findsNothing);
          expect(find.textContaining('createUser'), findsNothing);
          expect(find.textContaining('{'), findsNothing);
          await t.scrollUntilVisible(
            find.text('Khởi tạo hệ thống'),
            120,
            scrollable: find.byType(Scrollable).last,
          );
          await t.pumpAndSettle();
          expect(find.text('Khởi tạo hệ thống'), findsOneWidget);
          Navigator.of(t.element(find.text('Khởi tạo hệ thống'))).pop();
          await t.pumpAndSettle();
        } else {
          expect(find.text('Tạo nhân viên'), findsNothing);
        }
        await t.tap(find.byTooltip('Đăng xuất'));
        await t.pumpAndSettle();
        expect(find.text('Phân bón'), findsNothing);
        expect(api.calls, ['/login', '/state', '/detail', '/logout']);
        await t.pumpWidget(const SizedBox());
      });
    }
  }
  testWidgets('director creates dynamic branch and warehouse in settings', (
    t,
  ) async {
    final sent = <Data>[];
    final api = _BranchFakeApi(sent);
    await t.pumpWidget(ThaiSon(connection: api));
    await t.pumpAndSettle();
    await t.enterText(find.byType(TextField).first, 'giamdoc');
    await t.enterText(find.byType(TextField).last, 'tester123456');
    await t.tap(find.text('Đăng nhập'));
    await t.pumpAndSettle();
    await t.tap(find.text('Khác').last);
    await t.pumpAndSettle();
    await t.scrollUntilVisible(
      find.text('Thiết lập'),
      180,
      scrollable: find.byType(Scrollable).first,
    );
    await t.pumpAndSettle();
    await t.tap(find.text('Thiết lập'));
    await t.pumpAndSettle();
    await t.tap(find.text('Thêm').first);
    await t.pumpAndSettle();
    await t.enterText(find.byType(TextFormField).first, 'Chi nhánh Bình Dương');
    await t.tap(find.text('Lưu'));
    await t.pumpAndSettle();
    expect(sent.last['type'], 'branch');
    expect(sent.last['name'], 'Chi nhánh Bình Dương');
    expect(sent.last['active'], true);

    await t.tap(find.text('Thiết lập'));
    await t.pumpAndSettle();
    await t.tap(find.text('Thêm').last);
    await t.pumpAndSettle();
    await t.enterText(find.byType(TextFormField).at(0), 'B');
    await t.enterText(find.byType(TextFormField).at(1), 'Kho Bình Dương');
    await t.tap(find.text('Lưu'));
    await t.pumpAndSettle();
    expect(sent.last['type'], 'warehouse');
    expect(sent.last['id'], 'B');
    expect(sent.last['name'], 'Kho Bình Dương');
    await t.pumpWidget(const SizedBox());
  });
}

class _BranchFakeApi extends Api {
  final List<Data> sent;
  _BranchFakeApi(this.sent) : super(configuredEndpoint());
  @override
  Future<Data> request(String path, [Data? body]) async {
    if (path == '/state') {
      final data =
          jsonDecode(File('test/giamdoc.json').readAsStringSync()) as Data;
      data['stockLocked'] = false;
      data['actions'] = [...(data['actions'] as List), 'branch'];
      data['branchList'] = [
        {'id': 1, 'name': 'Chi nhánh 1', 'active': 1, 'rev': 1},
        {'id': 2, 'name': 'Chi nhánh 2', 'active': 1, 'rev': 1},
      ];
      data['branchNames'] = {'1': 'Chi nhánh 1', '2': 'Chi nhánh 2'};
      return data;
    }
    if (path == '/action' && body != null) {
      sent.add(body);
      return {'id': 'TS000099'};
    }
    return {};
  }
}
