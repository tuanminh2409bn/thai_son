part of 'main.dart';

String _contactKey(String value) => value
    .toLowerCase()
    .trim()
    .replaceAll(RegExp('[áàảãạăắằẳẵặâấầẩẫậ]'), 'a')
    .replaceAll(RegExp('[éèẻẽẹêếềểễệ]'), 'e')
    .replaceAll(RegExp('[íìỉĩị]'), 'i')
    .replaceAll(RegExp('[óòỏõọôốồổỗộơớờởỡợ]'), 'o')
    .replaceAll(RegExp('[úùủũụưứừửữự]'), 'u')
    .replaceAll(RegExp('[ýỳỷỹỵ]'), 'y')
    .replaceAll('đ', 'd');
bool _matchesDealer(Data p, String term) =>
    _contactKey("${p['id']} ${p['name']} ${p['phone'] ?? ''}")
        .contains(_contactKey(term));

extension _Dealers on _CounterState {
  bool get showDebt =>
      invoices && (can('report') || can('sell') || can('collect'));
  Widget dealerRow(
    Data p,
    VoidCallback tap, {
    int? balance,
    bool overdue = false,
    bool picking = false,
  }) {
    final name = p['name'] as String;
    final initials = name
        .split(' ')
        .where((s) => s.isNotEmpty)
        .toList()
        .reversed
        .take(2)
        .toList()
        .reversed
        .map((s) => s.characters.first)
        .join()
        .toUpperCase();
    final color = overdue ? orange : ink;
    return InkWell(
      onTap: tap,
      child: Padding(
        padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 14),
        child: Row(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            ExcludeSemantics(
              child: CircleAvatar(
                backgroundColor: tint,
                foregroundColor: blue,
                child: Text(
                  initials,
                  style: strong.copyWith(color: blue, fontSize: 14),
                  textScaler: TextScaler.noScaling,
                ),
              ),
            ),
            const SizedBox(width: 12),
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Wrap(
                    alignment: WrapAlignment.spaceBetween,
                    spacing: 10,
                    runSpacing: 4,
                    children: [
                      Text(name, style: strong),
                      if (balance != null && balance > 0)
                        Text(
                          money(balance),
                          style: priceStyle.copyWith(color: color),
                        ),
                    ],
                  ),
                  const SizedBox(height: 4),
                  Text(
                    "${p['id']} · ${p['tier']} · ${p['discount']}%",
                    style: secondary,
                  ),
                  if (!picking && (p['phone'] ?? '') != '')
                    Text(p['phone'], style: secondary),
                  if (overdue)
                    Text(
                      'Có nợ quá hạn',
                      style: secondary.copyWith(
                        color: orange,
                        fontWeight: FontWeight.w600,
                      ),
                    ),
                ],
              ),
            ),
            if (picking && p['id'] == customer)
              const _PhIcon(Icons.check_circle, color: blue)
            else if (!picking && selling && held == null && ticket == null)
              IconButton(
                tooltip: 'Chọn khách',
                icon: const _PhIcon(
                  Icons.add_shopping_cart_outlined,
                  color: blue,
                ),
                onPressed: () {
                  chooseCustomer(p['id']);
                  switchTab('Bán hàng');
                },
              )
            else if (!picking)
              const _PhIcon(Icons.chevron_right, color: muted),
          ],
        ),
      ),
    );
  }

  Widget contacts() {
    final balances = <String, int>{}, late = <String>{};
    if (showDebt) {
      for (final d in list('orders').where(here)) {
        if (d['due'] <= 0 || d['customer'] == null) continue;
        final id = d['customer'] as String;
        balances[id] = (balances[id] ?? 0) + (d['due'] as int);
        if (_overdue(d) > 0) late.add(id);
      }
    }
    final all = people;
    final filtered = all
        .where(
          (p) =>
              _matchesDealer(p, query) &&
              (dealerTier == '' || p['tier'] == dealerTier) &&
              switch (debtFilter) {
                'Quá hạn' => late.contains(p['id']),
                'Còn nợ' => balances.containsKey(p['id']),
                _ => true,
              },
        )
        .toList();
    final amount = filtered.fold<int>(
      0,
      (n, p) => n + (balances[p['id']] ?? 0),
    );
    return ListView.builder(
      key: PageStorageKey((generation, warehouse, dealerTier, debtFilter)),
      padding: const EdgeInsets.only(bottom: 20),
      itemCount: filtered.length + 1,
      itemBuilder: (_, index) {
        if (index > 0) {
          final p = filtered[index - 1];
          return Material(
            color: Colors.white,
            child: Column(
              children: [
                dealerRow(
                  p,
                  () => clientSheet(p),
                  balance: balances[p['id']],
                  overdue: late.contains(p['id']),
                ),
                const Divider(indent: 68),
              ],
            ),
          );
        }
        return Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            header('Đại lý', back: 'Khác'),
            Container(
              color: Colors.white,
              padding: const EdgeInsets.fromLTRB(16, 4, 16, 8),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  searchBox(
                    'Tên, mã hoặc điện thoại',
                    (v) => change(() => query = v),
                    controller: dealerSearch,
                  ),
                  const SizedBox(height: 6),
                  Wrap(
                    spacing: 6,
                    children: [
                      pill(
                        dealerTier == '' ? 'Tất cả hạng' : dealerTier,
                        () async {
                          final tier = await choose(context, 'Hạng đại lý', {
                            '': 'Tất cả hạng',
                            for (final p in all) p['tier']: p['tier'],
                          }, dealerTier);
                          if (mounted && tier != null) {
                            change(() => dealerTier = tier);
                          }
                        },
                        active: true,
                      ),
                      warehouseButton(),
                      if (showDebt)
                        pill(
                          debtFilter == '' ? 'Công nợ' : debtFilter,
                          () async {
                            final filter = await choose(
                              context,
                              'Lọc công nợ',
                              {
                                '': 'Tất cả',
                                'Còn nợ': 'Còn nợ',
                                'Quá hạn': 'Quá hạn',
                              },
                              debtFilter,
                            );
                            if (mounted && filter != null) {
                              change(() => debtFilter = filter);
                            }
                          },
                          active: debtFilter != '',
                        ),
                    ],
                  ),
                ],
              ),
            ),
            Padding(
              padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 12),
              child: Wrap(
                alignment: WrapAlignment.spaceBetween,
                spacing: 8,
                children: [
                  Text(
                    '${number.format(filtered.length)} khách hàng',
                    style: secondary,
                  ),
                  if (showDebt) Text('Còn nợ ${money(amount)}', style: strong),
                ],
              ),
            ),
            if (filtered.isEmpty) empty('Không có khách hàng phù hợp'),
          ],
        );
      },
    );
  }

  int _overdue(Data d) {
    if (state['businessDate'] == null || d['dueDate'] == null) return 0;
    final diff = DateTime.parse("${state['businessDate']}T00:00:00Z")
        .difference(DateTime.parse("${d['dueDate']}T00:00:00Z"))
        .inDays;
    return diff > 0 ? diff : 0;
  }

  void clientSheet(Data p) {
    final credit = creditFor(p['id']);
    final docs = list('orders')
        .where((o) => here(o) && o['customer'] == p['id'])
        .toList();
    final outstanding = docs.where((o) => o['due'] > 0).toList();
    details(p['name'], [
      info('Mã khách', p['id']),
      if ((p['phone'] ?? '') != '') info('Điện thoại', p['phone']),
      info('Hạng', p['tier']),
      info('Chiết khấu theo hạng', "${p['discount']}%"),
      info('Điểm', number.format(p['points'] ?? 0)),
      for (final e in (p['prices'] as Map).entries)
        info('Giá riêng · ${e.key}', money(e.value)),
      for (final e in ((p['groups'] ?? {}) as Map).entries)
        info(e.key, '${e.value}%'),
      if (showDebt) ...[
        const Divider(),
        const SizedBox(height: 12),
        Text(state['warehouses'][warehouse], style: strong),
        info(
          'Hạn mức',
          credit.rule == null
              ? 'Chưa thiết lập'
              : credit.rule!['active'] == false
              ? 'Tạm tắt'
              : money(credit.rule!['limit']),
        ),
        if (credit.rule?['days'] != null && credit.rule?['active'] == true)
          info('Kỳ hạn', "${number.format(credit.rule!['days'])} ngày"),
        info('Còn nợ tại kho', money(credit.balance)),
        info('Đã quá hạn', money(credit.late)),
        for (final d in outstanding) ...[
          const Divider(),
          ListTile(
            contentPadding: EdgeInsets.zero,
            title: Text(d['id'], style: strong),
            subtitle: Text(
              "${money(d['due'])} · ${d['dueDate'] == null
                  ? 'Chưa có hạn'
                  : _overdue(d) > 0
                  ? 'Quá hạn ${number.format(_overdue(d))} ngày'
                  : 'Hạn ${calendar(d['dueDate'])}'}\n${_age(d)}",
            ),
            onTap: () => orderSheet(d),
          ),
          if (can('collect')) _collection(d),
        ],
      ],
      if (invoices)
        for (final d in docs.where((o) => !showDebt || o['due'] == 0))
          ListTile(
            title: Text(d['id']),
            subtitle: Text(money(d['net'])),
            onTap: () => orderSheet(d),
          ),
    ]);
  }

  String _age(Data d) {
    if (state['businessDate'] == null || d['dueDate'] == null) {
      return 'Chưa có kỳ hạn';
    }
    final age = _overdue(d);
    return switch (age) {
      0 =>
        d['dueDate'] == state['businessDate']
            ? 'Đến hạn hôm nay'
            : 'Chưa đến hạn',
      <= 30 => 'Quá hạn 1–30 ngày',
      <= 60 => 'Quá hạn 31–60 ngày',
      <= 90 => 'Quá hạn 61–90 ngày',
      _ => 'Quá hạn trên 90 ngày',
    };
  }

  Widget _collection(Data d) {
    final delivery = deliveryFor(d);
    if (delivery != null && (delivery['stage'] != 2 || _left(delivery) > 0)) {
      return const Text(
        'Cần hoàn tất giao hàng và đối soát COD trước khi thu nợ.',
        style: secondary,
      );
    }
    return OutlinedButton.icon(
      icon: const _PhIcon(Icons.payments_outlined),
      label: Text("Thu nợ ${d['id']}"),
      onPressed: hasDrafts
          ? null
          : () async {
              Navigator.pop(context);
              final result = await ask(
                'Thu nợ tiền mặt',
                "${d['name']} · ${d['id']}\nCòn nợ ${money(d['due'])}",
                amount: 'Thực thu (₫)',
                initial: d['due'],
                validate: (n, _) => n < 1 || n > d['due']
                    ? 'Số thu phải lớn hơn 0 và không vượt số nợ.'
                    : null,
              );
              if (result == null || !mounted) return;
              if (result['qty'] < 1 || result['qty'] > d['due']) {
                change(
                  () => notice = 'Số thu phải lớn hơn 0 và không vượt số nợ.',
                );
                return;
              }
              await perform({
                'type': 'collect',
                'ref': d['id'],
                'before': d['due'],
                'paid': result['qty'],
              });
            },
    );
  }
}
