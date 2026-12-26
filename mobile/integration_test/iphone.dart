// Run the original test declarations directly on a development-signed device.
// Capture the Flutter runner's output without depending on VM discovery.
import 'dart:async';
import 'dart:io';

import 'package:flutter_test/flutter_test.dart';
import 'package:integration_test/integration_test.dart';

import 'access_test.dart' as access;
import 'ledger_test.dart' as ledger;
import 'mobile_matrix_test.dart' as matrix;
import 'round_b_test.dart' as round;
import 'sale_test.dart' as sale;
import 'screens_test.dart' as screens;

void main() {
  const run = String.fromEnvironment('TEST_RUN');
  const suite = String.fromEnvironment('TEST_SUITE');
  if (!Platform.isIOS || !RegExp(r'^[0-9a-f]{24}$').hasMatch(run)) {
    throw StateError('Thiếu mã lượt thử iOS.');
  }
  final file = File('${Directory.systemTemp.path}/ts-$run.log');
  void record(String line) =>
      file.writeAsStringSync('$line\n', mode: FileMode.append, flush: true);
  runZoned(
    () {
      IntegrationTestWidgetsFlutterBinding.ensureInitialized();
      final report = reportTestException;
      reportTestException = (details, name) {
        record('$name · ${details.exceptionAsString()}\n${details.stack}');
        report(details, name);
      };
      switch (suite) {
        case 'ledger':
          ledger.main();
        case 'sale':
          sale.main();
        case 'ui':
          group('A', screens.main);
          group('B', round.main);
          group('Regression', matrix.main);
          group('Access', access.main);
        default:
          throw StateError('Bộ thử không hợp lệ.');
      }
    },
    zoneSpecification: ZoneSpecification(
      print: (self, parent, zone, message) {
        record(message);
        parent.print(zone, message);
      },
    ),
  );
}
