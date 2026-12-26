part of 'main.dart';

class Payment extends StatefulWidget {
  final int total, reduction, bill;
  final String name, location, method, items;
  final VoidCallback? pickCustomer;
  final int deposit, available;
  final bool allowBenefit, canOverride;
  final Data? rule;
  final int balance, late;
  final Data? bankAccount;
  final String qrNote;
  const Payment({
    super.key,
    required this.total,
    this.bill = 1,
    this.items = '',
    this.pickCustomer,
    this.reduction = 0,
    required this.name,
    required this.location,
    required this.method,
    required this.deposit,
    required this.available,
    required this.allowBenefit,
    this.canOverride = false,
    this.rule,
    this.balance = 0,
    this.late = 0,
    this.bankAccount,
    this.qrNote = 'THAI SON',
  });
  @override
  State<Payment> createState() => _PaymentState();
}

class _PaymentState extends State<Payment> {
  late String method = widget.method;
  bool submitted = false;
  late int paid = widget.total;
  int transfer = 0, card = 0, points = 0, discount = 0;
  String voucher = '';
  final approval = TextEditingController();
  @override
  void dispose() {
    approval.dispose();
    super.dispose();
  }

  bool benefit = false;
  int resetPaid = 0;
  Widget amountField(
    String label,
    ValueChanged<int> change, {
    bool currency = true,
  }) {
    void edit(String v) =>
        setState(() => change(v.isEmpty ? 0 : unsigned(v) ?? -1));
    return Padding(
      padding: const EdgeInsets.only(top: 14),
      child: currency
          ? _MoneyEntry(label, edit, key: ValueKey(label))
          : TextFormField(
              keyboardType: TextInputType.number,
              inputFormatters: _integerFormatters,
              decoration: InputDecoration(labelText: label),
              onChanged: edit,
            ),
    );
  }

