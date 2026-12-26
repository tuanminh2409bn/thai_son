part of 'main.dart';

const _importKinds = {
  'HANG': 'Hàng hóa',
  'SP': 'Hàng hóa',
  'KH': 'Khách hàng',
  'NCC': 'Nhà cung cấp',
  'TON': 'Tồn đầu kỳ',
  'NO': 'Nợ đầu kỳ',
  'NO_KH': 'Phải thu đầu kỳ',
  'NO_NCC': 'Phải trả đầu kỳ',
  'GIA': 'Giá riêng',
};

Data _parseAudit(dynamic raw) {
  if (raw is Map) return raw.cast<String, dynamic>();
  if (raw is String && raw.isNotEmpty) {
    try {
      final decoded = jsonDecode(raw);
      if (decoded is Map) return decoded.cast<String, dynamic>();
    } catch (_) {}
  }
  return <String, dynamic>{};
}

String _auditMoney(dynamic n) =>
    n is num ? '${number.format(n)} ₫' : '';

String _auditNamed(String? name, String code) =>
    name != null && name.isNotEmpty && name != code
        ? '$name ($code)'
        : (name != null && name.isNotEmpty ? name : (code.isEmpty ? '—' : code));

String _auditTime(dynamic stamp) {
  if (stamp is! String || stamp.isEmpty) return '';
  try {
    return DateFormat('dd/MM/yyyy HH:mm').format(vietnamTime(stamp));
  } catch (_) {
    return stamp;
  }
}

