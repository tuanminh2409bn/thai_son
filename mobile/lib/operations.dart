part of 'main.dart';

const _roleNames = {
  'admin': 'Giám đốc',
  'finance': 'Kế toán',
  'cashier': 'Nhân viên kinh doanh',
  'keeper': 'Thủ kho',
};

extension _SalesTools on _CounterState {
  List<Data> list(String key) => records(state[key] ?? []);
  bool here(Data row) => row['warehouse'] == warehouse;
  void applyPrices() {
    final now =
        state['businessDate'] ??
        DateTime.now()
            .toUtc()
            .add(const Duration(hours: 7))
            .toIso8601String()
            .substring(0, 10);
    final prices = {
      for (final r in list('specials'))
        if (r['branch'] == state['branches']?[warehouse] &&
            (r['start'] as String).compareTo(now) <= 0 &&
            (r['end'] as String).compareTo(now) >= 0)
          r['sku']: r['price'],
    };
    for (final p in list('products')) {
      p['special'] = prices[p['sku']];
    }
  }

  Future<void> details(String title, List<Widget> children) =>
      showModalBottomSheet<void>(
        context: context,
        showDragHandle: true,
        isScrollControlled: true,
        useSafeArea: true,
        builder: (ctx) => SafeArea(
          child: ListView(
            shrinkWrap: true,
            padding: const EdgeInsets.fromLTRB(16, 0, 16, 24),
            children: [
              sheetHeading(ctx, title),
              const Divider(),
              const SizedBox(height: 12),
              ...children,
            ],
          ),
        ),
      );
  Widget info(String label, String value, {TextStyle? style}) => Padding(
    padding: const EdgeInsets.symmetric(vertical: 7),
    child: Row(
      children: [
        Expanded(child: Text(label, style: style)),
        const SizedBox(width: 10),
        Expanded(
          child: Text(
            value,
            textAlign: TextAlign.right,
            style: const TextStyle(fontWeight: FontWeight.w600),
          ),
        ),
      ],
    ),
  );
  void stockSheet(Data p) {
    details(p['name'], [
      _Bag(photoSession: photos, product: p),
      info(p['sku'], p['group']),
      if ((p['brand'] ?? '') != '') info('Thương hiệu', p['brand']),
      if (p['kg'] > 0) info('Quy cách', spec(p)),
      if (tab == 'Bán hàng')
        info(Line(p).benefit(buyer), money(Line(p).price(buyer)))
      else if (p['price'] != null)
        info(
          p['special'] == null ? 'Giá bán lẻ' : 'Giá chi nhánh',
          money(p['special'] ?? p['price']),
        ),
      for (final w in scope) info(state['warehouses'][w], stockLabel(p, w)),
      for (final b in list(
        'batches',
      ).where((b) => here(b) && b['sku'] == p['sku']))
        info(
          "Lô ${b['lot'] == '' ? 'chưa ghi' : b['lot']} · ${b['expiry']}",
          "${number.format(b['amount'])} ${p['kg'] > 0 ? 'kg' : p['unit']}",
        ),
    ]);
  }

  List<Widget> savedTickets() => [
    for (final t in list(
      'tickets',
    ).where((t) => here(t) && t['closed'] == null && t['cancelled'] != 1))
      Card(
        elevation: 0,
        color: Colors.white,
        child: ListTile(
          title: Text(
            "${t['kind'] == 'quote' ? 'Báo giá' : 'Đặt hàng'} ${t['id']}",
          ),
          subtitle: Text("${t['name']} · Cọc ${money(t['deposit'])}"),
          trailing: const _PhIcon(Icons.arrow_forward_ios, size: 16),
          onTap: () {
            Navigator.pop(context);
            openTicket(t);
          },
        ),
      ),
  ];
  void openTicket(Data t) {
    if (ticket?['id'] == t['id'] ||
        drafts.values.any((d) => d.ticketId == t['id'])) {
      change(() => notice = 'Phiếu đang được lập ở hóa đơn khác.');
      return;
    }
    final c = people.where((c) => c['id'] == t['customer']).firstOrNull;
    final items = <String, Line>{};
    for (final l in records(t['lines'])) {
      final p = list('products')
          .where((p) => p['sku'] == l['sku'] && p['active'] == 1)
          .firstOrNull;
      if (c == null ||
          p == null ||
          l['manual'] != null ||
          Line(p).price(c) != l['price']) {
        change(
          () => notice =
              'Giá đã thay đổi hoặc có giảm thủ công. Kiểm tra phiếu trên Web.',
        );
        return;
      }
      items[p['sku']] = Line(p, qty: l['qty'], unit: l['unit']);
    }
    if (cart.isNotEmpty || held != null) {
      if (drafts.length - (held == null ? 0 : 1) >= 11) {
        change(() => notice = 'Hãy hoàn tất một giỏ trước khi mở phiếu.');
        return;
      }
      switchBill(
        List.generate(
          12,
          (i) => i + 1,
        ).firstWhere((n) => n != bill && !drafts.containsKey(n)),
      );
    }
    change(() {
      reset();
      tab = 'Giỏ hàng';
      ticket = t;
      chooseCustomer(t['customer']);
      cart.addAll(items);
    });
  }

