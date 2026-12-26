part of 'main.dart';

Uri configuredEndpoint() => endpoint(
  const String.fromEnvironment('THAI_SON_URL', defaultValue: productionOrigin),
  debug: kDebugMode,
);

String environmentLabel(Uri? uri) {
  const invalid = 'Địa chỉ kết nối chưa hợp lệ';
  if (uri == null) return invalid;
  try {
    final target = endpoint(uri.toString(), debug: kDebugMode);
    return target.origin == productionOrigin
        ? ''
        : 'Cục bộ · Chỉ dùng dữ liệu thử';
  } on ApiError {
    return invalid;
  }
}

class _SignIn extends StatefulWidget {
  final TextEditingController username, password;
  final VoidCallback submit;
  final Uri? origin;
  final bool busy;
  const _SignIn(
    this.username,
    this.password,
    this.submit,
    this.origin,
    this.busy,
  );
  @override
  State<_SignIn> createState() => _SignInState();
}

class _SignInState extends State<_SignIn> {
  bool reveal = false;
  late final AppLifecycleListener lifecycle;
  void hide() {
    if (mounted && reveal) setState(() => reveal = false);
  }

  @override
  void initState() {
    super.initState();
    lifecycle = AppLifecycleListener(onInactive: hide);
  }

  @override
  void dispose() {
    lifecycle.dispose();
    super.dispose();
  }

  void signIn() {
    hide();
    if (!widget.busy) widget.submit();
  }

  @override
  Widget build(BuildContext context) {
    final typing = MediaQuery.viewInsetsOf(context).bottom > 0;
    final height = MediaQuery.sizeOf(context).height;
    final compact = height < 680;
    final banner = typing ? 0.0 : min(height * (compact ? .15 : .285), 278.0);
    final label = environmentLabel(widget.origin);
    return ColoredBox(
      color: Colors.white,
      child: SingleChildScrollView(
        child: Stack(
          children: [
            if (!typing)
              Image.asset(
                'assets/fields.png',
                width: double.infinity,
                height: banner + 28,
                fit: BoxFit.cover,
                alignment: const Alignment(0, .16),
                excludeFromSemantics: true,
              ),
            Container(
              margin: EdgeInsets.only(top: banner),
              decoration: const BoxDecoration(
                color: Colors.white,
                borderRadius: BorderRadius.vertical(top: Radius.circular(28)),
              ),
              padding: EdgeInsets.fromLTRB(
                26,
                compact || typing ? 14 : 29,
                26,
                16,
              ),
              child: Center(
                child: ConstrainedBox(
                  constraints: const BoxConstraints(maxWidth: 400),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.stretch,
                    children: [
                      if (!typing) ...[
                        Image.asset(
                          'assets/thaison.png',
                          height: compact ? 42 : 57,
                          fit: BoxFit.contain,
                          semanticLabel: 'Thái Sơn',
                        ),
                        SizedBox(height: compact ? 10 : 21),
                        Semantics(
                          header: true,
                          child: RichText(
                            textAlign: TextAlign.center,
                            textScaler: MediaQuery.textScalerOf(context),
                            text: TextSpan(
                              text: 'Đăng nhập',
                              style: DefaultTextStyle.of(context).style
                                  .merge(strong)
                                  .copyWith(
                                    fontSize: 27,
                                    letterSpacing: -.6,
                                    color: ink,
                                  ),
                            ),
                          ),
                        ),
                        const SizedBox(height: 6),
                        const Text(
                          'Quản lý bán hàng và kho phân bón',
                          textAlign: TextAlign.center,
                          style: secondary,
                        ),
                      ],
                      if (label.isNotEmpty) ...[
                        const SizedBox(height: 6),
                        Text(
                          label,
                          textAlign: TextAlign.center,
                          style: secondary.copyWith(
                            color: blue,
                            fontWeight: FontWeight.w600,
                          ),
                        ),
                      ],
                      SizedBox(height: compact || typing ? 14 : 28),
                      TextField(
                        controller: widget.username,
                        autocorrect: false,
                        enableSuggestions: false,
                        textInputAction: TextInputAction.next,
                        decoration: const InputDecoration(
                          labelText: 'Tên đăng nhập',
                          prefixIcon: _PhIcon(Icons.person_outline),
                        ),
                      ),
                      const SizedBox(height: 18),
                      TextField(
                        controller: widget.password,
                        obscureText: !reveal,
                        enableSuggestions: false,
                        autocorrect: false,
                        enableIMEPersonalizedLearning: false,
                        onSubmitted: (_) => signIn(),
                        textInputAction: TextInputAction.done,
                        decoration: InputDecoration(
                          labelText: 'Mật khẩu',
                          prefixIcon: const _PhIcon(Icons.lock_outline),
                          suffixIcon: IconButton(
                            tooltip: reveal ? 'Ẩn mật khẩu' : 'Hiện mật khẩu',
                            icon: _PhIcon(
                              reveal
                                  ? Icons.visibility_off_outlined
                                  : Icons.visibility_outlined,
                            ),
                            onPressed: () => setState(() => reveal = !reveal),
                          ),
                        ),
                      ),
                      Align(
                        alignment: Alignment.centerRight,
                        child: TextButton(
                          onPressed: widget.busy
                              ? null
                              : () => showDialog<void>(
                                  context: context,
                                  builder: (ctx) => AlertDialog(
                                    scrollable: true,
                                    title: const Text('Quên mật khẩu?'),
                                    content: const Text(
                                      'Liên hệ Giám đốc để xác minh và đặt lại mật khẩu. Nếu là Giám đốc, hãy liên hệ bộ phận hỗ trợ kỹ thuật.',
                                    ),
                                    actions: [
                                      TextButton(
                                        onPressed: () => Navigator.pop(ctx),
                                        child: const Text('Đóng'),
                                      ),
                                    ],
                                  ),
                                ),
                          child: const Text('Quên mật khẩu?'),
                        ),
                      ),
                      const SizedBox(height: 6),
                      FilledButton(
                        onPressed: widget.busy ? null : signIn,
                        child: Text(
                          widget.busy ? 'Đang đăng nhập…' : 'Đăng nhập',
                        ),
                      ),
                    ],
                  ),
                ),
              ),
            ),
          ],
        ),
      ),
    );
  }
}