({String time, String actor, String action, String target, String detail})
formatAuditEntry(Data state, Data row) {
  final d = _parseAudit(row['details']);
  final kind = '${row['kind'] ?? ''}';
  final rawTarget = '${row['target'] ?? ''}';
  final rawActor = '${row['actor'] ?? ''}';
  List<Data> items(String key) =>
      state[key] is List ? records(state[key]) : const <Data>[];
  String? userBy(String login) {
    for (final u in items('users')) {
      if (u['login'] == login) return u['name'] as String?;
    }
    return null;
  }

  String whName(String id) {
    for (final l in items('locations')) {
      if (l['id'] == id) return '${l['name'] ?? id}';
    }
    final warehouses = state['warehouses'];
    if (warehouses is Map && warehouses[id] != null) {
      return '${warehouses[id]}';
    }
    return id;
  }

  String? productBy(String sku) {
    for (final p in items('products')) {
      if (p['sku'] == sku) return p['name'] as String?;
    }
    return null;
  }

  String? partnerBy(String key, String id) {
    for (final p in items(key)) {
      if (p['id'] == id) return p['name'] as String?;
    }
    return null;
  }

  String roleText(dynamic role) =>
      _roleNames[role] ?? '${role ?? ''}';

  final actor = userBy(rawActor) ?? (rawActor.isEmpty ? '—' : rawActor);
  final status = d['active'] == false ? 'Tạm ngừng' : 'Hoạt động';
  final parts = <String>[];
  var action = _accessLabels[kind] ?? kind;
  var target = rawTarget.isEmpty ? '—' : rawTarget;

  switch (kind) {
    case 'setup':
      action = 'Khởi tạo hệ thống';
      target = _auditNamed(userBy(rawTarget), rawTarget);
      parts.add('Tạo tài khoản Giám đốc đầu tiên');
    case 'password':
      action = 'Đổi mật khẩu';
      target = _auditNamed(userBy(rawTarget), rawTarget);
      parts.add('Đã cập nhật mật khẩu đăng nhập');
    case 'createUser':
    case 'updateUser':
      action = kind == 'createUser' ? 'Tạo tài khoản' : 'Cập nhật tài khoản';
      target = _auditNamed(userBy(rawTarget), rawTarget);
      if (d['role'] != null) parts.add(roleText(d['role']));
      if (d['role'] == 'admin') {
        parts.add('Tất cả kho');
      } else if (d['scope'] is List && (d['scope'] as List).isNotEmpty) {
        parts.add(
          'Kho: ${(d['scope'] as List).map((id) => whName('$id')).join(', ')}',
        );
      }
      if (d['active'] is bool) parts.add(status);
      if (d['disabled'] is List && (d['disabled'] as List).isNotEmpty) {
        parts.add(
          'Giới hạn quyền: ${(d['disabled'] as List).map((k) => _accessLabels[k] ?? '$k').join(', ')}',
        );
      }
      if (kind == 'updateUser' && d['passwordReset'] == true) {
        parts.add('Đặt lại mật khẩu');
      }
    case 'product':
      action = d['rev'] == 1 ? 'Thêm hàng hóa' : 'Cập nhật hàng hóa';
      target = _auditNamed(productBy(rawTarget), rawTarget);
      if (d['price'] is Map) {
        final p = d['price'] as Map;
        parts.add(
          'Giá bán: ${_auditMoney(p['before'])} → ${_auditMoney(p['after'])}',
        );
      }
      if (d['active'] is bool) parts.add(status);
    case 'customer':
      action = d['rev'] == 1 ? 'Thêm khách hàng' : 'Cập nhật khách hàng';
      target = _auditNamed(partnerBy('customers', rawTarget), rawTarget);
      if (d['discount'] is Map) {
        final c = d['discount'] as Map;
        parts.add('Chiết khấu: ${c['before']}% → ${c['after']}%');
      }
      if (d['prices'] is List && (d['prices'] as List).isNotEmpty) {
        final listText = (d['prices'] as List).whereType<Map>().map((p) {
          final before = p['before'] == null ? 'mới' : _auditMoney(p['before']);
          final after = p['after'] == null ? 'xóa' : _auditMoney(p['after']);
          return '${p['sku']} ($before → $after)';
        }).join(', ');
        if (listText.isNotEmpty) parts.add('Giá riêng: $listText');
      }
      if (d['active'] is bool) parts.add(status);
    case 'supplier':
      action = d['rev'] == 1 ? 'Thêm nhà cung cấp' : 'Cập nhật nhà cung cấp';
      target = _auditNamed(partnerBy('suppliers', rawTarget), rawTarget);
      if (d['active'] is bool) parts.add(status);
    case 'branch':
      action = d['rev'] == 1 ? 'Thêm chi nhánh' : 'Cập nhật chi nhánh';
      final bn = d['name'] is String && (d['name'] as String).isNotEmpty
          ? d['name'] as String
          : (state['branchNames'] is Map
                ? state['branchNames'][rawTarget] as String?
                : null);
      target = bn ?? 'Chi nhánh $rawTarget';
      if (d['active'] is bool) parts.add(status);
    case 'warehouse':
      action = d['rev'] == 1 ? 'Thêm kho' : 'Cập nhật kho';
      target = _auditNamed(whName(rawTarget), rawTarget);
      if (d['active'] is bool) parts.add(status);
    case 'cashType':
      action = d['rev'] == 1 ? 'Thêm nhóm thu chi' : 'Cập nhật nhóm thu chi';
      target = _auditNamed(d['name'] as String?, rawTarget);
      if (d['direction'] != null) {
        parts.add(d['direction'] == 'in' ? 'Phiếu thu' : 'Phiếu chi');
      }
      if (d['active'] is bool) parts.add(status);
    case 'staff':
      action = d['rev'] == 1 ? 'Thêm nhân viên' : 'Cập nhật nhân viên';
      target = _auditNamed(d['name'] as String?, rawTarget);
      const pays = {
        'month': 'Lương theo tháng',
        'day': 'Lương theo ngày',
        'hour': 'Lương theo giờ',
      };
      if (pays[d['pay']] != null) parts.add(pays[d['pay']]!);
      if (d['active'] is bool) parts.add(d['active'] ? 'Đang làm' : 'Đã nghỉ');
    case 'setting':
      final key = rawTarget.split(':');
      action = key.first == 'shop'
          ? 'Cập nhật thông tin cửa hàng'
          : key.first == 'bank'
          ? 'Cập nhật tài khoản nhận tiền'
          : 'Cập nhật mẫu in';
      target = key.first == 'shop'
          ? 'Thông tin trên phiếu'
          : key.first == 'bank'
          ? (key.length > 1 && key[1] == '0'
                ? 'Toàn công ty'
                : 'Chi nhánh ${key.length > 1 ? key[1] : ''}')
          : 'Mẫu ${key.length > 2 ? key[2] : ''}';
      if (d['reset'] == true) parts.add('Về mặc định');
    case 'closePeriod':
      action = 'Chốt kỳ sổ';
      target = rawTarget.length == 7
          ? 'Tháng ${rawTarget.substring(5)}/${rawTarget.substring(0, 4)}'
          : rawTarget;
      if (d['counts'] is Map) {
        final c = d['counts'] as Map;
        parts.add('Lưu trữ ${number.format(c['events'] ?? 0)} chứng từ');
      }
    case 'exportFile':
      action = 'Xuất tệp';
      if (d['format'] != null) {
        parts.add('Định dạng ${'${d['format']}'.toUpperCase()}');
      }
      if (d['scope'] is List && (d['scope'] as List).isNotEmpty) {
        parts.add(
          'Kho: ${(d['scope'] as List).map((id) => whName('$id')).join(', ')}',
        );
      }
    case 'policy':
      action = 'Cập nhật chính sách';
      target = 'Hạng và chiết khấu';
      if (d['active'] is bool) {
        parts.add(d['active'] == true ? 'Đang áp dụng' : 'Tạm tắt');
      }
      if (d['months'] != null) parts.add('Xét ${d['months']} tháng');
      if (d['tiers'] is List) parts.add('${(d['tiers'] as List).length} hạng');
      if (d['limits'] is Map) {
        final lim = d['limits'] as Map;
        parts.add(
          'Giảm tối đa: Kinh doanh ${lim['cashier'] ?? 0}%, Giám đốc ${lim['admin'] ?? 0}%',
        );
      }
    case 'manual':
      action = 'Giảm giá thủ công';
      if (d['sku'] != null) parts.add('${d['sku']}');
      if (d['manual'] != null) {
        final orig = d['original'] != null
            ? ' (giá niêm yết ${_auditMoney(d['original'])})'
            : '';
        parts.add('Giảm ${d['manual']}%$orig');
      }
      if ('${d['reason'] ?? ''}'.isNotEmpty) parts.add('Lý do: ${d['reason']}');
    case 'overrideCredit':
      action = 'Duyệt bán chịu';
      final customerName = d['customer'] is String
          ? partnerBy('customers', d['customer'] as String)
          : null;
      if (customerName != null && customerName.isNotEmpty) {
        target = '$customerName · $rawTarget';
      }
      parts.add(
        d['overdue'] == true ? 'Đang có nợ quá hạn' : 'Vượt hạn mức công nợ',
      );
      if (d['before'] != null && d['limit'] != null) {
        parts.add(
          'Nợ hiện tại ${_auditMoney(d['before'])} / Hạn mức ${_auditMoney(d['limit'])}',
        );
      }
      if (d['remaining'] != null) {
        parts.add('Phát sinh ${_auditMoney(d['remaining'])}');
      }
      if ('${d['reason'] ?? ''}'.isNotEmpty) parts.add('Lý do: ${d['reason']}');
    case 'import':
      action = 'Nhập dữ liệu Excel';
      if (d['warehouse'] is String) {
        target = '${whName(d['warehouse'] as String)} · $rawTarget';
      }
      if (d['counts'] is Map) {
        for (final entry in (d['counts'] as Map).entries) {
          final label = _importKinds[entry.key] ?? '${entry.key}';
          final val = entry.value is num
              ? number.format(entry.value)
              : '${entry.value}';
          parts.add('$label: $val');
        }
      }
  }

  return (
    time: _auditTime(row['time']),
    actor: actor,
    action: action,
    target: target,
    detail: parts.isEmpty ? '—' : parts.join(' · '),
  );
}

