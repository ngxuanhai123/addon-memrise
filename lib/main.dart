import 'dart:convert';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart' show rootBundle;
import 'package:webview_flutter/webview_flutter.dart';

void main() {
  runApp(const MaterialApp(home: MemriseApp()));
}

class MemriseApp extends StatefulWidget {
  const MemriseApp({super.key});

  @override
  State<MemriseApp> createState() => _MemriseAppState();
}

class _MemriseAppState extends State<MemriseApp> {
  late final WebViewController _controller;
  bool _isLoading = true;
  String _currentUrl = 'https://www.memrise.com/dashboard';

  bool _isMemriseHost(String url) {
    final host = Uri.tryParse(url)?.host.toLowerCase() ?? '';
    return host == 'memrise.com' || host.endsWith('.memrise.com');
  }

  // Trạng thái Popup (Settings)
  final TextEditingController _urlController = TextEditingController();
  bool _isActive = true;

  @override
  void initState() {
    super.initState();

    // Cấu hình WebView
    _controller = WebViewController()
      ..setJavaScriptMode(JavaScriptMode.unrestricted)
      ..setBackgroundColor(const Color(0x00000000))
      ..setNavigationDelegate(
        NavigationDelegate(
          onPageStarted: (String url) {
            _currentUrl = url;
            if (mounted) setState(() => _isLoading = true);
          },
          onPageFinished: (String url) async {
            _currentUrl = url;
            // SEC-13: Chỉ bơm polyfill/content script trên đúng tên miền memrise.com (không bơm vào trang OAuth bên thứ ba)
            if (_isMemriseHost(url)) {
              await _injectScripts();
            }
            if (mounted) setState(() => _isLoading = false);
          },
        ),
      )
      ..loadRequest(Uri.parse('https://www.memrise.com/dashboard'));
  }

  // Hàm quan trọng: Bơm CSS, Polyfill và Content Script vào trang web
  Future<void> _injectScripts() async {
    try {
      // 1. Đọc file từ assets
      String css = await rootBundle.loadString('assets/styles.css');
      String polyfill = await rootBundle.loadString('assets/polyfill.js');
      String contentJs = await rootBundle.loadString('assets/content.js');

      // 2. Inject CSS safely using JSON string literal
      String cssJson = jsonEncode(css);
      String cssInjection = """
        var style = document.createElement('style');
        style.type = 'text/css';
        style.textContent = $cssJson;
        document.head.appendChild(style);
      """;
      await _controller.runJavaScript(cssInjection);

      // 3. Inject Polyfill trước
      await _controller.runJavaScript(polyfill);

      // 4. Inject Content Script sau cùng
      await _controller.runJavaScript(contentJs);
      
      // 5. Đồng bộ trạng thái ban đầu từ App xuống JS
      _syncStateToJS();

      debugPrint("Injection Completed!");
    } catch (e) {
      debugPrint("Error injecting scripts: $e");
    }
  }

  // Gửi lệnh xuống JS (chỉ thực thi khi đang ở trên memrise.com)
  void _sendMessageToJS(Map<String, dynamic> message) {
    if (!_isMemriseHost(_currentUrl)) return;
    String jsonMsg = jsonEncode(message);
    _controller.runJavaScript("window.dispatchFlutterMessage($jsonMsg);");
  }

  // Đồng bộ URL worker và trạng thái Active xuống LocalStorage giả lập (chỉ trên memrise.com)
  void _syncStateToJS() {
    if (!_isMemriseHost(_currentUrl)) return;
    final trimmedUrl = _urlController.text.trim();
    final encodedActive = jsonEncode(_isActive);
    _controller.runJavaScript("window.chrome.storage.local.set({ isActive: $encodedActive });");
    _sendMessageToJS({"action": "toggleActive", "state": _isActive});

    final uri = Uri.tryParse(trimmedUrl);
    if (trimmedUrl.isNotEmpty && uri != null && uri.scheme == 'https' && uri.host.isNotEmpty) {
      final encodedUrl = jsonEncode(trimmedUrl);
      _controller.runJavaScript("window.chrome.storage.sync.set({ workerUrl: $encodedUrl });");
      _sendMessageToJS({"action": "updateUrl", "url": trimmedUrl});
    }
  }

