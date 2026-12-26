part of 'main.dart';

// VietQR (NAPAS 247, EMVCo) payload for bank transfers. Mirrors
// public/vietqr.js so Web and App produce the same code.
String _tlv(String id, String value) =>
    '$id${value.length.toString().padLeft(2, '0')}$value';

/// CRC-16/CCITT-FALSE. The check value of "123456789" is 29B1.
String vietQrCrc(String text) {
  var crc = 0xffff;
  for (final byte in utf8.encode(text)) {
    crc ^= byte << 8;
    for (var i = 0; i < 8; i++) {
      crc = (crc & 0x8000) != 0
          ? ((crc << 1) ^ 0x1021) & 0xffff
          : (crc << 1) & 0xffff;
    }
  }
  return crc.toRadixString(16).toUpperCase().padLeft(4, '0');
}

const _accented = {
  'a': 'àáạảãâầấậẩẫăằắặẳẵ',
  'e': 'èéẹẻẽêềếệểễ',
  'i': 'ìíịỉĩ',
  'o': 'òóọỏõôồốộổỗơờớợởỡ',
  'u': 'ùúụủũưừứựửữ',
  'y': 'ỳýỵỷỹ',
  'd': 'đ',
};
String _plain(String text) {
  final out = StringBuffer();
  for (final rune in text.runes) {
    final c = String.fromCharCode(rune);
    final lower = c.toLowerCase();
    var mapped = c;
    for (final e in _accented.entries) {
      if (e.value.contains(lower)) {
        mapped = c == lower ? e.key : e.key.toUpperCase();
        break;
      }
    }
    out.write(mapped);
  }
  return out.toString();
}

/// Transfer note: ASCII letters, digits and spaces, at most 25 characters.
String vietQrMemo(String? text) {
  final s = _plain(text ?? '')
      .toUpperCase()
      .replaceAll(RegExp(r'[^A-Z0-9 ]'), ' ')
      .replaceAll(RegExp(r'\s+'), ' ')
      .trim();
  return (s.length > 25 ? s.substring(0, 25) : s).trim();
}

bool validBankAccount(Data? a) =>
    a != null &&
    RegExp(r'^\d{6}$').hasMatch('${a['bin']}') &&
    RegExp(r'^[0-9A-Za-z]{4,19}$').hasMatch('${a['account']}') &&
    '${a['holder'] ?? ''}'.trim().isNotEmpty;

/// Dynamic QR when an amount is given, static otherwise.
String vietQrPayload({
  required String bin,
  required String account,
  int? amount,
  String note = '',
}) {
  if (!RegExp(r'^\d{6}$').hasMatch(bin) ||
      !RegExp(r'^[0-9A-Za-z]{4,19}$').hasMatch(account)) {
    throw const FormatException('Tài khoản nhận tiền không hợp lệ.');
  }
  if (amount != null && (amount < 1 || amount > 9999999999999)) {
    throw const FormatException('Số tiền không hợp lệ.');
  }
  final merchant =
      _tlv('00', 'A000000727') +
      _tlv('01', _tlv('00', bin) + _tlv('01', account)) +
      _tlv('02', 'QRIBFTTA');
  final text = vietQrMemo(note);
  final body =
      '${_tlv('00', '01')}${_tlv('01', amount == null ? '11' : '12')}'
      '${_tlv('38', merchant)}${_tlv('53', '704')}'
      '${amount == null ? '' : _tlv('54', '$amount')}${_tlv('58', 'VN')}'
      '${text.isEmpty ? '' : _tlv('62', _tlv('08', text))}6304';
  return body + vietQrCrc(body);
}

Map<String, String> _fields(String text) {
  final out = <String, String>{};
  var i = 0;
  while (i < text.length) {
    if (i + 4 > text.length) {
      throw const FormatException('Mã QR sai định dạng.');
    }
    final id = text.substring(i, i + 2);
    final n = int.tryParse(text.substring(i + 2, i + 4));
    if (n == null || i + 4 + n > text.length) {
      throw const FormatException('Mã QR sai định dạng.');
    }
    out[id] = text.substring(i + 4, i + 4 + n);
    i += 4 + n;
  }
  return out;
}

