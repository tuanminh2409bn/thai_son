part of 'main.dart';

Widget sheetHeading(BuildContext context, String title) => Row(
  children: [
    Expanded(child: Text(title, style: strong.copyWith(fontSize: 20))),
    IconButton(
      tooltip: 'Đóng',
      style: IconButton.styleFrom(
        backgroundColor: backdrop,
        minimumSize: const Size.square(44),
      ),
      icon: const _PhIcon(Icons.close, size: 20),
      onPressed: () => Navigator.pop(context),
    ),
  ],
);

Widget paired(String title, String value, {TextStyle? style}) => Wrap(
  alignment: WrapAlignment.spaceBetween,
  crossAxisAlignment: WrapCrossAlignment.center,
  spacing: 8,
  runSpacing: 4,
  children: [
    Text(title, style: secondary),
    Text(value, style: style ?? strong, textAlign: TextAlign.end),
  ],
);

class _EntrySheet extends StatelessWidget {
  final String title;
  final List<Widget> fields;
  final Widget action;
  const _EntrySheet(this.title, this.fields, this.action);
  @override
  Widget build(BuildContext context) => Padding(
    padding: EdgeInsets.only(bottom: MediaQuery.viewInsetsOf(context).bottom),
    child: SafeArea(
      top: false,
      child: Padding(
        padding: const EdgeInsets.fromLTRB(18, 0, 18, 14),
        child: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Flexible(
              child: SingleChildScrollView(
                keyboardDismissBehavior:
                    ScrollViewKeyboardDismissBehavior.onDrag,
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: [
                    Center(
                      child: Container(
                        margin: const EdgeInsets.symmetric(vertical: 10),
                        width: 42,
                        height: 4,
                        decoration: BoxDecoration(
                          color: const Color(0xffc6cfdb),
                          borderRadius: BorderRadius.circular(4),
                        ),
                      ),
                    ),
                    sheetHeading(context, title),
                    const SizedBox(height: 12),
                    ...fields,
                    const SizedBox(height: 14),
                  ],
                ),
              ),
            ),
            action,
          ],
        ),
      ),
    ),
  );
}

class _QuantitySheet extends StatefulWidget {
  final Line line;
  final Data buyer;
  final String warehouse;
  final int stock;
  final PhotoSession? photoSession;
  const _QuantitySheet(
    this.line,
    this.buyer,
    this.warehouse,
    this.stock,
    this.photoSession,
  );
  @override
  State<_QuantitySheet> createState() => _QuantitySheetState();
}

class _QuantitySheetState extends State<_QuantitySheet> {
  bool firstTap = true;
  late final input = TextEditingController.fromValue(
    TextEditingValue(
      text: number.format(widget.line.qty),
      selection: TextSelection(
        baseOffset: 0,
        extentOffset: number.format(widget.line.qty).length,
      ),
    ),
  );

  @override
  void dispose() {
    input.dispose();
    super.dispose();
  }

  void setQty(int n) => setState(() {
    input.value = TextEditingValue(
      text: number.format(n),
      selection: TextSelection.collapsed(offset: number.format(n).length),
    );
  });
  @override
  Widget build(BuildContext context) {
    final line = widget.line, p = line.product;
    final qty = unsigned(input.text);
    final limit = widget.stock.clamp(0, 10000000);
    final valid = qty != null && qty >= 1 && qty <= limit;
    final preview = valid ? Line(p, unit: line.unit, qty: qty) : null;
    Widget step(bool plus) => IconButton(
      tooltip: plus ? 'Tăng số lượng' : 'Giảm số lượng',
      style: IconButton.styleFrom(
        backgroundColor: tint,
        foregroundColor: blue,
        minimumSize: const Size(50, 54),
        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(10)),
      ),
      onPressed: valid && (plus ? qty < limit : qty > 1)
          ? () => setQty(qty + (plus ? 1 : -1))
          : null,
      icon: _PhIcon(plus ? Icons.add : Icons.remove),
    );
    return _EntrySheet(
      'Số lượng bán',
      [
        Row(
          children: [
            _Bag(photoSession: widget.photoSession, product: p),
            const SizedBox(width: 12),
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(p['name'], style: strong),
                  Text(
                    "${line.sku} · ${spec(p)} · ${money(line.price(widget.buyer))}/${p['unit']}",
                    style: secondary,
                  ),
                ],
              ),
            ),
          ],
        ),
        const SizedBox(height: 14),
        const Divider(),
        const SizedBox(height: 14),
        paired(
          'Số lượng',
          '${widget.warehouse} còn ${number.format(widget.stock)} ${line.unit}',
          style: secondary,
        ),
        const SizedBox(height: 8),
        Row(
          children: [
            step(false),
            const SizedBox(width: 6),
            Expanded(
              child: TextField(
                controller: input,
                keyboardType: TextInputType.number,
                inputFormatters: _integerFormatters,
                textAlign: TextAlign.center,
                onTap: () {
                  if (!firstTap) return;
                  firstTap = false;
                  input.selection = TextSelection(
                    baseOffset: 0,
                    extentOffset: input.text.length,
                  );
                },
                style: strong.copyWith(fontSize: 22),
                decoration: InputDecoration(
                  contentPadding: const EdgeInsets.symmetric(
                    vertical: 14,
                    horizontal: 8,
                  ),
                  hintText: 'Số lượng',
                  suffixText: line.unit,
                  suffixStyle: secondary,
                  enabledBorder: OutlineInputBorder(
                    borderSide: BorderSide(
                      color: valid ? blue : orange,
                      width: 1.5,
                    ),
                    borderRadius: BorderRadius.circular(12),
                  ),
                ),
                onChanged: (_) => setState(() {}),
              ),
            ),
            const SizedBox(width: 6),
            step(true),
          ],
        ),
        const SizedBox(height: 10),
        if (preview == null) ...[
          const Text('Số lượng không hợp lệ.', style: TextStyle(color: orange)),
          Text(
            qty != null && qty > widget.stock
                ? '${widget.warehouse} chỉ còn ${number.format(widget.stock)} ${line.unit}.'
                : 'Nhập số nguyên từ 1 đến ${number.format(limit)} ${line.unit}.',
          ),
        ] else ...[
          if (p['kg'] > 0 && line.unit != 'kg')
            paired(
              'Quy đổi',
              '${number.format(preview.qty * preview.factor)} kg',
            ),
          const SizedBox(height: 12),
          paired(
            'Thành tiền',
            money(preview.total(widget.buyer)),
            style: priceStyle.copyWith(fontSize: 22),
          ),
        ],
      ],
      FilledButton(
        onPressed: valid ? () => Navigator.pop(context, qty) : null,
        child: Wrap(
          alignment: WrapAlignment.center,
          spacing: 5,
          children: [
            const Text('Áp dụng'),
            if (valid) Text('${number.format(qty)} ${line.unit}'),
          ],
        ),
      ),
    );
  }
}

