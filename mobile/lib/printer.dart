part of 'main.dart';

// Bluetooth thermal printing (ESC/POS). The slip is drawn as an image and sent
// as raster data, so Vietnamese text prints correctly on printers without a
// Vietnamese code page. Layouts come from the Web settings (K80 or K58).

class SlipLine {
  final String name, qty, detail;
  final int? price, amount;
  const SlipLine(
    this.name,
    this.qty, {
    this.detail = '',
    this.price,
    this.amount,
  });
}

class SlipModel {
  final String kind, title;
  final Data shop;
  final List<List<String>> meta, party, totals, debt;
  final List<SlipLine> lines;
  final String? qr;
  final List<String> qrInfo, signatures;
  const SlipModel({
    required this.kind,
    required this.title,
    required this.shop,
    this.meta = const [],
    this.party = const [],
    this.totals = const [],
    this.debt = const [],
    this.lines = const [],
    this.qr,
    this.qrInfo = const [],
    this.signatures = const [],
  });
}

const slipBlocks = [
  'logo',
  'shop',
  'meta',
  'party',
  'lines',
  'totals',
  'debt',
  'qr',
  'signatures',
  'footer',
];

/// Same defaults as public/printing.js.
Data defaultSlipLayout(String kind, String paper) {
  final thermal = paper == 'K80' || paper == 'K58';
  final off = <String>{
    if (thermal) 'signatures',
    if (!['sale', 'reserve'].contains(kind)) 'qr',
    if (['transfer', 'quote', 'cash'].contains(kind)) 'debt',
    if (['transfer', 'cash'].contains(kind)) 'totals',
  };
  return {
    'title': '',
    'header': '',
    'footer': kind == 'sale' ? 'Cảm ơn quý khách!' : '',
    'blocks': [
      for (final id in slipBlocks) {'id': id, 'on': !off.contains(id)},
    ],
  };
}

Data slipLayout(Data state, String kind, String paper) {
  final saved = state['settings']?['print:$kind:$paper'];
  final base = defaultSlipLayout(kind, paper);
  if (saved is! Map) return base;
  return {...base, ...Map<String, dynamic>.from(saved)};
}

