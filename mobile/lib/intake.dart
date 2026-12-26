part of 'main.dart';

extension _LocalIntake on _CounterState {
  // Mirrors the server gate: director opens KiotViet codes and records openings
  // at any active warehouse; keeper may record purchases for already-opened items.
  bool get canIntake =>
      scope.contains(warehouse) &&
      state['stockLocked'] == false &&
      state['reference']['version'] == _snapshotHash &&
      ((state['user']['role'] == 'admin' &&
              ['catalog', 'viewCost'].every(can) &&
              ['purchase', 'stockOpening'].any(can)) ||
          can('purchase'));
}

Widget _intakePanel(
  BuildContext context,
  Data ledger,
  Data row,
  Data? product,
  int line,
  bool enabled, [
  Map<String, int> conversions = const {},
  String warehouse = 'A',
]) {
  final stock = ledger['stock']?[warehouse]?[row['C']];
  final current = product == null || stock == null
      ? 'Kho $warehouse · Chưa ghi tồn cho mã này'
      : 'Tồn hiện tại kho $warehouse · ${number.format(stock)} ${product['unit']}';
  final base = row['R'];
  final actions = List<String>.from(ledger['actions'] ?? const []);
  final director =
      ledger['user']?['role'] == 'admin' &&
      actions.contains('catalog') &&
      actions.contains('viewCost');
  final suppliers = records(ledger['suppliers'] ?? [])
      .where((s) => s['active'] == 1)
      .toList();
  final opened = List<String>.from(ledger['stocked']?[warehouse] ?? const [])
      .contains(row['C']);
  final blocked =
      const [784, 785, 1470].contains(line) ||
      line < 2 ||
      row['AA'] != '1' ||
      row['Z'] != '1' ||
      row['A'] != 'Hàng hóa' ||
      (row['AE'] ?? '') != '';
  Future<void> open(Widget form) async {
    final action = await showModalBottomSheet<Data>(
      context: context,
      isScrollControlled: true,
      useSafeArea: true,
      builder: (_) => form,
    );
    if (context.mounted && action != null) Navigator.pop(context, action);
  }

  return Padding(
    padding: const EdgeInsets.all(16),
    child: Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      spacing: 8,
      children: [
        Text(current, style: strong),
        if (enabled && (director || (product != null && actions.contains('purchase')))) ...[
          if (blocked)
            const Text('Chỉ tra cứu · Cần đối chiếu')
          else if (base is String && base.isNotEmpty) ...[
            Text(
              'Đơn vị quy đổi của mã cơ bản $base · 1 ${row['Q'] ?? 'đơn vị'} = ${row['S']} đơn vị cơ bản',
            ),
            TextButton(
              onPressed: () => Navigator.pop(context, {'base': base}),
              child: const Text('Mở mã cơ bản'),
            ),
          ] else if (row['S'] != '1' ||
              (row['U'] ?? '') != '' ||
              !['0', '1'].contains(row['W']))
            const Text('Cần đối chiếu quy đổi và quản lý lô.')
          else ...[
            if (director && !opened && actions.contains('stockOpening'))
              FilledButton(
                onPressed: () => open(
                  _IntakeForm(
                    row,
                    product,
                    suppliers,
                    ledger['businessDate'],
                    actions.contains('pay'),
                    conversions,
                    warehouse: warehouse,
                    opening: true,
                  ),
                ),
                child: const Text('Ghi tồn đầu kỳ'),
              ),
            if (actions.contains('purchase'))
              if (suppliers.isEmpty)
                const Text('Thêm nhà cung cấp để nhập hàng.')
              else if (opened || !director || !actions.contains('stockOpening'))
                FilledButton(
                  onPressed: () => open(
                    _IntakeForm(
                      row,
                      product,
                      suppliers,
                      ledger['businessDate'],
                      actions.contains('pay'),
                      conversions,
                      warehouse: warehouse,
                    ),
                  ),
                  child: Text('Nhập hàng tại kho $warehouse'),
                )
              else
                OutlinedButton(
                  onPressed: () => open(
                    _IntakeForm(
                      row,
                      product,
                      suppliers,
                      ledger['businessDate'],
                      actions.contains('pay'),
                      conversions,
                      warehouse: warehouse,
                    ),
                  ),
                  child: Text('Nhập hàng tại kho $warehouse'),
                ),
          ],
        ],
      ],
    ),
  );
}

