part of 'main.dart';

String _status(Data o) => o['returned'] == true
    ? 'Đã trả hàng'
    : o['opening'] == 1
    ? 'Đầu kỳ'
    : o['due'] > 0
    ? 'Còn nợ'
    : 'Đã thanh toán';
String _day(Data o) =>
    o['issued'] == null ? '' : dayOf(vietnamTime(o['issued']));
String _time(Data o) => o['issued'] == null
    ? ''
    : DateFormat('HH:mm').format(vietnamTime(o['issued']));
Widget _tag(String text, Color color) => Container(
  padding: const EdgeInsets.symmetric(vertical: 4, horizontal: 8),
  decoration: BoxDecoration(
    color: color.withAlpha(19),
    borderRadius: BorderRadius.circular(7),
  ),
  child: Text(
    text,
    style: TextStyle(fontWeight: FontWeight.w600, fontSize: 13, color: color),
  ),
);

extension _Documents on _CounterState {
  Data? deliveryFor(Data o) =>
      list('delivery').where((d) => here(d) && d['id'] == o['id']).firstOrNull;
  void orderSheet(Data doc, {Data? detail}) {
    final delivery = detail == null ? deliveryFor(doc) : detail['delivery'];
    final events = (detail == null ? list('events') : records(detail['events']))
        .where(here);
    final sale = events.where((e) => e['id'] == doc['id']).firstOrNull;
    details(doc['id'], [
      info('Khách hàng', doc['name']),
      if (doc['issued'] != null)
        info('Thời gian', '${_time(doc)} · ${calendar(_day(doc))}'),
      if (sale?['actor'] != null) info('Người lập', sale!['actor']),
      info('Trạng thái', _status(doc)),
      if (delivery != null) ...[
        info('Giao hàng', _stages[delivery['stage']]),
        if (delivery['run'] != null) info('Chuyến', delivery['run']),
        if (delivery['cod'] != null)
          info(
            'COD đã thu / dự kiến',
            "${money(delivery['settled'])} / ${money(delivery['cod'])}",
          ),
      ],
      const Divider(),
      for (final l in records(doc['lines'])) ...[
        Text("${l['sku']} · ${l['name']}", style: strong),
        info(
          "${number.format(l['qty'])} ${l['unit']} · ${l['policy']}",
          money(l['subtotal']),
        ),
        if (l['price'] != null)
          info(
            l['kg'] != null && l['kg'] > 1
                ? "Đơn giá / ${number.format(l['kg'])} kg"
                : 'Đơn giá theo quy cách',
            money(l['price']),
          ),
        if ((l['returnedQty'] ?? 0) > 0)
          info('Đã trả', "${number.format(l['returnedQty'])} ${l['unit']}"),
      ],
      const Divider(),
      info('Tổng ban đầu', money(doc['total'])),
      info('Đã trả hàng', money(doc['credited'])),
      info('Sau trả hàng', money(doc['net'])),
      if ((sale?['deposit'] ?? 0) > 0) info('Đã cọc', money(sale!['deposit'])),
      if (can('report'))
        for (final e
            in events
                .where(
                  (e) =>
                      e['id'] == doc['id'] ||
                      e['ref'] == doc['id'] ||
                      e['type'] == 'allocate',
                )
                .toList()
                .reversed) ...[
          if (e['type'] == 'allocate') ...[
            for (final split in records(
              e['splits'] ?? [],
            ).where((s) => s['ref'] == doc['id']))
              info("Phân bổ · ${e['id']}", money(split['paid'])),
          ] else if (e['amount'] != null && e['amount'] != 0) ...[
            Text(
              "${e['id']} · ${e['type'] == 'cod'
                  ? 'COD'
                  : e['amount'] < 0
                  ? 'Hoàn tiền'
                  : 'Ghi thu'}",
              style: secondary,
            ),
            if ((e['cash'] ?? e['amount']) != 0)
              info('Tiền mặt', money(e['cash'] ?? e['amount'])),
            if ((e['bank'] ?? 0) != 0) info('Chuyển khoản', money(e['bank'])),
            if ((e['card'] ?? 0) != 0) info('Thẻ', money(e['card'])),
          ],
        ],
      info('Thực thu', money(doc['paidNet'])),
      info('Còn nợ', money(doc['due'])),
      const SizedBox(height: 12),
      FilledButton.icon(
        onPressed: () => printSlip(saleSlip(doc, sale)),
        icon: const Icon(Icons.print_outlined),
        label: const Text('In phiếu Bluetooth'),
      ),
    ]);
  }
}