/// Draws the slip at the printer width in dots (576 for 80 mm, 384 for 58 mm).
Future<ui.Image> drawSlip(SlipModel m, Data layout, int width) async {
  final recorder = ui.PictureRecorder();
  final canvas = Canvas(recorder);
  final base = width >= 576 ? 24.0 : 20.0;
  const pad = 4.0;
  final inner = width - pad * 2;
  var y = 4.0;
  canvas.drawRect(
    Rect.fromLTWH(0, 0, width.toDouble(), 20000),
    Paint()..color = Colors.white,
  );
  TextPainter painter(
    String text, {
    double? size,
    bool bold = false,
    TextAlign align = TextAlign.left,
    double? max,
  }) => TextPainter(
    text: TextSpan(
      text: text,
      style: TextStyle(
        color: Colors.black,
        fontSize: size ?? base,
        fontWeight: bold ? FontWeight.w700 : FontWeight.w400,
        height: 1.25,
      ),
    ),
    textAlign: align,
    textDirection: ui.TextDirection.ltr,
  )..layout(maxWidth: max ?? inner);
  void text(
    String s, {
    double? size,
    bool bold = false,
    TextAlign align = TextAlign.left,
  }) {
    if (s.isEmpty) return;
    final p = painter(s, size: size, bold: bold, align: align);
    final dx = switch (align) {
      TextAlign.center => pad + (inner - p.width) / 2,
      TextAlign.right => pad + inner - p.width,
      _ => pad,
    };
    p.paint(canvas, Offset(dx, y));
    y += p.height;
  }

  void pair(String left, String right, {bool bold = false, double? size}) {
    final r = painter(right, bold: true, size: size);
    final l = painter(left, bold: bold, size: size, max: inner - r.width - 12);
    l.paint(canvas, Offset(pad, y));
    r.paint(canvas, Offset(pad + inner - r.width, y));
    y += max(l.height, r.height);
  }

  void rule() {
    y += 4;
    final paint = Paint()
      ..color = Colors.black
      ..strokeWidth = 1.5;
    for (var x = pad; x < width - pad; x += 10) {
      canvas.drawLine(Offset(x, y), Offset(min(x + 5, width - pad), y), paint);
    }
    y += 6;
  }

  void title() {
    y += 4;
    text(
      ('${layout['title'] ?? ''}'.isEmpty ? m.title : '${layout['title']}')
          .toUpperCase(),
      size: base * 1.25,
      bold: true,
      align: TextAlign.center,
    );
    text('${layout['header'] ?? ''}', align: TextAlign.center);
    y += 4;
  }

  var titled = false;
  for (final b in records(layout['blocks'] ?? [])) {
    if (b['on'] != true) continue;
    final id = b['id'];
    if (!titled && id != 'logo' && id != 'shop') {
      title();
      titled = true;
    }
    switch (id) {
      case 'logo':
        break; // The bitmap logo stays on screen slips; text keeps the print fast.
      case 'shop':
        text(
          '${m.shop['name'] ?? 'Thái Sơn'}',
          size: base * 1.15,
          bold: true,
          align: TextAlign.center,
        );
        if ('${m.shop['address'] ?? ''}'.isNotEmpty) {
          text('${m.shop['address']}', align: TextAlign.center);
        }
        if ('${m.shop['phone'] ?? ''}'.isNotEmpty) {
          text('Điện thoại: ${m.shop['phone']}', align: TextAlign.center);
        }
      case 'meta':
        for (final r in m.meta) {
          pair(r[0], r[1]);
        }
      case 'party':
        for (final r in m.party) {
          pair(r[0], r[1]);
        }
      case 'lines':
        if (m.lines.isEmpty) break;
        rule();
        for (final l in m.lines) {
          if (l.amount == null) {
            pair(l.name, l.qty);
          } else {
            text(l.name, bold: true);
            pair(
              [l.qty, if (l.price != null) '× ${money(l.price!)}'].join(' '),
              money(l.amount!),
            );
          }
          if (l.detail.isNotEmpty) text(l.detail, size: base * 0.85);
        }
        rule();
      case 'totals':
        for (final r in m.totals) {
          pair(
            r[0],
            r[1],
            bold: r.length > 2,
            size: r.length > 2 ? base * 1.1 : null,
          );
        }
      case 'debt':
        for (final r in m.debt) {
          pair(r[0], r[1], bold: r.length > 2);
        }
      case 'qr':
        final payload = m.qr;
        if (payload == null) break;
        y += 6;
        final size = min(inner * 0.7, 300.0);
        paintQr(
          canvas,
          QrImage(
            QrCode(
              payload: QrPayload.fromString(payload),
              errorCorrectLevel: QrErrorCorrectLevel.medium,
            ),
          ),
          Offset(pad + (inner - size) / 2, y),
          size,
        );
        y += size + 4;
        for (final s in m.qrInfo) {
          text(s, align: TextAlign.center, size: base * 0.9);
        }
      case 'signatures':
        if (m.signatures.isEmpty) break;
        y += 8;
        pair(
          m.signatures.first,
          m.signatures.length > 1 ? m.signatures[1] : '',
        );
        y += base * 3;
      case 'footer':
        for (final s in [
          '${layout['footer'] ?? ''}',
          '${m.shop['note'] ?? ''}',
        ]) {
          if (s.isNotEmpty) text(s, align: TextAlign.center, size: base * 0.9);
        }
    }
  }
  if (!titled) title();
  y += 12;
  final picture = recorder.endRecording();
  return picture.toImage(width, y.ceil());
}

/// ESC/POS raster bitmap (GS v 0) from RGBA pixels, in bands of 128 rows,
/// then feed and partial cut. Dark pixels (luminance < 50%) print black.
List<int> escPosRaster(Uint8List rgba, int width, int height) {
  final rowBytes = (width + 7) ~/ 8;
  final out = <int>[0x1b, 0x40];
  for (var top = 0; top < height; top += 128) {
    final rows = min(128, height - top);
    out.addAll([
      0x1d,
      0x76,
      0x30,
      0x00,
      rowBytes & 0xff,
      rowBytes >> 8,
      rows & 0xff,
      rows >> 8,
    ]);
    for (var yy = top; yy < top + rows; yy++) {
      for (var bx = 0; bx < rowBytes; bx++) {
        var byte = 0;
        for (var bit = 0; bit < 8; bit++) {
          final x = bx * 8 + bit;
          if (x >= width) continue;
          final i = (yy * width + x) * 4;
          final lum =
              (rgba[i] * 299 + rgba[i + 1] * 587 + rgba[i + 2] * 114) ~/ 1000;
          if (rgba[i + 3] > 127 && lum < 128) byte |= 0x80 >> bit;
        }
        out.add(byte);
      }
    }
  }
  out.addAll([0x1b, 0x64, 0x04, 0x1d, 0x56, 0x42, 0x00]);
  return out;
}

