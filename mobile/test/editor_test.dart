import 'dart:typed_data';

import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:image_picker/image_picker.dart';
import 'package:thai_son/main.dart';
import 'package:thai_son/api.dart';

class Server extends Api {
  Server() : super(Uri.parse('http://127.0.0.1'));
  final changes = <Data>[];
  bool conflict = false;
  @override
  Future<Data> request(String path, [Data? body]) async {
    if (path == '/photos') return {};
    expect(path, '/photo-edit');
    changes.add(body!);
    if (conflict) throw ApiError(409, 'Mở lại sản phẩm');
    return {
      'ids': ['b' * 64, 'a' * 64],
      'rev': 3,
    };
  }
}

void main() {
  for (final conflict in [true, false]) {
    testWidgets('camera, cancel, gallery, cover, conflict $conflict', (
      t,
    ) async {
      t.view.physicalSize = const Size(320, 740);
      t.view.devicePixelRatio = 1;
      addTearDown(t.view.resetPhysicalSize);
      addTearDown(t.view.resetDevicePixelRatio);
      final api = Server()..conflict = conflict;
      final ids = ['a' * 64, 'b' * 64];
      final session = PhotoSession(api, {'TEST': ids});
      final sources = <ImageSource>[];
      await t.pumpWidget(
        MaterialApp(
          home: Scaffold(
            body: ListView(
              children: [
                PhotoEditor(
                  code: 'TEST',
                  session: session,
                  album: {'ids': ids, 'rev': 2},
                  expire: () => fail('expire'),
                  pick: (s) async {
                    sources.add(s);
                    return Uint8List.fromList([1, 2, 3]);
                  },
                ),
              ],
            ),
          ),
        ),
      );
      Future<void> tap(String label) async {
        await t.tap(find.text(label));
        await t.pumpAndSettle();
      }

      await tap('Chụp ảnh');
      await tap('Hủy');
      expect(api.changes, isEmpty);
      await tap('Thêm ảnh');
      expect(sources, [ImageSource.camera, ImageSource.gallery]);
      if (conflict) {
        await tap('Lưu ảnh');
        expect(api.changes.single['image'], 'AQID');
        expect(find.text('Mở lại sản phẩm'), findsOneWidget);
        expect(session.ids('TEST'), ids);
        expect(
          t
              .widget<FilledButton>(
                find.widgetWithText(FilledButton, 'Lưu ảnh'),
              )
              .onPressed,
          isNull,
        );
      } else {
        await tap('Hủy');
        await t.ensureVisible(find.text('Đặt làm đại diện'));
        await t.pumpAndSettle();
        await tap('Đặt làm đại diện');
        expect(api.changes.single['cover'], ids.last);
        expect(session.ids('TEST').first, ids.last);
        expect(find.text('Đã đổi ảnh đại diện.'), findsOneWidget);
      }
      expect(api.changes.single['code'], 'TEST');
      expect(api.changes.single['rev'], 2);
      session.close();
      await t.pumpAndSettle();
    });
  }
}