class _IntakeForm extends StatefulWidget {
  const _IntakeForm(
    this.row,
    this.product,
    this.suppliers,
    this.today,
    this.pay,
    this.conversions, {
    this.warehouse = 'A',
    this.opening = false,
  });
  final Data row;
  final Data? product;
  final List<Data> suppliers;
  final String today;
  final bool pay;
  final Map<String, int> conversions;
  final String warehouse;
  final bool opening;
  @override
  State<_IntakeForm> createState() => _IntakeFormState();
}

class _Lot {
  final values = <String, String>{};
  String? unit;
}

class _IntakeFormState extends State<_IntakeForm> {
  final form = GlobalKey<FormState>();
  final values = <String, String>{'fee': '0'};
  final lots = [_Lot()];
  String? supplier, chosen;
  @override
  void initState() {
    super.initState();
    final price = double.tryParse(widget.row['J'] ?? '')?.round() ?? 0;
    if (widget.product == null && price > 0) {
      values['price'] = number.format(price);
    }
  }

  String? get unit {
    final source = widget.row['Q'] as String?;
    return widget.product?['unit'] ??
        (source == null || source.isEmpty ? chosen : source.toLowerCase());
  }

  List<String> get unitChoices {
    final p = widget.product;
    if (p != null) {
      return [p['unit'], ...units(p).keys.where((u) => u != p['unit'])];
    }
    final base = unit;
    if (base == null) return const [];
    // Conversions follow the base unit chosen from the document.
    return [
      base,
      if ((widget.row['Q'] ?? '') != '') ...widget.conversions.keys,
    ];
  }

  bool get tracked => widget.row['W'] == '1';
  int? amount(String key, [Map<String, String>? from]) =>
      unsigned((from ?? values)[key] ?? '');
  int? get total {
    final fee = widget.opening ? 0 : amount('fee');
    if (fee == null) return null;
    var sum = fee;
    for (final lot in widget.opening ? lots : [lots.first]) {
      final qty = amount('qty', lot.values), cost = amount('cost', lot.values);
      if (qty == null ||
          cost == null ||
          qty < 1 ||
          cost < (widget.opening ? 0 : 1) ||
          qty > 10000000 ||
          cost > 100000000) {
        return null;
      }
      sum += qty * cost;
    }
    return sum;
  }

  Widget numeric(
    String key,
    String label,
    int low,
    int high, {
    Map<String, String>? into,
    Key? id,
  }) {
    final target = into ?? values;
    return TextFormField(
      key: id ?? ValueKey(key),
      initialValue: target[key],
      keyboardType: TextInputType.number,
      inputFormatters: _integerFormatters,
      decoration: InputDecoration(labelText: label),
      onChanged: (s) => setState(() => target[key] = s),
      validator: (s) {
        final n = unsigned(s ?? '');
        if (n == null || n < low || n > high) {
          return 'Nhập từ $low đến ${number.format(high)}';
        }
        if (key == 'paid' && total != null && n > total!) {
          return 'Vượt tổng tiền nhập';
        }
        if (key == 'fee' && total != null && total! > 1000000000000) {
          return 'Tổng tiền vượt giới hạn';
        }
        return null;
      },
    );
  }

  Widget choice(
    String label,
    Map<String, String> options,
    ValueChanged<String?> select, {
    String? initial,
    Key? id,
  }) => DropdownButtonFormField<String>(
    key: id,
    initialValue: initial,
    decoration: InputDecoration(labelText: label),
    isExpanded: true,
    items: [
      for (final e in options.entries)
        DropdownMenuItem(
          value: e.key,
          child: Text(e.value, overflow: TextOverflow.ellipsis),
        ),
    ],
    onChanged: select,
    validator: (v) => v == null ? 'Vui lòng chọn' : null,
  );

