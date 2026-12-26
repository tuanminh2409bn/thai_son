part of 'main.dart';

const _snapshotHash =
    'cef6ca2a37eba89a824be7b4cb1aeddf642d86bd8768da2526c447c2dfbc5e3e';
const _r2Host = 'd7e82b90c3bf2754f521a7e9014d39f1.r2.cloudflarestorage.com';

// One private byte cache per authenticated session. No URLs or photos on disk.
class PhotoSession {
  final Api api;
  Data index;
  final HttpClient _client = HttpClient()
    ..maxConnectionsPerHost = 6
    ..connectionTimeout = const Duration(seconds: 8);
  final _cache = <String, Uint8List>{};
  final _pending = <String, Completer<Uint8List?>>{};
  final _queue = <String>[];
  bool closed = false;
  int _bytes = 0;
  Timer? _timer;
  PhotoSession(this.api, this.index);

  List<String> ids(Object? sku) {
    final list = index[sku];
    if (closed ||
        list is! List ||
        list.length > 12 ||
        !list.every(
          (v) => v is String && RegExp(r'^[a-f0-9]{64}$').hasMatch(v),
        )) {
      return const [];
    }
    return list.cast<String>();
  }

  Future<Uint8List?> load(String key) {
    if (closed) return Future.value(null);
    final cached = _cache.remove(key);
    if (cached != null) {
      _cache[key] = cached;
      return SynchronousFuture(cached);
    }
    final current = _pending[key];
    if (current != null) return current.future;
    final request = Completer<Uint8List?>();
    _pending[key] = request;
    _queue.add(key);
    _timer ??= Timer(const Duration(milliseconds: 30), _flush);
    return request.future;
  }

  Future<void> _flush() async {
    _timer = null;
    if (closed) return;
    final keys = _queue.take(128).toList();
    _queue.removeRange(0, keys.length);
    if (_queue.isNotEmpty) {
      _timer = Timer(const Duration(milliseconds: 80), _flush);
    }
    try {
      final links = await api.request('/photos', {
        'version': _snapshotHash,
        'keys': keys,
      });
      var next = 0;
      Future<void> worker() async {
        while (!closed && next < keys.length) {
          final key = keys[next++];
          Uint8List? bytes;
          try {
            final url = Uri.parse(links[key] as String);
            if (url.origin != 'https://$_r2Host' ||
                url.userInfo.isNotEmpty ||
                url.path != '/devone-thaison-photos/display/$key') {
              throw const FormatException();
            }
            bytes = await read(url).timeout(const Duration(seconds: 15));
            if (closed) return;
            _cache[key] = bytes;
            _bytes += bytes.length;
            while (_bytes > 100000000) {
              final old = _cache.remove(_cache.keys.first)!;
              _bytes -= old.length;
              unawaited(MemoryImage(old).evict());
            }
          } catch (_) {
            bytes = null;
          }
          _pending.remove(key)?.complete(bytes);
        }
      }

      await Future.wait(List.generate(min(6, keys.length), (_) => worker()));
    } catch (e) {
      if (e is ApiError && e.status == 403) close();
      for (final key in keys) {
        _pending.remove(key)?.complete(null);
      }
    }
  }

  Future<Uint8List> read(Uri url) async {
    final req = await _client.getUrl(url);
    req.followRedirects = false;
    final res = await req.close().timeout(const Duration(seconds: 10));
    final buffer = BytesBuilder(copy: false);
    if (res.statusCode != 200 ||
        res.headers.contentType?.mimeType != 'image/webp' ||
        res.contentLength > 4000000) {
      await res.listen(null).cancel();
      throw const FormatException();
    }
    await for (final chunk in res.timeout(const Duration(seconds: 8))) {
      if (buffer.length + chunk.length > 4000000) throw const FormatException();
      buffer.add(chunk);
    }
    if (buffer.isEmpty) throw const FormatException();
    return buffer.takeBytes();
  }

  void close() {
    if (closed) return;
    closed = true;
    _timer?.cancel();
    _client.close(force: true);
    for (final c in _pending.values) {
      c.complete(null);
    }
    _pending.clear();
    _queue.clear();
    for (final b in _cache.values) {
      unawaited(MemoryImage(b).evict());
    }
    _cache.clear();
    _bytes = 0;
  }
}

Widget? _thumbnail(PhotoSession? session, Object? sku) {
  final ids = session?.ids(sku) ?? const <String>[];
  return ids.isEmpty ? null : _itemPhoto(session!, ids.first);
}

Widget _itemPhoto(
  PhotoSession session,
  String id, {
  bool detail = false,
  String? label,
}) {
  final key = '$id-${detail ? 960 : 144}.webp';
  final fallback = detail
      ? Text('$label · Không tải được')
      : const SizedBox.shrink();
  return SizedBox(
    width: detail ? double.infinity : 48,
    height: detail ? 280 : 48,
    child: FutureBuilder<Uint8List?>(
      key: ValueKey((session, key)),
      future: session.load(key),
      builder: (context, snap) {
        if (snap.connectionState != ConnectionState.done) {
          return const SizedBox.shrink();
        }
        if (!snap.hasData || session.closed) return fallback;
        return Image.memory(
          snap.data!,
          fit: BoxFit.contain,
          excludeFromSemantics: !detail,
          semanticLabel: label,
          errorBuilder: (_, error, stack) => fallback,
        );
      },
    ),
  );
}
