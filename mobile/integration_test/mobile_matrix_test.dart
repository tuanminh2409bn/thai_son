import 'package:flutter_test/flutter_test.dart';
import 'package:integration_test/integration_test.dart';

import '../test/mobile_flow_test.dart' as flow;
import '../test/round_b_test.dart' as operations;
import '../test/widget_test.dart' as regression;

void main() {
  final binding = IntegrationTestWidgetsFlutterBinding.ensureInitialized();
  // Same deterministic keyboard actions and insets as the host widget matrix.
  setUp(binding.testTextInput.register);
  tearDown(binding.testTextInput.unregister);
  flow.main();
  operations.main();
  regression.main();
}