/// Chosen printer, kept in the app cache folder (no account data).
class PrinterChoice {
  final String mac, name, paper;
  const PrinterChoice(this.mac, this.name, this.paper);
  int get width => paper == 'K58' ? 384 : 576;
  static File get _file =>
      File('${Directory.systemTemp.path}/thaison-printer.json');
  static Future<PrinterChoice?> load() async {
    try {
      final d = jsonDecode(await _file.readAsString());
      if (d is Map &&
          d['mac'] is String &&
          ['K80', 'K58'].contains(d['paper'])) {
        return PrinterChoice(d['mac'], '${d['name'] ?? ''}', d['paper']);
      }
    } catch (_) {}
    return null;
  }

  Future<void> save() => _file.writeAsString(
    jsonEncode({'mac': mac, 'name': name, 'paper': paper}),
  );
}

/// Transport seam so widget tests can replace Bluetooth.
abstract class PrinterLink {
  Future<bool> enabled();
  Future<List<BluetoothInfo>> paired();
  Future<bool> connected();
  Future<bool> connect(String mac);
  Future<bool> write(List<int> bytes);
}

class BluetoothLink implements PrinterLink {
  @override
  Future<bool> enabled() => PrintBluetoothThermal.bluetoothEnabled;
  @override
  Future<List<BluetoothInfo>> paired() =>
      PrintBluetoothThermal.pairedBluetooths;
  @override
  Future<bool> connected() => PrintBluetoothThermal.connectionStatus;
  @override
  Future<bool> connect(String mac) =>
      PrintBluetoothThermal.connect(macPrinterAddress: mac);
  @override
  Future<bool> write(List<int> bytes) =>
      PrintBluetoothThermal.writeBytes(bytes);
}

PrinterLink printerLink = BluetoothLink();

extension _Printing on _CounterState {
  Data get shopInfo => {
    'name': 'Thái Sơn',
    'address': '',
    'phone': '',
    'note': '',
    ...?(state['settings']?['shop'] as Map?)?.cast<String, dynamic>(),
  };

  /// Sale invoice slip from an order and its sale event.
  SlipModel saleSlip(Data doc, Data? sale) {
    final products = {for (final p in list('products')) p['sku']: p};
    final due = (doc['due'] ?? 0) as int;
    final account = transferAccount(state, doc['warehouse'] ?? warehouse);
    final note = '${doc['id']} THAI SON';
    final qr = account != null && due > 0
        ? vietQrPayload(
            bin: account['bin'],
            account: account['account'],
            amount: due,
            note: note,
          )
        : null;
    return SlipModel(
      kind: 'sale',
      title: 'Hóa đơn bán hàng',
      shop: shopInfo,
      meta: [
        ['Số phiếu', '${doc['id']}'],
        if (doc['issued'] != null)
          ['Thời gian', '${_time(doc)} ${calendar(_day(doc))}'],
        [
          'Kho',
          '${state['warehouses']?[doc['warehouse']] ?? doc['warehouse'] ?? ''}',
        ],
        if (sale?['actor'] != null) ['Người lập', '${sale!['actor']}'],
      ],
      party: [
        ['Khách hàng', '${doc['name'] ?? ''}'],
      ],
      lines: [
        for (final l in records(doc['lines']))
          SlipLine(
            '${l['name'] ?? products[l['sku']]?['name'] ?? l['sku']}',
            '${number.format(l['qty'])} ${l['unit']}',
            price: l['price'],
            amount: l['subtotal'],
            detail: '${l['sku']}',
          ),
      ],
      totals: [
        ['Tổng tiền', money(doc['total']), 'due'],
        if ((doc['credited'] ?? 0) > 0) ['Đã trả hàng', money(doc['credited'])],
        if ((sale?['deposit'] ?? 0) > 0) ['Đã cọc', money(sale!['deposit'])],
        ['Đã thu', money(doc['paidNet'] ?? doc['paid'] ?? 0)],
      ],
      debt: [
        ['Còn nợ', money(due), 'due'],
      ],
      qr: qr,
      qrInfo: account == null || qr == null
          ? const []
          : [
              'Quét mã để chuyển khoản',
              "${bankName(account['bin'])} · ${account['account']}",
              '${account['holder']}',
              'Số tiền: ${money(due)}',
              'Nội dung: ${vietQrMemo(note)}',
            ],
      signatures: const ['Người lập phiếu', 'Khách hàng'],
    );
  }