  // Hiển thị Popup cài đặt (Thay thế popup.html)
  void _showSettingsModal() {
    showModalBottomSheet(
      context: context,
      isScrollControlled: true,
      shape: const RoundedRectangleBorder(
        borderRadius: BorderRadius.vertical(top: Radius.circular(20)),
      ),
      builder: (context) {
        return StatefulBuilder( // Để update UI trong modal
          builder: (BuildContext context, StateSetter setModalState) {
            return Padding(
              padding: EdgeInsets.only(
                bottom: MediaQuery.of(context).viewInsets.bottom, 
                left: 20, right: 20, top: 20
              ),
              child: Column(
                mainAxisSize: MainAxisSize.min,
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  const Text("⚙️ Cài đặt Helper", style: TextStyle(fontSize: 20, fontWeight: FontWeight.bold)),
                  const SizedBox(height: 20),
                  
                  // Toggle Active
                  Row(
                    mainAxisAlignment: MainAxisAlignment.spaceBetween,
                    children: [
                      const Text("Trạng thái hoạt động:", style: TextStyle(fontWeight: FontWeight.bold)),
                      Switch(
                        value: _isActive,
                        activeColor: const Color(0xFF00b894),
                        onChanged: (val) {
                          setModalState(() => _isActive = val); // Update Modal UI
                          setState(() => _isActive = val); // Update App State
                          _syncStateToJS();
                        },
                      ),
                    ],
                  ),
                  const Divider(),
                  
                  // URL Input
                  const Text("Cloudflare Worker URL:", style: TextStyle(fontSize: 12, color: Colors.grey)),
                  TextField(
                    controller: _urlController,
                    decoration: const InputDecoration(
                      hintText: "https://...",
                      border: OutlineInputBorder(),
                      contentPadding: EdgeInsets.symmetric(horizontal: 10, vertical: 10),
                    ),
                  ),
                  const SizedBox(height: 10),
                  
                  // Save Button
                  SizedBox(
                    width: double.infinity,
                    child: ElevatedButton.icon(
                      icon: const Icon(Icons.save),
                      label: const Text("Lưu Cấu Hình"),
                      style: ElevatedButton.styleFrom(
                        backgroundColor: const Color(0xFF0984e3),
                        foregroundColor: Colors.white,
                      ),
                      onPressed: () {
                        _syncStateToJS();
                        Navigator.pop(context);
                        ScaffoldMessenger.of(context).showSnackBar(
                          const SnackBar(content: Text("Đã lưu cấu hình! ✅")),
                        );
                      },
                    ),
                  ),
                  const Divider(),
                  
                  // Pick Button
                  SizedBox(
                    width: double.infinity,
                    child: ElevatedButton.icon(
                      icon: const Icon(Icons.location_searching),
                      label: const Text("🎯 Chỉ điểm phần tử"),
                      style: ElevatedButton.styleFrom(
                        backgroundColor: const Color(0xFF00b894),
                        foregroundColor: Colors.white,
                      ),
                      onPressed: () {
                         if (!_isActive) {
                           ScaffoldMessenger.of(context).showSnackBar(
                            const SnackBar(content: Text("Vui lòng BẬT extension trước!")),
                           );
                           return;
                         }
                         // Gửi lệnh Pick xuống ContentScript
                         _sendMessageToJS({"action": "togglePick", "state": true});
                         Navigator.pop(context);
                      },
                    ),
                  ),
                  const SizedBox(height: 10),
                  const Center(child: Text("App đóng gói bởi Memrise Helper", style: TextStyle(color: Colors.grey, fontSize: 10))),
                  const SizedBox(height: 20),
                ],
              ),
            );
          }
        );
      },
    );
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      // AppBar ẩn hoặc hiện tùy bạn, ở đây làm đơn giản
      appBar: AppBar(
        title: const Text('Memrise Mobile AI'),
        backgroundColor: const Color(0xFF2d3436),
        foregroundColor: Colors.white,
        elevation: 0,
        actions: [
          IconButton(
            icon: const Icon(Icons.refresh),
            onPressed: () => _controller.reload(),
          )
        ],
      ),
      body: Stack(
        children: [
          WebViewWidget(controller: _controller),
          if (_isLoading)
            const Center(child: CircularProgressIndicator()),
        ],
      ),
      floatingActionButton: FloatingActionButton(
        onPressed: _showSettingsModal,
        backgroundColor: const Color(0xFF0984e3),
        child: const Icon(Icons.settings),
      ),
    );
  }
}
