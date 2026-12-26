import 'dart:async';
import 'dart:convert';
import 'dart:ui' as ui;

import 'package:image_picker/image_picker.dart';

import 'dart:io';
import 'dart:typed_data' show BytesBuilder, Uint8List;
import 'dart:math' show min, max;

import 'package:flutter/foundation.dart';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:intl/intl.dart';
import 'package:mobile_scanner/mobile_scanner.dart';
import 'package:print_bluetooth_thermal/print_bluetooth_thermal.dart';
import 'package:qr/qr.dart';

import 'api.dart';
part 'lookup.dart';
part 'intake.dart';

part 'photos.dart';
part 'photo_editor.dart';
part 'operations.dart';
part 'workbench.dart';
part 'shipping.dart';
part 'design.dart';
part 'glyphs.dart';
part 'dealers.dart';
part 'login.dart';
part 'catalog.dart';
part 'dashboard.dart';
part 'invoices.dart';
part 'payment.dart';
part 'entries.dart';
part 'integers.dart';
part 'vietqr.dart';
part 'scanner.dart';
part 'printer.dart';
part 'people.dart';

void main() {
  LicenseRegistry.addLicense(() async* {
    yield LicenseEntryWithLineBreaks(const [
      'Phosphor Icons',
    ], await rootBundle.loadString('assets/phosphor-license.txt'));
  });
  runApp(const ThaiSon());
}

const blue = Color(0xff095ada);
final number = NumberFormat.decimalPattern('vi');
String money(int n) => '${number.format(n)} ₫';

class ThaiSon extends StatelessWidget {
  const ThaiSon({super.key, this.connection});
  final Api? connection;
  @override
  Widget build(BuildContext context) => MaterialApp(
    debugShowCheckedModeBanner: false,
    title: 'Thái Sơn',
    theme: shopTheme(),
    home: Counter(connection: connection),
  );
}

class Counter extends StatefulWidget {
  const Counter({
    super.key,
    this.connection,
    this.invoicePilot = const bool.fromEnvironment('THAI_SON_INVOICE_V2'),
  });
  final bool invoicePilot;
  final Api? connection;
  @override
  State<Counter> createState() => _CounterState();
}

class _CounterState extends State<Counter> {
  final username = TextEditingController(), password = TextEditingController();
  final cart = <String, Line>{};
  final drafts = <int, _CartDraft>{};
  int bill = 1;
  // An invalid draft remains in memory until the operator explicitly drops it.
  _CartDraft? get held => drafts[bill];
  final dealerSearch = TextEditingController();
  String dealerTier = '', debtFilter = '';
  void resetContacts() {
    dealerSearch.clear();
    query = dealerTier = debtFilter = '';
  }

  final goods = _Browse(), counter = _Browse();
  String period = 'Hôm nay';
  int generation = 0;
  bool get selling => can('sell') && people.any((p) => p['id'] == 'retail');
  bool get limitedCashier => state['user']['role'] == 'cashier' && !can('sell');
  bool get invoices =>
      !limitedCashier &&
      state['user']['role'] != 'keeper' &&
      (state['user']['role'] != null || can('sell') || can('report'));
  String get firstTab => limitedCashier
      ? 'Khác'
      : can('report')
      ? 'Tổng quan'
      : selling
      ? 'Bán hàng'
      : 'Hàng hóa';
  Timer? sessionCheck;
  void watchSession() {
    sessionCheck?.cancel();
    if (!state.containsKey('stockLocked')) return;
    final owner = api!;
    sessionCheck = Timer.periodic(const Duration(minutes: 1), (_) async {
      if (busy || pending != null || api != owner) return;
      try {
        final status = await owner.request('/session');
        if (mounted && api == owner && status['session'] == null) expire();
      } on ApiError catch (e) {
        if (mounted && api == owner && e.status == 403) expire();
      } catch (_) {
        if (mounted && api == owner) {
          setState(
            () => notice = 'Chưa kiểm tra được phiên. Kiểm tra kết nối.',
          );
        }
      }
    });
  }