String kvDisplay(String k, String x) {
  if (const [
    'AG',
    'AJ',
    'AM',
    'AP',
    'AS',
    'AV',
    'AY',
    'BB',
    'BE',
    'BH',
    'BK',
    'BN',
    'BQ',
    'BS',
  ].contains(k)) {
    final days = double.tryParse(x);
    if (days != null && days > 0 && days < 100000) {
      final d = DateTime.utc(
        1899,
        12,
        30,
      ).add(Duration(seconds: (days * 86400).round()));
      return DateFormat(k == 'BS' ? 'dd/MM/yyyy HH:mm:ss' : 'dd/MM/yyyy')
          .format(d);
    }
  }
  if (!const ['H', 'J', 'K', 'L', 'O', 'P', 'S', 'X'].contains(k)) return x;
  if (RegExp(r'^-0(?:\.0+)?$').hasMatch(x)) return '0';
  // KiotViet exports four decimals. Drop trailing zeros so 190310.4000 reads 190.310,4.
  final trimmed = x
      .replaceFirstMapped(RegExp(r'(\.\d*?)0+$'), (m) => m[1]!)
      .replaceFirst(RegExp(r'\.$'), '');
  final parts = trimmed.split('.');
  return [
    parts.first.replaceAllMapped(RegExp(r'\B(?=(\d{3})+(?!\d))'), (_) => '.'),
    ...parts.skip(1),
  ].join(',');
}

class Lookup extends StatefulWidget {
  const Lookup({
    super.key,
    required this.data,
    this.ledger,
    this.warehouse = 'A',
    this.purchase,
    this.photos,
    required this.api,
    required this.expire,
    required this.refresh,
  });
  final Data data;
  final Data? ledger;
  final String warehouse;
  final Future<void> Function(Data)? purchase;
  final PhotoSession? photos;
  final Api api;
  final VoidCallback expire, refresh;
  @override
  State<Lookup> createState() => _LookupState();
}

