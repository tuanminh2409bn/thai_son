part of 'main.dart';

class PhotoEditor extends StatefulWidget {
  const PhotoEditor({
    super.key,
    required this.session,
    required this.code,
    required this.album,
    required this.expire,
    this.pick,
  });
  final PhotoSession session;
  final String code;
  final Data album;
  final VoidCallback expire;
  final Future<Uint8List?> Function(ImageSource)? pick;
  @override
  State<PhotoEditor> createState() => _PhotoEditorState();
}

class _PhotoEditorState extends State<PhotoEditor>
    with AutomaticKeepAliveClientMixin {
  @override
  bool get wantKeepAlive => true;
  late int rev = widget.album['rev'];
  late List<String> ids = (widget.album['ids'] as List).cast<String>();
  Uint8List? draft;
  bool busy = false, stale = false;
  String note = '';
  bool get live => mounted && !widget.session.closed;
  bool get blocked => busy || stale || !live;
  Future<Uint8List?> pick(ImageSource source) async {
    final file = await ImagePicker().pickImage(
      source: source,
      maxWidth: 2048,
      maxHeight: 2048,
      imageQuality: 88,
      requestFullMetadata: false,
    );
    if (file == null) return null;
    if (await file.length() > 6291456) throw const FormatException();
    final bytes = await file.readAsBytes();
    if (bytes.length > 12 &&
        (bytes[0] == 255 && bytes[1] == 216 ||
            bytes[0] == 137 && bytes[1] == 80 ||
            ascii.decode(bytes.sublist(8, 12), allowInvalid: true) == 'WEBP')) {
      return bytes;
    }
    final codec = await ui.instantiateImageCodec(bytes);
    try {
      final frame = await codec.getNextFrame();
      try {
        return (await frame.image.toByteData(format: ui.ImageByteFormat.png))!
            .buffer
            .asUint8List();
      } finally {
        frame.image.dispose();
      }
    } finally {
      codec.dispose();
    }
  }

  Future<void> select(ImageSource source) async {
    if (blocked) return;
    setState(() {
      busy = true;
      note = '';
    });
    try {
      final bytes = await (widget.pick ?? pick)(source);
      if (!live || bytes == null) return;
      if (bytes.isEmpty || bytes.length > 6291456) {
        throw const FormatException();
      }
      draft = bytes;
      note = 'Kiểm tra đúng sản phẩm trước khi lưu.';
    } on PlatformException {
      note = 'Không mở được ảnh. Kiểm tra quyền camera hoặc thư viện.';
    } catch (_) {
      note = 'Hãy chọn ảnh hợp lệ, tối đa 6 MB sau khi thu nhỏ.';
    } finally {
      if (live) setState(() => busy = false);
    }
  }

  Future<void> save([String? cover]) async {
    if (blocked) return;
    setState(() {
      busy = true;
      note = 'Đang lưu ảnh…';
    });
    try {
      final result = await widget.session.api.request('/photo-edit', {
        'code': widget.code,
        'version': _snapshotHash,
        'rev': rev,
        if (cover == null) 'image': base64Encode(draft!) else 'cover': cover,
      });
      if (!live) return;
      ids = (result['ids'] as List).cast<String>();
      widget.session.index[widget.code] = ids;
      note = rev == result['rev']
          ? 'Ảnh đã có trong sản phẩm.'
          : cover == null
          ? 'Đã thêm ảnh.'
          : 'Đã đổi ảnh đại diện.';
      rev = result['rev'];
      draft = null;
    } on ApiError catch (e) {
      if (!live) return;
      stale = e.status == 409 || e.status == 403;
      note = e.message;
      if (mounted && e.status == 403) {
        Navigator.of(context).pop();
        widget.expire();
      }
    } catch (_) {
      note = 'Chưa xác nhận được kết quả. Mở lại sản phẩm để kiểm tra.';
    } finally {
      if (live) setState(() => busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    super.build(context);
    return Padding(
      padding: const EdgeInsets.all(16),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Text('Ảnh sản phẩm · ${ids.length} / 12', style: strong),
          const SizedBox(height: 10),
          if (draft != null) ...[
            Image.memory(
              draft!,
              height: 220,
              fit: BoxFit.contain,
              cacheWidth: 720,
              errorBuilder: (_, _, _) => const Text('Không thể xem trước ảnh.'),
            ),
            Wrap(
              spacing: 10,
              children: [
                FilledButton(
                  onPressed: blocked ? null : () => save(),
                  child: const Text('Lưu ảnh'),
                ),
                TextButton(
                  onPressed: busy
                      ? null
                      : () => setState(() {
                          draft = null;
                          note = '';
                        }),
                  child: const Text('Hủy'),
                ),
              ],
            ),
          ] else if (ids.length < 12)
            Wrap(
              spacing: 10,
              children: [
                FilledButton(
                  onPressed: blocked ? null : () => select(ImageSource.camera),
                  child: const Text('Chụp ảnh'),
                ),
                OutlinedButton(
                  onPressed: blocked ? null : () => select(ImageSource.gallery),
                  child: const Text('Thêm ảnh'),
                ),
              ],
            )
          else
            const Text('Đã đủ 12 ảnh.'),
          if (busy) const LinearProgressIndicator(),
          if (note.isNotEmpty)
            Semantics(liveRegion: true, child: Text(note))
          else if (ids.isEmpty)
            const Text('Ảnh đầu tiên sẽ làm đại diện.'),
          if (draft == null && ids.isNotEmpty)
            SizedBox(
              height: 305,
              child: ListView.separated(
                scrollDirection: Axis.horizontal,
                itemCount: ids.length,
                separatorBuilder: (_, _) => const SizedBox(width: 10),
                itemBuilder: (_, i) => SizedBox(
                  width: min(260.0, MediaQuery.sizeOf(context).width - 40),
                  child: Column(
                    children: [
                      Expanded(
                        child: InteractiveViewer(
                          child: _itemPhoto(
                            widget.session,
                            ids[i],
                            detail: true,
                            label: 'Ảnh ${i + 1} / ${ids.length}',
                          ),
                        ),
                      ),
                      if (ids[i] == ids.first)
                        const SizedBox(
                          height: 48,
                          child: Center(child: Text('Ảnh đại diện')),
                        )
                      else
                        TextButton(
                          onPressed: blocked ? null : () => save(ids[i]),
                          child: const Text('Đặt làm đại diện'),
                        ),
                    ],
                  ),
                ),
              ),
            ),
        ],
      ),
    );
  }
}
