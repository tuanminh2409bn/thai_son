part of 'main.dart';

const _stages = [
  'Chờ giao',
  'Đang giao',
  'Đã giao',
  'Giao thất bại',
  'Đang chuyển hoàn',
  'Đã kiểm nhận',
  'Đã hoàn hàng',
];
const _step = {
  'dispatch': 'Phân công giao',
  'retry': 'Giao lại',
  'done': 'Xác nhận đã giao',
  'fail': 'Báo giao thất bại',
  'back': 'Chuyển hoàn',
  'hold': 'Ghi thiếu hoặc hỏng',
  'inspect': 'Kiểm nhận hàng hoàn',
  'approve': 'Duyệt nhập và hoàn tiền',
  'approved': 'Đã nhập lại kho',
  'cod': 'Đối soát COD',
};
int _left(Data d) => d['stage'] == 2 && d['closed'] != true
    ? (d['cod'] ?? 0) - (d['settled'] ?? 0)
    : 0;
List<String> _options(Data d, bool Function(String) can) => [
  if (can('deliver'))
    ...switch (d['stage']) {
      0 => ['dispatch'],
      1 => ['done', 'fail'],
      3 => ['retry', 'back'],
      _ => <String>[],
    },
  if (can('cod') && _left(d) > 0) 'cod',
  if (can('inspectBack') && d['stage'] == 4) ...['hold', 'inspect'],
  if (can('return') && d['stage'] == 5) 'approve',
];

extension _Shipping on _CounterState {
  bool get shipping =>
      ['deliver', 'report', 'return', 'cod', 'inspectBack'].any(can);
  Widget shippingTile() {
    final items = list('delivery').where(here).toList();
    final count = items.where((d) => _options(d, can).isNotEmpty).length;
    return Card(
      color: Colors.white,
      elevation: 0,
      child: ListTile(
        leading: const _PhIcon(Icons.local_shipping_outlined, color: blue),
        title: const Text('Giao hàng và COD'),
        subtitle: Text(
          '${number.format(count)} cần xử lý · ${number.format(items.length)} đơn tại kho',
        ),
        trailing: const _PhIcon(Icons.chevron_right),
        onTap: hasDrafts ? null : openShipments,
      ),
    );
  }

  Future<void> openShipments() async {
    if (hasDrafts || !shipping || busy || stale || pending != null) return;
    final items = list('delivery').where(here).toList();
    final session = api!;
    final rights = Set<String>.from(state['actions']);
    final currentWarehouse = warehouse;
    final snapshot = state;
    final result = await Navigator.of(context).push<Data>(
      MaterialPageRoute(
        builder: (_) => _Shipments(
          items: items,
          api: session,
          onExpired: () {
            if (mounted && api == session) expire();
          },
          warehouse: currentWarehouse,
          can: rights.contains,
          epoch: snapshot['epoch'],
          version: snapshot['version'],
        ),
      ),
    );
    if (result != null &&
        mounted &&
        session == api &&
        warehouse == currentWarehouse) {
      if (result['reload'] == true) {
        await refresh();
        return;
      }
      await perform(result);
    }
  }