class _LookupState extends State<Lookup> {
  PhotoSession? get gallery =>
      widget.data['version'] == _snapshotHash ? widget.photos : null;
  bool warming = false;
  Future<void> preload() async {
    final session = gallery;
    if (warming || session == null) return;
    setState(() => warming = true);
    final keys = session.index.keys
        .expand((k) => session.ids(k).take(1))
        .toSet()
        .toList();
    int n = 0;
    try {
      for (int i = 0; i < keys.length && mounted && !session.closed; i += 96) {
        final batch = await Future.wait(
          keys.skip(i).take(96).map((id) => session.load('$id-144.webp')),
        );
        n += batch.whereType<Uint8List>().length;
        if (batch.every((v) => v == null)) break;
      }
      if (mounted) message('Đã tải $n / ${keys.length} ảnh nhỏ.');
    } finally {
      if (mounted) setState(() => warming = false);
    }
  }

  bool busy = false;
  late List<Data> results;
  final search = TextEditingController();
  @override
  void dispose() {
    search.dispose();
    super.dispose();
  }

  @override
  void initState() {
    super.initState();
    index();
  }

  @override
  void didUpdateWidget(Lookup old) {
    super.didUpdateWidget(old);
    if (old.data != widget.data) index();
  }

  void index() {
    final list = records(widget.data['products']);
    for (final r in list) {
      r['search'] = _contactKey(
        [r['E'], r['C'], r['B'], r['D'], r['G']].join(' '),
      );
    }
    final key = _contactKey(search.text);
    results = list.where((r) => r['search'].contains(key) as bool).toList();
  }

