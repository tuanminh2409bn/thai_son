part of 'main.dart';

typedef _CartDraft = ({
  String customer,
  String? ticketId,
  String method,
  String address,
  List<({String sku, String unit, int qty})> lines,
});

const _stockKinds = {
  'inventory': 'Kiểm kho',
  'internal': 'Xuất dùng nội bộ',
  'waste': 'Xuất hủy',
};

extension _Workbench on _CounterState {
  bool get hasDrafts => drafts.isNotEmpty || cart.isNotEmpty;
  void switchBill(int next) {
    if (next == bill || busy || pending != null || stale) return;
    change(() {
      if (cart.isNotEmpty) drafts[bill] = captureDraft();
      final old = drafts.remove(next);
      reset();
      tab = 'Bán hàng';
      counter.clear();
      bill = next;
      notice = '';
      if (old != null) restore(old);
    });
  }

  _CartDraft captureDraft() => (
    customer: customer,
    ticketId: ticket?['id'] as String?,
    method: method,
    address: address,
    lines: cart.values
        .map((l) => (sku: l.sku, unit: l.unit, qty: l.qty))
        .toList(),
  );

  void restore(_CartDraft old) {
    final linked = list('tickets')
        .where(
          (t) =>
              here(t) &&
              t['id'] == old.ticketId &&
              t['closed'] == null &&
              t['cancelled'] != 1,
        )
        .firstOrNull;
    final products = {
      for (final p in list('products'))
        if (p['active'] == 1) p['sku']: p,
    };
    if (!people.any((c) => c['id'] == old.customer) ||
        (old.ticketId != null && linked == null) ||
        old.lines.any((l) => products[l.sku] == null)) {
      reset();
      drafts[bill] = old;
      tab = 'Bán hàng';
      notice = 'Phiếu, khách hoặc hàng không còn hiệu lực. Cần kiểm tra lại.';
      return;
    }
    cart.clear();
    ticket = linked;
    customer = old.customer;
    method = old.method;
    address = old.address;
    for (final l in old.lines) {
      cart[l.sku] = Line(products[l.sku]!, qty: l.qty, unit: l.unit);
    }
    notice = 'Kiểm tra lại đơn giá và tồn trước khi bán.';
  }

  Widget heldCart(_CartDraft draft) => ListView(
    children: [
      header('Bán hàng', extra: [billSelector()]),
      group([
        const Text('Giỏ tạm chưa thể tiếp tục', style: strong),
        const Text(
          'Khách, hàng hoặc phiếu không còn hiệu lực. Làm mới để đối chiếu trước khi bỏ giỏ.',
        ),
        info('Mã khách', draft.customer),
        if (draft.ticketId != null) info('Phiếu', draft.ticketId!),
        for (final l in draft.lines)
          info(l.sku, '${number.format(l.qty)} ${l.unit}'),
        TextButton(
          onPressed: () async {
            if (await ask(
                      'Bỏ giỏ tạm?',
                      'Chỉ xóa giỏ trên máy. Phiếu đã lưu và cọc vẫn được giữ trên hệ thống.',
                    ) !=
                    null &&
                mounted) {
              change(() {
                drafts.remove(bill);
                notice = '';
              });
            }
          },
          child: const Text('Bỏ giỏ tạm'),
        ),
      ]),
    ],
  );

  Widget billSelector() => PopupMenuButton<int>(
    tooltip: 'Chuyển hóa đơn',
    initialValue: bill,
    onSelected: switchBill,
    itemBuilder: (_) => [
      for (int i = 1; i <= 12; i++)
        if (i == bill || drafts.containsKey(i))
          PopupMenuItem(
            value: i,
            child: Text(
              'Hóa đơn $i · ${number.format(drafts[i]?.lines.length ?? cart.length)} mã',
            ),
          ),
      if (drafts.length - (held == null ? 0 : 1) < 11)
        PopupMenuItem(
          value: List.generate(
            12,
            (i) => i + 1,
          ).firstWhere((i) => i != bill && !drafts.containsKey(i)),
          child: const Text('+ Thêm hóa đơn'),
        ),
    ],
    child: Padding(
      padding: const EdgeInsets.symmetric(horizontal: 8),
      child: Row(
        mainAxisSize: MainAxisSize.min,
        children: [
          Text('HĐ $bill', style: priceStyle),
          const _PhIcon(Icons.expand_more, color: blue, size: 18),
        ],
      ),
    ),
  );