class _Invoices extends StatefulWidget {
  final _CounterState owner;
  final Data source;
  final String warehouse;
  const _Invoices({
    required this.owner,
    required this.source,
    required this.warehouse,
  });
  @override
  State<_Invoices> createState() => _InvoicesState();
}

class _InvoicesState extends State<_Invoices> {
  final search = TextEditingController();
  static const size = 20;
  int request = 0, page = 0, total = 0;
  String period = 'Tất cả ngày',
      status = 'Mọi trạng thái',
      error = '',
      from = '',
      to = '';
  Timer? delay;
  bool loading = true, conflict = false, local = false;
  List<Data> rows = [];
  _CounterState get owner => widget.owner;
  @override
  void initState() {
    super.initState();
    fetch(0);
  }

  void setRange(String today, String value) {
    final dates = range(today, value);
    from = dates.$1;
    to = dates.$2;
  }

  @override
  void didUpdateWidget(_Invoices old) {
    super.didUpdateWidget(old);
    if (old.source != widget.source || old.warehouse != widget.warehouse) {
      if (period != 'Tùy chọn' && widget.source['businessDate'] != null) {
        setRange(widget.source['businessDate'], period);
      }
      fetch(0);
    }
  }

  @override
  void dispose() {
    delay?.cancel();
    search.dispose();
    super.dispose();
  }

  void changed(String value) {
    request++;
    delay?.cancel();
    setState(() {
      loading = true;
      error = '';
    });
    delay = Timer(const Duration(milliseconds: 260), () => fetch(0));
  }

  Future<void> fetch(int index) async {
    delay?.cancel();
    final turn = ++request;
    setState(() {
      loading = true;
      error = '';
      conflict = false;
    });
    final host = owner;
    final session = host.api;
    final q = search.text.trim();
    final facet = status == 'Mọi trạng thái' ? '' : status;
    final docs = owner.list('orders').where(owner.here);
    final version = widget.source['version'];
    try {
      local = version == null;
      if (q.length > 200) throw ApiError(400, 'Từ khóa tối đa 200 ký tự.');
      if (!local) {
        try {
          final result = await session!.request('/page', {
            'epoch': widget.source['epoch'],
            'version': version,
            'warehouse': widget.warehouse,
            'list': 'orders',
            'page': index,
            'limit': size,
            'query': q,
            'facets': {'Trạng thái': facet},
            'from': from,
            'to': to,
            'sort': 1,
            'dir': -1,
          });
          if (!mounted || turn != request) return;
          if (result['version'] != version) {
            throw ApiError(409, 'Dữ liệu đã thay đổi. Hãy làm mới.');
          }
          final map = {for (final d in docs) d['id']: d};
          rows = host.compact
              ? records(result['rows'])
              : records(result['rows'])
                    .map(
                      (e) =>
                          map[e['key']] ??
                          (throw ApiError(409, 'Thiếu chứng từ. Hãy làm mới.')),
                    )
                    .toList();
          page = result['page'];
          total = result['total'];
        } on ApiError catch (e) {
          if (host.compact || e.status != 404) rethrow;
          if (!mounted || turn != request) return;
          local = true;
        }
      }
      if (local) {
        final filtered = docs.where((o) {
          final day = _day(o);
          final text = [
            o['id'],
            o['name'],
            o['customer'],
            for (final l in records(o['lines'])) l['sku'],
          ].join(' ').toLowerCase();
          return (facet == '' || _status(o) == facet) &&
              (from == '' || day.compareTo(from) >= 0) &&
              (to == '' || day.compareTo(to) <= 0) &&
              text.contains(q.toLowerCase());
        }).toList()..sort((a, b) => _day(b).compareTo(_day(a)));
        rows = filtered.skip(index * size).take(size).toList();
        page = index;
        total = filtered.length;
      }
    } on ApiError catch (e) {
      // A stale search must not restore rows or mask expiry of the same session.
      if (e.status == 403 && host.mounted && session == host.api) {
        host.expire();
        return;
      }
      if (!mounted || turn != request) return;
      error = e.message;
      conflict = e.status == 409;
    } catch (_) {
      if (!mounted || turn != request) return;
      error = 'Không tải được hóa đơn. Kiểm tra kết nối.';
    }
    if (mounted && turn == request) setState(() => loading = false);
  }

