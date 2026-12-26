import 'package:flutter_test/flutter_test.dart';
import 'package:thai_son/api.dart';
import 'package:thai_son/main.dart';

void main() {
  test('Đọc cấu hình build, không tự chuyển sang Production khi sai', () {
    const url = String.fromEnvironment(
      'THAI_SON_URL',
      defaultValue: productionOrigin,
    );
    final allowed = RegExp(
      r'^(https://phanbonthaison\.web\.app|https?://127\.0\.0\.1(:[0-9]+)?)/?$',
    );
    if (allowed.hasMatch(url)) {
      expect(configuredEndpoint(), Uri.parse(url));
    } else {
      expect(configuredEndpoint, throwsA(isA<ApiError>()));
    }
  });
  test('Production và Local dùng đúng địa chỉ và nhãn', () {
    for (final url in [
      'https://phanbonthaison.web.app',
      'https://127.0.0.1:4181',
      'http://127.0.0.1:4181',
    ]) {
      final uri = endpoint(url, debug: url.startsWith('http:'));
      if (uri.host == '127.0.0.1') {
        expect(environmentLabel(uri), contains('Cục bộ'));
      } else {
        // Production release login shows no dev or instructional banner.
        expect(environmentLabel(uri), isEmpty);
      }
    }
  });
  test('Chặn môi trường cũ, tên miền giả và URL sai', () {
    for (final url in [
      'https://thaison-devone.web.app',
      'https://thaison-devone-uat.web.app',
      'https://kiotviet-thaison--uat-91ii3fmd.web.app',
      'https://shop--uat-local.firebaseapp.com',
      'https://phanbonthaison.web.app.invalid',
      'https://phanbonthaison.web.app:444',
      'http://phanbonthaison.web.app',
      'https://user@phanbonthaison.web.app',
      'https://phanbonthaison.web.app/path',
      'https://phanbonthaison.web.app?q=x',
      'https://phanbonthaison.web.app#x',
      'https://example.org',
    ]) {
      final uri = Uri.parse(url);
      expect(environmentLabel(uri), contains('chưa hợp lệ'), reason: url);
      expect(() => Api(uri), throwsA(isA<ApiError>()), reason: url);
      for (final debug in [false, true]) {
        expect(
          () => endpoint(url, debug: debug),
          throwsA(isA<ApiError>()),
          reason: url,
        );
      }
    }
  });
}