  Future<void> staffAccess() async {
    final staff = list('users').where((u) => u['role'] != 'admin').toList();
    bool assigned(Data u) =>
        _roleNames.containsKey(u['role']) &&
        state['roleOptions'][u['role']] is List;
    final user = await showModalBottomSheet<Data>(
      context: context,
      showDragHandle: true,
      isScrollControlled: true,
      useSafeArea: true,
      builder: (ctx) => SafeArea(
        child: ListView(
          shrinkWrap: true,
          children: [
            const ListTile(
              title: Text('Phân quyền nhân viên'),
              subtitle: Text(
                'Chọn nhân viên để giới hạn quyền. Đổi kho và khóa tài khoản trên Web.',
              ),
            ),
            if (staff.isEmpty) const ListTile(title: Text('Chưa có nhân viên')),
            for (final u in staff)
              ListTile(
                title: Text(u['name']),
                subtitle: Text(
                  "${u['login']} · ${assigned(u) ? _roleNames[u['role']] : 'Cần gán lại vai trò trên Web'} · ${(u['scope'] as List).join(', ')}",
                ),
                enabled: assigned(u),
                trailing: assigned(u)
                    ? const _PhIcon(Icons.chevron_right)
                    : null,
                onTap: assigned(u) ? () => Navigator.pop(ctx, u) : null,
              ),
          ],
        ),
      ),
    );
    if (user == null || !mounted) return;
    final disabled = Set<String>.from(user['disabled']);
    final keys = List<String>.from(state['roleOptions'][user['role']]);
    bool blocked(String k) =>
        disabled.contains(k) ||
        List<String>.from(state['requires'][k] ?? []).any(blocked);
    String remaining() {
      final labels = keys
          .where((k) => !blocked(k))
          .map((k) => _accessLabels[k] ?? k);
      return labels.isEmpty ? 'Không có thao tác' : labels.join(', ');
    }

    final save = await showDialog<bool>(
      context: context,
      builder: (ctx) => StatefulBuilder(
        builder: (ctx, rebuild) => _FormPage(
          title: Text(user['name']),
          content: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              Text(
                "${_roleNames[user['role']]} · ${(user['scope'] as List).join(', ')}",
                style: priceStyle,
              ),
              const SizedBox(height: 12),
              const Text(
                'Đánh dấu quyền muốn khóa ở mọi kho đã cấp. Lưu sẽ đăng xuất nhân viên.',
              ),
              const SizedBox(height: 8),
              Text('Còn dùng được · ${remaining()}', style: secondary),
              const SizedBox(height: 12),
              const Divider(),
              for (final k in keys)
                CheckboxListTile(
                  contentPadding: EdgeInsets.zero,
                  title: Text(_accessLabels[k] ?? k),
                  subtitle: blocked(k) && !disabled.contains(k)
                      ? const Text('Bị khóa theo quyền liên quan')
                      : null,
                  value: disabled.contains(k),
                  onChanged: (v) => rebuild(() {
                    if (v == true) {
                      disabled.add(k);
                    } else {
                      disabled.remove(k);
                    }
                  }),
                ),
            ],
          ),
          actions: [
            TextButton(
              onPressed: () => Navigator.pop(ctx),
              child: const Text('Hủy'),
            ),
            FilledButton(
              onPressed: () => Navigator.pop(ctx, true),
              child: const Text('Lưu quyền'),
            ),
          ],
        ),
      ),
    );
    if (save != true || !mounted) return;
    await run(() async {
      await api!.request('/users', {
        ...user,
        'active': user['active'] == 1,
        'disabled': disabled.toList(),
      });
      final data = await api!.request('/state');
      if (mounted) {
        accept(data);
        notice = 'Đã lưu quyền nhân viên.';
      }
    });
  }
}

const _accessLabels = {
  'quote': 'Báo giá',
  'reserve': 'Đặt hàng',
  'openShift': 'Mở ca',
  'closeShift': 'Kết ca',
  'deliver': 'Điều phối giao hàng',
  'stockDraft': 'Lập phiếu kho',
  'stockDecision': 'Duyệt phiếu kho',
  'overrideCredit': 'Duyệt vượt hạn mức',
  'cancelTicket': 'Hủy phiếu',
  'cancelTransfer': 'Hủy chuyển',
  'allocate': 'Phân bổ công nợ',
  'supplierReturn': 'Trả hàng nhập',
  'quickReturn': 'Trả nhanh',
  'exchange': 'Đổi hàng',
  'sell': 'Bán hàng',
  'purchase': 'Nhập hàng',
  'transfer': 'Chuyển kho',
  'receive': 'Nhận hàng',
  'count': 'Kiểm kê trực tiếp',
  'collect': 'Thu nợ',
  'pay': 'Trả nợ',
  'return': 'Trả hàng',
  'cod': 'Đối soát COD',
  'report': 'Xem báo cáo',
  'viewCost': 'Xem giá vốn',
  'exportFile': 'Xuất tệp',
  'catalog': 'Sửa danh mục',
  'opening': 'Nợ đầu kỳ',
  'cash': 'Thu chi',
  'branch': 'Quản lý chi nhánh',
  'warehouse': 'Quản lý kho',
  'inspectBack': 'Kiểm nhận hàng hoàn',
  'cashType': 'Nhóm thu chi',
  'staff': 'Hồ sơ nhân viên',
  'clock': 'Chấm công',
  'attendance': 'Bảng công',
  'payroll': 'Bảng lương',
  'setting': 'Mẫu in và chuyển khoản',
  'closePeriod': 'Chốt kỳ sổ',
};

String _inspection(dynamic items) => records(items)
    .map(
      (l) =>
          "${l['sku']} · Nhận ${number.format(l['qty'])} ${l['unit']}, hỏng ${number.format(l['damaged'] ?? 0)}",
    )
    .join('\n');

