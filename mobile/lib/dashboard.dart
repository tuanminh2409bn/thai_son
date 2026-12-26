part of 'main.dart';

String dayOf(DateTime date) => date.toIso8601String().substring(0, 10);
DateTime vietnamTime(String stamp) =>
    DateTime.parse(stamp).toUtc().add(const Duration(hours: 7));
String calendar(String date) => date.split('-').reversed.join('/');
const periods = [
  'Hôm nay',
  '7 ngày qua',
  '30 ngày qua',
  'Tháng này',
  'Tháng trước',
];
(String, String) range(String day, String period) {
  final end = DateTime.parse('${day}T00:00:00Z');
  final first = DateTime.utc(end.year, end.month);
  return switch (period) {
    'Hôm nay' => (day, day),
    '7 ngày qua' => (dayOf(end.subtract(const Duration(days: 6))), day),
    '30 ngày qua' => (dayOf(end.subtract(const Duration(days: 29))), day),
    'Tháng này' => (dayOf(first), day),
    'Tháng trước' => (
      dayOf(DateTime.utc(end.year, end.month - 1)),
      dayOf(first.subtract(const Duration(days: 1))),
    ),
    _ => ('', ''),
  };
}

// Match public/reports.js. Returns belong to the posting day, not the original sale.
class _Report {
  int count = 0, net = 0, returns = 0, flow = 0;
  bool complete = true;
  final daily = <String, int>{};
  _Report(
    Iterable<Data> orders,
    Iterable<Data> events,
    String from,
    String to,
  ) {
    final sales = {
      for (final o in orders)
        if (o['opening'] == 0) o['id']: o['total'],
    };
    if (from != '') {
      for (
        var day = DateTime.parse('${from}T00:00:00Z');
        dayOf(day).compareTo(to) <= 0;
        day = day.add(const Duration(days: 1))
      ) {
        daily[dayOf(day)] = 0;
      }
    }
    for (final e in events) {
      if (e['time'] == null) {
        complete = false;
        continue;
      }
      final d = dayOf(vietnamTime(e['time']));
      if (from != '' && !daily.containsKey(d)) continue;
      flow += (e['amount'] ?? 0) as int;
      final type = e['type'];
      if (!['sell', 'return', 'exchange', 'quickReturn'].contains(type)) {
        continue;
      }
      final sale = type == 'sell';
      final int? value = sale ? sales[e['id']] : e['credit'] ?? sales[e['ref']];
      if (value == null ||
          (!sale && type != 'quickReturn' && !sales.containsKey(e['ref']))) {
        complete = false;
        continue;
      }
      if (sale) {
        count++;
      } else {
        returns += value;
      }
      final change = sale ? value : -value;
      net += change;
      daily[d] = (daily[d] ?? 0) + change;
      if (net.abs() > 9007199254740991 || flow.abs() > 9007199254740991) {
        complete = false;
      }
    }
  }
}

extension _Dashboard on _CounterState {
  int debt(String kind) =>
      list(kind).where(here).fold<int>(0, (s, d) => s + (d['due'] as int));
  List<Widget> accountTotals() {
    final report = _Report(
      list('orders').where(here),
      list('events').where(here),
      '',
      '',
    );
    return [
      group([
        const Text('Từ đầu sổ', style: strong),
        if (report.complete) ...[
          info('Doanh thu thuần', money(report.net)),
          info('Thu trừ chi', money(report.flow)),
        ] else
          const Text('Thiếu dữ liệu đối chiếu. Hãy làm mới.'),
        info('Phải thu hiện tại', money(debt('orders'))),
        info('Phải trả hiện tại', money(debt('purchases'))),
      ]),
    ];
  }

  Widget chart(Map<String, int> daily) {
    final high = daily.values.fold<int>(0, (a, b) => a > b ? a : b);
    final low = daily.values.fold<int>(0, (a, b) => a < b ? a : b);
    if (high == low) return empty('Chưa có doanh thu thuần trong kỳ.');
    const height = 112.0;
    final zero = height * high / (high - low);
    final dates = daily.keys.toList()..sort();
    return group([
      InkWell(
        onTap: () => details('Doanh thu thuần', [
          for (final d in dates) info(calendar(d), money(daily[d]!)),
        ]),
        child: Padding(
          padding: const EdgeInsets.only(bottom: 12),
          child: Row(
            children: [
              Expanded(
                child: Text(
                  period == 'Hôm nay' || period == '7 ngày qua'
                      ? 'Doanh thu 7 ngày qua'
                      : 'Doanh thu theo ngày',
                  style: strong,
                ),
              ),
              const _PhIcon(Icons.chevron_right),
            ],
          ),
        ),
      ),
      LayoutBuilder(
        builder: (context, size) => SingleChildScrollView(
          scrollDirection: Axis.horizontal,
          reverse: true,
          child: Row(
            children: [
              for (final d in dates)
                Builder(
                  builder: (context) {
                    final n = daily[d]!;
                    final h = height * n.abs() / (high - low);
                    final w = (size.maxWidth / dates.length).clamp(
                      MediaQuery.textScalerOf(context).scale(42),
                      size.maxWidth,
                    );
                    return Tooltip(
                      message: '${calendar(d)} · ${money(n)}',
                      child: SizedBox(
                        width: w,
                        child: Column(
                          children: [
                            SizedBox(
                              height: height + 2,
                              child: Stack(
                                alignment: Alignment.topCenter,
                                children: [
                                  for (final y in [
                                    0.0,
                                    height / 2,
                                    height,
                                    zero,
                                  ])
                                    Positioned(
                                      top: y,
                                      left: 0,
                                      right: 0,
                                      child: Divider(
                                        color: y == zero ? muted : backdrop,
                                      ),
                                    ),
                                  Positioned(
                                    top: n < 0 ? zero : zero - h,
                                    child: Container(
                                      height: h,
                                      width: 22,
                                      decoration: BoxDecoration(
                                        color: n < 0
                                            ? orange
                                            : d == dates.last
                                            ? blue
                                            : const Color(0xff89b8ff),
                                        borderRadius: BorderRadius.circular(4),
                                      ),
                                    ),
                                  ),
                                ],
                              ),
                            ),
                            const SizedBox(height: 6),
                            Text(
                              calendar(d).substring(0, 5),
                              style: secondary.copyWith(fontSize: 12),
                            ),
                          ],
                        ),
                      ),
                    );
                  },
                ),
            ],
          ),
        ),
      ),
    ]);
  }