  void message(String text) {
    if (mounted) {
      ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(text)));
    }
  }

  Future<void> open(Data r) async {
    if (busy) return;
    final owner = widget.data;
    setState(() => busy = true);
    try {
      final detail = await widget.api.request('/detail', {
        'version': widget.data['version'],
        'code': r['C'],
      });
      if (!mounted || widget.data != owner) return;
      final row = detail['row'] as Data;
      final session = gallery;
      final album = detail['album'] as Data?;
      if (album != null && row['C'] != r['C']) throw const FormatException();
      if (session != null && !session.closed && album != null) {
        session.index[r['C']] = album['ids'];
      }
      final editor =
          session != null && !session.closed && album?['editable'] == true
          ? PhotoEditor(
              session: session,
              code: r['C'],
              album: album!,
              expire: widget.expire,
            )
          : null;
      final images = editor == null && row['C'] == r['C']
          ? gallery?.ids(r['C']) ?? const <String>[]
          : const <String>[];
      final keys = (detail['headers'] as Data).keys
          .where((k) => row[k] != null && row[k] != '')
          .toList();
      final ledger = widget.ledger;
      final product = ledger == null
          ? null
          : records(ledger['products'])
                .where((p) => p['sku'] == r['C'])
                .firstOrNull;
      final validRow = ledger != null && row['C'] == r['C'];
      final result = await Navigator.of(context).push<Data>(
        MaterialPageRoute<Data>(
          builder: (detailContext) => Scaffold(
            appBar: AppBar(title: Text(r['C'])),
            body: SafeArea(
              child: ListView.separated(
                itemCount:
                    keys.length +
                    images.length +
                    (editor == null ? 0 : 1) +
                    (validRow ? 1 : 0),
                separatorBuilder: (_, i) => const Divider(height: 1),
                itemBuilder: (_, i) {
                  if (validRow) {
                    if (i == 0) {
                      return _intakePanel(
                        detailContext,
                        ledger,
                        row,
                        product,
                        records(owner['products']).indexOf(r) + 2,
                        widget.purchase != null,
                        (detail['units'] as Map?)?.cast<String, int>() ??
                            const {},
                        widget.warehouse,
                      );
                    }
                    i--;
                  }
                  if (editor != null) {
                    if (i == 0) return editor;
                    i--;
                  }
                  if (i < images.length) {
                    return Padding(
                      padding: const EdgeInsets.all(10),
                      child: InteractiveViewer(
                        child: _itemPhoto(
                          gallery!,
                          images[i],
                          detail: true,
                          label: 'Ảnh ${i + 1} / ${images.length}',
                        ),
                      ),
                    );
                  }
                  final k = keys[i - images.length];
                  return ListTile(
                    title: Text(
                      k == 'L'
                          ? 'Tồn tại ngày xuất 15/12/2026'
                          : detail['headers'][k],
                      style: secondary,
                    ),
                    subtitle: SelectableText(
                      kvDisplay(k, row[k]),
                      style: strong,
                    ),
                  );
                },
              ),
            ),
          ),
        ),
      );
      if (!mounted ||
          result == null ||
          widget.data != owner ||
          widget.ledger != ledger) {
        return;
      }
      if (result['base'] is String) {
        search.text = result['base'];
        setState(
          () =>
              results = records(owner['products'])
                  .where((p) => p['C'] == search.text)
                  .toList(),
        );
      } else {
        await widget.purchase?.call(result);
      }
    } on ApiError catch (e) {
      if (e.status == 403) widget.expire();
      message(e.message);
    } catch (_) {
      message('Không tải được chi tiết. Hãy thử lại.');
    } finally {
      if (mounted) setState(() => busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(
        title: const Text('Hàng hóa'),
        actions: [
          if (gallery != null)
            TextButton(
              onPressed: warming
                  ? null
                  : () async {
                      final ok = await showDialog<bool>(
                        context: context,
                        builder: (ctx) => AlertDialog(
                          title: const Text('Tải trước ảnh nhỏ?'),
                          content: const Text(
                            'Khoảng 7 MB cho phiên hiện tại. Hãy kết nối Wi-Fi trước khi tải.',
                          ),
                          actions: [
                            TextButton(
                              onPressed: () => Navigator.pop(ctx, false),
                              child: const Text('Hủy'),
                            ),
                            TextButton(
                              onPressed: () => Navigator.pop(ctx, true),
                              child: const Text('Tải ảnh'),
                            ),
                          ],
                        ),
                      );
                      if (ok == true && mounted) await preload();
                    },
              child: Text(warming ? 'Đang tải…' : 'Tải ảnh'),
            ),
          IconButton(
            onPressed: widget.refresh,
            tooltip: 'Làm mới',
            icon: const _PhIcon(Icons.refresh),
          ),
        ],
      ),
      body: SafeArea(
        child: Column(
          children: [
            Padding(
              padding: const EdgeInsets.fromLTRB(16, 8, 16, 10),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  const Text(
                    'KiotViet · 15/12/2026 · Tồn tại ngày xuất',
                    style: secondary,
                  ),
                  const SizedBox(height: 10),
                  TextField(
                    controller: search,
                    decoration: InputDecoration(
                      prefixIcon: const _PhIcon(Icons.search),
                      hintText: 'Tên, mã hàng, mã vạch, nhóm',
                      suffixIcon: IconButton(
                        tooltip: 'Quét mã vạch',
                        icon: const _PhIcon(Icons.qr_code_scanner),
                        onPressed: () async {
                          final code = await Navigator.of(context).push<String>(
                            MaterialPageRoute(
                              builder: (_) => const ScanPage(),
                            ),
                          );
                          if (code == null || !mounted) return;
                          search.text = code;
                          final key = _contactKey(code.trim());
                          final found = records(widget.data['products'])
                              .where((r) => r['search'].contains(key) as bool)
                              .toList();
                          setState(() => results = found);
                          if (found.length == 1) await open(found.first);
                        },
                      ),
                    ),
                    onChanged: (text) {
                      final key = _contactKey(text.trim());
                      setState(
                        () =>
                            results = records(widget.data['products'])
                                .where((r) => r['search'].contains(key) as bool)
                                .toList(),
                      );
                    },
                  ),
                  const SizedBox(height: 8),
                  Text(
                    '${number.format(results.length)} mặt hàng',
                    style: secondary,
                  ),
                ],
              ),
            ),
            if (busy) const LinearProgressIndicator(),
            Expanded(
              child: ListView.separated(
                key: ObjectKey(results),
                keyboardDismissBehavior:
                    ScrollViewKeyboardDismissBehavior.onDrag,
                itemCount: results.length,
                separatorBuilder: (_, i) => const Divider(height: 1),
                itemBuilder: (_, i) {
                  final r = results[i];
                  return ListTile(
                    tileColor: Colors.white,
                    leading: _thumbnail(gallery, r['C']),
                    onTap: () => open(r),
                    title: Text(r['E'], style: strong),
                    subtitle: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text(r['C'], style: secondary),
                        Wrap(
                          spacing: 14,
                          children: [
                            Text(
                              '${kvDisplay("J", r["J"])} ₫',
                              style: priceStyle,
                            ),
                            Text(
                              'Tồn ${kvDisplay("L", r["L"])} ${r["Q"] ?? ""}',
                              style: secondary,
                            ),
                          ],
                        ),
                      ],
                    ),
                  );
                },
              ),
            ),
          ],
        ),
      ),
    );
  }
}