  Future<void> dates() async {
    final String? today = widget.source['businessDate'];
    final next = await choose(context, 'Ngày lập', {
      for (final s in [
        'Tất cả ngày',
        if (today != null) ...periods,
        'Tùy chọn',
      ])
        s: s,
    }, period);
    if (!mounted || next == null) return;
    if (next == 'Tùy chọn') {
      final picked = await showDateRangePicker(
        context: context,
        firstDate: DateTime(1900),
        lastDate: DateTime(2200),
        currentDate: today == null ? null : DateTime.parse(today),
        helpText: 'Chọn khoảng ngày',
        saveText: 'Áp dụng',
        cancelText: 'Hủy',
        confirmText: 'Chọn',
      );
      if (!mounted || picked == null) return;
      from = dayOf(picked.start);
      to = dayOf(picked.end);
    } else {
      setRange(today ?? '2000-01-01', next);
    }
    period = next;
    fetch(0);
  }

  Future<void> filter() async {
    final next = await choose(context, 'Trạng thái', {
      for (final s in [
        'Mọi trạng thái',
        'Đã thanh toán',
        'Còn nợ',
        'Đã trả hàng',
        'Đầu kỳ',
      ])
        s: s,
    }, status);
    if (mounted && next != null) {
      status = next;
      fetch(0);
    }
  }

  Future<void> openInvoice(String id) async {
    final host = owner, session = owner.api, source = widget.source;
    final warehouse = widget.warehouse, turn = ++request;
    bool current() =>
        mounted &&
        request == turn &&
        host.api == session &&
        host.snapshot == source &&
        host.warehouse == warehouse &&
        !host.busy;
    try {
      final data = await session!.request('/v2/order-detail', {
        'id': id,
        'warehouse': warehouse,
        'version': source['version'],
        'epoch': source['epoch'],
        'userRev': source['user']['rev'],
      });
      if (!current()) return;
      if (data['version'] != source['version'] ||
          data['epoch'] != source['epoch'] ||
          data['userRev'] != source['user']['rev'] ||
          data['businessDate'] != source['businessDate'] ||
          data['policyRev'] != source['policyRev'] ||
          data['warehouse'] != warehouse ||
          data['order']['warehouse'] != warehouse ||
          data['order']['id'] != id) {
        throw ApiError(409, 'Dữ liệu đã đổi. Hãy làm mới.');
      }
      host.orderSheet(data['order'], detail: data);
    } on ApiError catch (e) {
      if (e.status == 403 && host.mounted && host.api == session) {
        host.expire();
        return;
      }
      if (current()) {
        setState(() {
          conflict = e.status == 409;
          error = e.message;
        });
      }
    } catch (_) {
      if (current()) {
        setState(() => error = 'Không tải được chi tiết. Hãy thử lại.');
      }
    }
  }