  ({int balance, int late, Data? rule}) creditFor(String id) {
    int balance = 0, late = 0;
    for (final o in list(
      'orders',
    ).where((o) => here(o) && o['customer'] == id)) {
      final int amount = o['due'];
      balance += amount;
      if (state['businessDate'] is String &&
          o['dueDate'] is String &&
          (o['dueDate'] as String).compareTo(state['businessDate']) < 0) {
        late += amount;
      }
    }
    final rule = list('creditRules')
        .where((r) => here(r) && r['customer'] == id)
        .firstOrNull;
    return (balance: balance, late: late, rule: rule);
  }

  Widget closingReport() {
    final day = state['businessDate'];
    final byActor = <String, List<int>>{};
    for (final e in list('events').where(here)) {
      final int amount = e['amount'] ?? 0;
      if (amount == 0) continue;
      final date = DateTime.parse(e['time'])
          .toUtc()
          .add(const Duration(hours: 7))
          .toIso8601String()
          .substring(0, 10);
      if (date != day) continue;
      final row = byActor.putIfAbsent(e['actor'], () => [0, 0, 0]);
      row[0] += (e['cash'] ?? amount) as int;
      row[1] += (e['bank'] ?? 0) as int;
      row[2] += (e['card'] ?? 0) as int;
    }
    return Card(
      color: Colors.white,
      elevation: 0,
      child: ExpansionTile(
        title: const Text('Đối chiếu cuối ngày'),
        subtitle: Text('Thu trừ chi · $day'),
        childrenPadding: const EdgeInsets.fromLTRB(16, 0, 16, 16),
        children: [
          if (byActor.isEmpty) const Text('Chưa có thu chi trong ngày.'),
          for (final e in byActor.entries) ...[
            const Divider(),
            info(e.key, money(e.value.reduce((a, b) => a + b))),
            info('Tiền mặt', money(e.value[0])),
            info('Chuyển khoản', money(e.value[1])),
            info('Thẻ', money(e.value[2])),
          ],
        ],
      ),
    );
  }

  List<Widget> stockSlips() {
    final events = list('events').where(here);
    final done = {
      for (final e in events)
        if (e['type'] == 'stockDecision') e['ref'],
    };
    final waiting = events.where(
      (e) => e['type'] == 'stockDraft' && !done.contains(e['id']),
    );
    return [
      const Text('Phiếu kho', style: strong),
      const SizedBox(height: 6),
      Text(
        '${number.format(waiting.length)} phiếu chờ duyệt',
        style: secondary,
      ),
      for (final e in waiting)
        ListTile(
          title: Text("${_stockKinds[e['kind']]} · ${e['id']}"),
          subtitle: Text("${e['actor']} · ${e['reason']}"),
          trailing: const _PhIcon(Icons.chevron_right),
          onTap: () => reviewSlip(e),
        ),
    ];
  }

  Future<void> reviewSlip(Data e) async {
    final decision = await showDialog<String>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: Text("${_stockKinds[e['kind']]} · ${e['id']}"),
        scrollable: true,
        content: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            info('Kho', state['warehouses'][warehouse]),
            info('Lý do', e['reason']),
            if (e['recipient'] != '') info('Người nhận', e['recipient']),
            for (final l in records(e['entries']))
              info(
                "${l['sku']} · ${number.format(l['qty'])} ${l['unit']}"
                    "${e['kind'] == 'inventory'
                        ? ''
                        : l['lot'] == ''
                        ? ' · Chưa phân lô'
                        : ' · Lô ${l['lot']}'}",
                " ${number.format(l['before'])} → ${number.format(l['before'] + l['delta'])} ${l['baseUnit']}",
              ),
          ],
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(ctx),
            child: const Text('Đóng'),
          ),
          if (can('stockDecision') && !hasDrafts) ...[
            TextButton(
              onPressed: () => Navigator.pop(ctx, 'reject'),
              child: const Text('Từ chối'),
            ),
            FilledButton(
              onPressed: () => Navigator.pop(ctx, 'approve'),
              child: const Text('Duyệt và cập nhật tồn'),
            ),
          ],
        ],
      ),
    );
    if (decision == null || !mounted) return;
    String reason = '';
    if (decision == 'reject') {
      final result = await ask(
        'Từ chối phiếu',
        e['id'],
        note: 'Lý do từ chối',
        validate: (_, r) => r.isEmpty ? 'Nhập lý do từ chối.' : null,
      );
      if (!mounted || result == null) return;
      reason = result['reason'];
      if (reason.isEmpty) {
        change(() => notice = 'Cần ghi lý do từ chối.');
        return;
      }
    }
    await perform({
      'type': 'stockDecision',
      'decision': decision,
      'ref': e['id'],
      'reason': reason,
    });
  }

  Future<void> makeSlip() async {
    final products = list('products').where((p) => p['active'] == 1).toList();
    if (products.isEmpty) {
      change(() => notice = 'Chưa có hàng đang kinh doanh.');
      return;
    }
    final result = await showDialog<Data>(
      context: context,
      builder: (_) => _StockForm(
        products: products,
        warehouse: state['warehouses'][warehouse],
        batches: list('batches').where(here).toList(),
        stock: stock,
      ),
    );
    if (!mounted || result == null) return;
    await perform({
      'type': 'stockDraft',
      'version': state['version'],
      ...result,
    });
  }
}

