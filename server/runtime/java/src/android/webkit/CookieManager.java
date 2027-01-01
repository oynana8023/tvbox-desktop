package android.webkit;
public class CookieManager {
    public static CookieManager getInstance() { return new CookieManager(); }
    public String getCookie(String url) { return ""; }
    public void setCookie(String url, String value) {}
    public void setAcceptCookie(boolean b) {}
    public void flush() {}
}