  Widget row(Data d) {
    if (owner.compact) {
      final v = d['values'] as List;
      return ListTile(
        onTap: () => openInvoice(d['key']),
        title: Text('${v[2]} · ${money(v[3])}', style: strong),
        subtitle: Text('${v[0]} · ${v[1]}\n${v[5]} · Còn nợ ${money(v[4])}'),
      );
    }
    final ship = owner.deliveryFor(d);
    return Material(
      color: Colors.white,
      child: InkWell(
        onTap: () => owner.orderSheet(d),
        child: Padding(
          padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 14),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              Wrap(
                alignment: WrapAlignment.spaceBetween,
                spacing: 8,
                children: [
                  Text(d['name'], style: strong),
                  Text(money(d['net']), style: strong),
                ],
              ),
              Text("${_time(d)} · ${d['id']}", style: secondary),
              const SizedBox(height: 8),
              Wrap(
                spacing: 8,
                runSpacing: 6,
                children: [
                  if (ship != null) _tag(_stages[ship['stage']], blue),
                  _tag(_status(d), d['due'] > 0 ? orange : green),
                  if (d['due'] > 0) _tag(money(d['due']), orange),
                ],
              ),
              if (ship?['run'] != null)
                Text("Chuyến ${ship!['run']}", style: secondary),
              owner.info('Thực thu', money(d['paidNet'])),
            ],
          ),
        ),
      ),
    );
  }

  @override
  Widget build(BuildContext context) => Column(
    children: [
      if (MediaQuery.viewInsetsOf(context).bottom == 0)
        owner.header(
          'Hóa đơn',
          extra: [
            if (owner.compact)
              IconButton(
                tooltip: 'Mở đầy đủ',
                onPressed: owner.fullDesk,
                icon: const _PhIcon(Icons.apps),
              ),
            if (!owner.compact && owner.selling)
              IconButton(
                tooltip: 'Đơn đặt và báo giá',
                onPressed: owner.showTickets,
                icon: const _PhIcon(Icons.pending_actions_outlined),
              ),
          ],
        ),
      Expanded(
        child: RefreshIndicator(
          onRefresh: owner.refresh,
          child: ListView(
            key: ValueKey((page, period, status)),
            physics: const AlwaysScrollableScrollPhysics(),
            keyboardDismissBehavior: ScrollViewKeyboardDismissBehavior.onDrag,
            children: [
              Container(
                color: Colors.white,
                padding: const EdgeInsets.fromLTRB(16, 4, 16, 8),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: [
                    searchBox(
                      'Mã phiếu, khách hoặc mã hàng',
                      changed,
                      controller: search,
                      submit: (_) => fetch(0),
                    ),
                    Wrap(
                      spacing: 6,
                      children: [
                        pill(
                          period == 'Tùy chọn'
                              ? '${calendar(from)} – ${calendar(to)}'
                              : period,
                          dates,
                          active: true,
                        ),
                        pill(status, filter),
                        owner.warehouseButton(),
                      ],
                    ),
                    if (!loading && error.isEmpty)
                      Text(
                        '${number.format(total)} chứng từ · Trang ${number.format(page + 1)}/${number.format(total == 0 ? 1 : (total + size - 1) ~/ size)}',
                        style: secondary,
                      ),
                    if (local)
                      const Text(
                        'Tra cứu trên dữ liệu đã tải.',
                        style: secondary,
                      ),
                  ],
                ),
              ),
              if (loading)
                const LinearProgressIndicator()
              else if (error != '') ...[
                empty(error),
                TextButton(
                  onPressed: conflict ? owner.refresh : () => fetch(page),
                  child: Text(conflict ? 'Tải lại dữ liệu' : 'Thử lại'),
                ),
              ] else ...[
                if (rows.isEmpty) empty('Không có chứng từ phù hợp.'),
                for (int i = 0; i < rows.length; i++) ...[
                  if (!owner.compact &&
                      (i == 0 || _day(rows[i]) != _day(rows[i - 1])))
                    Padding(
                      padding: const EdgeInsets.fromLTRB(16, 14, 16, 8),
                      child: Text(
                        _day(rows[i]) == ''
                            ? 'Chưa có ngày'
                            : calendar(_day(rows[i])),
                        style: secondary,
                      ),
                    )
                  else
                    const Divider(),
                  row(rows[i]),
                ],
                if (total > size)
                  Wrap(
                    alignment: WrapAlignment.spaceEvenly,
                    children: [
                      TextButton(
                        onPressed: page > 0 ? () => fetch(page - 1) : null,
                        child: const Text('Trang trước'),
                      ),
                      TextButton(
                        onPressed: (page + 1) * size < total
                            ? () => fetch(page + 1)
                            : null,
                        child: const Text('Trang sau'),
                      ),
                    ],
                  ),
              ],
            ],
          ),
        ),
      ),
    ],
  );
}
