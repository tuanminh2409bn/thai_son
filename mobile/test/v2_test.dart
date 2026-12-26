import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:thai_son/api.dart';
import 'package:thai_son/main.dart';

import 'widget_test.dart' show FakeApi;
import 'mobile_flow_test.dart' show invoice;

class Pilot extends FakeApi {
  final paths = <String>[];
  int bootstrapStatus = 200, detailStatus = 200;
  Completer<Data>? slow;
  Data? sentDetail;
  Data get detail => {
    'warehouse': 'A',
    'epoch': 'demo',
    'version': 2,
    'userRev': 1,
    'order': invoice(1),
    'events': [],
    'delivery': null,
  };
  @override
  Future<Data> request(String path, [Data? body]) async {
    paths.add(path);
    switch (path) {
      case '/login':
        return {};
      case '/state':
        return data;
      case '/v2/bootstrap':
        if (bootstrapStatus != 200) {
          throw ApiError(bootstrapStatus, 'Không tìm thấy.');
        }
        return {
          'user': {
            'login': 'owner',
            'rev': 1,
            'role': 'admin',
            'scope': ['A'],
          },
          'warehouses': data['warehouses'],
          'epoch': 'demo',
          'version': 2,
          'capabilities': {'orderDetail': true},
          'actions': ['sell', 'report'],
        };
      case '/page':
        return {
          'page': 0,
          'version': 2,
          'total': 1,
          'rows': [
            {
              'key': 'HD1',
              'values': [
                'HD1',
                '15/12/2026',
                'Đại lý An Phú',
                1250000,
                250000,
                'Còn nợ',
              ],
            },
          ],
        };
      case '/v2/order-detail':
        sentDetail = body;
        if (detailStatus != 200) {
          throw ApiError(detailStatus, 'Đổi phiên');
        }
        if (slow != null) return slow!.future;
        return detail;
      default:
        throw StateError(path);
    }
  }
}

Future<void> start(WidgetTester t, Pilot api) async {
  await t.pumpWidget(
    MaterialApp(home: Counter(connection: api, invoicePilot: true)),
  );
  await t.tap(find.text('Đăng nhập'));
  await t.pumpAndSettle();
}

void main() {
  testWidgets('V2 chỉ tải trang và hóa đơn được chọn, mở đầy đủ theo yêu cầu', (
    t,
  ) async {
    final api = Pilot();
    await start(t, api);
    expect(api.paths, ['/login', '/v2/bootstrap', '/page']);
    await t.tap(find.textContaining('HD1'));
    await t.pumpAndSettle();
    expect(api.sentDetail, {
      'id': 'HD1',
      'epoch': 'demo',
      'userRev': 1,
      'warehouse': 'A',
      'version': 2,
    });
    expect(find.textContaining('Đạm Phú Mỹ'), findsOneWidget);
    expect(api.paths.contains('/state'), isFalse);
    Navigator.of(t.element(find.textContaining('Đạm Phú Mỹ'))).pop();
    await t.pumpAndSettle();
    await t.tap(find.byTooltip('Mở đầy đủ'));
    await t.pumpAndSettle();
    expect(api.paths.last, '/state');
    expect(find.byTooltip('Mở đầy đủ'), findsNothing);
  });
  for (final status in [403, 404, 409, 503]) {
    testWidgets('bootstrap $status chỉ dùng luồng cũ khi thiếu tuyến', (
      t,
    ) async {
      final api = Pilot()..bootstrapStatus = status;
      await start(t, api);
      expect(api.paths.contains('/state'), status == 404);
    });
    testWidgets('chi tiết $status không tự tải sổ', (t) async {
      final api = Pilot()..detailStatus = status;
      await start(t, api);
      await t.tap(find.textContaining('HD1'));
      await t.pumpAndSettle();
      expect(api.paths.last, '/v2/order-detail');
      expect(
        find.text(status == 403 ? 'Đăng nhập' : 'Đổi phiên'),
        findsOneWidget,
      );
    });
  }
  testWidgets('Bỏ chi tiết cũ sau làm mới', (t) async {
    final api = Pilot()..slow = Completer<Data>();
    await start(t, api);
    await t.tap(find.textContaining('HD1'));
    await t.tap(find.byTooltip('Làm mới'));
    await t.pumpAndSettle();
    api.slow!.complete(api.detail);
    await t.pumpAndSettle();
    expect(api.paths.last, '/page');
    expect(find.textContaining('Đạm Phú Mỹ'), findsNothing);
  });
}
