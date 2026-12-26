import 'dart:convert';
import 'dart:io';
import 'dart:math';

typedef Data = Map<String, dynamic>;
List<Data> records(dynamic raw) => (raw as List).cast<Data>();

class ApiError implements Exception {
  final int status;
  final String message;
  ApiError(this.status, this.message);
  @override
  String toString() => message;
}

const productionOrigin = 'https://phanbonthaison.web.app';

Uri endpoint(String url, {required bool debug}) {
  final uri = Uri.tryParse(url);
  if (uri == null ||
      uri.host.isEmpty ||
      uri.userInfo.isNotEmpty ||
      uri.hasQuery ||
      uri.hasFragment ||
      (uri.path.isNotEmpty && uri.path != '/') ||
      !((uri.scheme == 'https' && uri.origin == productionOrigin) ||
          (uri.host == '127.0.0.1' &&
              (uri.scheme == 'https' || (debug && uri.scheme == 'http'))))) {
    throw ApiError(0, 'Địa chỉ kết nối chưa hợp lệ.');
  }
  return uri;
}

class Api {
  final Uri origin;
  final HttpClient _http = HttpClient()
    ..connectionTimeout = const Duration(seconds: 8);
  String? _cookie, _actor;
  Api(Uri uri)
    : origin = endpoint(
        uri.toString(),
        debug: !const bool.fromEnvironment('dart.vm.product'),
      );

  Future<Data> request(String path, [Data? body]) async {
    final req = await _http.openUrl(
      body == null ? 'GET' : 'POST',
      origin.resolve(
        path == '/state' && origin.origin == productionOrigin
            ? '/workspace'
            : path,
      ),
    );
    req.followRedirects = false;
    req.headers.set('Origin', origin.origin);
    if (_cookie != null) req.headers.set('Cookie', _cookie!);
    if (_actor != null) req.headers.set('X-Actor', _actor!);
    if (body != null) {
      req.headers.set('Content-Type', 'application/json');
      req.add(utf8.encode(jsonEncode(body)));
    }
    final res = await req.close().timeout(
      Duration(seconds: path == '/photo-edit' ? 55 : 12),
    );
    final raw = await utf8.decoder
        .bind(res)
        .join()
        .timeout(const Duration(seconds: 12));
    final data = jsonDecode(raw) as Data;
    if (res.statusCode != 200) {
      throw ApiError(res.statusCode, data['error'] ?? 'Không thể kết nối.');
    }
    if (path == '/login') {
      final session = res.cookies.singleWhere(
        (c) => c.name == 'ts_p0' || c.name == '__session',
      );
      final token = session.value;
      if (!RegExp(r'^[0-9a-f]{64}$').hasMatch(token)) {
        throw const FormatException();
      }
      _cookie = '${session.name}=$token';
    }
    if (path == '/state' || path == '/v2/bootstrap') {
      _actor = data['user']['login'];
    }
    return data;
  }

  Future<Data> login(String login, String password) async {
    await request('/login', {'login': login.trim(), 'password': password});
    return request('/state');
  }

  void close() {
    _cookie = null;
    _actor = null;
    _http.close(force: true);
  }
}

String newKey() {
  final random = Random.secure();
  return List.generate(
    18,
    (_) => random.nextInt(256).toRadixString(16).padLeft(2, '0'),
  ).join();
}

// Extra units are fixed conversions to the base stock unit. They never replace a base unit.
Map<String, int> units(Data p) => {
  for (final e in ((p['units'] as Map?) ?? const {}).entries)
    e.key as String: e.value as int,
  ...(p['kg'] > 0
      ? {p['unit'] as String: p['kg'] as int, 'kg': 1, 'tấn': 1000}
      : {p['unit'] as String: 1}),
};

class Line {
  final Data product;
  String unit;
  int qty;
  Line(this.product, {this.qty = 1, String? unit})
    : unit = unit ?? product['unit'];
  String get sku => product['sku'];
  int get factor => units(product)[unit]!;
  bool special(Data c) => c['prices'][sku] != null;
  int rate(Data c) => c['groups']?[product['group']] ?? c['discount'];
  String benefit(Data c) => special(c)
      ? 'Giá riêng'
      : product['special'] != null
      ? 'Giá chi nhánh'
      : rate(c) > 0
      ? '${c['tier']} −${rate(c)}%'
      : 'Giá lẻ';
  int price(Data c) =>
      c['prices'][sku] ??
      product['special'] ??
      (product['price'] * (100 - rate(c)) + 50) ~/ 100;
  int total(Data c) {
    final int kg = max<int>(1, product['kg']);
    return (price(c) * qty * factor + kg ~/ 2) ~/ kg;
  }

  Data snapshot(Data c) => {
    'sku': sku,
    'qty': qty,
    'unit': unit,
    'rev': product['rev'],
    'price': price(c),
  };
}

Data order(
  Data state,
  String warehouse,
  Data buyer,
  Iterable<Line> cart,
  int paid,
) {
  final total = cart.fold(0, (n, l) => n + l.total(buyer));
  if (cart.isEmpty || total <= 0 || paid < 0 || paid > total) {
    throw ApiError(400, 'Kiểm tra số tiền thanh toán.');
  }
  for (final l in cart) {
    if (l.qty <= 0 || l.qty * l.factor > state['base'][warehouse][l.sku]) {
      throw ApiError(409, 'Kiểm tra tồn kho của ${l.sku}.');
    }
  }
  return {
    'type': 'sell',
    'warehouse': warehouse,
    'epoch': state['epoch'],
    'key': newKey(),
    'customer': buyer['id'],
    'customerRev': buyer['rev'],
    'tier': buyer['tier'],
    'policyRev': state['policy']['rev'],
    'lines': cart.map((l) => l.snapshot(buyer)).toList(),
    'total': total,
    'paid': paid,
  };
}
