import 'package:flutter_test/flutter_test.dart';
import 'package:integration_test/integration_test.dart';
import 'package:thai_son/api.dart';

import 'usb.dart';

void main() {
  IntegrationTestWidgetsFlutterBinding.ensureInitialized();
  useUsbLedger();
  const password = String.fromEnvironment('SAMPLE');
  const url = String.fromEnvironment('THAI_SON_URL');
  late String epoch;
  final sessions = <String, Api>{};
  Future<Data> state([String role = 'admin']) =>
      sessions[role]!.request('/state');
  Future<String> post(String role, Data data, {String? key}) async {
    final saved = await sessions[role]!.request('/action', {
      'key': key ?? newKey(),
      'warehouse': 'A',
      'epoch': epoch,
      ...data,
    });
    return saved['id'];
  }

  Future<void> denied(String role, Data data, int status) async {
    final version = (await state())['version'];
    await expectLater(
      post(role, data),
      throwsA(isA<ApiError>().having((e) => e.status, 'status', status)),
    );
    expect((await state())['version'], version);
  }

  Data doc(Data s, String id, [String list = 'orders']) =>
      records(s[list]).singleWhere((d) => d['id'] == id);
  Data sale({
    String customer = 'KH',
    String sku = 'X',
    String warehouse = 'A',
    int paid = 0,
    int qty = 2,
    bool ship = true,
  }) => {
    'warehouse': warehouse,
    'type': 'sell',
    'customer': customer,
    'lines': [
      {'sku': sku, 'qty': qty, 'unit': 'bao'},
    ],
    'total': qty * (sku == 'Y' ? 570000 : 500000),
    'paid': paid,
    if (ship) 'address': 'Điểm nhận thử',
  };
  Data dispatch(String id, String run, {String warehouse = 'A'}) => {
    'type': 'deliver',
    'warehouse': warehouse,
    'op': 'dispatch',
    'ref': id,
    'before': 0,
    'rev': 0,
    'recipient': 'Đại lý',
    'phone': '0900000000',
    'run': run,
    'vehicle': 'XE1',
    'driver': 'Tài xế thử',
    'route': 'An Giang',
    'capacity': 300,
    'weight': 100,
    'cod': 1000000,
  };
  Data step(String id, String op, int stage, int rev) => {
    'ref': id,
    'op': op,
    'type': 'deliver',
    'before': stage,
    'rev': rev,
    'reason': 'Hẹn lại',
  };
  setUpAll(() async {
    final origin = endpoint(url, debug: true);
    expect(origin.host, '127.0.0.1');
    expect(password.isNotEmpty, isTrue);
    for (final name in ['admin', 'keeper', 'cashier', 'finance', 'owner']) {
      final api = Api(origin);
      sessions[name] = api;
      final s = await api.login(name, password);
      epoch = s['epoch'];
    }
  });
  tearDownAll(() {
    for (final api in sessions.values) {
      api.close();
    }
  });
  testWidgets('M01 · phiên bị rút quyền và giới hạn kho', (_) async {
    final k = await state('keeper');
    expect(k['orders'], isEmpty);
    expect(k['customers'], isEmpty);
    expect(k['base'].keys.toList(), ['A']);
    expect(k['products'][0]['cost'], isNull);
    await denied('cashier', sale(warehouse: 'B'), 403);
    final actor = records((await state('owner'))['users'])
        .firstWhere((u) => u['login'] == 'cashier');
    for (final disabled in [
      ['sell'],
      <String>[],
    ]) {
      await sessions['owner']!.request('/users', {
        ...actor,
        'disabled': disabled,
        'active': true,
      });
      await expectLater(
        state('cashier'),
        throwsA(isA<ApiError>().having((e) => e.status, 'expired', 403)),
      );
      final s = await sessions['cashier']!.login('cashier', password);
      expect(s['actions'].contains('sell'), disabled.isEmpty);
      actor['rev'] = s['user']['rev'];
    }
  });
  testWidgets('M04 · đúng hạn mức, duyệt từng lần, quá hạn', (_) async {
    final invoice = sale(customer: 'LIMIT', qty: 1, ship: false);
    await post('cashier', invoice);
    await denied('cashier', invoice, 409);
    final override = {'rev': 1, 'reason': 'Duyệt đơn thử', 'before': 500000};
    await denied('cashier', {...invoice, 'exception': override}, 403);
    await denied('admin', {
      ...invoice,
      'exception': {...override, 'reason': ' '},
    }, 400);
    await post('admin', {...invoice, 'exception': override});
    await denied('admin', invoice, 409);
    await denied('admin', {...invoice, 'exception': override}, 409);
    final late = sale(customer: 'LATE', qty: 1, ship: false);
    await denied('cashier', late, 409);
    await post('owner', {...late, 'exception': override});
    await denied('admin', late, 409);
    await post('cashier', {...late, 'paid': 500000});
  });
  testWidgets('M06 · giao xong, thu 700.000, giữ nợ 300.000', (_) async {
    final id = await post('cashier', sale());
    await post('finance', dispatch(id, 'COD-01'));
    final cod = {
      'type': 'cod',
      'ref': id,
      'before': 1000000,
      'paid': 700000,
      'bank': 200000,
      'reason': 'Khách hẹn thanh toán sau',
      'close': true,
    };
    await denied('finance', cod, 409);
    await post('finance', step(id, 'done', 1, 1));
    expect(doc(await state(), id)['due'], 1000000);
    await denied('cashier', cod, 403);
    await denied('finance', {...cod, 'reason': ''}, 400);
    final key = newKey();
    final ids = await Future.wait([
      post('finance', cod, key: key),
      post('finance', cod, key: key),
    ]);
    expect(ids.first, ids.last);
    await denied('admin', cod, 409);
    final s = await state();
    expect(doc(s, id)['due'], 300000);
    expect(doc(s, id, 'delivery')['settled'], 700000);
    expect(
      records(s['events']).where((e) => e['type'] == 'cod' && e['ref'] == id),
      hasLength(1),
    );
  });
  testWidgets(
    'M07–M08 · tải qua hai trang, kiểm thiếu/hỏng và nhập hoàn đúng một lần',
    (_) async {
      final id = await post('cashier', sale(sku: 'Y', paid: 140000));
      final trip = dispatch(id, 'TS-01');
      await post('cashier', trip);
      final next = await post('cashier', sale());
      for (final field in ['driver', 'vehicle', 'route', 'capacity']) {
        await denied('cashier', {
          ...trip,
          'ref': next,
          field: field == 'capacity' ? 400 : 'Khác',
        }, 409);
      }
      await post('cashier', {...trip, 'ref': next});
      for (int i = 0; i < 10; i++) {
        await post('cashier', sale());
      }
      final third = await post('cashier', sale());
      await post('cashier', {...trip, 'ref': third});
      final other = await post('admin', sale(warehouse: 'B'));
      await post('admin', {
        ...trip,
        'ref': other,
        'warehouse': 'B',
        'vehicle': 'XE2',
      });
      final extra = await post('cashier', sale());
      final full = await state();
      expect(doc(full, other, 'delivery')['loaded'], 100);
      final pages = <int>{};
      for (int page = 0; page < 2; page++) {
        final result = await sessions['admin']!.request('/page', {
          'epoch': epoch,
          'version': full['version'],
          'warehouse': 'A',
          'list': 'delivery',
          'limit': 10,
          'page': page,
        });
        for (final row in records(result['rows'])) {
          final d = doc(full, row['key'], 'delivery');
          if (d['run'] == 'TS-01') {
            pages.add(page);
            expect(d['loaded'], 300);
          }
        }
      }
      expect(pages, {0, 1});
      await post('cashier', step(id, 'fail', 1, 1));
      await denied('admin', {...trip, 'ref': extra}, 409);
      await post('cashier', {...trip, 'op': 'retry', 'before': 3, 'rev': 2});
      await post('cashier', step(id, 'fail', 1, 3));
      await post('cashier', step(id, 'back', 3, 4));
      await denied('admin', {...trip, 'ref': extra}, 409);
      final back = {
        'type': 'return',
        'ref': id,
        'before': 0,
        'due': 1000000,
        'refund': 140000,
      };
      final hold = {
        'type': 'inspectBack',
        'op': 'hold',
        'before': 4,
        'rev': 5,
        'ref': id,
        'items': [
          {'sku': 'Y', 'qty': 2, 'damaged': 1},
        ],
        'reason': 'Hỏng 1 bao',
      };
      await denied('keeper', {...hold, 'reason': ''}, 400);
      await denied('cashier', hold, 403);
      final trace = await post('keeper', hold);
      final k = doc(await state('keeper'), id, 'delivery');
      expect(k['cod'], isNull);
      expect(k['hold']['items'][0]['damaged'], 1);
      await denied('admin', {...back, 'handover': trace}, 409);
      final held = await state();
      expect(doc(held, id, 'delivery')['loaded'], 300);
      expect(held['stock']['A']['Y'], 18);
      expect(doc(held, id)['due'], 1000000);
      await denied('keeper', {...hold, 'op': 'inspect', 'rev': 6}, 409);
      final handover = await post('keeper', {
        ...hold,
        'op': 'inspect',
        'rev': 6,
        'items': [
          {'sku': 'Y', 'qty': 2},
        ],
        'reason': 'Đủ hàng đạt',
      });
      final checked = await state();
      expect(doc(checked, id, 'delivery')['loaded'], 200);
      expect(checked['stock']['A']['Y'], 18);
      final approve = {...back, 'handover': handover};
      await denied('keeper', approve, 403);
      final key = newKey();
      final approval = await post('admin', approve, key: key);
      expect(await post('admin', approve, key: key), approval);
      await denied('admin', approve, 409);
      final restored = await state();
      expect(restored['stock']['A']['Y'], 20);
      expect(doc(restored, id)['due'], 0);
      expect(doc(restored, approval, 'events')['amount'], -140000);
    },
  );
  testWidgets('M09 · kiểm hai mã, xuất hủy, xuất nội bộ, chuyển và nhận', (
    _,
  ) async {
    for (final kind in ['inventory', 'waste', 'internal']) {
      final s = await state();
      final int base = s['base']['A']['Z'];
      final count = kind == 'inventory';
      final draft = {
        'type': 'stockDraft',
        'version': s['version'],
        'reason': 'Kiểm thử',
        'kind': kind,
        'recipient': kind == 'internal' ? 'Vườn thử' : '',
        'lines': [
          {'sku': 'Z', 'before': base, 'qty': count ? 90 : 1, 'unit': 'bao'},
          if (count)
            {
              'sku': 'X',
              'before': s['base']['A']['X'],
              'qty': 60,
              'unit': 'bao',
            },
        ],
      };
      final actor = count
          ? 'keeper'
          : kind == 'waste'
          ? 'admin'
          : 'owner';
      final id = await post(actor, draft);
      final approve = {
        'type': 'stockDecision',
        'ref': id,
        'decision': 'approve',
      };
      await denied('keeper', approve, 403);
      expect((await state())['base'], s['base']);
      await post(count ? 'admin' : actor, approve);
      await denied('admin', approve, 409);
      final done = await state();
      expect(done['base']['A']['Z'], count ? 4500 : base - 50);
      expect(done['stock']['A']['X'], 60);
    }
    await denied('admin', sale(qty: 61), 409);
    final ref = await post('keeper', {
      'type': 'transfer',
      'to': 'B',
      'sku': 'Z',
      'unit': 'bao',
      'qty': 2,
    });
    final receive = {
      'type': 'receive',
      'ref': ref,
      'warehouse': 'B',
      'qty': 1,
      'before': 0,
    };
    await denied('admin', receive, 400);
    await post('admin', {...receive, 'reason': 'Chờ bao cuối'});
    await denied('admin', receive, 409);
    await post('admin', {...receive, 'before': 1});
    final end = await state();
    expect(end['stock']['A']['Z'], 86);
    expect(end['stock']['B']['Z'], 12);
  });

  testWidgets('B1 B3 · thu nợ, thu chi, chốt ca theo người ghi và kho', (
    _,
  ) async {
    final ref = await post('cashier', sale(qty: 1, ship: false));
    final shift = await post('finance', {
      'type': 'openShift',
      'initial': 200000,
    });
    final receipt = {
      'type': 'collect',
      'ref': ref,
      'before': 500000,
      'paid': 100000,
    };
    await denied('cashier', receipt, 403);
    final key = newKey();
    final id = await post('finance', receipt, key: key);
    expect(await post('finance', receipt, key: key), id);
    await denied('finance', receipt, 409);
    expect(doc(await state(), ref)['due'], 400000);
    final expense = {
      'type': 'cash',
      'direction': 'out',
      'reason': 'Cước xe',
      'paid': 30000,
    };
    await denied('keeper', expense, 403);
    await post('finance', expense);
    await post('admin', {...expense, 'direction': 'in'});
    final end = {
      'type': 'closeShift',
      'ref': shift,
      'expected': 270000,
      'actual': 270000,
    };
    await denied('finance', {...end, 'actual': 269999}, 400);
    await post('finance', end);
    expect(doc(await state(), shift, 'shifts')['actual'], 270000);
  });
  testWidgets(
    'M11 · 61 đơn thật trên sổ RAM, phân trang, ngày Việt Nam và bộ lọc rỗng',
    (_) async {
      final ids = <String>[];
      for (int i = 0; i < 61; i++) {
        ids.add(
          await post('cashier', {
            'type': 'sell',
            'customer': 'KH',
            'lines': [
              {'sku': 'Z', 'qty': 1},
            ],
            'total': 100000,
            'paid': 100000,
          }),
        );
      }
      final s = await state();
      Future<List<String>> page(
        int index, {
        String w = 'A',
        String q = '',
        String day = '',
      }) async {
        final result = await sessions['admin']!.request('/page', {
          'epoch': epoch,
          'version': s['version'],
          'list': 'orders',
          'warehouse': w,
          'sort': 1,
          'dir': -1,
          'page': index,
          'limit': 20,
          'from': day,
          'to': day,
          'query': q,
        });
        return records(result['rows']).map((r) => r['key'] as String).toList();
      }

      final all = <String>[];
      for (int i = 0; i < 4; i++) {
        all.addAll(await page(i));
      }
      expect(all.take(61), ids.reversed);
      expect(await page(0, q: ids.first), [ids.first]);
      expect(await page(0, q: 'KHONG-TON-TAI'), isEmpty);
      expect(await page(0), ids.reversed.take(20));
      final previous = await page(0, w: 'B', day: '2025-01-31');
      expect(previous, hasLength(1));
      expect(doc(s, previous.single)['net'], 0);
      expect(await page(0, w: 'B', day: '2025-02-01'), isEmpty);
      expect((await state())['version'], s['version']);
    },
  );
  testWidgets('D0.1 · tạm tắt không xóa nợ quá hạn của M04', (_) async {
    await post('owner', {
      'type': 'creditRule',
      'customer': 'LATE',
      'limit': 5000000,
      'days': 30,
      'active': false,
      'rev': 1,
    });
    final invoice = sale(customer: 'LATE', qty: 1, ship: false);
    final approved = {
      'before': 1000000,
      'rev': 2,
      'reason': 'Duyệt riêng đơn mẫu',
    };
    final before = await state();
    await denied('cashier', invoice, 409);
    await denied('cashier', {...invoice, 'exception': approved}, 403);
    await denied('admin', {
      ...invoice,
      'exception': {...approved, 'rev': 1},
    }, 409);
    await denied('admin', {
      ...invoice,
      'exception': {...approved, 'reason': ' '},
    }, 400);
    expect((await state())['base'], before['base']);
    final key = newKey();
    final action = {...invoice, 'exception': approved};
    final id = await post('admin', action, key: key);
    expect(await post('admin', action, key: key), id);
    await denied('admin', action, 409);
    final after = await state();
    expect(doc(after, id)['due'], 500000);
    expect(doc(after, id)['dueDate'], isNull);
    expect(after['stock']['A']['X'], before['stock']['A']['X'] - 1);
    expect(after['version'], before['version'] + 1);
    final full = await post('cashier', {...invoice, 'paid': 500000});
    expect(doc(await state(), full)['due'], 0);
  });
}
