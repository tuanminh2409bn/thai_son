import 'package:flutter_test/flutter_test.dart';
import 'package:integration_test/integration_test.dart';

import '../test/operations_test.dart' as operations;
import '../test/round_b_test.dart' show visitB;

import 'capture.dart';

void main() {
  final binding = IntegrationTestWidgetsFlutterBinding.ensureInitialized();
  setUp(binding.testTextInput.register);
  tearDown(binding.testTextInput.unregister);
  testWidgets('B1–B4 · chụp bốn màn trên thiết bị', (t) async {
    await visitB(t, captureScreen);
  });
  operations.main();
}