class _MoneyEntry extends StatefulWidget {
  final String label;
  final int? initial;
  final ValueChanged<String> change;
  final String? error;
  final bool large;
  final Key? fieldKey;
  const _MoneyEntry(
    this.label,
    this.change, {
    super.key,
    this.initial,
    this.error,
    this.large = false,
    this.fieldKey,
  });
  @override
  State<_MoneyEntry> createState() => _MoneyEntryState();
}

class _MoneyEntryState extends State<_MoneyEntry> {
  late final input = TextEditingController(
    text: widget.initial == null ? '' : number.format(widget.initial),
  );
  final focus = FocusNode();
  @override
  void initState() {
    super.initState();
    focus.addListener(() {
      if (!mounted) return;
      if (focus.hasFocus) {
        input.selection = TextSelection(
          baseOffset: 0,
          extentOffset: input.text.length,
        );
      }
    });
  }

  @override
  void dispose() {
    focus.dispose();
    input.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) => TextFormField(
    key: widget.fieldKey,
    controller: input,
    focusNode: focus,
    keyboardType: TextInputType.number,
    inputFormatters: _integerFormatters,
    textAlign: TextAlign.end,
    style: priceStyle.copyWith(color: ink, fontSize: widget.large ? 23 : 18),
    decoration: InputDecoration(
      labelText: widget.label,
      errorText: widget.error,
      prefixText: '₫  ',
      prefixStyle: secondary,
      floatingLabelBehavior: FloatingLabelBehavior.always,
    ),
    onChanged: widget.change,
  );
}

class _FormPage extends StatelessWidget {
  final Widget title, content;
  final List<Widget> actions;
  final Widget? message;
  const _FormPage({
    required this.title,
    required this.content,
    required this.actions,
    this.message,
  });
  @override
  Widget build(BuildContext context) => Scaffold(
    backgroundColor: Colors.white,
    appBar: AppBar(
      title: title,
      titleTextStyle: Theme.of(context).textTheme.titleLarge!
          .merge(strong)
          .copyWith(fontSize: 18),
      bottom: const PreferredSize(
        preferredSize: Size.fromHeight(1),
        child: Divider(),
      ),
    ),
    body: SafeArea(
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Expanded(
            child: SingleChildScrollView(
              keyboardDismissBehavior: ScrollViewKeyboardDismissBehavior.onDrag,
              padding: const EdgeInsets.fromLTRB(18, 14, 18, 20),
              child: content,
            ),
          ),
          const Divider(),
          Padding(
            padding: const EdgeInsets.fromLTRB(16, 10, 16, 12),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                if (message != null)
                  Padding(
                    padding: const EdgeInsets.only(bottom: 8),
                    child: message!,
                  ),
                Row(
                  children: [
                    actions.first,
                    const SizedBox(width: 8),
                    Expanded(child: actions.last),
                  ],
                ),
              ],
            ),
          ),
        ],
      ),
    ),
  );
}
