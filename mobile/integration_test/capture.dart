import 'dart:io';

import 'package:flutter/foundation.dart';
import 'package:integration_test/integration_test.dart';

Future<void> captureScreen(String id) async {
  if (!const bool.fromEnvironment('CAPTURE_DEVICE')) return;
  if (Platform.isIOS && const bool.fromEnvironment('CAPTURE_IOS_APP')) {
    // Only the test app's own view. No Photos access or device-wide capture.
    final binding = IntegrationTestWidgetsFlutterBinding.instance;
    final png = await binding.takeScreenshot(id);
    await File('${Directory.systemTemp.path}/thai-son-$id.png')
        .writeAsBytes(png);
    binding.reportData?.remove('screenshots');
  }
  debugPrint('THAISON_SCREEN_$id');
  await Future<void>.delayed(const Duration(seconds: 3));
}
