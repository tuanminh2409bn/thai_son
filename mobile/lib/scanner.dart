part of 'main.dart';

/// Full-screen camera scanner. Returns the first code read, or null.
class ScanPage extends StatefulWidget {
  final String title;
  const ScanPage({super.key, this.title = 'Quét mã vạch'});
  @override
  State<ScanPage> createState() => _ScanPageState();
}

class _ScanPageState extends State<ScanPage> {
  final controller = MobileScannerController(
    detectionSpeed: DetectionSpeed.noDuplicates,
    formats: const [
      BarcodeFormat.code128,
      BarcodeFormat.code39,
      BarcodeFormat.ean13,
      BarcodeFormat.ean8,
      BarcodeFormat.upcA,
      BarcodeFormat.upcE,
      BarcodeFormat.itf14,
      BarcodeFormat.qrCode,
    ],
  );
  bool done = false;
  @override
  void dispose() {
    controller.dispose();
    super.dispose();
  }

  void detected(BarcodeCapture capture) {
    if (done) return;
    final code = capture.barcodes
        .map((b) => b.rawValue?.trim() ?? '')
        .firstWhere((v) => v.isNotEmpty, orElse: () => '');
    if (code.isEmpty) return;
    done = true;
    HapticFeedback.mediumImpact();
    Navigator.pop(context, code);
  }

  @override
  Widget build(BuildContext context) => Scaffold(
    backgroundColor: Colors.black,
    appBar: AppBar(
      title: Text(widget.title),
      actions: [
        IconButton(
          tooltip: 'Bật hoặc tắt đèn',
          onPressed: controller.toggleTorch,
          icon: const Icon(Icons.flashlight_on_outlined),
        ),
      ],
    ),
    body: Stack(
      fit: StackFit.expand,
      children: [
        MobileScanner(
          controller: controller,
          onDetect: detected,
          errorBuilder: (context, error) => Center(
            child: Padding(
              padding: const EdgeInsets.all(24),
              child: Text(
                error.errorCode == MobileScannerErrorCode.permissionDenied
                    ? 'Chưa cho phép dùng camera. Mở Cài đặt của máy để cấp quyền camera cho Thái Sơn.'
                    : 'Không mở được camera. Thử lại sau.',
                textAlign: TextAlign.center,
                style: const TextStyle(color: Colors.white, fontSize: 16),
              ),
            ),
          ),
        ),
        IgnorePointer(
          child: Center(
            child: Container(
              width: 260,
              height: 160,
              decoration: BoxDecoration(
                border: Border.all(color: Colors.white, width: 2),
                borderRadius: BorderRadius.circular(12),
              ),
            ),
          ),
        ),
        const Positioned(
          left: 16,
          right: 16,
          bottom: 32,
          child: Text(
            'Đưa mã vạch vào khung',
            textAlign: TextAlign.center,
            style: TextStyle(color: Colors.white, fontSize: 16),
          ),
        ),
      ],
    ),
  );
}

extension _Scanning on _CounterState {
  Future<String?> scanCode([String title = 'Quét mã vạch']) => Navigator.of(
    context,
  ).push<String>(MaterialPageRoute(builder: (_) => ScanPage(title: title)));

  /// Find an active product by exact code after a scan.
  Data? productByCode(String code) {
    final v = code.trim().toUpperCase();
    return list('products')
        .where((p) => p['active'] == 1 && '${p['sku']}'.toUpperCase() == v)
        .firstOrNull;
  }
}