class _Shipments extends StatefulWidget {
  final List<Data> items;
  final Api api;
  final VoidCallback onExpired;
  final String warehouse, epoch;
  final int version;
  final bool Function(String) can;
  const _Shipments({
    required this.items,
    required this.api,
    required this.onExpired,
    required this.warehouse,
    required this.epoch,
    required this.version,
    required this.can,
  });
  @override
  State<_Shipments> createState() => _ShipmentsState();
}

class _ShipmentsState extends State<_Shipments> {
  final query = TextEditingController();
  String stage = '', error = '';
  int page = 0, total = 0;
  bool loading = true;
  List<Data> rows = [];
  @override
  void initState() {
    super.initState();
    fetchPage(0);
  }

  @override
  void dispose() {
    query.dispose();
    super.dispose();
  }

  Future<void> fetchPage(int index) async {
    FocusManager.instance.primaryFocus?.unfocus();
    setState(() {
      loading = true;
      error = '';
    });
    // A session failure can arrive after the operator has left the route.
    final onExpired = widget.onExpired;
    try {
      final result = await widget.api.request('/page', {
        'epoch': widget.epoch,
        'version': widget.version,
        'list': 'delivery',
        'warehouse': widget.warehouse,
        'query': query.text.trim(),
        'page': index,
        'limit': 10,
        'facets': filters,
      });
      if (!mounted) return;
      final data = {for (final d in widget.items) d['id']: d};
      if (result['version'] != null && result['version'] != widget.version) {
        throw ApiError(409, 'Đơn giao đã thay đổi. Hãy làm mới.');
      }
      rows = records(result['rows'])
          .map(
            (r) =>
                data[r['key']] ??
                (throw ApiError(
                  409,
                  'Đơn giao không còn trong sổ. Hãy làm mới.',
                )),
          )
          .toList();
      page = result['page'];
      total = result['total'];
    } on ApiError catch (e) {
      if (e.status == 403) {
        onExpired();
        return;
      }
      error = e.message;
    } catch (_) {
      error = 'Không tải được đơn giao. Kiểm tra kết nối.';
    }
    if (mounted) setState(() => loading = false);
  }

  Future<void> open(Data d) async {
    final op = await showModalBottomSheet<String>(
      context: context,
      isScrollControlled: true,
      showDragHandle: true,
      useSafeArea: true,
      builder: (ctx) => SafeArea(
        child: ListView(
          shrinkWrap: true,
          padding: const EdgeInsets.fromLTRB(20, 0, 20, 24),
          children: [
            sheetHeading(ctx, "${d['id']} · ${_stages[d['stage']]}"),
            const Divider(),
            const SizedBox(height: 12),
            if (d['address'] != null) Text("${d['name']} · ${d['address']}"),
            if (d['driver'] != null) ...[
              Text("${d['recipient']} · ${d['phone']}"),
              Text(
                "${d['route']} · ${d['driver']} · ${number.format(d['weight'])}/${number.format(d['capacity'])} kg",
              ),
              if (d['run'] != null)
                Text(
                  "Chuyến ${d['run']} · Xe ${d['vehicle']} · Đang chở ${number.format(d['loaded'])}/${number.format(d['capacity'])} kg",
                  style: const TextStyle(
                    color: blue,
                    fontWeight: FontWeight.w600,
                  ),
                ),
              Text("Cước tham khảo ${money(d['fee'] ?? 0)}"),
              Text("Thu hộ ${money(d['settled'])} / ${money(d['cod'])}"),
            ],
            if (d['due'] != null)
              Text(
                "Còn nợ ${money(d['due'])}",
                style: const TextStyle(
                  fontWeight: FontWeight.bold,
                  color: blue,
                ),
              ),
            const Divider(),
            for (final l in records(d['lines']))
              Text(
                "${l['sku']} · ${l['name']} · ${number.format(l['qty'])} ${l['unit']}",
              ),
            if (d['hold'] != null) ...[
              Text(
                "Chờ xử lý · ${d['hold']['reason']}",
                style: const TextStyle(color: Colors.deepOrange),
              ),
              Text(_inspection(d['hold']['items'])),
            ],
            for (final h in records(d['history'] ?? []))
              ListTile(
                contentPadding: EdgeInsets.zero,
                dense: true,
                leading: const _PhIcon(Icons.check_circle_outline, color: blue),
                title: Text("${_step[h['op']]} · ${h['actor']}"),
                subtitle: Text(
                  "${DateFormat('dd/MM HH:mm').format(DateTime.parse(h['time']).toUtc().add(const Duration(hours: 7)))} ${h['reason'] ?? ''} ${h['amount'] == null ? '' : money(h['amount'])}${h['checked'] == null ? '' : '\n${_inspection(h['checked'])}'}",
                ),
              ),
            for (final op in _options(d, widget.can))
              Padding(
                padding: const EdgeInsets.only(top: 8),
                child: FilledButton.tonal(
                  onPressed: () => Navigator.pop(ctx, op),
                  child: Text(_step[op]!),
                ),
              ),
          ],
        ),
      ),
    );
    if (op == null || !mounted) return;
    final action = await showDialog<Data>(
      context: context,
      builder: (_) => _ShippingAction(d, op, {
        for (final t in widget.items)
          if (t['run'] != null) t['run'] as String: t,
      }),
    );
    if (mounted && action != null) Navigator.pop(context, action);
  }