/// Bank and account read from a VietQR code, such as the shop's static QR.
Data vietQrParse(String text) {
  if (text.length < 20 ||
      vietQrCrc(text.substring(0, text.length - 4)) !=
          text.substring(text.length - 4).toUpperCase()) {
    throw const FormatException('Mã QR không hợp lệ.');
  }
  final top = _fields(text);
  final merchant = _fields(top['38'] ?? '');
  if (merchant['00'] != 'A000000727') {
    throw const FormatException('Không phải mã VietQR chuyển khoản.');
  }
  final target = _fields(merchant['01'] ?? '');
  if (!RegExp(r'^\d{6}$').hasMatch(target['00'] ?? '') ||
      (target['01'] ?? '').isEmpty) {
    throw const FormatException('Mã QR thiếu ngân hàng hoặc số tài khoản.');
  }
  return {
    'bin': target['00'],
    'account': target['01'],
    'amount': top['54'] == null ? null : int.tryParse(top['54']!),
    'note': top['62'] == null ? '' : _fields(top['62']!)['08'] ?? '',
  };
}

/// The transfer account for a warehouse: its branch first, then the company.
Data? transferAccount(Data state, String warehouse) {
  final settings = state['settings'];
  if (settings is! Map) return null;
  final branch = state['branches']?[warehouse];
  final pick = settings['bank:$branch'] ?? settings['bank:0'];
  if (pick is! Map || pick['active'] == false) return null;
  final account = Map<String, dynamic>.from(pick);
  return validBankAccount(account) ? account : null;
}

/// Short bank names for the BINs used most by local shops.
const _bankNames = {
  '970415': 'VietinBank',
  '970436': 'Vietcombank',
  '970418': 'BIDV',
  '970405': 'Agribank',
  '970422': 'MBBank',
  '970407': 'Techcombank',
  '970416': 'ACB',
  '970432': 'VPBank',
  '970423': 'TPBank',
  '970403': 'Sacombank',
  '970437': 'HDBank',
  '970441': 'VIB',
  '970443': 'SHB',
  '970431': 'Eximbank',
  '970426': 'MSB',
  '970448': 'OCB',
  '970449': 'LPBank',
  '970440': 'SeABank',
  '970452': 'KienLongBank',
  '970428': 'NamABank',
};
String bankName(String bin) => _bankNames[bin] ?? bin;

/// Black-on-white QR modules with a four-module quiet zone.
class QrBox extends StatelessWidget {
  final String data;
  final double size;
  const QrBox(this.data, {super.key, this.size = 180});
  @override
  Widget build(BuildContext context) {
    final image = QrImage(
      QrCode(
        payload: QrPayload.fromString(data),
        errorCorrectLevel: QrErrorCorrectLevel.medium,
      ),
    );
    return Semantics(
      label: 'Mã QR chuyển khoản',
      child: CustomPaint(size: Size.square(size), painter: _QrPainter(image)),
    );
  }
}

class _QrPainter extends CustomPainter {
  final QrImage image;
  _QrPainter(this.image);
  @override
  void paint(Canvas canvas, Size size) =>
      paintQr(canvas, image, Offset.zero, size.width);
  @override
  bool shouldRepaint(_QrPainter old) => old.image != image;
}

void paintQr(Canvas canvas, QrImage image, Offset origin, double width) {
  final n = image.moduleCount + 8;
  final cell = width / n;
  canvas.drawRect(origin & Size.square(width), Paint()..color = Colors.white);
  final dark = Paint()..color = Colors.black;
  for (var y = 0; y < image.moduleCount; y++) {
    for (var x = 0; x < image.moduleCount; x++) {
      if (image.isDark(y, x)) {
        canvas.drawRect(
          Rect.fromLTWH(
            origin.dx + (x + 4) * cell,
            origin.dy + (y + 4) * cell,
            cell + 0.01,
            cell + 0.01,
          ),
          dark,
        );
      }
    }
  }
}

/// QR panel with the account details, for checkout screens.
Widget transferPanel(Data account, int amount, String note) {
  final payload = vietQrPayload(
    bin: account['bin'],
    account: account['account'],
    amount: amount,
    note: note,
  );
  return Container(
    margin: const EdgeInsets.only(top: 12),
    padding: const EdgeInsets.all(12),
    decoration: BoxDecoration(
      color: Colors.white,
      borderRadius: BorderRadius.circular(12),
      border: Border.all(color: const Color(0xffd6e1ee)),
    ),
    child: Column(
      children: [
        QrBox(payload, size: 200),
        const SizedBox(height: 8),
        Text('Khách quét mã để chuyển ${money(amount)}', style: strong),
        Text(
          "${bankName(account['bin'])} · ${account['account']}",
          style: secondary,
        ),
        Text('${account['holder']}', style: secondary),
        Text('Nội dung: ${vietQrMemo(note)}', style: secondary),
        const Text(
          'Xác nhận sau khi đã thấy tiền vào tài khoản.',
          style: secondary,
          textAlign: TextAlign.center,
        ),
      ],
    ),
  );
}

