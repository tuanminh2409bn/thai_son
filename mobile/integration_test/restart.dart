// Loopback D2 runner. The host stops the process after the second lost
// response. A fresh login must recover from the book, without a local journal.
import 'dart:async';
import 'dart:io';

import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:integration_test/integration_test.dart';
import 'package:thai_son/api.dart';
import 'package:thai_son/main.dart';

import 'usb.dart';

void main() {
  const run = String.fromEnvironment('TEST_RUN');
  const url = String.fromEnvironment('THAI_SON_URL');
  const password = String.fromEnvironment('SAMPLE');
  if (!(Platform.isAndroid || Platform.isIOS) ||
      Uri.parse(url).host != '127.0.0.1' ||
      password.isEmpty ||
      !RegExp(r'^[0-9a-f]{24}$').hasMatch(run)) {
    throw StateError('Cần cấu hình thử D2 cục bộ.');
  }
  final log = File('${Directory.systemTemp.path}/d2-$run.log');
  final resume =
      log.existsSync() && log.readAsStringSync().contains('D2_STOP ');
  void record(String line) =>
      log.writeAsStringSync('$line\n', mode: FileMode.append, flush: true);
  runZoned(
    () {
      final binding = IntegrationTestWidgetsFlutterBinding.ensureInitialized();
      final report = reportTestException;
      reportTestException = (details, name) {
        record(
          'D2_ERROR $name ${details.exceptionAsString()}\n${details.stack}',
        );
        report(details, name);
      };
      setUp(binding.testTextInput.register);
      tearDown(binding.testTextInput.unregister);
      useUsbLedger();
      testWidgets('D2 thử gián đoạn', (tester) async {
        final api = Api(endpoint(url, debug: true));
        await tester.pumpWidget(ThaiSon(connection: api));
        await tester.pumpAndSettle();
        Future<void> press(String label) async {
          final f = find.text(label);
          await tester.ensureVisible(f);
          await tester.pumpAndSettle();
          expect(f.hitTestable(), findsOneWidget);
          await tester.tap(f);
          await tester.pumpAndSettle();
        }

        Future<void> waitFor(Finder f) async {
          final timer = Stopwatch()..start();
          while (f.evaluate().isEmpty &&
              timer.elapsed < const Duration(seconds: 25)) {
            await tester.pump(const Duration(milliseconds: 100));
          }
          expect(f, findsWidgets);
          await tester.pumpAndSettle();
        }

        final fields = find.byType(TextField);
        expect(
          tester.widget<TextField>(fields.last).controller!.text.isEmpty,
          isTrue,
        );
        await tester.enterText(fields.first, 'mobile');
        await tester.enterText(fields.last, password);
        await press('Đăng nhập');
        await waitFor(
          find.textContaining(resume ? 'Tồn 15 bao' : 'Tồn 20 bao'),
        );
        expect(find.text('Kho B'), findsNothing);
        await press('Hóa đơn');
        if (resume) {
          final invoice = find.textContaining('TS000002');
          await waitFor(invoice);
          expect(invoice, findsOneWidget);
          await tester.tap(invoice);
          await tester.pumpAndSettle();
          expect(find.text('1.375.000 ₫'), findsWidgets);
          expect(find.text('1.000.000 ₫'), findsWidgets);
          record('D2_READ $pid');
          return;
        }
        await tester.tap(find.byTooltip('Đơn đặt và báo giá'));
        await tester.pumpAndSettle();
        await press('Đặt hàng TS000001');
        await tester.tap(find.textContaining('Thanh toán'));
        await tester.pumpAndSettle();
        expect(find.textContaining('Đã cọc 200.000 ₫'), findsWidgets);
        await tester.enterText(find.byType(TextFormField), '800000');
        await tester.pumpAndSettle();
        expect(find.text('Còn nợ 1.375.000 ₫'), findsOneWidget);
        for (final button in ['Xác nhận', 'Gửi lại cùng mã đơn']) {
          await press(button);
          await waitFor(find.textContaining('Chưa xác minh được kết quả'));
          expect(
            find.text('Gửi lại cùng mã đơn').hitTestable(),
            findsOneWidget,
          );
          expect(find.text('Bán hàng'), findsNothing);
        }
        record('D2_STOP $pid');
        await tester.pump(const Duration(seconds: 30));
        fail('Máy chủ thử chưa dừng tiến trình.');
      });
    },
    zoneSpecification: ZoneSpecification(
      print: (self, parent, zone, message) {
        record(message);
        parent.print(zone, message);
      },
    ),
  );
}