  Widget methodButton(String m) {
    final selected = method == m;
    final icon = switch (m) {
      'Tiền mặt' => Icons.payments_outlined,
      'Chuyển khoản' => Icons.account_balance_outlined,
      'Thẻ' => Icons.credit_card,
      _ => Icons.grid_view_rounded,
    };
    return Semantics(
      selected: selected,
      child: OutlinedButton(
        style: OutlinedButton.styleFrom(
          minimumSize: const Size(0, 50),
          foregroundColor: selected ? blue : ink,
          backgroundColor: selected ? tint : Colors.white,
          side: BorderSide(
            color: selected ? blue : const Color(0xffd6deea),
            width: selected ? 1.5 : 1,
          ),
          padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 10),
          shape: RoundedRectangleBorder(
            borderRadius: BorderRadius.circular(10),
          ),
        ),
        onPressed: () => setState(() {
          if (m != method) {
            method = m;
            transfer = card = 0;
          }
        }),
        child: Row(
          mainAxisAlignment: MainAxisAlignment.center,
          children: [
            _PhIcon(icon, size: 19),
            const SizedBox(width: 7),
            Flexible(child: Text(m, textAlign: TextAlign.center)),
            if (selected) ...[
              const SizedBox(width: 5),
              const _PhIcon(Icons.check_circle, size: 17),
            ],
          ],
        ),
      ),
    );
  }

  Widget panel(List<Widget> children) => Container(
    margin: const EdgeInsets.only(bottom: 10),
    padding: const EdgeInsets.fromLTRB(18, 14, 18, 16),
    color: Colors.white,
    child: Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: children,
    ),
  );
  @override
  Widget build(BuildContext context) {
    final split = method == 'Kết hợp';
    final bank = split
        ? transfer
        : method == 'Chuyển khoản'
        ? paid
        : 0;
    final byCard = split
        ? card
        : method == 'Thẻ'
        ? paid
        : 0;
    final cash = paid - bank - byCard;
    final total = widget.total - discount - points * 1000;
    final correct =
        points >= 0 &&
        discount >= 0 &&
        voucher.length <= 24 &&
        points <= widget.available.clamp(0, 1000000000) &&
        (voucher.isEmpty ? discount == 0 : discount > 0 && points == 0) &&
        (total > 0 || (widget.total == 0 && total == 0));
    final applyLimit = widget.rule != null && widget.rule!['active'] != false;
    final mayApprove = widget.canOverride && widget.rule != null;
    final requiresApproval =
        total > paid &&
        (widget.late > 0 ||
            (applyLimit &&
                widget.balance + total - paid > widget.rule!['limit']));
    final sound =
        correct &&
        paid >= 0 &&
        paid <= total &&
        cash >= 0 &&
        bank >= 0 &&
        byCard >= 0;
    final valid =
        sound &&
        total + widget.deposit <= 1000000000000 &&
        (!requiresApproval || (mayApprove && approval.text.trim().isNotEmpty));
    final compact =
        MediaQuery.textScalerOf(context).scale(14) > 19 ||
        MediaQuery.sizeOf(context).width < 350;
    return Scaffold(
      appBar: AppBar(
        title: const Text('Thanh toán', style: strong),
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
                keyboardDismissBehavior:
                    ScrollViewKeyboardDismissBehavior.onDrag,
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: [
                    panel([
                      Row(
                        children: [
                          const CircleAvatar(
                            backgroundColor: tint,
                            foregroundColor: blue,
                            child: _PhIcon(Icons.person_outline),
                          ),
                          const SizedBox(width: 10),
                          Expanded(
                            child: Column(
                              crossAxisAlignment: CrossAxisAlignment.start,
                              children: [
                                Text(widget.name, style: strong),
                                Text(
                                  '${widget.location} · HĐ ${widget.bill}',
                                  style: secondary,
                                ),
                              ],
                            ),
                          ),
                        ],
                      ),
                      const SizedBox(height: 12),
                      const Divider(),
                      const SizedBox(height: 12),
                      paired(
                        'Tiền hàng${widget.items.isEmpty ? '' : ' · ${widget.items}'}',
                        money(widget.total + widget.deposit + widget.reduction),
                      ),
                      if (widget.reduction > 0)
                        summary('Chiết khấu', widget.reduction),
                      if (widget.deposit > 0)
                        Text(
                          'Đã cọc ${money(widget.deposit)}',
                          textAlign: TextAlign.end,
                          style: secondary,
                        ),
                      if (widget.allowBenefit && !benefit)
                        Align(
                          alignment: Alignment.centerLeft,
                          child: TextButton.icon(
                            style: TextButton.styleFrom(
                              padding: EdgeInsets.zero,
                            ),
                            onPressed: () => setState(() => benefit = true),
                            icon: const _PhIcon(Icons.sell_outlined, size: 18),
                            label: const Text('Voucher hoặc điểm'),
                          ),
                        ),
                      if (benefit) ...[
                        const SizedBox(height: 16),
                        TextFormField(
                          decoration: const InputDecoration(
                            labelText: 'Mã voucher',
                          ),
                          textCapitalization: TextCapitalization.characters,
                          onChanged: (v) =>
                              setState(() => voucher = v.trim().toUpperCase()),
                        ),
                        amountField('Giá trị voucher (₫)', (v) => discount = v),
                        if (widget.available > 0)
                          amountField(
                            'Dùng điểm (có ${number.format(widget.available)})',
                            (v) => points = v,
                            currency: false,
                          ),
                        if (!correct)
                          const Text(
                            'Kiểm tra ưu đãi. Chỉ dùng voucher hoặc điểm.',
                          ),
                      ],
                      if (benefit && correct)
                        summary('Giảm thêm', discount + points * 1000),
                      if (correct) ...[
                        const SizedBox(height: 8),
                        paired(
                          'Cần thu lần này',
                          money(total),
                          style: priceStyle.copyWith(fontSize: 27),
                        ),
                      ],
                    ]),
                    panel([
                      const Text('Phương thức thu', style: strong),
                      const SizedBox(height: 12),
                      if (compact)
                        for (final m in methods)
                          Padding(
                            padding: const EdgeInsets.only(bottom: 6),
                            child: methodButton(m),
                          )
                      else
                        for (final i in [0, 2]) ...[
                          IntrinsicHeight(
                            child: Row(
                              crossAxisAlignment: CrossAxisAlignment.stretch,
                              children: [
                                Expanded(child: methodButton(methods[i])),
                                const SizedBox(width: 8),
                                Expanded(child: methodButton(methods[i + 1])),
                              ],
                            ),
                          ),
                          const SizedBox(height: 8),
                        ],
                      const SizedBox(height: 8),
                      const Divider(),
                      Wrap(
                        alignment: WrapAlignment.spaceBetween,
                        crossAxisAlignment: WrapCrossAlignment.center,
                        children: [
                          const Text('Khách trả lần này', style: strong),
                          TextButton(
                            onPressed: correct
                                ? () {
                                    FocusScope.of(context).unfocus();
                                    setState(() {
                                      paid = total;
                                      resetPaid++;
                                    });
                                  }
                                : null,
                            child: const Text('Thu đủ'),
                          ),
                        ],
                      ),
                      const SizedBox(height: 5),
                      _MoneyEntry(
                        'Đã thu (₫)',
                        (v) => setState(() => paid = unsigned(v) ?? -1),
                        key: ValueKey(resetPaid),
                        fieldKey: const ValueKey('paid'),
                        large: true,
                        initial: paid,
                        error: paid < 0
                            ? 'Nhập số nguyên không âm'
                            : paid > total
                            ? 'Vượt số cần thu'
                            : null,
                      ),
                      if (split) ...[
                        amountField('Chuyển khoản (₫)', (v) => transfer = v),
                        amountField('Thẻ (₫)', (v) => card = v),
                        const SizedBox(height: 10),
                        if (cash >= 0 && bank >= 0 && byCard >= 0)
                          Text(
                            'Tiền mặt ${money(cash)}',
                            style: strong,
                            textAlign: TextAlign.end,
                          )
                        else
                          Text(
                            bank < 0 || byCard < 0
                                ? 'Nhập số nguyên không âm'
                                : 'Chuyển khoản và thẻ vượt số đã thu ${money(-cash)}.',
                            style: const TextStyle(color: orange),
                          ),
                      ] else if (paid >= 0) ...[
                        const SizedBox(height: 12),
                        paired(method, money(paid)),
                      ],
                      if (bank > 0 && widget.bankAccount != null)
                        transferPanel(widget.bankAccount!, bank, widget.qrNote),
                    ]),
                    if (widget.pickCustomer != null && sound && paid < total)
                      Material(
                        color: Colors.white,
                        child: ListTile(
                          title: const Text(
                            'Chọn khách để theo dõi nợ',
                            style: priceStyle,
                          ),
                          subtitle: const Text(
                            'Quay về giỏ để kiểm tra lại giá.',
                          ),
                          trailing: const _PhIcon(
                            Icons.chevron_right,
                            color: blue,
                          ),
                          onTap: widget.pickCustomer,
                        ),
                      ),
                    if (applyLimit || requiresApproval)
                      panel([
                        if (applyLimit)
                          Text(
                            "Công nợ ${money(widget.balance)} / ${money(widget.rule!['limit'])}",
                          ),
                        if (requiresApproval) ...[
                          Text(
                            widget.late > 0 ? 'Có nợ quá hạn' : 'Vượt hạn mức',
                            style: TextStyle(
                              color: Theme.of(context).colorScheme.error,
                            ),
                          ),
                          if (mayApprove)
                            TextField(
                              maxLength: 100,
                              decoration: const InputDecoration(
                                labelText: 'Lý do duyệt ngoại lệ',
                              ),
                              controller: approval,
                              onChanged: (_) => setState(() {}),
                            )
                          else
                            const Text(
                              'Thu đủ tiền hoặc lưu báo giá để Giám đốc kiểm tra.',
                            ),
                        ],
                      ]),
                  ],
                ),
              ),
            ),
            const Divider(),
            Container(
              color: Colors.white,
              padding: const EdgeInsets.fromLTRB(16, 10, 16, 12),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  Semantics(
                    liveRegion: true,
                    child: Text(
                      sound
                          ? 'Còn nợ ${money(total - paid)}'
                          : 'Kiểm tra số tiền',
                      textAlign: TextAlign.end,
                      style: strong.copyWith(
                        fontSize: compact ? 14 : 16,
                        color: sound && paid == total ? green : orange,
                      ),
                    ),
                  ),
                  const SizedBox(height: 9),
                  FilledButton(
                    style: FilledButton.styleFrom(
                      textStyle: Theme.of(context).textTheme.labelLarge!
                          .copyWith(
                            fontWeight: FontWeight.w700,
                            fontSize: compact ? 14 : 16,
                          ),
                      padding: EdgeInsets.symmetric(
                        horizontal: 12,
                        vertical: compact ? 8 : 12,
                      ),
                    ),
                    onPressed: valid
                        ? () {
                            if (submitted) return;
                            submitted = true;
                            Navigator.pop(context, <String, dynamic>{
                              'paid': paid,
                              'total': total,
                              'bank': bank,
                              'card': byCard,
                              if (requiresApproval)
                                'exception': {
                                  'rev': widget.rule!['rev'],
                                  'reason': approval.text.trim(),
                                  'before': widget.balance,
                                },
                              if (points > 0) 'points': points,
                              if (voucher.isNotEmpty) 'voucher': voucher,
                            });
                          }
                        : null,
                    child: Wrap(
                      alignment: WrapAlignment.center,
                      spacing: 8,
                      children: [
                        Text(
                          requiresApproval && mayApprove
                              ? 'Duyệt và bán'
                              : 'Xác nhận',
                        ),
                        if (sound && paid == 0 && total > 0)
                          Text(
                            requiresApproval && mayApprove
                                ? 'chịu'
                                : 'bán chịu',
                          )
                        else if (sound) ...[
                          if (!compact) const Text('·'),
                          Text(
                            total == 0 && widget.deposit > 0
                                ? 'Đã cọc đủ'
                                : 'Thu ${money(paid)}',
                          ),
                        ],
                      ],
                    ),
                  ),
                ],
              ),
            ),
          ],
        ),
      ),
    );
  }

  Widget summary(String title, int value, {bool primary = false}) => Padding(
    padding: const EdgeInsets.symmetric(vertical: 10),
    child: Wrap(
      alignment: WrapAlignment.spaceBetween,
      spacing: 8,
      children: [
        Text(title),
        Text(
          money(value),
          style: primary ? priceStyle.copyWith(fontSize: 22) : strong,
        ),
      ],
    ),
  );
}