  void resetView() {
    generation++;
    resetContacts();
    goods.clear();
    counter.clear();
    period = 'Hôm nay';
  }

  void expire() {
    // Only the action response may resolve a pending write.
    if (pending != null) return;
    Navigator.of(context).popUntil((r) => r.isFirst);
    setState(() {
      disconnect();
      notice = 'Phiên hoặc quyền đã thay đổi. Vui lòng đăng nhập lại.';
    });
  }

  PhotoSession? photos;
  Api? api;
  Data? snapshot, pending, ticket;
  String method = 'Tiền mặt', address = '';
  void change(VoidCallback fn) => setState(fn);
  bool busy = false, stale = false;
  String tab = 'Hàng hóa',
      warehouse = '',
      customer = 'retail',
      query = '',
      notice = '';
  Data get state => snapshot!;
  bool can(String action) => state['actions'].contains(action);
  List<Data> get people =>
      list('customers').where((p) => p['active'] == 1).toList();
  Data get buyer => people.firstWhere((p) => p['id'] == customer);
  int get total {
    final client = buyer;
    return cart.values.fold<int>(0, (n, l) => n + l.total(client));
  }

  List<String> get scope => List<String>.from(state['user']['scope']);
  int stock(Data p) => state['base'][warehouse][p['sku']];
  @override
  void dispose() {
    sessionCheck?.cancel();
    dealerSearch.dispose();
    goods.dispose();
    counter.dispose();
    username.dispose();
    password.dispose();
    photos?.close();
    photos = null;
    api?.close();
    super.dispose();
  }

  void chooseCustomer(String id) {
    if (id != customer) address = '';
    customer = id;
  }

  void reset() {
    ticket = null;
    method = 'Tiền mặt';
    address = '';
    cart.clear();
    customer = 'retail';
    tab = snapshot == null ? 'Hàng hóa' : firstTab;
    query = '';
  }

  bool compact = false;
  void disconnect() {
    compact = false;
    photos?.close();
    photos = null;
    api?.close();
    sessionCheck?.cancel();
    api = null;
    snapshot = null;
    pending = null;
    resetView();
    drafts.clear();
    bill = 1;
    warehouse = '';
    reset();
    stale = false;
    password.clear();
  }

  Future<void> run(Future<void> Function() work) async {
    if (busy) return;
    FocusManager.instance.primaryFocus?.unfocus();
    setState(() {
      busy = true;
      notice = '';
    });
    try {
      await work();
    } on ApiError catch (e) {
      if (!mounted) return;
      if (e.status == 403 && snapshot != null) {
        disconnect();
        notice = 'Phiên hoặc quyền đã thay đổi. Vui lòng đăng nhập lại.';
      } else {
        notice = e.message;
      }
    } catch (_) {
      if (mounted) notice = 'Không kết nối được hệ thống. Hãy kiểm tra mạng.';
    } finally {
      if (mounted) setState(() => busy = false);
    }
  }

  void accept(Data data) {
    final same =
        snapshot != null &&
        state['epoch'] == data['epoch'] &&
        state['user']['login'] == data['user']['login'] &&
        state['user']['role'] == data['user']['role'] &&
        state['user']['rev'] == data['user']['rev'] &&
        setEquals(
          Set.of(state['actions'] as List),
          Set.of(data['actions'] as List),
        ) &&
        (data['user']['scope'] as List).contains(warehouse);
    if (!same) {
      drafts.clear();
      bill = 1;
      resetView();
    } else if (cart.isNotEmpty) {
      drafts[bill] = captureDraft();
    }
    final ref = data['reference'];
    if (!same || ref?['version'] != _snapshotHash || ref?['photos'] is! Data) {
      photos?.close();
      photos = null;
    }
    if (ref?['version'] == _snapshotHash && ref?['photos'] is Data) {
      photos ??= PhotoSession(api!, ref['photos']);
      photos!.index = ref['photos'];
    }
    snapshot = data;
    watchSession();
    if (!scope.contains(warehouse)) warehouse = scope.first;
    applyPrices();
    stale = false;
    if (!same) {
      reset();
    } else {
      if (held != null) {
        final saved = drafts.remove(bill)!;
        restore(saved);
      } else if (!people.any((c) => c['id'] == customer)) {
        chooseCustomer('retail');
      }
    }
  }

