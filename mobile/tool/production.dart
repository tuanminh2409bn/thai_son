import 'dart:io';
import 'dart:convert';

import 'package:thai_son/api.dart';

Future<void> main() async {
  final client = Api(Uri.parse('https://thaison-devone.web.app'));
  try {
    final data = await client.login(
      'giamdoc',
      (await utf8.decoder.bind(stdin).join()).trim(),
    );
    try {
      final active = records(data['products']);
      if (data['stockLocked'] != false ||
          active.length != 2 ||
          active.any((r) => data['stock']['A'][r['sku']] == null) ||
          !data['actions'].contains('sell')) {
        throw StateError('opening');
      }
      final rows = records(data['reference']['products']);
      if (rows.length != 5301 ||
          rows.any((r) => r.containsKey('K')) ||
          rows.map((r) => r['C']).toSet().length != 5301) {
        throw StateError('summary');
      }
      for (final r in [
        rows.first,
        rows.last,
        rows.firstWhere(
          (r) => r['L'].startsWith('-') && double.parse(r['L']) < 0,
        ),
      ]) {
        final info = await client.request('/detail', {
          'code': r['C'],
          'version': data['reference']['version'],
        });
        if (info['row']['C'] != r['C'] ||
            info['headers'].length != 71 ||
            info['row']['L'] != r['L'] ||
            info['row']['K'] == null) {
          throw StateError('detail');
        }
      }
      final ref = data['reference'] as Data;
      final photos = ref['photos'] as Data;
      if (photos.length != 1769) throw StateError('photo index');
      final ids = (photos.values.firstWhere((v) => v.length == 5) as List)
          .cast<String>();
      final keys = [
        '${ids.first}-144.webp',
        for (final id in ids) '$id-960.webp',
      ];
      final links = await client.request('/photos', {
        'version': ref['version'],
        'keys': keys,
      });
      final http = HttpClient();
      try {
        for (final key in keys) {
          final uri = Uri.parse(links[key]);
          if (uri.origin !=
                  'https://d7e82b90c3bf2754f521a7e9014d39f1.r2.cloudflarestorage.com' ||
              uri.path != '/devone-thaison-photos/display/$key') {
            throw StateError('endpoint');
          }
          final request = await http.getUrl(uri);
          request.followRedirects = false;
          final response = await request.close().timeout(
            const Duration(seconds: 15),
          );
          if (response.statusCode != 200) throw StateError('HTTP');
          final bytes = await response.expand((e) => e).toList();
          final expected = await File('../../anh-01/display/$key')
              .readAsBytes();
          if (bytes.length != expected.length ||
              bytes.asMap().entries.any((e) => e.value != expected[e.key])) {
            throw StateError('bytes');
          }
        }
        stdout.writeln('PASS Dart live R2 thumbnail + 5 exact details');
      } finally {
        http.close(force: true);
      }
    } finally {
      await client.request('/logout', {});
    }
    try {
      await client.request('/state');
      throw StateError('logout');
    } on ApiError catch (e) {
      if (e.status != 403) rethrow;
    }
    stdout.writeln(
      'PASS Dart HTTPS 2 operational products, 5301 codes, 71 columns, stock, cost access, revoked session',
    );
  } finally {
    client.close();
  }
}
