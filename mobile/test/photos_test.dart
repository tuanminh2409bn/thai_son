import 'dart:io';
import 'dart:convert';
import 'dart:typed_data';

import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:thai_son/api.dart';
import 'package:thai_son/main.dart';

const version =
    'cef6ca2a37eba89a824be7b4cb1aeddf642d86bd8768da2526c447c2dfbc5e3e';
const base =
    'https://d7e82b90c3bf2754f521a7e9014d39f1.r2.cloudflarestorage.com/devone-thaison-photos/display/';

class Fake extends Api {
  Fake() : super(Uri.parse('http://127.0.0.1'));
  int calls = 0;
  bool denied = false;
  @override
  Future<Data> request(String path, [Data? body]) async {
    if (path == '/detail') {
      return {
        'headers': <String, dynamic>{'C': 'SKU'},
        'row': <String, dynamic>{'C': body!['code']},
      };
    }
    expect(path, '/photos');
    calls++;
    if (denied) throw ApiError(403, 'expired');
    expect(body!['version'], version);
    return {for (final key in body['keys']) key: '$base$key'};
  }
}

class Photos extends PhotoSession {
  Photos(super.api, super.index);
  final reads = <String>[];
  @override
  Future<Uint8List> read(Uri url) async {
    final file = url.pathSegments.last;
    reads.add(file);
    return File('../../anh-01/display/$file').readAsBytesSync();
  }
}

void main() {
  final index =
      jsonDecode(File('../cloud/photo-index.json').readAsStringSync()) as Data;
  final code = index.keys.firstWhere((k) => index[k].length == 5);
  final ids = (index[code] as List).cast<String>();
  test('single flight, grouped keys, cache hit, permission denial', () async {
    final api = Fake(), session = Photos(api, index);
    final k = '${ids.first}-144.webp';
    await Future.wait([
      session.load(k),
      session.load(k),
      session.load('${ids[1]}-144.webp'),
    ]);
    expect(session.reads.length, 2);
    expect(api.calls, 1);
    expect(await session.load(k), isNotNull);
    expect(api.calls, 1);
    api.denied = true;
    expect(await session.load('${ids[2]}-144.webp'), isNull);
    expect(await session.load(k), isNull);
    expect(session.closed, isTrue);
  });
  for (final correct in [true, false]) {
    testWidgets('exact SKU, version and detail order $correct', (t) async {
      t.view.devicePixelRatio = 1;
      t.view.physicalSize = const Size(320, 640);
      addTearDown(t.view.reset);
      final api = Fake(), photos = Photos(api, index);
      addTearDown(photos.close);
      await t.pumpWidget(
        MaterialApp(
          home: Lookup(
            api: api,
            photos: photos,
            expire: () {},
            refresh: () {},
            data: {
              'version': correct ? version : 'unknown',
              'products': <Data>[
                {'C': '$code ', 'E': 'Other', 'J': '0', 'L': '0'},
                {'C': code, 'E': 'Demo', 'J': '0', 'L': '0'},
              ],
            },
          ),
        ),
      );
      await t.pump(const Duration(milliseconds: 60));
      await t.pumpAndSettle();
      expect(photos.reads, correct ? ['${ids.first}-144.webp'] : []);
      expect(
        find
            .byType(Image)
            .evaluate()
            .where((e) => (e.widget as Image).image is MemoryImage)
            .length,
        correct ? 1 : 0,
      );
      await t.tap(find.text('Demo'));
      await t.pumpAndSettle();
      if (correct) {
        for (int i = 0; i < 5; i++) {
          final img = find.byWidgetPredicate(
            (w) => w is Image && w.semanticLabel == 'Ảnh ${i + 1} / 5',
          );
          await t.scrollUntilVisible(
            img,
            190,
            scrollable: find.byType(Scrollable).first,
          );
          expect(img, findsOneWidget);
        }
        expect(photos.reads.skip(1), ids.map((id) => '$id-960.webp'));
      } else {
        expect(photos.reads, isEmpty);
      }
    });
  }
}