  void checkIdentity(Data data) {
    if (snapshot != null &&
        (data['epoch'] != state['epoch'] ||
            data['user']['login'] != state['user']['login'] ||
            data['user']['rev'] != state['user']['rev'] ||
            data['user']['role'] != state['user']['role'] ||
            !(data['user']['scope'] as List).contains(warehouse))) {
      throw ApiError(403, 'Phiên đã thay đổi.');
    }
  }

  void acceptBootstrap(Data data) {
    checkIdentity(data);
    if (data['capabilities']['orderDetail'] != true) {
      throw ApiError(403, 'Không có quyền xem hóa đơn.');
    }
    if (data['version'] is! int || data['user']['rev'] is! int) {
      throw const FormatException();
    }
    if (snapshot == null) warehouse = (data['user']['scope'] as List).first;
    snapshot = data;
    compact = true;
    tab = 'Hóa đơn';
  }

  Future<void> fullDesk() => run(() async {
    final current = api;
    final data = await current!.request('/state');
    if (!mounted || api != current) return;
    checkIdentity(data);
    compact = false;
    snapshot = null;
    accept(data);
  });

  Future<void> login() => run(() async {
    photos?.close();
    photos = null;
    api?.close();
    api = widget.connection ?? Api(configuredEndpoint());
    final Data data;
    if (widget.invoicePilot) {
      await api!.request('/login', {
        'login': username.text.trim(),
        'password': password.text,
      });
      if (!mounted) return;
      password.clear();
      Data? boot;
      try {
        boot = await api!.request('/v2/bootstrap');
      } on ApiError catch (e) {
        if (e.status != 404 || e.message != 'Không tìm thấy.') rethrow;
      }
      if (!mounted) return;
      if (boot != null && boot['capabilities']['orderDetail'] != false) {
        acceptBootstrap(boot);
        return;
      }
      data = await api!.request('/state');
    } else {
      data = await api!.login(username.text, password.text);
    }
    if (!mounted) return;
    password.clear();
    accept(data);
  });
  Future<void> refresh() => run(() async {
    final current = api;
    final data = await current!.request(compact ? '/v2/bootstrap' : '/state');
    if (!mounted || api != current) return;
    if (compact) {
      acceptBootstrap(data);
      return;
    }
    notice = 'Đã cập nhật dữ liệu.';
    accept(data);
  });
  Future<void> logout() => run(() async {
    try {
      await api!.request('/logout', {});
    } finally {
      if (mounted) disconnect();
    }
  });
  Future<void> send() => run(() async {
    final Data result;
    try {
      result = await api!.request('/action', pending!);
    } on ApiError catch (e) {
      if (e.status >= 500 || e.status == 408 || e.status == 429) rethrow;
      pending = null;
      stale = true;
      rethrow;
    }
    if (!mounted) return;
    final kind = pending!['type'];
    final sale = kind == 'sell';
    pending = null;
    if (sale || kind == 'quote' || kind == 'reserve') {
      reset();
      tab = 'Bán hàng';
      counter.clear();
    }
    stale = true;
    notice = sale
        ? 'Đã ghi đơn ${result['id']}.'
        : 'Đã ghi phiếu ${result['id']}.';
    try {
      final data = await api!.request('/state');
      if (mounted) accept(data);
    } on ApiError catch (e) {
      if (!mounted) return;
      if (e.status == 403) {
        disconnect();
        notice = 'Đã ghi giao dịch. Đăng nhập lại để đối chiếu.';
      } else {
        notice += ' Tải lại dữ liệu trước khi bán tiếp.';
      }
    } catch (_) {
      notice += ' Tải lại dữ liệu trước khi bán tiếp.';
    }
  });
  Future<void> checkout() async {
    if (busy || stale || pending != null || cart.isEmpty || !selling) return;
    if (ticket != null &&
        (ticket!['total'] != total ||
            records(ticket!['lines'])
                .any((l) => l['price'] != cart[l['sku']]?.price(buyer)))) {
      setState(() => notice = 'Giá đã đổi. Kiểm tra lại phiếu đặt trên Web.');
      return;
    }
    final int deposit = ticket?['deposit'] ?? 0;
    final amount = total - deposit;
    if (amount < 0) {
      setState(() => notice = 'Tổng đơn thấp hơn cọc. Kiểm tra giá.');
      return;
    }
    final credit = creditFor(customer);
    final payment = await Navigator.of(context).push<Data>(
      MaterialPageRoute(
        builder: (paymentContext) => Payment(
          total: amount,
          items: cart.length == 1
              ? "${number.format(cart.values.first.qty)} ${cart.values.first.unit}"
              : "${number.format(cart.length)} mã",
          pickCustomer: ticket == null && customer == 'retail'
              ? () async {
                  final changed = await pickBuyer();
                  if (changed &&
                      paymentContext.mounted &&
                      ModalRoute.of(paymentContext)?.isCurrent == true) {
                    Navigator.pop(paymentContext);
                  }
                }
              : null,
          reduction: reduction,
          bill: bill,
          rule: credit.rule,
          balance: credit.balance,
          late: credit.late,
          canOverride: can('overrideCredit'),
          bankAccount: transferAccount(state, warehouse),
          qrNote: 'THAI SON ${newKey().substring(0, 8)}',
          name: buyer['name'],
          location: state['warehouses'][warehouse],
          method: method,
          deposit: deposit,
          allowBenefit:
              ticket == null &&
              cart.length == 1 &&
              cart.values.first.benefit(buyer) == 'Giá lẻ',
          available: buyer['id'] == 'retail' ? 0 : (buyer['points'] ?? 0),
        ),
      ),
    );
    if (!mounted || payment == null || pending != null || busy || stale) return;
    final int paid = payment['paid'] + deposit;
    try {
      pending = {
        ...order(state, warehouse, buyer, cart.values, paid),
        ...payment,
        'paid': paid,
        'total': payment['total'] + deposit,
        if (ticket != null) 'ticket': ticket!['id'],
        if (address.isNotEmpty) 'address': address,
      };
      await send();
    } on ApiError catch (e) {
      setState(() => notice = e.message);
    }
  }

