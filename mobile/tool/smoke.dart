import 'dart:convert';
import 'dart:io';

import 'package:thai_son/api.dart';

Future<void> main() async {
  final input = jsonDecode(await utf8.decoder.bind(stdin).join());
  final api = Api(endpoint(input['url'], debug: true));
  try {
    final data = await api.login('mobile', input['password']);
    if ((data['user']['scope'] as List).join() != 'A' ||
        data['base'].containsKey('B')) {
      throw StateError('Kho');
    }
    final l = Line(records(data['products']).single, qty: 5);
    final payload = order(
      data,
      'A',
      records(data['customers']).firstWhere((p) => p['id'] == 'KH'),
      [l],
      1000000,
    );
    final saved = await api.request('/action', payload);
    final again = await api.request('/action', payload);
    if (saved['id'] != again['id']) throw StateError('Ghi trùng');
    await api.request('/logout', {});
    final reader = Api(endpoint(input['url'], debug: true));
    try {
      await reader.request('/login', {
        'login': 'mobile',
        'password': input['password'],
      });
      final boot = await reader.request('/v2/bootstrap');
      final stamp = {
        'warehouse': 'A',
        'epoch': boot['epoch'],
        'version': boot['version'],
      };
      final page = await reader.request('/page', {
        ...stamp,
        'list': 'orders',
        'sort': 1,
        'dir': -1,
      });
      final detail = await reader.request('/v2/order-detail', {
        ...stamp,
        'userRev': boot['user']['rev'],
        'id': records(page['rows']).single['key'],
      });
      if (boot.containsKey('orders') ||
          detail['order']['id'] != saved['id'] ||
          detail['order']['due'] != 1375000 ||
          records(detail['order']['lines']).single.containsKey('cost')) {
        throw StateError('Sai chi tiết hóa đơn hoặc quyền đọc');
      }
      await reader.request('/logout', {});
    } finally {
      reader.close();
    }
    stdout.write(saved['id']);
  } finally {
    api.close();
  }
}
