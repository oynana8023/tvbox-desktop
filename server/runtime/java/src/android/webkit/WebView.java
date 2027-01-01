package android.webkit;
import android.content.Context;
public class WebView {
    public WebView(Context c) {}
    public WebSettings getSettings() { return new WebSettings(); }
    public String getUrl() { return ""; }
    public void loadUrl(String url) {}
    public void destroy() {}
    public void evaluateJavascript(String script, android.webkit.ValueCallback<String> cb) {}
}