  Future<Data?> ask(
    String title,
    String detail, {
    String? amount,
    int initial = 0,
    String? note,
    String? Function(int, String)? validate,
    int? expected,
    String? action,
  }) async {
    int? value = initial;
    String reason = '';
    String? error;
    return showModalBottomSheet<Data>(
      context: context,
      isScrollControlled: true,
      useSafeArea: true,
      builder: (ctx) => StatefulBuilder(
        builder: (ctx, update) {
          void edit(String s) => update(() {
            value = unsigned(s);
            error = null;
          });
          final invalid = value == null ? 'Nhập số nguyên không âm' : null;
          return _EntrySheet(
            title,
            [
              Text(
                detail,
                style: const TextStyle(color: muted, fontSize: 15, height: 1.5),
              ),
              if (amount != null) ...[
                const SizedBox(height: 18),
                if (amount.contains('₫'))
                  _MoneyEntry(
                    amount,
                    edit,
                    initial: initial,
                    error: invalid,
                    large: true,
                  )
                else
                  TextFormField(
                    initialValue: number.format(initial),
                    textAlign: TextAlign.end,
                    style: strong.copyWith(fontSize: 20),
                    decoration: InputDecoration(
                      labelText: amount,
                      errorText: invalid,
                    ),
                    keyboardType: TextInputType.number,
                    inputFormatters: _integerFormatters,
                    onChanged: edit,
                  ),
                if (value != null && amount.contains('₫')) ...[
                  const SizedBox(height: 10),
                  paired(
                    expected == null ? 'Số tiền' : 'Chênh lệch',
                    money(value! - (expected ?? 0)),
                    style: priceStyle,
                  ),
                ],
              ],
              if (note != null)
                Padding(
                  padding: const EdgeInsets.only(top: 16),
                  child: TextField(
                    maxLength: 100,
                    decoration: InputDecoration(labelText: note),
                    onChanged: (s) => update(() {
                      reason = s.trim();
                      error = null;
                    }),
                  ),
                ),
              if (error != null)
                Semantics(
                  liveRegion: true,
                  child: Text(error!, style: const TextStyle(color: orange)),
                ),
            ],
            FilledButton(
              onPressed: value == null
                  ? null
                  : () {
                      final problem = validate?.call(value!, reason);
                      if (problem != null) {
                        update(() => error = problem);
                        return;
                      }
                      Navigator.pop(ctx, {'qty': value, 'reason': reason});
                    },
              child: Wrap(
                alignment: WrapAlignment.center,
                spacing: 5,
                children: [
                  const Text('Xác nhận'),
                  Text(action ?? title.toLowerCase().replaceAll('?', '')),
                ],
              ),
            ),
          );
        },
      ),
    );
  }

  Future<void> perform(Data action) async {
    if (!mounted || busy || stale || pending != null) return;
    if (state['stockLocked'] == true &&
        [
          'sell',
          'stockDraft',
          'stockDecision',
          'receive',
          'transfer',
          'purchase',
          'stockOpening',
          'return',
          'quote',
          'reserve',
          'deliver',
          'inspectBack',
        ].contains(action['type'])) {
      change(
        () => notice =
            'Tài khoản chưa có kho hoạt động. Liên hệ Giám đốc để cấp quyền.',
      );
      return;
    }
    pending = {
      'warehouse': warehouse,
      'epoch': state['epoch'],
      'key': newKey(),
      ...action,
    };
    await send();
  }

  Future<void> saveCart(bool reserve) async {
    final input = await ask(
      reserve ? 'Đặt hàng' : 'Lưu báo giá',
      "${buyer['name']} · ${money(total)}\nChưa trừ tồn.",
      amount: reserve ? 'Đặt cọc tiền mặt (₫)' : null,
      validate: (n, _) => n > total ? 'Tiền cọc vượt tổng đơn.' : null,
    );
    if (!mounted || input == null) return;
    if (input['qty'] > total) {
      change(() => notice = 'Tiền cọc vượt tổng đơn.');
      return;
    }
    await perform({
      'type': reserve ? 'reserve' : 'quote',
      'customer': customer,
      'customerRev': buyer['rev'],
      'policyRev': state['policy']['rev'],
      'tier': buyer['tier'],
      'total': total,
      'deposit': input['qty'],
      'lines': cart.values.map((l) => l.snapshot(buyer)).toList(),
    });
  }