  Widget loginPanel() {
    Uri? origin;
    try {
      origin = widget.connection?.origin ?? configuredEndpoint();
    } on ApiError {
      // Keep the login response responsible for reporting the configuration error.
      origin = null;
    }
    return _SignIn(username, password, login, origin, busy);
  }

  void add(Data p) {
    setState(() {
      final l =
          cart[p['sku']] ??
          Line(p, qty: 0, unit: stock(p) < p['kg'] ? 'kg' : p['unit']);
      if (ticket != null) {
        notice = 'Bỏ liên kết phiếu trước khi đổi hàng.';
        return;
      }
      if (cart.length >= 100 && !cart.containsKey(l.sku)) {
        notice = 'Mỗi đơn tối đa 100 mã hàng.';
        return;
      }
      if (l.qty >= 10000000 || (l.qty + 1) * l.factor > stock(p)) {
        notice = 'Vượt tồn kho.';
        return;
      }
      l.qty++;
      cart[l.sku] = l;
      notice = '';
    });
  }

  Future<void> quantity(Line l) async {
    final n = await showModalBottomSheet<int>(
      context: context,
      isScrollControlled: true,
      useSafeArea: true,
      builder: (_) => _QuantitySheet(
        l,
        buyer,
        state['warehouses'][warehouse],
        stock(l.product) ~/ l.factor,
        photos,
      ),
    );
    if (!mounted || n == null || ticket != null || cart[l.sku] != l) return;
    setState(() {
      if (n > 0 && n <= stock(l.product) ~/ l.factor && n <= 10000000) {
        l.qty = n;
        notice = '';
      } else {
        notice = 'Số lượng không hợp lệ.';
      }
    });
  }

