import SwiftUI
import WebKit

@main
struct YD3DApp: App {
    var body: some Scene {
        WindowGroup { ContentView() }
    }
}

struct ContentView: View {
    var body: some View {
        WebView()
            .ignoresSafeArea(.all)
            .persistentSystemOverlays(.hidden)
    }
}

struct WebView: UIViewRepresentable {
    func makeUIView(context: Context) -> WKWebView {
        let cfg = WKWebViewConfiguration()
        cfg.allowsInlineMediaPlayback = true
        cfg.mediaTypesRequiringUserAction = []
        let wv = WKWebView(frame: .zero, configuration: cfg)
        wv.isOpaque = false
        wv.backgroundColor = UIColor.black
        if let url = URL(string: "https://github.esamsaif397-6f8.workers.dev/") {
            let req = URLRequest(url: url, cachePolicy: .returnCacheDataElseLoad)
            wv.load(req)
        }
        return wv
    }
    func updateUIView(_ uiView: WKWebView, context: Context) {}
}
