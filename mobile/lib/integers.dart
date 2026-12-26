part of 'main.dart';

// A dot is only a thousands separator. Never strip signs, fractions or junk.
final _integerText = RegExp(r'^(?:[0-9]+|[0-9]{1,3}(?:\.[0-9]{3})+)$');

int? unsigned(String value) {
  if (!_integerText.hasMatch(value)) return null;
  final n = int.tryParse(value.replaceAll('.', ''));
  return n != null && n <= 1000000000000 ? n : null;
}

const _integerFormatters = [_Thousands()];

class _Thousands extends TextInputFormatter {
  const _Thousands();

  @override
  TextEditingValue formatEditUpdate(
    TextEditingValue oldValue,
    TextEditingValue next,
  ) {
    if (!next.composing.isCollapsed || !next.selection.isValid) return next;
    final previous = oldValue.text;
    final text = next.text;
    if (text.isEmpty || text.length > 20) return next;

    // A normal edit can leave old separators in the wrong position.
    // Only regroup those when the inserted characters are digits.
    final caret = next.selection.extentOffset;
    final end = previous.length - (text.length - caret);
    final start = oldValue.selection.start;
    final oldEnd = oldValue.selection.end;
    final plainEdit =
        start >= 0 &&
        _integerText.hasMatch(previous) &&
        end >= oldEnd &&
        end <= previous.length &&
        previous.substring(end) == text.substring(caret) &&
        previous.startsWith(text.substring(0, min(start, caret))) &&
        RegExp(r'^[0-9]*$').hasMatch(text.substring(min(start, caret), caret));
    if (!_integerText.hasMatch(text) && !plainEdit) return next;

    var digits = text.replaceAll('.', '');
    var left = text.substring(0, caret).replaceAll('.', '').length;
    // Backspace/Delete next to a dot should remove the adjacent digit.
    if (oldValue.selection.isCollapsed &&
        previous.length == text.length + 1 &&
        previous == '${text.substring(0, caret)}.${text.substring(caret)}') {
      final index = start == caret + 1 ? left - 1 : left;
      if (index >= 0 && index < digits.length) {
        digits = digits.replaceRange(index, index + 1, '');
        if (index < left) left--;
      }
    }
    if (digits.isEmpty) return TextEditingValue.empty;
    final result = StringBuffer();
    var offset = 0;
    for (var i = 0; i < digits.length; i++) {
      if (i > 0 && (digits.length - i) % 3 == 0) result.write('.');
      result.write(digits[i]);
      if (i + 1 == left) offset = result.length;
    }
    return TextEditingValue(
      text: result.toString(),
      selection: TextSelection.collapsed(offset: offset),
    );
  }
}
