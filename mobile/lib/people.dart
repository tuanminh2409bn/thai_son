part of 'main.dart';

// Self clock-in, own timesheet and payslips, and the profit and loss report.
const _creditText = {0: '0 công', 1: '0,5 công', 2: '1 công'};
String _clock(String? iso) => iso == null
    ? '—'
    : DateFormat('HH:mm')
          .format(DateTime.parse(iso).toUtc().add(const Duration(hours: 7)));
String _hours(num minutes) =>
    NumberFormat('#,##0.##', 'vi').format(minutes / 60);
int _gross(Data p) =>
    (p['base'] as int) +
    (p['allowance'] as int) +
    (p['commission'] as int) +
    (p['bonus'] as int) -
    (p['penalty'] as int);

extension _People on _CounterState {
  Data? get myStaff => state['myStaff'] is Map
      ? Map<String, dynamic>.from(state['myStaff'])
      : null;
  Data? get openSession => myStaff == null
      ? null
      : list('attendance')
            .where((r) => r['staff'] == myStaff!['id'] && r['end'] == null)
            .firstOrNull;

  Future<void> clockToggle() async {
    final branch = state['branches']?[warehouse];
    if (branch != null && branch != myStaff?['branch']) {
      change(() => notice = 'Hãy chọn kho thuộc chi nhánh của bạn.');
      return;
    }
    final open = openSession;
    final ok = await showDialog<bool>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: Text(open == null ? 'Chấm công vào' : 'Chấm công ra'),
        content: Text(
          open == null
              ? '${myStaff!['name']} · Ghi giờ vào theo giờ hệ thống.'
              : '${myStaff!['name']} · Vào lúc ${_clock(open['start'])}. Ghi giờ ra theo giờ hệ thống.',
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(ctx, false),
            child: const Text('Hủy'),
          ),
          FilledButton(
            onPressed: () => Navigator.pop(ctx, true),
            child: Text(open == null ? 'Chấm vào' : 'Chấm ra'),
          ),
        ],
      ),
    );
    if (ok != true || !mounted) return;
    await perform({
      'type': 'clock',
      'op': open == null ? 'in' : 'out',
      if (open != null) 'ref': open['id'],
    });
  }

  Future<void> myWork() async {
    final rows = list('attendance')
        .where((r) => r['staff'] == myStaff?['id'])
        .toList();
    final slips = list('payslips');
    await details('Công và lương của tôi', [
      if (rows.isEmpty) empty('Chưa có lượt chấm công'),
      for (final r in rows)
        info(
          '${calendar(r['day'])} · ${_clock(r['start'])}–${_clock(r['end'])}',
          r['end'] == null
              ? 'Đang làm'
              : '${_hours(r['minutes'])} giờ · ${_creditText[r['credit']]}${r['approved'] == null ? ' · chờ duyệt' : ''}',
        ),
      const Divider(),
      const Text('Phiếu lương đã chốt', style: strong),
      if (slips.isEmpty) empty('Chưa có phiếu lương'),
      for (final p in slips) ...[
        Text(
          "Tháng ${p['month'].substring(5)}/${p['month'].substring(0, 4)}",
          style: strong,
        ),
        info(
          'Công',
          NumberFormat('#,##0.#', 'vi').format(p['details']['days']),
        ),
        info('Lương', money(p['base'])),
        info('Phụ cấp', money(p['allowance'])),
        info('Hoa hồng', money(p['commission'])),
        if (p['bonus'] > 0) info('Thưởng', money(p['bonus'])),
        if (p['penalty'] > 0) info('Phạt', money(p['penalty'])),
        info('Thực lĩnh', money(_gross(p))),
        info('Đã nhận', money(p['paid'])),
      ],
    ]);
  }

  /// Profit and loss for a month, computed by the server with the same rules as the Web.
  Future<void> profitLoss() async {
    final now = DateTime.now().toUtc().add(const Duration(hours: 7));
    String key(DateTime d) => DateFormat('yyyy-MM').format(d);
    final months = {
      for (var i = 0; i < 6; i++)
        key(DateTime(now.year, now.month - i)): i == 0
            ? 'Tháng này'
            : 'Tháng ${DateFormat('MM/yyyy').format(DateTime(now.year, now.month - i))}',
    };
    final month = await choose(context, 'Báo cáo lãi lỗ', months, key(now));
    if (month == null || !mounted) return;
    final scope = await choose(context, 'Phạm vi', {
      'one': '${state['warehouses'][warehouse]}',
      'all': 'Tất cả kho được cấp',
    }, 'all');
    if (scope == null || !mounted) return;
    final start = DateTime.parse('$month-01');
    final end = DateTime(start.year, start.month + 1, 0);
    try {
      final data = await api!.request('/pnl', {
        'warehouse': scope == 'one' ? warehouse : '',
        'from': '$month-01',
        'to': DateFormat('yyyy-MM-dd').format(end),
      });
      if (!mounted) return;
      final rows = (data['rows'] as List).cast<List>();
      final bold = {
        'Doanh thu thuần',
        'Lợi nhuận gộp',
        'Tổng chi phí vận hành',
        'Lợi nhuận thuần',
      };
      await details('Lãi lỗ · ${months[month]}', [
        for (final r in rows.skip(1))
          info(
            '${r[0]}',
            r[1] is int && !('${r[0]}'.startsWith('Phiếu'))
                ? money(r[1])
                : '${r[1]}',
            style: bold.contains(r[0]) ? strong : null,
          ),
        const SizedBox(height: 8),
        const Text(
          'Lương và hoa hồng chỉ tính khi đã chốt lương và chọn đủ các kho của chi nhánh.',
          style: secondary,
        ),
      ]);
    } on ApiError catch (e) {
      if (e.status == 403) {
        expire();
        return;
      }
      change(() => notice = e.message);
    } catch (_) {
      change(() => notice = 'Không tải được báo cáo. Hãy thử lại.');
    }
  }
}