  Map<String, String> get filters => switch (stage) {
    'Chờ đối soát' || 'Chuyển nợ' => {'Thu hộ': stage},
    'Thiếu hoặc hỏng' => {'Chênh lệch': stage},
    'Chờ duyệt' => {'Trạng thái': _stages[5]},
    'Giao lại' => {'Trạng thái': _stages[3]},
    _ => {'Trạng thái': stage},
  };

  Widget _order(Data d) {
    final int s = d['stage'];
    final weight = d['weight'] ?? d['minimum'];
    final problem = d['hold'] != null || s == 3;
    return InkWell(
      onTap: () => open(d),
      child: Padding(
        padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 14),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Row(
              children: [
                Expanded(
                  child: Text(
                    "${d['id']} · ${_stages[s]}",
                    style: strong.copyWith(
                      color: problem
                          ? orange
                          : s == 2
                          ? green
                          : blue,
                    ),
                  ),
                ),
                const _PhIcon(Icons.chevron_right, color: muted),
              ],
            ),
            const SizedBox(height: 8),
            Text(d['name'] ?? 'Kho nhận hàng hoàn', style: strong),
            if (d['run'] == null && d['driver'] != null)
              Text("${d['route']} · ${d['driver']}", style: secondary),
            if (weight != null)
              Text(
                'Khối lượng đơn · ${number.format(weight)} kg',
                style: secondary,
              ),
            if (d['hold'] != null)
              Text(
                "Thiếu hoặc hỏng · ${d['hold']['reason']}",
                style: secondary.copyWith(color: orange),
              ),
            if (d['driver'] != null && d['cod'] != null) ...[
              const SizedBox(height: 8),
              _pair('COD dự kiến', money(d['cod']), blue),
              _pair('Đã đối soát', money(d['settled']), green),
              if (_left(d) > 0) _pair('Còn thu hộ', money(_left(d)), orange),
              if (d['closed'] == true && d['due'] > 0)
                _pair('Còn nợ', money(d['due']), orange),
            ],
          ],
        ),
      ),
    );
  }

  Widget _pair(String label, String value, Color color) => Padding(
    padding: const EdgeInsets.symmetric(vertical: 3),
    child: Wrap(
      alignment: WrapAlignment.spaceBetween,
      spacing: 10,
      children: [
        Text(label, style: secondary),
        Text(value, style: priceStyle.copyWith(color: color)),
      ],
    ),
  );

  Widget _trip(List<Data> groupRows) {
    final d = groupRows.first;
    final int? loaded = d['loaded'], capacity = d['capacity'];
    final run = d['run'];
    return group([
      if (run != null) ...[
        Padding(
          padding: const EdgeInsets.all(16),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              Row(
                children: [
                  const _PhIcon(Icons.local_shipping_outlined, color: blue),
                  const SizedBox(width: 10),
                  Expanded(
                    child: Text("$run · ${d['vehicle']}", style: strong),
                  ),
                ],
              ),
              const SizedBox(height: 5),
              Text("${d['route']} · ${d['driver']}", style: secondary),
              if (loaded != null && capacity != null && capacity > 0) ...[
                const SizedBox(height: 12),
                _pair(
                  'Tải cả chuyến',
                  '${number.format(loaded)} / ${number.format(capacity)} kg',
                  ink,
                ),
                const SizedBox(height: 6),
                LinearProgressIndicator(
                  value: (loaded / capacity).clamp(0, 1),
                  minHeight: 7,
                  borderRadius: BorderRadius.circular(5),
                  backgroundColor: tint,
                  color: loaded >= capacity ? orange : blue,
                ),
                const SizedBox(height: 6),
                Text(
                  'Còn ${number.format(capacity - loaded)} kg',
                  style: secondary,
                ),
              ] else
                const Text('Chưa có số liệu tải chuyến', style: secondary),
            ],
          ),
        ),
        const Divider(),
      ],
      for (final row in groupRows) ...[
        if (row != d) const Divider(indent: 16),
        _order(row),
      ],
    ], padding: 0);
  }

  @override
  Widget build(BuildContext context) {
    final groups = <(String, String?, String?), List<Data>>{};
    for (final d in rows) {
      final String? run = d['run'];
      (groups[(
                widget.warehouse,
                run,
                run == null ? d['id'] as String : null,
              )] ??=
              [])
          .add(d);
    }
    final keeper = widget.can('inspectBack');
    final choices = keeper
        ? ['', 'Thiếu hoặc hỏng']
        : [
            '',
            'Đang giao',
            'Chờ đối soát',
            'Giao lại',
            'Đang chuyển hoàn',
            'Thiếu hoặc hỏng',
            'Chờ duyệt',
            'Chờ giao',
            'Đã giao',
            'Chuyển nợ',
            'Đã hoàn hàng',
          ];
    final typing = MediaQuery.viewInsetsOf(context).bottom > 0;
    return Scaffold(
      appBar: AppBar(
        title: const Text('Giao hàng và COD', style: strong),
        actions: [
          IconButton(
            tooltip: 'Cập nhật từ kho',
            onPressed: loading
                ? null
                : () =>
                      Navigator.pop(context, <String, dynamic>{'reload': true}),
            icon: const _PhIcon(Icons.refresh),
          ),
        ],
      ),
      body: SafeArea(
        child: Column(
          children: [
            Material(
              color: Colors.white,
              child: Padding(
                padding: const EdgeInsets.fromLTRB(16, 4, 16, 8),
                child: Column(
                  children: [
                    TextField(
                      controller: query,
                      enabled: !loading,
                      decoration: InputDecoration(
                        hintText: keeper
                            ? 'Mã đơn hoặc mã hàng'
                            : 'Mã đơn, chuyến, xe, tài xế',
                        isDense: true,
                        fillColor: backdrop,
                        enabledBorder: OutlineInputBorder(
                          borderSide: BorderSide.none,
                          borderRadius: BorderRadius.circular(12),
                        ),
                        suffixIcon: IconButton(
                          onPressed: loading ? null : () => fetchPage(0),
                          icon: const _PhIcon(Icons.search),
                          tooltip: 'Tìm đơn giao',
                        ),
                      ),
                      textInputAction: TextInputAction.search,
                      onSubmitted: (_) => fetchPage(0),
                    ),
                    if (!typing)
                      SingleChildScrollView(
                        scrollDirection: Axis.horizontal,
                        child: Row(
                          children: [
                            for (final s in choices)
                              Padding(
                                padding: const EdgeInsets.only(right: 8),
                                child: ChoiceChip(
                                  backgroundColor: backdrop,
                                  side: BorderSide.none,
                                  selectedColor: tint,
                                  showCheckmark: false,
                                  shape: const StadiumBorder(),
                                  label: Text(
                                    s == '' ? 'Tất cả' : s,
                                    style: TextStyle(
                                      color: stage == s ? blue : ink,
                                    ),
                                  ),
                                  selected: s == stage,
                                  onSelected: loading
                                      ? null
                                      : (_) {
                                          stage = s;
                                          fetchPage(0);
                                        },
                                ),
                              ),
                          ],
                        ),
                      ),
                  ],
                ),
              ),
            ),
            Expanded(
              child: loading
                  ? const Center(child: CircularProgressIndicator())
                  : error.isNotEmpty
                  ? Center(
                      child: SingleChildScrollView(
                        child: TextButton(
                          onPressed: () => Navigator.pop(
                            context,
                            <String, dynamic>{'reload': true},
                          ),
                          child: Text('$error · Tải lại'),
                        ),
                      ),
                    )
                  : rows.isEmpty
                  ? ListView(children: [empty('Không có đơn phù hợp')])
                  : ListView(
                      key: ValueKey((stage, page)),
                      padding: const EdgeInsets.fromLTRB(12, 0, 12, 16),
                      children: [
                        for (final items in groups.values) _trip(items),
                      ],
                    ),
            ),
            if (total > 10 && !typing && error.isEmpty)
              Row(
                mainAxisAlignment: MainAxisAlignment.center,
                children: [
                  IconButton(
                    tooltip: 'Trang trước',
                    onPressed: page > 0 && !loading
                        ? () => fetchPage(page - 1)
                        : null,
                    icon: const _PhIcon(Icons.chevron_left),
                  ),
                  Flexible(
                    child: Text(
                      'Trang ${number.format(page + 1)} / ${number.format((total / 10).ceil())} · ${number.format(total)} đơn',
                    ),
                  ),
                  IconButton(
                    tooltip: 'Trang sau',
                    onPressed: (page + 1) * 10 < total && !loading
                        ? () => fetchPage(page + 1)
                        : null,
                    icon: const _PhIcon(Icons.chevron_right),
                  ),
                ],
              ),
          ],
        ),
      ),
    );
  }
}