  List<Widget> lotFields(_Lot lot, int i) => [
    TextFormField(
      key: ValueKey(i == 0 ? 'lot' : 'lot$i'),
      decoration: const InputDecoration(labelText: 'Mã lô'),
      onChanged: (v) => lot.values['lot'] = v,
      validator: (v) =>
          v == null ||
              v.trim().isEmpty ||
              v.length > 50 ||
              RegExp(r'[<>\x00-\x1f]').hasMatch(v)
          ? 'Kiểm tra mã lô'
          : null,
    ),
    TextFormField(
      key: ValueKey(i == 0 ? 'expiry' : 'expiry$i'),
      decoration: const InputDecoration(labelText: 'Hạn dùng (YYYY-MM-DD)'),
      onChanged: (v) => lot.values['expiry'] = v,
      validator: (v) {
        final date = DateTime.tryParse(v ?? '');
        final valid =
            v != null &&
            date != null &&
            date.toIso8601String().split('T').first == v;
        // Opening balances may record expired lots. Purchases may not.
        return valid && (widget.opening || v.compareTo(widget.today) >= 0)
            ? null
            : widget.opening
            ? 'Cần ngày hợp lệ'
            : 'Cần ngày hợp lệ, chưa hết hạn';
      },
    ),
  ];

  Data line(_Lot lot, bool first) {
    final p = widget.product;
    final base = unit;
    return {
      'sku': widget.row['C'],
      'unit': lot.unit ?? base,
      'qty': amount('qty', lot.values),
      'cost': amount('cost', lot.values),
      if (first) ...{
        'price': p?['price'] ?? amount('price'),
        if (p == null && (widget.row['Q'] ?? '') == '') 'baseUnit': base,
        if (p == null && base == 'bao') 'kg': amount('kg'),
      },
      if (tracked) ...{
        'lot': lot.values['lot']!.trim(),
        'expiry': lot.values['expiry'],
      },
    };
  }

  void submit() {
    if (!form.currentState!.validate()) return;
    Navigator.pop(
      context,
      widget.opening
          ? <String, dynamic>{
              'type': 'stockOpening',
              'lines': [
                for (var i = 0; i < lots.length; i++) line(lots[i], i == 0),
              ],
            }
          : <String, dynamic>{
              'type': 'purchase',
              'supplier': supplier,
              'fee': amount('fee'),
              'paid': widget.pay ? amount('paid') : 0,
              'lines': [line(lots.first, true)],
            },
    );
  }

