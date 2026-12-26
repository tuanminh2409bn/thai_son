part of 'main.dart';

const ink = Color(0xff172231),
    muted = Color(0xff56677e),
    green = Color(0xff087657),
    orange = Color(0xff914700),
    backdrop = Color(0xfff5f6f8),
    tint = Color(0xffeaf3ff);
const strong = TextStyle(fontSize: 16, fontWeight: FontWeight.w700, color: ink);
const priceStyle = TextStyle(
  fontSize: 16,
  fontWeight: FontWeight.w700,
  color: blue,
  fontFeatures: [FontFeature.tabularFigures()],
);
const secondary = TextStyle(color: muted, fontSize: 14);
ThemeData shopTheme() {
  final theme = ThemeData(
    colorScheme: const ColorScheme.light(
      primaryContainer: tint,
      onPrimaryContainer: blue,
      secondary: blue,
      onSecondaryContainer: blue,
      tertiary: green,
      tertiaryContainer: Color(0xffe4f6ef),
      onTertiaryContainer: green,
      surfaceContainerLowest: Colors.white,
      surfaceContainerLow: Colors.white,
      surfaceContainer: Colors.white,
      surfaceContainerHigh: Colors.white,
      surfaceContainerHighest: backdrop,
      surfaceTint: Colors.transparent,
      onSurfaceVariant: muted,
      outline: muted,
      outlineVariant: Color(0xffdce2ea),
      primary: blue,
      onSurface: ink,
      surface: Colors.white,
      secondaryContainer: tint,
    ),
    scaffoldBackgroundColor: backdrop,
    dialogTheme: DialogThemeData(
      backgroundColor: Colors.white,
      surfaceTintColor: Colors.transparent,
      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(20)),
      titleTextStyle: ThemeData().textTheme.titleLarge!
          .merge(strong)
          .copyWith(fontSize: 20),
      contentTextStyle: ThemeData().textTheme.bodyMedium!.copyWith(
        fontSize: 15,
        height: 1.45,
        color: ink,
      ),
      actionsPadding: const EdgeInsets.fromLTRB(16, 0, 16, 16),
    ),
    bottomSheetTheme: const BottomSheetThemeData(
      backgroundColor: Colors.white,
      modalBackgroundColor: Colors.white,
      surfaceTintColor: Colors.transparent,
      modalBarrierColor: Color(0x66122640),
      dragHandleColor: Color(0xffc6cfdb),
      dragHandleSize: Size(42, 4),
      shape: RoundedRectangleBorder(
        borderRadius: BorderRadius.vertical(top: Radius.circular(24)),
      ),
      clipBehavior: Clip.antiAlias,
    ),
    popupMenuTheme: PopupMenuThemeData(
      color: Colors.white,
      surfaceTintColor: Colors.transparent,
      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14)),
    ),
    chipTheme: ChipThemeData(
      backgroundColor: Colors.white,
      selectedColor: tint,
      checkmarkColor: blue,
      side: const BorderSide(color: Color(0xffd6deea)),
      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(10)),
    ),
    dividerTheme: const DividerThemeData(
      color: Color(0xffe5e7eb),
      thickness: 1,
      space: 1,
    ),
    appBarTheme: const AppBarTheme(
      backgroundColor: Colors.white,
      foregroundColor: ink,
      centerTitle: false,
      surfaceTintColor: Colors.transparent,
    ),
    filledButtonTheme: FilledButtonThemeData(
      style: FilledButton.styleFrom(
        minimumSize: const Size(48, 50),
        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(12)),
        textStyle: ThemeData().textTheme.labelLarge!.copyWith(
          fontSize: 16,
          fontWeight: FontWeight.w700,
        ),
      ),
    ),
    inputDecorationTheme: InputDecorationTheme(
      filled: true,
      errorMaxLines: 3,
      floatingLabelStyle: const TextStyle(
        color: blue,
        fontWeight: FontWeight.w600,
      ),
      focusedBorder: OutlineInputBorder(
        borderRadius: BorderRadius.circular(12),
        borderSide: const BorderSide(color: blue, width: 1.6),
      ),
      fillColor: Colors.white,
      border: OutlineInputBorder(borderRadius: BorderRadius.circular(12)),
      enabledBorder: OutlineInputBorder(
        borderRadius: BorderRadius.circular(12),
        borderSide: const BorderSide(color: Color(0xffc6cfdd)),
      ),
    ),
  );
  return theme.copyWith(
    textTheme: theme.textTheme.apply(bodyColor: ink, displayColor: ink),
  );
}