class _ShippingAction extends StatefulWidget {
  final Data document;
  final String op;
  final Map<String, Data> trips;
  const _ShippingAction(this.document, this.op, this.trips);
  @override
  State<_ShippingAction> createState() => _ShippingActionState();
}

class _ShippingActionState extends State<_ShippingAction> {
  Data get d => widget.document;
  String get op => widget.op;
  final form = GlobalKey<FormState>();
  final recipientForm = GlobalKey<FormState>();
  bool second = false;
  bool get dispatch => op == 'dispatch' || op == 'retry';
  late int? received = _left(d);
  void advance() {
    if (!recipientForm.currentState!.validate()) return;
    recipientForm.currentState!.save();
    if ((fields['run'] == '') != (fields['vehicle'] == '')) {
      setState(() => error = 'Cần cả mã chuyến và biển số xe để ghép đơn.');
      return;
    }
    FocusScope.of(context).unfocus();
    setState(() {
      second = true;
      error = null;
    });
  }

  String? selected;
  Data? get trip => widget.trips[d['run'] ?? selected];
  final fields = <String, dynamic>{};
  bool close = false;
  String? error;
  Widget input(
    String key,
    String label, {
    dynamic value,
    bool integer = false,
    bool required = true,
    bool locked = false,
  }) => Padding(
    padding: const EdgeInsets.only(top: 12),
    child: TextFormField(
      key: ValueKey(key),
      readOnly: locked,
      textAlign: integer ? TextAlign.end : TextAlign.start,
      style: integer ? strong : null,
      onChanged: op == 'cod' && key == 'paid'
          ? (v) => setState(() => received = unsigned(v))
          : null,
      initialValue: integer && value != null
          ? number.format(value)
          : (value ?? '').toString(),
      decoration: InputDecoration(labelText: label),
      inputFormatters: integer
          ? _integerFormatters
          : [LengthLimitingTextInputFormatter(100)],
      keyboardType: integer ? TextInputType.number : TextInputType.text,
      validator: (v) => required && (v ?? '').trim().isEmpty
          ? 'Vui lòng nhập $label'
          : integer &&
                (unsigned(v ?? '') == null ||
                    v!.replaceAll('.', '').length > 13)
          ? 'Nhập số nguyên từ 0 đến 1.000.000.000.000'
          : null,
      onSaved: (v) => fields[key] = integer ? unsigned(v ?? '') : v!.trim(),
    ),
  );
  void submit() {
    if (!form.currentState!.validate()) return;
    form.currentState!.save();
    final data = <String, dynamic>{
      'ref': d['id'],
      'type': 'deliver',
      'op': op,
      'before': d['stage'],
      'rev': d['rev'],
      ...fields,
    };
    void fail(String text) => setState(() => error = text);
    if (op == 'dispatch' || op == 'retry') {
      if ((fields['run'] == '') != (fields['vehicle'] == '')) {
        return fail('Cần cả mã chuyến và biển số xe để ghép đơn.');
      }
      if (fields['weight'] < 1 ||
          fields['weight'] < d['minimum'] ||
          fields['weight'] > fields['capacity']) {
        return fail('Kiểm tra khối lượng và tải trọng.');
      }
      final existing =
          widget.trips[(fields['run'] as String).trim().toUpperCase()];
      if (existing != null && trip == null) {
        return fail(
          'Chọn chuyến có sẵn để giữ đúng xe, tài xế, tuyến và tải trọng.',
        );
      }
      if (trip != null) {
        final used = trip!['loaded'] - (d['run'] != null ? d['weight'] : 0);
        if (used + fields['weight'] > fields['capacity']) {
          return fail(
            'Chuyến vượt tải. Còn ${number.format(fields['capacity'] - used)} kg cho đơn này.',
          );
        }
      }
      if (fields['cod'] > d['due']) return fail('Thu hộ vượt số nợ.');
    }
    if (op == 'inspect' || op == 'hold') {
      var complete = true;
      data['type'] = 'inspectBack';
      final items = <Data>[];
      for (final line in records(d['lines'])) {
        final qty = data.remove('qty-${line['sku']}');
        final damaged = op == 'hold'
            ? data.remove('damaged-${line['sku']}')
            : 0;
        if (qty > line['qty'] || damaged > qty) {
          return fail(
            'Số hỏng không được vượt thực nhận, thực nhận không vượt số cần.',
          );
        }
        if (qty != line['qty'] || damaged != 0) complete = false;
        if (op == 'inspect' && !complete) {
          return fail('Cần nhận đủ từng mã trước khi xác nhận.');
        }
        items.add({
          'sku': line['sku'],
          'qty': qty,
          if (op == 'hold') 'damaged': damaged,
        });
      }
      if (op == 'hold' && complete) {
        return fail('Đã đủ hàng tốt. Hãy dùng Kiểm nhận hàng hoàn.');
      }
      data['items'] = items;
    }
    if (op == 'cod') {
      data['type'] = 'cod';
      data['before'] = _left(d);
      data['close'] = close;
      if (fields['paid'] > _left(d) ||
          fields['bank'] > fields['paid'] ||
          fields['paid'] == 0 && !close) {
        return fail('Kiểm tra số thực nhận và chuyển khoản.');
      }
      if (fields['paid'] < _left(d) && fields['reason'] == '') {
        return fail('Ghi lý do khi nhận thiếu.');
      }
    }
    if (op == 'approve') {
      data.addAll({
        'type': 'return',
        'refund': d['refund'],
        'due': d['due'],
        'handover': d['handover'],
        'before': 0,
      });
    }
    Navigator.pop(context, data);
  }