extension _Office on _CounterState {
  Widget officeMenu() => menuSection('Quản lý cửa hàng', [
    if (can('purchase') || can('report'))
      (
        Icons.shopping_cart_outlined,
        'Mua hàng',
        () => details('Mua hàng', [
          if (state['stockLocked'] == true)
            const Text('Nhập và trả hàng đang khóa đến khi đối chiếu tồn kho.'),
          if (can('catalog')) ...[
            const ListTile(title: Text('Nhà cung cấp')),
            if (list('suppliers').isEmpty) const Text('Chưa có nhà cung cấp.'),
            for (final r in list('suppliers')) info(r['id'], r['name']),
          ],
          if (can('report')) ...[
            const ListTile(title: Text('Phiếu nhập')),
            if (list('purchases').isEmpty) const Text('Chưa có phiếu nhập.'),
            for (final r in list('purchases').where(here))
              info(r['id'], money(r['total'])),
          ],
        ]),
      ),
    if (invoices)
      (Icons.receipt_long_outlined, 'Đơn hàng', () => switchTab('Hóa đơn')),
    if (can('report'))
      (
        Icons.account_balance_wallet_outlined,
        'Sổ quỹ',
        () => details('Sổ quỹ', [
          Text(state['warehouses'][warehouse], style: strong),
          if (!list('events').any((e) => here(e) && e['amount'] is int))
            const Text('Chưa phát sinh thu chi.'),
          for (final r in list(
            'events',
          ).where((e) => here(e) && e['amount'] is int).toList().reversed)
            info("${r['id']} · ${r['actor']}", money(r['amount'])),
          if (can('cash'))
            ListTile(
              leading: const _PhIcon(Icons.add),
              title: const Text('Thu chi'),
              onTap: hasDrafts
                  ? null
                  : () {
                      Navigator.pop(context);
                      cashEntry();
                    },
            ),
        ]),
      ),
    if (can('users')) (Icons.people_outline, 'Nhân viên', staffAccess),
    if (can('users')) (Icons.person_add_alt, 'Tạo nhân viên', newEmployee),
    if (can('users'))
      (
        Icons.settings_outlined,
        'Thiết lập',
        () {
          final branchRows = state['branchList'] is List
              ? records(state['branchList'])
              : <Data>[
                  {'id': 1, 'name': 'Chi nhánh 1', 'active': 1, 'rev': 1},
                  {'id': 2, 'name': 'Chi nhánh 2', 'active': 1, 'rev': 1},
                ];
          String branchLabel(dynamic id) {
            final names = state['branchNames'];
            if (names is Map && names['$id'] != null) return '${names['$id']}';
            for (final b in branchRows) {
              if ('${b['id']}' == '$id') return '${b['name']}';
            }
            return 'Chi nhánh $id';
          }

          details('Thiết lập', [
            Row(
              children: [
                const Expanded(child: Text('Chi nhánh', style: strong)),
                if (can('branch'))
                  TextButton.icon(
                    onPressed: hasDrafts
                        ? null
                        : () {
                            Navigator.pop(context);
                            editBranch();
                          },
                    icon: const _PhIcon(Icons.add, size: 18),
                    label: const Text('Thêm'),
                  ),
              ],
            ),
            for (final b in branchRows)
              ListTile(
                contentPadding: EdgeInsets.zero,
                title: Text('${b['name']}'),
                subtitle: Text(
                  b['active'] == 1 ? 'Hoạt động' : 'Tạm ngừng',
                  style: secondary,
                ),
                trailing: can('branch')
                    ? const _PhIcon(Icons.edit_outlined, size: 18)
                    : null,
                onTap: !can('branch') || hasDrafts
                    ? null
                    : () {
                        Navigator.pop(context);
                        editBranch(b);
                      },
              ),
            const Divider(),
            const SizedBox(height: 8),
            Row(
              children: [
                const Expanded(child: Text('Kho hàng', style: strong)),
                if (can('warehouse'))
                  TextButton.icon(
                    onPressed: hasDrafts
                        ? null
                        : () {
                            Navigator.pop(context);
                            editWarehouse();
                          },
                    icon: const _PhIcon(Icons.add, size: 18),
                    label: const Text('Thêm'),
                  ),
              ],
            ),
            for (final r in list('locations'))
              ListTile(
                contentPadding: EdgeInsets.zero,
                title: Text("${r['id']} · ${r['name']}"),
                subtitle: Text(
                  "${branchLabel(r['branch'])} · ${r['active'] == 1 ? 'Hoạt động' : 'Tạm ngừng'}",
                  style: secondary,
                ),
                trailing: can('warehouse')
                    ? const _PhIcon(Icons.edit_outlined, size: 18)
                    : null,
                onTap: !can('warehouse') || hasDrafts
                    ? null
                    : () {
                        Navigator.pop(context);
                        editWarehouse(r);
                      },
              ),
            const Divider(),
            const SizedBox(height: 10),
            const Text('Nhật ký hoạt động', style: strong),
            if (list('audit').isEmpty)
              const Padding(
                padding: EdgeInsets.symmetric(vertical: 8),
                child: Text('Chưa có nhật ký hoạt động.', style: secondary),
              ),
            for (final r in list('audit'))
              Builder(
                builder: (_) {
                  final item = formatAuditEntry(state, r);
                  return Padding(
                    padding: const EdgeInsets.symmetric(vertical: 8),
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Row(
                          children: [
                            Expanded(child: Text(item.action, style: strong)),
                            if (item.time.isNotEmpty) ...[
                              const SizedBox(width: 8),
                              Text(item.time, style: secondary),
                            ],
                          ],
                        ),
                        const SizedBox(height: 2),
                        Text('${item.target} · ${item.actor}'),
                        if (item.detail != '—') ...[
                          const SizedBox(height: 2),
                          Text(item.detail, style: secondary),
                        ],
                      ],
                    ),
                  );
                },
              ),
          ]);
        },
      ),
  ]);

  Future<void> editBranch([Data? existing]) async {
    final form = GlobalKey<FormState>();
    var name = '${existing?['name'] ?? ''}';
    var active = existing == null || existing['active'] == 1;
    final data = await Navigator.push<Data>(
      context,
      MaterialPageRoute(
        builder: (ctx) => StatefulBuilder(
          builder: (ctx, update) => _FormPage(
            title: Text(existing == null ? 'Thêm chi nhánh' : 'Sửa chi nhánh'),
            content: Form(
              key: form,
              child: Column(
                children: [
                  TextFormField(
                    initialValue: name,
                    decoration: const InputDecoration(
                      labelText: 'Tên chi nhánh',
                    ),
                    maxLength: 100,
                    validator: (v) =>
                        v!.trim().isEmpty ? 'Nhập tên chi nhánh' : null,
                    onSaved: (v) => name = v!.trim(),
                  ),
                  SwitchListTile(
                    contentPadding: EdgeInsets.zero,
                    title: const Text('Hoạt động'),
                    value: active,
                    onChanged: (v) => update(() => active = v),
                  ),
                ],
              ),
            ),
            actions: [
              TextButton(
                onPressed: () => Navigator.pop(ctx),
                child: const Text('Hủy'),
              ),
              FilledButton(
                onPressed: () {
                  if (!form.currentState!.validate()) return;
                  form.currentState!.save();
                  Navigator.pop(ctx, <String, dynamic>{
                    'type': 'branch',
                    if (existing != null) 'id': existing['id'],
                    'name': name,
                    'active': active,
                    'rev': existing?['rev'] ?? 0,
                  });
                },
                child: const Text('Lưu'),
              ),
            ],
          ),
        ),
      ),
    );
    if (data == null || !mounted) return;
    await perform(data);
  }

  Future<void> editWarehouse([Data? existing]) async {
    final form = GlobalKey<FormState>();
    final branches = state['branchList'] is List
        ? records(state['branchList'])
              .where((b) => b['active'] == 1 || b['id'] == existing?['branch'])
              .toList()
        : <Data>[
            {'id': 1, 'name': 'Chi nhánh 1', 'active': 1},
            {'id': 2, 'name': 'Chi nhánh 2', 'active': 1},
          ];
    if (branches.isEmpty) {
      change(() => notice = 'Cần ít nhất một chi nhánh đang hoạt động.');
      return;
    }
    var id = '${existing?['id'] ?? ''}';
    var name = '${existing?['name'] ?? ''}';
    var branch = (existing?['branch'] ?? branches.first['id']) as int;
    var active = existing == null || existing['active'] == 1;
    final data = await Navigator.push<Data>(
      context,
      MaterialPageRoute(
        builder: (ctx) => StatefulBuilder(
          builder: (ctx, update) => _FormPage(
            title: Text(existing == null ? 'Thêm kho' : 'Sửa kho'),
            content: Form(
              key: form,
              child: Column(
                children: [
                  TextFormField(
                    initialValue: id,
                    enabled: existing == null,
                    decoration: const InputDecoration(
                      labelText: 'Mã kho (chữ in hoa hoặc số)',
                    ),
                    maxLength: 24,
                    validator: (v) =>
                        RegExp(r'^[A-Z0-9][A-Z0-9_-]{0,23}$')
                            .hasMatch(v!.trim())
                        ? null
                        : '1–24 ký tự in hoa, số, _ hoặc -',
                    onSaved: (v) => id = v!.trim(),
                  ),
                  TextFormField(
                    initialValue: name,
                    decoration: const InputDecoration(labelText: 'Tên kho'),
                    maxLength: 100,
                    validator: (v) => v!.trim().isEmpty ? 'Nhập tên kho' : null,
                    onSaved: (v) => name = v!.trim(),
                  ),
                  DropdownButtonFormField<int>(
                    initialValue: branch,
                    decoration: const InputDecoration(labelText: 'Chi nhánh'),
                    items: [
                      for (final b in branches)
                        DropdownMenuItem<int>(
                          value: b['id'] as int,
                          child: Text('${b['name']}'),
                        ),
                    ],
                    onChanged: (v) => update(() => branch = v!),
                  ),
                  SwitchListTile(
                    contentPadding: EdgeInsets.zero,
                    title: const Text('Hoạt động'),
                    value: active,
                    onChanged: (v) => update(() => active = v),
                  ),
                ],
              ),
            ),
            actions: [
              TextButton(
                onPressed: () => Navigator.pop(ctx),
                child: const Text('Hủy'),
              ),
              FilledButton(
                onPressed: () {
                  if (!form.currentState!.validate()) return;
                  form.currentState!.save();
                  Navigator.pop(ctx, <String, dynamic>{
                    'type': 'warehouse',
                    'id': id,
                    'name': name,
                    'branch': branch,
                    'active': active,
                    'rev': existing?['rev'] ?? 0,
                  });
                },
                child: const Text('Lưu'),
              ),
            ],
          ),
        ),
      ),
    );
    if (data == null || !mounted) return;
    await perform(data);
  }
  Future<void> newEmployee() async {
    final form = GlobalKey<FormState>();
    var role = 'cashier', login = '', name = '', password = '';
    final grants = {warehouse};
    final data = await Navigator.push<Data>(
      context,
      MaterialPageRoute(
        builder: (ctx) => StatefulBuilder(
          builder: (ctx, update) => _FormPage(
            title: const Text('Tạo nhân viên'),
            content: Form(
              key: form,
              child: Column(
                children: [
                  TextFormField(
                    decoration: const InputDecoration(labelText: 'Họ tên'),
                    maxLength: 100,
                    validator: (v) => v!.trim().isEmpty ? 'Nhập họ tên' : null,
                    onSaved: (v) => name = v!.trim(),
                  ),
                  TextFormField(
                    decoration: const InputDecoration(
                      labelText: 'Tên đăng nhập',
                    ),
                    autocorrect: false,
                    validator: (v) =>
                        RegExp(r'^[a-zA-Z0-9][a-zA-Z0-9._-]{2,31}$')
                            .hasMatch(v!.trim())
                        ? null
                        : 'Cần 3–32 ký tự không dấu',
                    onSaved: (v) => login = v!.trim().toLowerCase(),
                  ),
                  TextFormField(
                    decoration: const InputDecoration(labelText: 'Mật khẩu'),
                    obscureText: true,
                    enableSuggestions: false,
                    autocorrect: false,
                    maxLength: 128,
                    validator: (v) =>
                        v!.trim().length < 12 ? 'Cần ít nhất 12 ký tự' : null,
                    onSaved: (v) => password = v!,
                  ),
                  DropdownButtonFormField<String>(
                    initialValue: role,
                    isExpanded: true,
                    decoration: const InputDecoration(labelText: 'Vai trò'),
                    items: [
                      for (final k in ['cashier', 'keeper', 'finance'])
                        DropdownMenuItem(
                          value: k,
                          child: Text(
                            _roleNames[k]!,
                            overflow: TextOverflow.ellipsis,
                          ),
                        ),
                    ],
                    onChanged: (v) => update(() => role = v!),
                  ),
                  for (final k in scope)
                    CheckboxListTile(
                      title: Text(state['warehouses'][k]),
                      value: grants.contains(k),
                      onChanged: (v) => update(() {
                        if (v == true) {
                          grants.add(k);
                        } else {
                          grants.remove(k);
                        }
                      }),
                    ),
                ],
              ),
            ),
            actions: [
              TextButton(
                onPressed: () => Navigator.pop(ctx),
                child: const Text('Hủy'),
              ),
              FilledButton(
                onPressed: grants.isEmpty
                    ? null
                    : () {
                        if (!form.currentState!.validate()) return;
                        form.currentState!.save();
                        Navigator.pop(ctx, <String, dynamic>{
                          'mode': 'create',
                          'login': login,
                          'name': name,
                          'password': password,
                          'role': role,
                          'active': true,
                          'scope': grants.toList(),
                          'rev': 0,
                        });
                      },
                child: const Text('Tạo tài khoản'),
              ),
            ],
          ),
        ),
      ),
    );
    if (data == null || !mounted || snapshot == null) return;
    await run(() async {
      await api!.request('/users', data);
      final next = await api!.request('/state');
      if (mounted) {
        accept(next);
        notice = 'Đã tạo tài khoản nhân viên.';
      }
    });
  }
}
