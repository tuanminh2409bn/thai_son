part of 'main.dart';

class _Browse {
  final search = TextEditingController();
  String category = '', availability = '', sort = 'Mã hàng';
  void clear() {
    search.clear();
    category = availability = '';
    sort = 'Mã hàng';
  }

  void dispose() => search.dispose();
}

String spec(Data p) =>
    p['kg'] > 1 ? "${number.format(p['kg'])} kg/${p['unit']}" : p['unit'];
const methods = ['Tiền mặt', 'Chuyển khoản', 'Thẻ', 'Kết hợp'];

class _Bag extends StatelessWidget {
  final Data product;
  final PhotoSession? photoSession;
  const _Bag({required this.product, required this.photoSession});
  @override
  Widget build(BuildContext context) {
    final thumbnail = _thumbnail(photoSession, product['sku']);
    if (thumbnail != null) return Center(child: thumbnail);
    const palette = [
      green,
      blue,
      Color(0xffb1483a),
      Color(0xff256087),
      Color(0xffad5817),
      Color(0xff107d90),
    ];
    final c =
        palette[(product['sku'] as String).codeUnits.fold<int>(
              0,
              (n, b) => n + b,
            ) %
            palette.length];
    return ExcludeSemantics(
      child: Center(
        child: Container(
          width: 48,
          height: 52,
          alignment: Alignment.center,
          decoration: BoxDecoration(
            color: c.withAlpha(16),
            borderRadius: BorderRadius.circular(12),
          ),
          child: product['kg'] <= 0
              ? _PhIcon(Icons.inventory_2_outlined, color: c)
              : Container(
                  width: 28,
                  height: 39,
                  decoration: BoxDecoration(
                    color: Colors.white,
                    borderRadius: BorderRadius.circular(3),
                    boxShadow: const [
                      BoxShadow(
                        color: Color(0x20000000),
                        blurRadius: 3,
                        offset: Offset(0, 2),
                      ),
                    ],
                  ),
                  child: Column(
                    children: [
                      Container(height: 5, color: c),
                      const Spacer(),
                      _PhIcon(Icons.spa, size: 19, color: c),
                      const Spacer(),
                      Container(height: 3, color: const Color(0xffefb64c)),
                      Container(height: 6, color: c),
                    ],
                  ),
                ),
        ),
      ),
    );
  }
}

extension _Catalog on _CounterState {
  String stockLabel(Data p, String w) =>
      "${number.format(state['stock'][w][p['sku']])} ${p['unit']}${p['kg'] > 1 ? ' · ${number.format(state['base'][w][p['sku']])} kg' : ''}";
  int get reduction => cart.values.fold(0, (sum, l) {
    if (l.special(buyer) ||
        l.product['special'] != null ||
        l.rate(buyer) == 0) {
      return sum;
    }
    final int divisor = l.product['kg'] > 0 ? l.product['kg'] : 1;
    final int raw =
        (l.product['price'] * l.qty * l.factor + divisor ~/ 2) ~/ divisor;
    return sum + raw - l.total(buyer);
  });
  Future<bool> pickBuyer() async {
    if (ticket != null) return false;
    String term = '';
    final choices = people;
    final id = await showModalBottomSheet<String>(
      context: context,
      isScrollControlled: true,
      useSafeArea: true,
      showDragHandle: true,
      builder: (ctx) => StatefulBuilder(
        builder: (ctx, update) {
          final rows = choices.where((p) => _matchesDealer(p, term)).toList();
          return Padding(
            padding: EdgeInsets.fromLTRB(
              16,
              0,
              16,
              MediaQuery.viewInsetsOf(ctx).bottom,
            ),
            child: SafeArea(
              child: Column(
                mainAxisSize: MainAxisSize.min,
                children: [
                  sheetHeading(ctx, 'Chọn khách hàng'),
                  const SizedBox(height: 10),
                  searchBox(
                    'Tên, mã hoặc điện thoại',
                    (s) => update(() => term = s.trim().toLowerCase()),
                  ),
                  Flexible(
                    child: ListView.builder(
                      shrinkWrap: true,
                      itemCount: rows.isEmpty ? 1 : rows.length,
                      itemBuilder: (_, i) {
                        if (rows.isEmpty) {
                          return empty('Không tìm thấy khách hàng.');
                        }
                        final p = rows[i];
                        return dealerRow(
                          p,
                          () => Navigator.pop(ctx, p['id']),
                          picking: true,
                        );
                      },
                    ),
                  ),
                ],
              ),
            ),
          );
        },
      ),
    );
    if (!mounted ||
        id == null ||
        id == customer ||
        ticket != null ||
        snapshot == null) {
      return false;
    }
    change(() => chooseCustomer(id));
    return true;
  }