extension _BankQrSetup on _CounterState {
  /// Director sets up the company transfer account by scanning the shop's
  /// static VietQR code or entering details directly.
  Future<void> setupBankQr() async {
    final existing = state['settings']?['bank:0'] as Map?;
    final binCtrl = TextEditingController(text: '${existing?['bin'] ?? '970436'}');
    final accCtrl = TextEditingController(text: '${existing?['account'] ?? ''}');
    final holderCtrl = TextEditingController(text: '${existing?['holder'] ?? ''}');
    var active = existing?['active'] != false;
    String? err;
    final saved = await showModalBottomSheet<Data>(
      context: context,
      isScrollControlled: true,
      useSafeArea: true,
      builder: (ctx) => StatefulBuilder(
        builder: (ctx, update) => _EntrySheet(
          'Tài khoản chuyển khoản',
          [
            const Text(
              'Quét mã QR ngân hàng của cửa hàng để tự điền, hoặc nhập tay. Dùng chung cho toàn công ty.',
              style: secondary,
            ),
            const SizedBox(height: 12),
            OutlinedButton.icon(
              onPressed: () async {
                final code = await Navigator.of(ctx).push<String>(
                  MaterialPageRoute(
                    builder: (_) => const ScanPage(title: 'Quét QR ngân hàng'),
                  ),
                );
                if (code == null || !ctx.mounted) return;
                try {
                  final parsed = vietQrParse(code);
                  update(() {
                    binCtrl.text = '${parsed['bin']}';
                    accCtrl.text = '${parsed['account']}';
                    err = null;
                  });
                } on FormatException catch (e) {
                  update(() => err = e.message);
                }
              },
              icon: const _PhIcon(Icons.qr_code_scanner),
              label: const Text('Quét mã QR ngân hàng'),
            ),
            const SizedBox(height: 12),
            TextField(
              controller: binCtrl,
              keyboardType: TextInputType.number,
              decoration: InputDecoration(
                labelText: 'Mã BIN ngân hàng (6 số)',
                helperText: _bankNames[binCtrl.text.trim()] ?? 'VD: 970436 Vietcombank, 970415 VietinBank',
              ),
              onChanged: (_) => update(() => err = null),
            ),
            const SizedBox(height: 12),
            TextField(
              controller: accCtrl,
              decoration: const InputDecoration(labelText: 'Số tài khoản'),
              onChanged: (_) => update(() => err = null),
            ),
            const SizedBox(height: 12),
            TextField(
              controller: holderCtrl,
              textCapitalization: TextCapitalization.characters,
              decoration: const InputDecoration(
                labelText: 'Tên chủ tài khoản (không dấu)',
              ),
              onChanged: (_) => update(() => err = null),
            ),
            SwitchListTile(
              contentPadding: EdgeInsets.zero,
              title: const Text('Đang dùng'),
              value: active,
              onChanged: (v) => update(() => active = v),
            ),
            if (err != null) Text(err!, style: const TextStyle(color: orange)),
          ],
          FilledButton(
            onPressed: () {
              final bin = binCtrl.text.trim();
              final account = accCtrl.text.trim();
              final holder = holderCtrl.text.trim().toUpperCase();
              if (!RegExp(r'^\d{6}$').hasMatch(bin)) {
                update(() => err = 'Mã BIN gồm 6 chữ số.');
                return;
              }
              if (!RegExp(r'^[0-9A-Za-z]{4,19}$').hasMatch(account)) {
                update(() => err = 'Số tài khoản gồm 4–19 chữ hoặc số, không dấu cách.');
                return;
              }
              if (!RegExp(r'^[A-Z0-9 .\-]+$').hasMatch(holder)) {
                update(() => err = 'Tên chủ tài khoản viết in hoa không dấu.');
                return;
              }
              Navigator.pop(ctx, {
                'bin': bin,
                'account': account,
                'holder': holder,
                'active': active,
              });
            },
            child: const Text('Lưu tài khoản'),
          ),
        ),
      ),
    );
    binCtrl.dispose();
    accCtrl.dispose();
    holderCtrl.dispose();
    if (saved == null || !mounted) return;
    await perform({
      'type': 'setting',
      'name': 'bank:0',
      'rev': existing?['rev'] ?? 0,
      'value': saved,
    });
  }
}