  @override
  Widget build(BuildContext context) {
    final p = widget.product;
    final paid = widget.pay ? amount('paid') : 0;
    final choices = unitChoices;
    return SafeArea(
      child: SingleChildScrollView(
        padding: EdgeInsets.fromLTRB(
          16,
          16,
          16,
          16 + MediaQuery.viewInsetsOf(context).bottom,
        ),
        child: Form(
          key: form,
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            spacing: 12,
            children: [
              sheetHeading(
                context,
                widget.opening
                    ? 'Tồn đầu kỳ kho ${widget.warehouse}'
                    : 'Nhập hàng kho ${widget.warehouse}',
              ),
              Text("${widget.row['C']} · ${widget.row['E']}", style: strong),
              Text(
                widget.opening
                    ? 'Ghi số lượng thực tế đếm tại kho ${widget.warehouse}. Tồn KiotViet 15/12 chỉ để tham khảo. Mỗi mã chỉ ghi tồn đầu kỳ một lần tại mỗi kho.'
                    : 'Chỉ nhập hàng mua mới theo chứng từ. Không cộng tồn từ danh sách KiotViet.',
              ),
              if (widget.opening && tracked)
                const Text(
                  'Mã quản lý lô: ghi từng lô kèm hạn dùng. Lô đã hết hạn được ghi nhận nhưng không bán.',
                ),
              if (!widget.opening)
                choice('Nhà cung cấp', {
                  for (final s in widget.suppliers)
                    s['id'] as String: s['name'] as String,
                }, (v) => supplier = v),
              if (p == null && (widget.row['Q'] ?? '') == '')
                choice(
                  'Đơn vị cơ bản theo chứng từ',
                  {
                    for (final u in ['bao', 'chai', 'gói', 'thùng', 'kg']) u: u,
                  },
                  (v) => setState(() {
                    chosen = v;
                    for (final lot in lots) {
                      lot.unit = null;
                    }
                  }),
                ),
              if (unit == 'bao' && p == null)
                numeric('kg', 'Số kg mỗi bao', 1, 1000),
              if (p == null) ...[
                numeric(
                  'price',
                  'Giá bán / ${unit ?? 'đơn vị cơ bản'} (₫)',
                  1,
                  100000000,
                ),
                if ((double.tryParse(widget.row['J'] ?? '') ?? 0) > 0)
                  const Text(
                    'Gợi ý theo KiotViet 15/12/2026. Kiểm tra trước khi ghi.',
                  ),
                if (widget.conversions.isNotEmpty &&
                    (widget.row['Q'] ?? '') != '')
                  Text(
                    'Quy đổi theo KiotViet · ${widget.conversions.entries.map((e) => '1 ${e.key} = ${number.format(e.value)} $unit').join(' · ')}',
                  ),
              ] else
                Text("Giá bán · ${money(p['price'])} / ${p['unit']}"),
              for (var i = 0; i < (widget.opening ? lots.length : 1); i++) ...[
                if (widget.opening)
                  Text(tracked ? 'Lô ${i + 1}' : 'Số lượng', style: strong),
                if (choices.length > 1)
                  choice(
                    'Đơn vị',
                    {for (final u in choices) u: u},
                    (v) => setState(() => lots[i].unit = v),
                    initial: lots[i].unit ?? choices.first,
                    id: ValueKey('unit$i${choices.join()}'),
                  ),
                numeric(
                  'qty',
                  widget.opening
                      ? 'Số lượng đếm được (${lots[i].unit ?? unit ?? 'đơn vị'})'
                      : 'Số lượng (${lots[i].unit ?? unit ?? 'đơn vị'})',
                  1,
                  10000000,
                  into: lots[i].values,
                  id: ValueKey(i == 0 ? 'qty' : 'qty$i'),
                ),
                numeric(
                  'cost',
                  widget.opening
                      ? 'Giá vốn / ${lots[i].unit ?? unit ?? 'đơn vị'} (₫)'
                      : 'Giá nhập / ${lots[i].unit ?? unit ?? 'đơn vị'} (₫)',
                  widget.opening ? 0 : 1,
                  100000000,
                  into: lots[i].values,
                  id: ValueKey(i == 0 ? 'cost' : 'cost$i'),
                ),
                if (tracked) ...lotFields(lots[i], i),
              ],
              if (widget.opening && tracked && lots.length < 20)
                OutlinedButton(
                  onPressed: () => setState(() => lots.add(_Lot())),
                  child: const Text('Thêm lô'),
                ),
              if (!widget.opening) ...[
                numeric('fee', 'Chi phí nhập (₫)', 0, 1000000000000),
                if (widget.pay)
                  numeric('paid', 'Đã trả nhà cung cấp (₫)', 0, 1000000000000)
                else
                  const Text('Kế toán ghi nhận thanh toán.'),
              ],
              if (total != null)
                Text(
                  widget.opening
                      ? 'Giá trị tồn đầu kỳ ${money(total!)}'
                      : 'Tổng ${money(total!)}',
                  style: strong,
                ),
              if (!widget.opening &&
                  total != null &&
                  paid != null &&
                  paid <= total!)
                Text('Còn phải trả ${money(total! - paid)}'),
              FilledButton(
                onPressed: submit,
                child: Text(
                  widget.opening ? 'Ghi tồn đầu kỳ' : 'Ghi phiếu nhập',
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }
}
