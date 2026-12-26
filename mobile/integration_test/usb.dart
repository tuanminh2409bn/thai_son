// Test-only TCP bridge. The iPhone and the Mac each have their own localhost.
// iproxy connects from the Mac over USB. Never expose either end to the LAN.
import 'dart:convert';
import 'dart:io';

import 'package:flutter/foundation.dart';
import 'package:flutter_test/flutter_test.dart';

void useUsbLedger() {
  const ticket = String.fromEnvironment('TEST_USB');
  if (ticket.isEmpty) return;

  late ServerSocket listener;
  final sockets = <Socket>{};
  final pending = <ServerSocket>{};
  final loopback = InternetAddress.loopbackIPv4;
  setUpAll(() async {
    expect(Platform.isIOS, isTrue);
    final url = Uri.parse(const String.fromEnvironment('THAI_SON_URL'));
    expect(url.host, loopback.address);
    listener = await ServerSocket.bind(loopback, url.port);
    listener.listen((client) async {
      sockets.add(client);
      final channel = await ServerSocket.bind(loopback, 0);
      pending.add(channel);
      try {
        debugPrint('TS_IPHONE_PORT ${channel.port}');
        final peer = await channel.first.timeout(const Duration(seconds: 8));
        sockets.add(peer);
        // Only forward the test request after the host identifies this run.
        final hello = ascii.encode('mac-$ticket\n');
        int cursor = 0;
        peer.listen(
          (bytes) {
            var i = 0;
            while (cursor < hello.length && i < bytes.length) {
              if (hello[cursor++] != bytes[i++]) {
                peer.destroy();
                client.destroy();
                return;
              }
              if (cursor == hello.length) {
                peer.add(ascii.encode('ios-$ticket\n'));
                client.listen(
                  peer.add,
                  onDone: peer.destroy,
                  onError: (Object e) {
                    peer.destroy();
                    client.destroy();
                  },
                );
              }
            }
            if (i < bytes.length) client.add(bytes.sublist(i));
          },
          onDone: client.close,
          onError: (Object e) {
            client.destroy();
            peer.destroy();
          },
        );
      } finally {
        pending.remove(channel);
        await channel.close();
      }
    });
  });
  tearDownAll(() async {
    await listener.close();
    for (final p in pending.toList()) {
      await p.close();
    }
    for (final s in sockets) {
      s.destroy();
    }
  });
}