Widget navBar(
  Map<String, (IconData, IconData)> tabs,
  String current,
  ValueChanged<String> onSelect,
) => Material(
  color: Colors.white,
  child: SafeArea(
    top: false,
    child: Column(
      mainAxisSize: MainAxisSize.min,
      children: [
        const Divider(),
        Row(
          children: [
            for (final e in tabs.entries)
              Expanded(
                child: Semantics(
                  selected: e.key == current,
                  button: true,
                  child: InkWell(
                    onTap: () => onSelect(e.key),
                    child: Padding(
                      padding: const EdgeInsets.symmetric(vertical: 9),
                      child: Column(
                        children: [
                          _PhIcon(
                            e.key == current ? e.value.$2 : e.value.$1,
                            color: e.key == current ? blue : muted,
                            size: 25,
                          ),
                          const SizedBox(height: 4),
                          Text(
                            e.key,
                            textAlign: TextAlign.center,
                            style: TextStyle(
                              fontSize: 12,
                              fontWeight: FontWeight.w600,
                              color: e.key == current ? blue : muted,
                            ),
                          ),
                        ],
                      ),
                    ),
                  ),
                ),
              ),
          ],
        ),
      ],
    ),
  ),
);
Widget group(List<Widget> children, {double padding = 16}) => Padding(
  padding: const EdgeInsets.only(top: 12),
  child: Material(
    color: Colors.white,
    borderRadius: BorderRadius.circular(16),
    clipBehavior: Clip.antiAlias,
    child: Padding(
      padding: EdgeInsets.all(padding),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: children,
      ),
    ),
  ),
);
Widget pill(
  String label,
  VoidCallback? action, {
  bool active = false,
  IconData? icon,
}) => TextButton(
  style: TextButton.styleFrom(
    backgroundColor: active ? tint : backdrop,
    foregroundColor: active ? blue : ink,
    minimumSize: const Size(44, 36),
    padding: const EdgeInsets.symmetric(horizontal: 12),
  ),
  onPressed: action,
  child: Row(
    mainAxisSize: MainAxisSize.min,
    children: [
      if (icon != null) ...[_PhIcon(icon, size: 18), const SizedBox(width: 4)],
      Flexible(child: Text(label)),
      if (action != null) const _PhIcon(Icons.expand_more, size: 18),
    ],
  ),
);
Future<String?> choose(
  BuildContext context,
  String title,
  Map<String, String> values,
  String current,
) => showModalBottomSheet<String>(
  context: context,
  showDragHandle: true,
  useSafeArea: true,
  isScrollControlled: true,
  builder: (ctx) => SafeArea(
    child: ListView(
      shrinkWrap: true,
      children: [
        Padding(
          padding: const EdgeInsets.symmetric(horizontal: 16),
          child: sheetHeading(ctx, title),
        ),
        const Divider(),
        for (final e in values.entries)
          ListTile(
            title: Text(e.value),
            selected: e.key == current,
            selectedTileColor: tint,
            trailing: e.key == current ? const _PhIcon(Icons.check) : null,
            onTap: () => Navigator.pop(ctx, e.key),
          ),
      ],
    ),
  ),
);
Widget searchBox(
  String hint,
  ValueChanged<String> onChanged, {
  TextEditingController? controller,
  ValueChanged<String>? submit,
}) => TextField(
  controller: controller,
  onChanged: onChanged,
  onSubmitted: submit,
  textInputAction: TextInputAction.search,
  autocorrect: false,
  decoration: InputDecoration(
    hintText: hint,
    prefixIcon: const _PhIcon(Icons.search),
    isDense: true,
    fillColor: backdrop,
    enabledBorder: OutlineInputBorder(
      borderSide: BorderSide.none,
      borderRadius: BorderRadius.circular(12),
    ),
    suffixIcon: controller != null && controller.text.isNotEmpty
        ? IconButton(
            tooltip: 'Xóa tìm kiếm',
            onPressed: () {
              controller.clear();
              onChanged('');
            },
            icon: const _PhIcon(Icons.close),
          )
        : null,
  ),
);
Widget empty(String label) => Padding(
  padding: const EdgeInsets.all(24),
  child: Column(
    children: [
      const _PhIcon(Icons.search_off_outlined, size: 36, color: muted),
      const SizedBox(height: 8),
      Text(label, textAlign: TextAlign.center, style: secondary),
    ],
  ),
);
Widget actionBar(String label, int amount, VoidCallback? onPressed) =>
    Container(
      color: Colors.white,
      padding: const EdgeInsets.fromLTRB(16, 10, 16, 12),
      child: FilledButton(
        onPressed: onPressed,
        style: FilledButton.styleFrom(
          padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 14),
        ),
        child: SizedBox(
          width: double.infinity,
          child: Wrap(
            alignment: WrapAlignment.spaceBetween,
            spacing: 8,
            runSpacing: 4,
            children: [
              Text(label),
              Text(money(amount), textAlign: TextAlign.end),
            ],
          ),
        ),
      ),
    );

class _PhIcon extends StatelessWidget {
  const _PhIcon(this.data, {this.size, this.color});
  final IconData data;
  final double? size;
  final Color? color;

  @override
  Widget build(BuildContext context) {
    final name = _glyphs[data];
    if (name == null) return Icon(data, size: size, color: color);
    final theme = IconTheme.of(context);
    final side = size ?? theme.size ?? 24;
    final tint = color ?? theme.color ?? ink;
    return Center(
      widthFactor: 1,
      heightFactor: 1,
      child: Image.asset(
        'assets/phosphor/$name.png',
        width: side,
        height: side,
        color: tint.withValues(alpha: tint.a * (theme.opacity ?? 1)),
        colorBlendMode: BlendMode.srcIn,
        excludeFromSemantics: true,
      ),
    );
  }
}