  Widget overview() {
    final String? day = state['businessDate'];
    final (from, to) = day == null ? ('', '') : range(day, period);
    final events = list('events').where(here);
    final docs = list('orders').where(here);
    final r = _Report(docs, events, from, to);
    final week = day == null || period != 'Hôm nay'
        ? r
        : _Report(docs, events, range(day, '7 ngày qua').$1, day);
    final shortcuts = <String, (IconData, VoidCallback)>{
      if (selling)
        'Bán hàng': (Icons.shopping_bag_outlined, () => switchTab('Bán hàng')),
      if (people.isNotEmpty)
        'Đại lý': (Icons.people_outline, () => switchTab('Khách')),
      if (shipping && !hasDrafts)
        'Giao hàng': (Icons.local_shipping_outlined, openShipments),
      'Báo cáo': (Icons.analytics_outlined, () => switchTab('Báo cáo')),
    };
    return Column(
      children: [
        header(
          'Thái Sơn',
          extra: [
            IconButton(
              tooltip: 'Tài khoản',
              onPressed: () => switchTab('Khác'),
              icon: const _PhIcon(Icons.person_outline),
            ),
          ],
        ),
        Expanded(
          child: RefreshIndicator(
            onRefresh: refresh,
            child: ListView(
              physics: const AlwaysScrollableScrollPhysics(),
              children: [
                Container(
                  color: Colors.white,
                  padding: const EdgeInsets.fromLTRB(16, 0, 16, 8),
                  child: Wrap(
                    spacing: 8,
                    children: [
                      pill(
                        day == null ? 'Từ đầu sổ' : period,
                        day == null
                            ? null
                            : () async {
                                final next = await choose(
                                  context,
                                  'Kỳ báo cáo',
                                  {for (final s in periods) s: s},
                                  period,
                                );
                                if (mounted && next != null) {
                                  change(() => period = next);
                                }
                              },
                        active: true,
                      ),
                      warehouseButton(),
                    ],
                  ),
                ),
                group([
                  const Text('Doanh thu thuần', style: strong),
                  if (r.complete) ...[
                    Text(
                      "${number.format(r.count)} hóa đơn${day == null ? '' : ' · ${calendar(from)}${from == to ? '' : ' – ${calendar(to)}'}'}",
                      style: secondary,
                    ),
                    const SizedBox(height: 8),
                    Text(
                      money(r.net),
                      style: priceStyle.copyWith(fontSize: 29),
                    ),
                    const SizedBox(height: 12),
                    const Divider(),
                    if (r.returns != 0) info('Trả hàng', money(r.returns)),
                    info('Thu trừ chi', money(r.flow)),
                  ] else
                    const Text('Thiếu dữ liệu đối chiếu. Hãy làm mới.'),
                  info('Phải thu hiện tại', money(debt('orders'))),
                  info('Phải trả hiện tại', money(debt('purchases'))),
                ]),
                group([
                  LayoutBuilder(
                    builder: (context, box) => Wrap(
                      children: [
                        for (final e in shortcuts.entries)
                          SizedBox(
                            width:
                                box.maxWidth /
                                (MediaQuery.textScalerOf(context).scale(14) > 18
                                    ? 2
                                    : shortcuts.length),
                            child: InkWell(
                              onTap: e.value.$2,
                              child: Column(
                                children: [
                                  _shortcut(e.value.$1),
                                  const SizedBox(height: 6),
                                  Text(
                                    e.key,
                                    textAlign: TextAlign.center,
                                    style: secondary.copyWith(
                                      color: ink,
                                      fontSize: 13,
                                    ),
                                  ),
                                ],
                              ),
                            ),
                          ),
                      ],
                    ),
                  ),
                ], padding: 12),
                if (week.complete && day != null) chart(week.daily),
                if (shipping) shippingTile(),
                ListTile(
                  leading: const _PhIcon(Icons.inventory_2_outlined),
                  title: const Text('Hàng sắp hết'),
                  trailing: Text(
                    "${number.format(list('products').where((p) => p['active'] == 1 && state['stock'][warehouse][p['sku']] <= (p['low'] ?? 0)).length)} mã",
                  ),
                ),
              ],
            ),
          ),
        ),
      ],
    );
  }
}

Widget _shortcut(IconData icon) {
  final color = switch (icon) {
    Icons.people_outline => const Color(0xff7144d2),
    Icons.local_shipping_outlined => const Color(0xff008673),
    Icons.analytics_outlined => const Color(0xffc45a08),
    _ => blue,
  };
  return Container(
    padding: const EdgeInsets.all(9),
    decoration: BoxDecoration(
      color: color.withValues(alpha: .10),
      borderRadius: BorderRadius.circular(13),
    ),
    child: _PhIcon(icon, size: 26, color: color),
  );
}