  @override
  Widget build(BuildContext context) => _FormPage(
    title: Text(_step[op]!),
    message: error != null
        ? Semantics(
            liveRegion: true,
            child: Text(error!, style: const TextStyle(color: orange)),
          )
        : dispatch
        ? paired('Tối thiểu', "${number.format(d['minimum'])} kg")
        : null,
    content: Form(
      key: form,
      child: Column(
        mainAxisSize: MainAxisSize.min,
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text(d['id'], style: priceStyle),
          const SizedBox(height: 10),
          if (dispatch) ...[
            Text(
              second
                  ? '2 / 2   Tải trọng và thu hộ'
                  : '1 / 2   Người nhận và chuyến giao',
              style: strong,
            ),
            const SizedBox(height: 10),
            LinearProgressIndicator(
              value: second ? 1 : .5,
              backgroundColor: tint,
            ),
            Visibility(
              maintainState: true,
              visible: !second,
              child: Form(
                key: recipientForm,
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: [
                    input(
                      'recipient',
                      'Người nhận',
                      value: d['recipient'] ?? d['name'],
                    ),
                    input('phone', 'Điện thoại', value: d['phone']),
                    const SizedBox(height: 16),
                    if (d['run'] == null && widget.trips.isNotEmpty)
                      DropdownButtonFormField<String>(
                        initialValue: selected ?? '',
                        isExpanded: true,
                        decoration: const InputDecoration(
                          labelText: 'Ghép vào chuyến',
                        ),
                        items: [
                          const DropdownMenuItem(
                            value: '',
                            child: Text('Giao riêng / tạo mới'),
                          ),
                          for (final t in widget.trips.values)
                            DropdownMenuItem(
                              value: t['run'] as String,
                              child: Text(
                                "${t['run']} · ${t['vehicle']}",
                                overflow: TextOverflow.ellipsis,
                              ),
                            ),
                        ],
                        onChanged: (v) => setState(() => selected = v),
                      ),
                    const SizedBox(height: 10),
                    if (trip == null)
                      const Text('Bỏ trống mã chuyến và biển số để giao riêng.')
                    else
                      Text(
                        "Đang chở ${number.format(trip!['loaded'])} / ${number.format(trip!['capacity'])} kg",
                        style: const TextStyle(color: blue),
                      ),
                    KeyedSubtree(
                      key: ValueKey('trip-$selected'),
                      child: Column(
                        children: [
                          input(
                            'run',
                            'Mã chuyến',
                            value: trip?['run'],
                            required: false,
                            locked: trip != null,
                          ),
                          input(
                            'vehicle',
                            'Biển số xe',
                            value: trip?['vehicle'],
                            required: false,
                            locked: trip != null,
                          ),
                          input(
                            'route',
                            'Tuyến giao',
                            value: trip?['route'] ?? d['route'],
                            locked: trip != null,
                          ),
                          input(
                            'driver',
                            'Tài xế',
                            value: trip?['driver'] ?? d['driver'],
                            locked: trip != null,
                          ),
                        ],
                      ),
                    ),
                  ],
                ),
              ),
            ),
            Visibility(
              maintainState: true,
              visible: second,
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  KeyedSubtree(
                    key: ValueKey('capacity-$selected'),
                    child: input(
                      'capacity',
                      'Tải trọng xe (kg)',
                      integer: true,
                      value: trip?['capacity'] ?? d['capacity'],
                      locked: trip != null,
                    ),
                  ),
                  input(
                    'weight',
                    'Khối lượng (kg)',
                    integer: true,
                    value: d['weight'] ?? d['minimum'],
                  ),
                  input(
                    'cod',
                    'Thu hộ COD (₫)',
                    integer: true,
                    value: d['driver'] == null ? d['due'] : d['cod'],
                  ),
                  input(
                    'fee',
                    'Cước tham khảo (₫)',
                    integer: true,
                    value: d['fee'] ?? 0,
                  ),
                  const SizedBox(height: 12),
                  const Text(
                    'Tính cả hàng chưa quy đổi ra kg. Cước chưa ghi chi phí.',
                    style: secondary,
                  ),
                ],
              ),
            ),
          ],
          if (op == 'done')
            const Text('Xác nhận khách đã nhận hàng. Đối soát COD riêng.'),
          if (op == 'cod') ...[
            Text('Còn thu hộ ${money(_left(d))}'),
            input('paid', 'Thực nhận (₫)', integer: true, value: _left(d)),
            input('bank', 'Trong đó chuyển khoản (₫)', integer: true, value: 0),
            input('reason', 'Lý do nếu nhận thiếu', required: false),
            CheckboxListTile(
              contentPadding: EdgeInsets.zero,
              value: close,
              title: const Text(
                'Kết thúc thu hộ, chuyển phần thiếu sang thu nợ',
              ),
              onChanged: (v) => setState(() => close = v!),
            ),
          ],
          if (op == 'cod' && received != null && received! <= _left(d))
            paired(
              close ? 'Chuyển sang nợ' : 'Còn thu hộ sau đối soát',
              money(_left(d) - received!),
              style: priceStyle,
            ),
          if (op == 'hold') ...[
            const Text(
              'Ghi tổng đã nhận đến hiện tại, kể cả hàng hỏng. Phiếu vẫn chờ xử lý, chưa nhập kho.',
            ),
            for (final l in records(d['lines'])) ...[
              input(
                "qty-${l['sku']}",
                "${l['sku']} · Nhận / ${number.format(l['qty'])} ${l['unit']}",
                integer: true,
              ),
              input(
                "damaged-${l['sku']}",
                "Trong đó hỏng (${l['unit']})",
                integer: true,
                value: 0,
              ),
            ],
            input('reason', 'Lý do thiếu hoặc hỏng'),
          ],
          if (op == 'inspect') ...[
            const Text(
              'Chỉ xác nhận khi đã nhận đủ hàng tốt. Nếu thiếu hoặc hỏng hãy ghi riêng.',
            ),
            for (final l in records(d['lines']))
              input(
                "qty-${l['sku']}",
                "${l['sku']} · Cần ${number.format(l['qty'])} ${l['unit']}",
                integer: true,
              ),
            input('reason', 'Ghi chú kiểm nhận'),
          ],
          if (op == 'fail' || op == 'back') input('reason', 'Lý do'),
          if (op == 'approve')
            Text(
              "Phiếu kiểm ${d['handover']}\nNhập lại toàn bộ hàng. Cấn nợ ${money(d['due'])} và hoàn tiền mặt ${money(d['refund'])}.",
            ),
        ],
      ),
    ),
    actions: [
      TextButton(
        onPressed: second
            ? () {
                FocusScope.of(context).unfocus();
                setState(() {
                  second = false;
                  error = null;
                });
              }
            : () => Navigator.pop(context),
        child: Text(second ? 'Quay lại' : 'Hủy'),
      ),
      if (dispatch && !second)
        FilledButton(onPressed: advance, child: const Text('Tiếp tục'))
      else
        FilledButton(
          onPressed: submit,
          child: Wrap(
            alignment: WrapAlignment.center,
            spacing: 4,
            children: [
              const Text('Xác nhận'),
              Text(
                const {
                  'done': 'đã giao',
                  'fail': 'giao thất bại',
                  'retry': 'giao lại',
                  'dispatch': 'phân công',
                  'back': 'chuyển hoàn',
                  'hold': 'thiếu, hỏng',
                  'inspect': 'kiểm nhận',
                  'approve': 'nhập và hoàn tiền',
                  'cod': 'đối soát',
                }[op]!,
              ),
            ],
          ),
        ),
    ],
  );
}