  Future<void> filterGoods(_Browse b) async {
    var category = b.category, availability = b.availability;
    final groups = list('products')
        .where((p) => p['active'] == 1)
        .map((p) => p['group'] as String)
        .toSet();
    final apply = await showModalBottomSheet<bool>(
      context: context,
      showDragHandle: true,
      isScrollControlled: true,
      useSafeArea: true,
      builder: (ctx) => StatefulBuilder(
        builder: (ctx, update) => SafeArea(
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              Flexible(
                child: SingleChildScrollView(
                  padding: const EdgeInsets.symmetric(horizontal: 16),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      sheetHeading(ctx, 'Lọc hàng hóa'),
                      const Divider(),
                      const SizedBox(height: 12),
                      const Text('Tồn kho', style: strong),
                      Wrap(
                        spacing: 8,
                        children: [
                          for (final k in ['Còn hàng', 'Sắp hết', 'Hết hàng'])
                            ChoiceChip(
                              label: Text(k),
                              selected: availability == k,
                              onSelected: (v) =>
                                  update(() => availability = v ? k : ''),
                            ),
                        ],
                      ),
                      const SizedBox(height: 16),
                      const Text('Nhóm hàng', style: strong),
                      Wrap(
                        spacing: 8,
                        children: [
                          for (final k in groups)
                            ChoiceChip(
                              label: Text(k),
                              selected: category == k,
                              onSelected: (v) =>
                                  update(() => category = v ? k : ''),
                            ),
                        ],
                      ),
                    ],
                  ),
                ),
              ),
              Wrap(
                spacing: 16,
                children: [
                  TextButton(
                    onPressed: () => update(() => availability = category = ''),
                    child: const Text('Đặt lại'),
                  ),
                  FilledButton(
                    onPressed: () => Navigator.pop(ctx, true),
                    child: const Text('Áp dụng'),
                  ),
                ],
              ),
            ],
          ),
        ),
      ),
    );
    if (mounted && apply == true) {
      change(() {
        b.category = category;
        b.availability = availability;
      });
    }
  }

  Future<void> sortGoods(_Browse b) async {
    final options = [
      'Mã hàng',
      'Tên A–Z',
      'Giá tăng dần',
      'Giá giảm dần',
      'Tồn thấp nhất',
      'Tồn cao nhất',
    ];
    final result = await choose(context, 'Sắp xếp', {
      for (final k in options) k: k,
    }, b.sort);
    if (mounted && result != null) change(() => b.sort = result);
  }

  Widget catalog(bool sale) {
    final b = sale ? counter : goods;
    final client = sale ? buyer : null;
    final term = b.search.text.trim().toLowerCase();
    int price(Data p) =>
        sale ? Line(p).price(client!) : p['special'] ?? p['price'];
    num count(Data p) => state['stock'][warehouse][p['sku']];
    final rows = list('products').where((p) {
      if (p['active'] != 1 || b.category != '' && p['group'] != b.category) {
        return false;
      }
      if (!"${p['sku']} ${p['name']} ${p['brand'] ?? ''}"
          .toLowerCase()
          .contains(term)) {
        return false;
      }
      return switch (b.availability) {
        'Còn hàng' => stock(p) > 0,
        'Hết hàng' => stock(p) == 0,
        'Sắp hết' => count(p) > 0 && count(p) <= (p['low'] ?? 0),
        _ => true,
      };
    }).toList();
    if (b.sort != 'Mã hàng') {
      rows.sort((a, p) {
        final int diff = switch (b.sort) {
          'Tên A–Z' => (a['name'] as String).toLowerCase().compareTo(
            p['name'].toString().toLowerCase(),
          ),
          'Giá tăng dần' => price(a).compareTo(price(p)),
          'Giá giảm dần' => price(p).compareTo(price(a)),
          'Tồn thấp nhất' => count(a).compareTo(count(p)),
          'Tồn cao nhất' => count(p).compareTo(count(a)),
          _ => 0,
        };
        return diff != 0 ? diff : a['sku'].compareTo(p['sku']);
      });
    }
    final compact =
        MediaQuery.textScalerOf(context).scale(14) > 18 ||
        MediaQuery.sizeOf(context).width < 360;
    final typing = MediaQuery.viewInsetsOf(context).bottom > 0;
    final top = Container(
      key: const ValueKey('product-search'),
      decoration: const BoxDecoration(
        color: Colors.white,
        borderRadius: BorderRadius.vertical(bottom: Radius.circular(16)),
      ),
      padding: const EdgeInsets.fromLTRB(16, 2, 16, 8),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Row(
            children: [
              Expanded(
                child: searchBox(
                  'Tên hàng hoặc mã hàng',
                  (_) => change(() {}),
                  controller: b.search,
                  submit: !sale
                      ? null
                      : (v) {
                          final item = list('products')
                              .where(
                                (p) =>
                                    p['active'] == 1 &&
                                    p['sku'] == v.trim().toUpperCase(),
                              )
                              .firstOrNull;
                          if (item == null) {
                            change(
                              () =>
                                  notice = 'Không tìm thấy mã hàng chính xác.',
                            );
                            return;
                          }
                          b.search.clear();
                          add(item);
                        },
                ),
              ),
              IconButton(
                tooltip: 'Quét mã vạch',
                onPressed: () async {
                  final code = await scanCode();
                  if (code == null || !mounted) return;
                  final item = productByCode(code);
                  if (sale && item != null) {
                    b.search.clear();
                    add(item);
                    change(() => notice = 'Đã thêm ${item['name']}.');
                    return;
                  }
                  b.search.text = code;
                  change(() {
                    if (sale) notice = 'Không tìm thấy mã hàng chính xác.';
                  });
                },
                icon: const _PhIcon(Icons.qr_code_scanner),
              ),
            ],
          ),
          if (!typing)
            Wrap(
              spacing: 6,
              crossAxisAlignment: WrapCrossAlignment.center,
              children: [
                if (sale)
                  pill(
                    buyer['name'],
                    ticket == null ? pickBuyer : null,
                    active: true,
                    icon: Icons.person_outline,
                  ),
                if (sale)
                  Text(
                    customer == 'retail'
                        ? 'Giá bán lẻ'
                        : "${buyer['tier']} · ${buyer['discount']}%",
                    style: secondary,
                  ),
                IconButton(
                  tooltip: 'Lọc hàng',
                  onPressed: () => filterGoods(b),
                  icon: const _PhIcon(Icons.filter_list),
                ),
                warehouseButton(),
                for (final label in [
                  b.category,
                  b.availability,
                  b.sort == 'Mã hàng' ? '' : b.sort,
                ])
                  if (label != '')
                    InputChip(
                      label: Text(label),
                      onDeleted: () => change(() {
                        if (label == b.category) {
                          b.category = '';
                        } else if (label == b.availability) {
                          b.availability = '';
                        } else {
                          b.sort = 'Mã hàng';
                        }
                      }),
                    ),
              ],
            ),
          if (!sale && !typing)
            Text('${number.format(rows.length)} mã hàng', style: secondary),
        ],
      ),
    );
    final scrollTop = compact || MediaQuery.sizeOf(context).height < 680;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        if (!typing)
          header(
            tab,
            extra: [
              if (sale) billSelector(),
              IconButton(
                tooltip: 'Sắp xếp',
                onPressed: () => sortGoods(b),
                icon: const _PhIcon(Icons.swap_vert),
              ),
            ],
          ),
        if (sale && state['stockLocked'] == true && !typing)
          TextButton.icon(
            onPressed: () => switchTab('Hàng hóa'),
            icon: const _PhIcon(Icons.lock_outline),
            label: const Text('Chưa mở bán · Tra cứu hàng hóa'),
          ),
        if (!scrollTop) top,
        Expanded(
          child: RefreshIndicator(
            onRefresh: refresh,
            child: CustomScrollView(
              key: PageStorageKey((
                generation,
                tab,
                bill,
                b.category,
                b.availability,
                b.sort,
              )),
              physics: const AlwaysScrollableScrollPhysics(),
              keyboardDismissBehavior: ScrollViewKeyboardDismissBehavior.onDrag,
              slivers: [
                if (scrollTop) SliverToBoxAdapter(child: top),
                if (rows.isEmpty)
                  SliverToBoxAdapter(
                    child: empty(
                      term.isNotEmpty ||
                              b.category != '' ||
                              b.availability != ''
                          ? 'Không có mặt hàng phù hợp'
                          : 'Chưa có hàng đang kinh doanh.',
                    ),
                  ),
                const SliverToBoxAdapter(child: SizedBox(height: 12)),
                SliverList.builder(
                  itemCount: rows.length,
                  itemBuilder: (_, i) {
                    final p = rows[i], l = Line(p);
                    final meta = Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text(p['name'], style: strong),
                        const SizedBox(height: 3),
                        Text('${l.sku} · ${spec(p)}', style: secondary),
                        if (sale) ...[
                          const SizedBox(height: 4),
                          Text(money(price(p)), style: priceStyle),
                          if (l.benefit(client!) != 'Giá lẻ')
                            Text(l.benefit(client), style: secondary),
                        ],
                      ],
                    );
                    final actions = Column(
                      crossAxisAlignment: compact
                          ? CrossAxisAlignment.start
                          : CrossAxisAlignment.end,
                      children: [
                        if (!sale)
                          Text(
                            money(price(p)),
                            style: priceStyle.copyWith(color: ink),
                          ),
                        Text(
                          "Tồn ${number.format(count(p))} ${p['unit']}",
                          style: secondary.copyWith(
                            color: stock(p) == 0 ? orange : muted,
                          ),
                        ),
                        if (!sale && p['kg'] > 1)
                          Text(
                            '${number.format(stock(p))} kg',
                            style: secondary,
                          ),
                        if (sale && ticket == null) stepper(p, cart[l.sku]),
                      ],
                    );
                    return Material(
                      color: Colors.white,
                      borderRadius: BorderRadius.vertical(
                        top: Radius.circular(i == 0 ? 16 : 0),
                        bottom: Radius.circular(i == rows.length - 1 ? 16 : 0),
                      ),
                      child: InkWell(
                        onTap: () => stockSheet(p),
                        child: Padding(
                          padding: const EdgeInsets.symmetric(horizontal: 16),
                          child: Column(
                            children: [
                              if (i > 0) const Divider(),
                              Padding(
                                padding: const EdgeInsets.symmetric(
                                  vertical: 14,
                                ),
                                child: Row(
                                  children: [
                                    _Bag(photoSession: photos, product: p),
                                    const SizedBox(width: 12),
                                    Expanded(
                                      child: Column(
                                        crossAxisAlignment:
                                            CrossAxisAlignment.start,
                                        children: [meta, if (compact) actions],
                                      ),
                                    ),
                                    if (!compact) ...[
                                      const SizedBox(width: 4),
                                      Flexible(
                                        child: Align(
                                          alignment: Alignment.centerRight,
                                          child: actions,
                                        ),
                                      ),
                                    ],
                                  ],
                                ),
                              ),
                            ],
                          ),
                        ),
                      ),
                    );
                  },
                ),
              ],
            ),
          ),
        ),
        if (sale && cart.isNotEmpty)
          actionBar(
            'Xem giỏ · ${number.format(cart.length)} mã',
            total,
            () => switchTab('Giỏ hàng'),
          ),
      ],
    );
  }

  Widget stepper(Data p, Line? l) => Wrap(
    crossAxisAlignment: WrapCrossAlignment.center,
    children: [
      if (l != null) ...[
        IconButton(
          tooltip: 'Giảm ${l.sku}',
          onPressed: () => change(() {
            if (--l.qty == 0) {
              cart.remove(l.sku);
              if (cart.isEmpty) tab = 'Bán hàng';
            }
          }),
          icon: const _PhIcon(Icons.remove, color: blue),
        ),
        TextButton(
          style: TextButton.styleFrom(
            minimumSize: const Size(44, 48),
            padding: const EdgeInsets.symmetric(horizontal: 2),
          ),
          onPressed: () => quantity(l),
          child: Text(
            '${number.format(l.qty)}${l.unit == p['unit'] ? '' : ' ${l.unit}'}',
          ),
        ),
      ],
      IconButton.filledTonal(
        tooltip: "Thêm ${p['sku']}",
        color: blue,
        onPressed: stock(p) > 0 ? () => add(p) : null,
        icon: const _PhIcon(Icons.add),
      ),
    ],
  );
  Future<void> showTickets() async {
    final entries = savedTickets();
    await details(
      'Đơn đặt và báo giá',
      entries.isEmpty ? [empty('Không có phiếu đang mở.')] : entries,
    );
  }

  Future<void> deliveryAddress() async {
    final r = await ask(
      'Giao hàng',
      address.isEmpty
          ? 'Để trống nếu khách nhận tại quầy.'
          : 'Đang giao đến $address. Bỏ trống để xóa.',
      note: 'Địa chỉ giao hàng',
    );
    if (mounted && r != null) change(() => address = r['reason']);
  }

  Widget basket() {
    final int deposit = ticket?['deposit'] ?? 0;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        header('Giỏ hàng', back: 'Bán hàng', extra: [billSelector()]),
        Expanded(
          child: ListView(
            padding: const EdgeInsets.only(bottom: 12),
            children: [
              group([
                Text(state['warehouses'][warehouse], style: secondary),
                ListTile(
                  contentPadding: EdgeInsets.zero,
                  leading: const _PhIcon(Icons.person_outline),
                  title: Text(buyer['name'], style: strong),
                  subtitle: Text("${buyer['tier']} · ${buyer['discount']}%"),
                  trailing: ticket == null
                      ? const _PhIcon(Icons.chevron_right)
                      : null,
                  onTap: ticket == null ? pickBuyer : null,
                ),
                if (ticket != null)
                  ListTile(
                    title: Text("Phiếu ${ticket!['id']}"),
                    trailing: TextButton(
                      onPressed: () => change(() {
                        reset();
                        tab = 'Bán hàng';
                      }),
                      child: const Text('Bỏ phiếu'),
                    ),
                  ),
              ], padding: 12),
              for (final l in cart.values)
                group([
                  Row(
                    children: [
                      _Bag(photoSession: photos, product: l.product),
                      const SizedBox(width: 12),
                      Expanded(
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Text(l.product['name'], style: strong),
                            Text(
                              '${l.sku} · ${spec(l.product)}',
                              style: secondary,
                            ),
                            Text(
                              '${l.benefit(buyer)} · ${money(l.price(buyer))} / ${l.product['unit']}',
                              style: secondary,
                            ),
                          ],
                        ),
                      ),
                      if (ticket == null)
                        IconButton(
                          tooltip: 'Xóa',
                          onPressed: () => change(() {
                            cart.remove(l.sku);
                            if (cart.isEmpty) tab = 'Bán hàng';
                          }),
                          icon: const _PhIcon(Icons.delete_outline),
                        ),
                    ],
                  ),
                  Align(
                    alignment: Alignment.centerRight,
                    child: Text(money(l.total(buyer)), style: priceStyle),
                  ),
                  const Divider(),
                  if (ticket != null)
                    Text('${number.format(l.qty)} ${l.unit}')
                  else
                    Wrap(
                      alignment: WrapAlignment.spaceBetween,
                      crossAxisAlignment: WrapCrossAlignment.center,
                      children: [
                        pill(l.unit, () async {
                          final u = await choose(context, 'Đơn vị', {
                            for (final u in units(l.product).keys) u: u,
                          }, l.unit);
                          if (mounted && u != null) {
                            change(() {
                              if (l.qty * units(l.product)[u]! <=
                                  stock(l.product)) {
                                l.unit = u;
                                notice = '';
                              } else {
                                notice = 'Vượt tồn kho.';
                              }
                            });
                          }
                        }),
                        stepper(l.product, l),
                      ],
                    ),
                  if (l.qty * l.factor > stock(l.product))
                    const Text(
                      'Vượt tồn kho.',
                      style: TextStyle(color: orange),
                    ),
                ]),
              group([
                if (can('deliver'))
                  ListTile(
                    leading: const _PhIcon(Icons.local_shipping_outlined),
                    title: Text(
                      address.isEmpty ? 'Nhận tại cửa hàng' : address,
                    ),
                    trailing: IconButton(
                      tooltip: 'Địa chỉ giao',
                      onPressed: deliveryAddress,
                      icon: const _PhIcon(Icons.chevron_right),
                    ),
                    onTap: deliveryAddress,
                  ),
                ListTile(
                  leading: const _PhIcon(Icons.wallet_outlined),
                  title: Text(method),
                  trailing: const _PhIcon(Icons.chevron_right),
                  onTap: () async {
                    final m = await choose(context, 'Phương thức thu', {
                      for (final m in methods) m: m,
                    }, method);
                    if (mounted && m != null) change(() => method = m);
                  },
                ),
              ], padding: 0),
              group([
                info('Tổng tiền hàng', money(total + reduction)),
                if (reduction != 0) info('Chiết khấu', money(reduction)),
                info('Đã đặt cọc', money(deposit)),
                const Divider(),
                info('Cần thanh toán', money(total - deposit)),
              ]),
              if (ticket == null)
                Wrap(
                  alignment: WrapAlignment.spaceEvenly,
                  children: [
                    if (can('quote'))
                      TextButton(
                        onPressed: () => saveCart(false),
                        child: const Text('Lưu báo giá'),
                      ),
                    if (can('reserve'))
                      TextButton(
                        onPressed: () => saveCart(true),
                        child: const Text('Đặt hàng'),
                      ),
                  ],
                ),
            ],
          ),
        ),
        actionBar('Thanh toán', total - deposit, checkout),
      ],
    );
  }
}