class _StockForm extends StatefulWidget {
  final List<Data> products, batches;
  final String warehouse;
  final int Function(Data) stock;
  const _StockForm({
    required this.products,
    required this.batches,
    required this.warehouse,
    required this.stock,
  });
  @override
  State<_StockForm> createState() => _StockFormState();
}

class _StockFormState extends State<_StockForm> {
  String kind = 'inventory', reason = '', recipient = '', lot = '';
  String? scanError;
  final lines = <Data>[];
  late Data product = widget.products.first;
  late String unit = product['unit'];
  final quantity = TextEditingController();
  @override
  void dispose() {
    quantity.dispose();
    super.dispose();
  }

  Widget choice(
    String title,
    Map<String, String> values,
    String selected,
    ValueChanged<String> onChange,
  ) => DropdownButtonFormField<String>(
    key: ValueKey((title, selected)),
    initialValue: selected,
    isExpanded: true,
    decoration: InputDecoration(labelText: title),
    items: values.entries
        .map(
          (e) => DropdownMenuItem(
            value: e.key,
            child: Text(e.value, overflow: TextOverflow.ellipsis),
          ),
        )
        .toList(),
    onChanged: (v) => setState(() => onChange(v!)),
  );
  @override
  Widget build(BuildContext context) {
    final count = kind == 'inventory';
    final lots = {
      for (final b in widget.batches.where((b) => b['sku'] == product['sku']))
        b['lot'] as String,
    };
    if (lots.isEmpty) lots.add('');
    final selected = lots.contains(lot) ? lot : lots.first;
    final n = unsigned(quantity.text);
    final base = widget.stock(product);
    final tracked = widget.batches.where(
      (b) => b['sku'] == product['sku'] && b['amount'] > 0,
    );
    final available = tracked.isEmpty
        ? base
        : tracked
              .where((b) => b['lot'] == selected)
              .fold<int>(0, (sum, b) => sum + (b['amount'] as int));
    final valid =
        n != null &&
        n >= (count ? 0 : 1) &&
        n <= 10000000 &&
        lines.length < 50 &&
        !lines.any((l) => l['sku'] == product['sku']) &&
        (count ||
            n * units(product)[unit]! <= base &&
                n * units(product)[unit]! <= available);
    return _FormPage(
      title: Text('Phiếu kho · ${widget.warehouse}', style: strong),
      content: Column(
        mainAxisSize: MainAxisSize.min,
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          if (lines.isEmpty)
            choice('Loại phiếu', _stockKinds, kind, (v) {
              kind = v;
              recipient = '';
              lot = '';
              quantity.clear();
            })
          else
            Text(_stockKinds[kind]!),
          const SizedBox(height: 14),
          TextField(
            maxLength: 100,
            decoration: const InputDecoration(labelText: 'Lý do'),
            onChanged: (v) => setState(() => reason = v.trim()),
          ),
          if (kind == 'internal')
            TextField(
              maxLength: 100,
              decoration: const InputDecoration(labelText: 'Người nhận'),
              onChanged: (v) => setState(() => recipient = v.trim()),
            ),
          for (final l in lines)
            Row(
              children: [
                Expanded(
                  child: Text(
                    "${l['sku']} · ${number.format(l['qty'])} ${l['unit']} ${l['lot']}",
                  ),
                ),
                IconButton(
                  onPressed: () => setState(() => lines.remove(l)),
                  icon: const _PhIcon(Icons.close),
                  tooltip: 'Bỏ dòng',
                ),
              ],
            ),
          const SizedBox(height: 8),
          Align(
            alignment: Alignment.centerLeft,
            child: TextButton.icon(
              onPressed: () async {
                final code = await Navigator.of(context).push<String>(
                  MaterialPageRoute(builder: (_) => const ScanPage()),
                );
                if (code == null || !mounted) return;
                final v = code.trim().toUpperCase();
                final hit = widget.products
                    .where((p) => '${p['sku']}'.toUpperCase() == v)
                    .firstOrNull;
                setState(() {
                  if (hit != null) {
                    product = hit;
                    unit = product['unit'];
                    lot = '';
                    quantity.clear();
                    scanError = null;
                  } else {
                    scanError = 'Không tìm thấy mã $v trong kho này.';
                  }
                });
              },
              icon: const _PhIcon(Icons.qr_code_scanner),
              label: const Text('Quét mã chọn hàng'),
            ),
          ),
          if (scanError != null)
            Padding(
              padding: const EdgeInsets.only(bottom: 6),
              child: Text(scanError!, style: const TextStyle(color: orange)),
            ),
          choice(
            'Hàng hóa',
            {
              for (final p in widget.products)
                p['sku']: "${p['sku']} · ${p['name']}",
            },
            product['sku'],
            (v) {
              product = widget.products.firstWhere((p) => p['sku'] == v);
              unit = product['unit'];
              lot = '';
              quantity.clear();
            },
          ),
          Text(
            "Tồn ${number.format(base)} ${product['kg'] > 0 ? 'kg' : product['unit']}",
          ),
          const SizedBox(height: 8),
          choice(
            'Đơn vị',
            {for (final u in units(product).keys) u: u},
            unit,
            (v) => unit = v,
          ),
          if (!count)
            choice(
              'Lô',
              {for (final l in lots) l: l.isEmpty ? 'Chưa phân lô' : l},
              selected,
              (v) => lot = v,
            ),
          const SizedBox(height: 14),
          TextField(
            textAlign: TextAlign.end,
            style: strong.copyWith(fontSize: 20),
            controller: quantity,
            keyboardType: TextInputType.number,
            inputFormatters: _integerFormatters,
            decoration: InputDecoration(labelText: count ? 'Thực đếm' : 'Xuất'),
            onChanged: (_) => setState(() {}),
          ),
          if (valid)
            Padding(
              padding: const EdgeInsets.symmetric(vertical: 10),
              child: paired(
                'Tồn sau duyệt',
                "${number.format(count ? n * units(product)[unit]! : base - n * units(product)[unit]!)} ${product['kg'] > 0 ? 'kg' : product['unit']}",
                style: priceStyle,
              ),
            ),
          TextButton(
            onPressed: valid
                ? () => setState(() {
                    lines.add({
                      'sku': product['sku'],
                      'before': base,
                      'unit': unit,
                      'qty': n,
                      'lot': count ? '' : selected,
                    });
                    quantity.clear();
                  })
                : null,
            child: const Text('Thêm vào phiếu'),
          ),
          if (quantity.text.isNotEmpty && !valid)
            const Text(
              'Kiểm tra số lượng, tồn lô hoặc mã trùng.',
              style: TextStyle(color: orange),
            ),
          Text(
            '${number.format(lines.length)} / 50 mã · Phiếu nháp chưa làm đổi tồn.',
            style: secondary,
          ),
        ],
      ),
      actions: [
        TextButton(
          onPressed: () => Navigator.pop(context),
          child: const Text('Hủy'),
        ),
        FilledButton(
          onPressed:
              lines.isNotEmpty &&
                  reason.isNotEmpty &&
                  quantity.text.isEmpty &&
                  (kind != 'internal' || recipient.isNotEmpty)
              ? () => Navigator.pop(context, <String, dynamic>{
                  'kind': kind,
                  'reason': reason,
                  'recipient': recipient,
                  'lines': lines,
                })
              : null,
          child: const Text('Lưu nháp'),
        ),
      ],
    );
  }
}
