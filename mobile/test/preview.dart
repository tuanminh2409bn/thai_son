import 'dart:io';
import 'dart:ui' as ui;

import 'package:flutter/material.dart';
import 'package:flutter/rendering.dart';
import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:thai_son/main.dart';

import 'widget_test.dart' show FakeApi;

class _Local extends FakeApi {
  @override
  Uri get origin => Uri.parse('http://localhost');
}

void main() {
  testWidgets('render isolated sign-in and dashboard', (t) async {
    t.view.devicePixelRatio = 1;
    t.view.physicalSize = const Size(390, 844);
    addTearDown(t.view.reset);
    final key = GlobalKey();
    await t.runAsync(() async {
      final loader = FontLoader('Roboto');
      for (final variant in ['', ' Bold']) {
        loader.addFont(
          File('/System/Library/Fonts/Supplemental/Arial$variant.ttf')
              .readAsBytes()
              .then((bytes) => ByteData.sublistView(bytes)),
        );
      }
      await loader.load();
    });
    await t.pumpWidget(
      RepaintBoundary(
        key: key,
        child: ThaiSon(connection: _Local()),
      ),
    );
    for (final step in ['login', 'home']) {
      await t.pumpAndSettle();
      final all = t.widgetList<Image>(find.byType(Image)).toList();
      await t.runAsync(() async {
        for (final element in all) {
          await precacheImage(element.image, key.currentContext!);
        }
      });
      await t.pumpAndSettle();
      await t.runAsync(() async {
        final boundary =
            key.currentContext!.findRenderObject()! as RenderRepaintBoundary;
        final img = await boundary.toImage();
        final png = await img.toByteData(format: ui.ImageByteFormat.png);
        await File('../preview/flutter-$step.png')
            .writeAsBytes(png!.buffer.asUint8List());
      });
      if (step == 'login') {
        await t.enterText(find.byType(TextField).first, 'demo');
        await t.enterText(find.byType(TextField).last, 'local-demo-only');
        await t.tap(find.text('Đăng nhập'));
      }
    }
  });
}