  Future<void> printSlip(SlipModel slip) async {
    var choice = await PrinterChoice.load();
    if (!mounted) return;
    if (choice == null) {
      await printerSetup();
      choice = await PrinterChoice.load();
      if (choice == null || !mounted) return;
    }
    try {
      if (!await printerLink.enabled()) {
        change(() => notice = 'Bật Bluetooth trên điện thoại rồi in lại.');
        return;
      }
      if (!await printerLink.connected() &&
          !await printerLink.connect(choice.mac)) {
        change(
          () => notice =
              'Không kết nối được máy in ${choice!.name}. Kiểm tra máy in đã bật và ở gần.',
        );
        return;
      }
      final image = await drawSlip(
        slip,
        slipLayout(state, slip.kind, choice.paper),
        choice.width,
      );
      final data = await image.toByteData(format: ui.ImageByteFormat.rawRgba);
      final bytes = escPosRaster(
        data!.buffer.asUint8List(),
        image.width,
        image.height,
      );
      for (var i = 0; i < bytes.length; i += 512) {
        if (!await printerLink.write(
          bytes.sublist(i, min(i + 512, bytes.length)),
        )) {
          throw const FileSystemException('write');
        }
        await Future<void>.delayed(const Duration(milliseconds: 12));
      }
      change(() => notice = 'Đã gửi phiếu tới máy in.');
    } catch (_) {
      change(
        () => notice =
            'In chưa thành công. Kiểm tra giấy và kết nối máy in rồi thử lại.',
      );
    }
  }

  Future<void> printerSetup() async {
    List<BluetoothInfo> devices = const [];
    String? problem;
    try {
      if (!await printerLink.enabled()) {
        problem = 'Bluetooth đang tắt. Bật Bluetooth rồi mở lại mục này.';
      } else {
        devices = await printerLink.paired();
        if (devices.isEmpty) {
          problem = Platform.isIOS
              ? 'Không thấy máy in. Bật máy in Bluetooth BLE ở gần điện thoại.'
              : 'Hãy ghép đôi máy in Bluetooth Classic trong phần cài đặt của điện thoại.';
        }
      }
    } catch (_) {
      problem = 'Không đọc được danh sách Bluetooth. Kiểm tra quyền Bluetooth của ứng dụng.';
    }
    if (!mounted) return;
    final current = await PrinterChoice.load();
    if (!mounted) return;
    if (problem != null) {
      await details('Máy in Bluetooth', [Text(problem)]);
      return;
    }
    final mac = await choose(context, 'Chọn máy in', {
      for (final d in devices)
        d.macAdress: d.name.isEmpty ? d.macAdress : d.name,
    }, current?.mac ?? '');
    if (mac == null || !mounted) return;
    final paper = await choose(context, 'Khổ giấy', const {
      'K80': 'K80 · giấy 80 mm',
      'K58': 'K58 · giấy 58 mm',
    }, current?.paper ?? 'K80');
    if (paper == null || !mounted) return;
    final name = devices.firstWhere((d) => d.macAdress == mac).name;
    await PrinterChoice(mac, name, paper).save();
    change(() => notice = 'Đã chọn máy in $name · khổ $paper.');
  }

  Future<void> printTest() => printSlip(
    SlipModel(
      kind: 'sale',
      title: 'In thử',
      shop: shopInfo,
      meta: [
        ['Thời gian', DateFormat('HH:mm dd/MM/yyyy').format(DateTime.now())],
      ],
      lines: const [
        SlipLine(
          'Phân bón NPK 16-16-8',
          '1 bao',
          price: 460000,
          amount: 460000,
        ),
      ],
      totals: [
        ['Tổng tiền', money(460000), 'due'],
      ],
    ),
  );
}