  void switchTab(String next) {
    if (busy || stale || pending != null) return;
    FocusManager.instance.primaryFocus?.unfocus();
    setState(() {
      resetContacts();
      notice = '';
      tab = next;
    });
  }

  Future<void> chooseWarehouse() async {
    final w = await choose(context, 'Chọn kho', {
      for (final id in scope) id: state['warehouses'][id] as String,
    }, warehouse);
    if (!mounted ||
        w == null ||
        w == warehouse ||
        busy ||
        pending != null ||
        stale) {
      return;
    }
    if (hasDrafts) {
      setState(
        () => notice =
            'Hoàn tất hoặc xóa các giỏ trước khi chuyển sang ${state['warehouses'][w]}.',
      );
      return;
    }
    setState(() {
      final current = tab;
      warehouse = w;
      if (compact) return;
      applyPrices();
      resetView();
      reset();
      tab = current;
      notice = '';
    });
  }

  Future<void> signOut() async {
    if (hasDrafts &&
        await ask(
              'Đăng xuất?',
              'Các giỏ tạm trên máy sẽ bị xóa. Phiếu đã lưu vẫn được giữ trên hệ thống.',
            ) ==
            null) {
      return;
    }
    if (mounted && pending == null) await logout();
  }

  Widget warehouseButton() =>
      pill(state['warehouses'][warehouse], chooseWarehouse);
  Widget header(String title, {List<Widget> extra = const [], String? back}) {
    final actions = [
      ...extra,
      if (back == null)
        IconButton(
          tooltip: 'Làm mới',
          onPressed: refresh,
          icon: const _PhIcon(Icons.refresh_rounded),
        ),
      if (title == 'Khác' || compact)
        IconButton(
          tooltip: 'Đăng xuất',
          onPressed: signOut,
          icon: const _PhIcon(Icons.logout),
        ),
    ];
    final stacked =
        MediaQuery.textScalerOf(context).scale(16) > 21 && actions.isNotEmpty;
    return Container(
      color: Colors.white,
      padding: EdgeInsets.fromLTRB(back == null ? 16 : 0, 4, 6, 4),
      child: Column(
        mainAxisSize: MainAxisSize.min,
        crossAxisAlignment: CrossAxisAlignment.end,
        children: [
          Row(
            children: [
              if (back != null) BackButton(onPressed: () => switchTab(back)),
              if (title == 'Thái Sơn')
                const Padding(
                  padding: EdgeInsets.only(right: 8),
                  child: Image(
                    image: AssetImage('assets/horse.png'),
                    width: 32,
                    height: 32,
                    excludeFromSemantics: true,
                  ),
                ),
              Expanded(
                child: Text(
                  title,
                  style: TextStyle(
                    fontSize: back == null ? 25 : 21,
                    fontWeight: FontWeight.w800,
                    letterSpacing: -.6,
                    color: title == 'Thái Sơn' ? blue : ink,
                  ),
                ),
              ),
              if (!stacked) ...actions,
            ],
          ),
          if (stacked)
            Wrap(
              crossAxisAlignment: WrapCrossAlignment.center,
              children: actions,
            ),
        ],
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    final online = snapshot != null;
    final locked = pending != null || stale;
    final tabs = <String, (IconData, IconData)>{
      if (online && can('report'))
        'Tổng quan': (Icons.bar_chart_outlined, Icons.analytics),
      if (!online || !limitedCashier)
        'Hàng hóa': (Icons.inventory_2_outlined, Icons.inventory_2),
      if (online && selling)
        'Bán hàng': (Icons.shopping_bag_outlined, Icons.shopping_bag),
      if (online &&
          (invoices || (limitedCashier && (state['actions'] as List).isEmpty)))
        'Hóa đơn': (Icons.receipt_long_outlined, Icons.receipt_long),
      'Khác': (Icons.menu, Icons.menu_open),
    };
    final parent = switch (tab) {
      'Giỏ hàng' => 'Bán hàng',
      'Khách' || 'Báo cáo' => 'Khác',
      _ => null,
    };
    final typing = MediaQuery.viewInsetsOf(context).bottom > 0;
    return PopScope(
      canPop: !busy && pending == null && (parent == null || locked),
      onPopInvokedWithResult: (didPop, _) {
        if (!didPop && parent != null) switchTab(parent);
      },
      child: AbsorbPointer(
        absorbing: busy,
        child: Scaffold(
          body: SafeArea(
            child: Column(
              children: [
                if (busy) const LinearProgressIndicator(),
                if (notice.isNotEmpty)
                  ConstrainedBox(
                    constraints: BoxConstraints(
                      maxHeight: MediaQuery.sizeOf(context).height * .16,
                    ),
                    child: SingleChildScrollView(
                      child: Material(
                        color: Colors.white,
                        child: Row(
                          children: [
                            const SizedBox(width: 12),
                            const _PhIcon(Icons.info_outline, color: blue),
                            Expanded(
                              child: Padding(
                                padding: const EdgeInsets.all(8),
                                child: Semantics(
                                  liveRegion: true,
                                  child: Text(notice),
                                ),
                              ),
                            ),
                            IconButton(
                              tooltip: 'Đóng thông báo',
                              onPressed: () => setState(() => notice = ''),
                              icon: const _PhIcon(Icons.close),
                            ),
                          ],
                        ),
                      ),
                    ),
                  ),
                Expanded(
                  child: !online
                      ? loginPanel()
                      : locked
                      ? Center(
                          child: SingleChildScrollView(
                            child: Column(
                              children: [
                                if (pending != null)
                                  const Text(
                                    'Chưa xác minh được kết quả. Giữ ứng dụng mở.',
                                  ),
                                FilledButton(
                                  onPressed: pending != null ? send : refresh,
                                  child: Text(
                                    pending != null
                                        ? 'Gửi lại cùng mã đơn'
                                        : 'Tải lại dữ liệu',
                                  ),
                                ),
                                if (pending == null)
                                  TextButton(
                                    onPressed: signOut,
                                    child: const Text('Đăng xuất'),
                                  ),
                              ],
                            ),
                          ),
                        )
                      : KeyedSubtree(
                          key: ValueKey((generation, tab)),
                          child: switch (tab) {
                            'Tổng quan' => overview(),
                            'Hàng hóa' when state['reference'] != null =>
                              Lookup(
                                data: state['reference'],
                                ledger: state,
                                warehouse: warehouse,
                                purchase: canIntake ? perform : null,
                                photos: photos,
                                api: api!,
                                expire: expire,
                                refresh: refresh,
                              ),
                            'Hàng hóa' => catalog(false),
                            'Bán hàng' =>
                              held == null ? catalog(true) : heldCart(held!),
                            'Giỏ hàng' => basket(),
                            'Hóa đơn' when !invoices => const Center(
                              child: Text(
                                'Bạn chưa được cấp quyền xem hóa đơn.',
                              ),
                            ),
                            'Hóa đơn' => _Invoices(
                              owner: this,
                              source: state,
                              warehouse: warehouse,
                            ),
                            'Khách' => contacts(),
                            'Báo cáo' => ListView(
                              children: [
                                header(tab, back: 'Khác'),
                                reportHeading(
                                  list('orders')
                                      .where(
                                        (o) => here(o) && o['opening'] == 0,
                                      )
                                      .length,
                                ),
                                if (state['businessDate'] != null)
                                  closingReport(),
                                ...accountTotals(),
                              ],
                            ),
                            _ => operations(),
                          },
                        ),
                ),
              ],
            ),
          ),
          bottomNavigationBar:
              online &&
                  !compact &&
                  tabs.length > 1 &&
                  !locked &&
                  !typing &&
                  tab != 'Giỏ hàng'
              ? navBar(tabs, parent ?? tab, switchTab)
              : null,
        ),
      ),
    );
  }
}