  Widget reportHeading(int count) => Container(
    padding: const EdgeInsets.all(18),
    margin: const EdgeInsets.only(bottom: 12),
    decoration: BoxDecoration(
      color: blue,
      borderRadius: BorderRadius.circular(16),
    ),
    child: Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Text(
          state['warehouses'][warehouse],
          style: const TextStyle(
            color: Colors.white,
            fontWeight: FontWeight.bold,
            fontSize: 20,
          ),
        ),
        Text(
          '${number.format(count)} đơn bán từ đầu sổ',
          style: const TextStyle(color: Colors.white),
        ),
        const SizedBox(height: 12),
        Text(
          "${number.format(list('products').where((p) => p['active'] == 1 && state['stock'][warehouse][p['sku']] <= (p['low'] ?? 0)).length)} mã sắp hết hàng",
          style: const TextStyle(color: Colors.white),
        ),
      ],
    ),
  );

  Widget menuSection(
    String title,
    List<(IconData, String, VoidCallback?)> links,
  ) {
    if (links.isEmpty) return const SizedBox.shrink();
    return group([
      Text(title, style: strong),
      const SizedBox(height: 8),
      LayoutBuilder(
        builder: (ctx, box) {
          final columns =
              box.maxWidth < 290 || MediaQuery.textScalerOf(ctx).scale(14) > 18
              ? 1
              : 2;
          return Wrap(
            runSpacing: 4,
            children: [
              for (final (icon, label, action) in links)
                SizedBox(
                  width: box.maxWidth / columns,
                  child: InkWell(
                    onTap: action,
                    borderRadius: BorderRadius.circular(10),
                    child: ConstrainedBox(
                      constraints: const BoxConstraints(minHeight: 50),
                      child: Row(
                        children: [
                          _PhIcon(
                            icon,
                            color: action == null ? muted : blue,
                            size: 23,
                          ),
                          const SizedBox(width: 10),
                          Expanded(
                            child: Text(
                              label,
                              style: TextStyle(
                                color: action == null ? muted : ink,
                                fontWeight: FontWeight.w500,
                                fontSize: 15,
                              ),
                            ),
                          ),
                          const SizedBox(width: 6),
                        ],
                      ),
                    ),
                  ),
                ),
            ],
          );
        },
      ),
    ]);
  }

  Widget operations() {
    final shift = list('shifts')
        .where(
          (r) =>
              here(r) &&
              r['actor'] == state['user']['login'] &&
              r['closed'] == null,
        )
        .firstOrNull;
    final incoming = list('transfers')
        .where(
          (t) =>
              t['to'] == warehouse &&
              t['received'] == false &&
              t['cancelled'] == 0,
        )
        .toList();
    final role = _roleNames[state['user']['role']];
    final label = state['user']['name'] ?? state['user']['login'] ?? 'Thái Sơn';
    final blocks = <Widget>[
      group([
        Row(
          children: [
            const CircleAvatar(
              backgroundColor: Colors.white,
              backgroundImage: AssetImage('assets/horse.png'),
            ),
            const SizedBox(width: 12),
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(label, style: strong),
                  if (role != null && role != label)
                    Text(role, style: secondary),
                ],
              ),
            ),
            Flexible(child: warehouseButton()),
          ],
        ),
      ]),
      if (limitedCashier && (state['actions'] as List).isEmpty)
        const Text('Chưa có thao tác được cấp. Vui lòng liên hệ Giám đốc.'),
      if (hasDrafts)
        const Padding(
          padding: EdgeInsets.only(top: 12),
          child: Text(
            'Hoàn thành đơn đang lập trước khi ghi phiếu.',
            style: secondary,
          ),
        ),
      menuSection('Bán hàng và đại lý', [
        if (!limitedCashier && people.isNotEmpty)
          (Icons.people_outline, 'Đại lý', () => switchTab('Khách')),
        if (selling)
          (Icons.article_outlined, 'Đơn đặt và báo giá', showTickets),
        if (can(shift == null ? 'openShift' : 'closeShift'))
          (
            Icons.point_of_sale_outlined,
            shift == null ? 'Mở ca' : 'Kết ca',
            hasDrafts ? null : () => changeShift(shift),
          ),
      ]),
      menuSection('Kho và giao nhận', [
        if (shipping)
          (
            Icons.local_shipping_outlined,
            'Giao hàng và COD',
            hasDrafts ? null : openShipments,
          ),
        if (can('stockDraft'))
          (Icons.assignment_add, 'Lập phiếu', hasDrafts ? null : makeSlip),
        if (can('transfer'))
          (
            Icons.compare_arrows,
            'Chuyển kho',
            hasDrafts ? null : transferStock,
          ),
        if (can('receive'))
          (
            Icons.move_to_inbox_outlined,
            'Nhận hàng (${number.format(incoming.length)})',
            hasDrafts ? null : () => receiveStock(incoming),
          ),
      ]),
      if (state.containsKey('stockLocked')) officeMenu(),
      menuSection('Chấm công và máy in', [
        if (myStaff != null && can('clock'))
          (
            Icons.schedule,
            openSession == null
                ? 'Chấm công vào'
                : 'Chấm công ra · vào lúc ${_clock(openSession!['start'])}',
            hasDrafts ? null : clockToggle,
          ),
        if (myStaff != null)
          (Icons.badge_outlined, 'Công và lương của tôi', myWork),
        (Icons.print_outlined, 'Máy in Bluetooth', printerSetup),
        (Icons.receipt_long_outlined, 'In thử', printTest),
      ]),
      menuSection('Quản lý', [
        if (can('report'))
          (Icons.analytics_outlined, 'Báo cáo', () => switchTab('Báo cáo')),
        if (can('report')) (Icons.trending_up, 'Báo cáo lãi lỗ', profitLoss),
        if (can('setting'))
          (
            Icons.qr_code_2,
            'Tài khoản chuyển khoản (QR)',
            hasDrafts ? null : setupBankQr,
          ),
        if (can('cash'))
          (
            Icons.account_balance_wallet_outlined,
            'Thu chi',
            hasDrafts ? null : cashEntry,
          ),
        if (can('users'))
          (
            Icons.manage_accounts_outlined,
            'Phân quyền nhân viên',
            hasDrafts ? null : staffAccess,
          ),
      ]),
      if (can('stockDraft') || can('stockDecision')) group(stockSlips()),
    ];
    return Column(
      children: [
        header('Khác'),
        Expanded(
          child: ListView(
            padding: const EdgeInsets.fromLTRB(12, 0, 12, 20),
            children: [
              Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: blocks,
              ),
            ],
          ),
        ),
      ],
    );
  }

  Future<void> changeShift(Data? shift) async {
    final input = await ask(
      shift == null ? 'Mở ca' : 'Chốt ca',
      "${state['warehouses'][warehouse]}${shift == null ? '' : ' · Theo sổ ${money(shift['expected'])}'}",
      amount: 'Tiền mặt thực tế (₫)',
      note: shift == null ? null : 'Lý do khi chênh lệch',
      expected: shift?['expected'],
      validate: (n, r) => shift != null && n != shift['expected'] && r.isEmpty
          ? 'Cần ghi lý do chênh lệch khi kết ca.'
          : null,
    );
    if (input == null || !mounted) return;
    if (shift != null &&
        input['qty'] != shift['expected'] &&
        input['reason'] == '') {
      change(() => notice = 'Cần ghi lý do chênh lệch khi kết ca.');
      return;
    }
    await perform(
      shift == null
          ? {'type': 'openShift', 'initial': input['qty']}
          : {
              'type': 'closeShift',
              'ref': shift['id'],
              'actual': input['qty'],
              'expected': shift['expected'],
              'reason': input['reason'],
            },
    );
  }

  Future<void> cashEntry() async {
    const directions = {'in': 'Phiếu thu', 'out': 'Phiếu chi'};
    final types = list('cashTypes')
        .where((t) => t['active'] == 1 && t['system'] != 1)
        .toList();
    String? dir, category;
    if (types.isEmpty) {
      dir = await choose(context, 'Thu chi tiền mặt', directions, '');
    } else {
      category = await choose(context, 'Nhóm thu chi', {
        for (final t in types)
          t['id']: "${t['direction'] == 'in' ? 'Thu' : 'Chi'} · ${t['name']}",
      }, '');
      dir = types.where((t) => t['id'] == category).firstOrNull?['direction'];
    }
    if (!mounted || dir == null) return;
    final input = await ask(
      directions[dir]!,
      "${state['warehouses'][warehouse]} · Tiền mặt\nPhiếu này không cấn trừ công nợ.",
      amount: 'Số tiền (₫)',
      note: 'Lý do',
      validate: (n, r) =>
          n <= 0 || r.isEmpty ? 'Nhập số tiền dương và lý do thu chi.' : null,
    );
    if (!mounted || input == null) return;
    if (input['qty'] <= 0 || input['reason'] == '') {
      change(() => notice = 'Nhập số tiền dương và lý do thu chi.');
      return;
    }
    await perform({
      'type': 'cash',
      'direction': dir,
      'category': ?category,
      'paid': input['qty'],
      'reason': input['reason'],
    });
  }

  Future<void> receiveStock(List<Data> rows) async {
    if (rows.isEmpty) {
      await details('Nhận hàng', [empty('Không còn phiếu chờ nhận')]);
      return;
    }
    final ref = await choose(context, 'Chờ nhận tại kho', {
      for (final t in rows)
        t['id']:
            "${t['id']} · ${t['sku']} · Còn ${number.format(t['qty'] - t['accepted'])} ${t['unit']}",
    }, '');
    if (ref == null || !mounted) return;
    final t = rows.firstWhere((e) => e['id'] == ref);
    final int left = t['qty'] - t['accepted'];
    final input = await ask(
      'Nhận hàng',
      "$ref · ${t['sku']} · ${number.format(left)} ${t['unit']}\n${state['warehouses'][t['warehouse']]} → ${state['warehouses'][warehouse]}",
      amount: 'Số thực nhận',
      initial: left,
      note: 'Lý do nếu nhận thiếu',
      validate: (n, r) => n < 1 || n > left || n < left && r.isEmpty
          ? 'Kiểm tra số thực nhận và ghi lý do nếu nhận thiếu.'
          : null,
    );
    if (input == null || !mounted) return;
    if (input['qty'] < 1 ||
        input['qty'] > left ||
        input['qty'] < left && input['reason'] == '') {
      change(
        () => notice = 'Kiểm tra số thực nhận và ghi lý do nếu nhận thiếu.',
      );
      return;
    }
    await perform({
      'type': 'receive',
      'ref': ref,
      'before': t['accepted'],
      ...input,
    });
  }

  Future<void> transferStock() async {
    final targets = Map<String, String>.from(state['warehouses'])
      ..remove(warehouse);
    final products = list('products')
        .where((p) => p['active'] == 1 && stock(p) > 0);
    if (targets.isEmpty || products.isEmpty) {
      change(
        () => notice = targets.isEmpty
            ? 'Chưa có kho nhận.'
            : 'Không có hàng còn tồn.',
      );
      return;
    }
    final to = await choose(context, 'Kho nhận', targets, '');
    if (to == null || !mounted) return;
    final sku = await choose(context, 'Chọn hàng chuyển', {
      for (final p in products)
        p['sku']: "${p['sku']} · ${p['name']} · ${stockLabel(p, warehouse)}",
    }, '');
    if (sku == null || !mounted) return;
    final p = products.firstWhere((e) => e['sku'] == sku);
    final factors = units(p);
    final unit = factors.length == 1
        ? factors.keys.first
        : await choose(context, 'Đơn vị chuyển', {
            for (final u in factors.keys) u: u,
          }, p['unit']);
    if (unit == null || !mounted) return;
    final lots = list('batches').where(
      (b) => here(b) && b['sku'] == sku && b['amount'] > 0 && b['lot'] != '',
    );
    final lot = lots.isEmpty
        ? ''
        : await choose(context, 'Xuất theo lô', {
            '': 'Ưu tiên hạn gần',
            for (final b in lots)
              b['lot']: "${b['lot']} · ${b['expiry'] ?? ''}",
          }, '');
    if (lot == null || !mounted) return;
    final input = await ask(
      'Xác nhận chuyển kho',
      "${state['warehouses'][warehouse]} → ${targets[to]}\n$sku · ${p['name']}\n${lot == '' ? 'Ưu tiên hạn gần' : 'Lô $lot'}\nXác nhận sẽ trừ tồn kho xuất.",
      amount: 'Số lượng ($unit)',
      initial: 1,
      action: 'chuyển kho',
      validate: (n, _) => n < 1 || n > 10000000 || n * factors[unit]! > stock(p)
          ? 'Số lượng chuyển không hợp lệ hoặc vượt tồn.'
          : null,
    );
    if (input == null || !mounted) return;
    final int n = input['qty'];
    if (n < 1 || n > 10000000 || n * factors[unit]! > stock(p)) {
      change(() => notice = 'Số lượng chuyển không hợp lệ hoặc vượt tồn.');
      return;
    }
    await perform({
      'type': 'transfer',
      'sku': sku,
      'unit': unit,
      'to': to,
      'qty': n,
      'lot': lot,
    });
  }
}
