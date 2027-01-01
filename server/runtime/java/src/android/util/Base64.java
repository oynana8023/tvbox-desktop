package android.util;
public class Base64 {
    public static final int DEFAULT = 0;
    public static final int NO_WRAP = 2;
    public static final int URL_SAFE = 8;
    public static final int NO_PADDING = 1;
    public static byte[] decode(String s, int flags) {
        String t = s.replace('-', '+').replace('_', '/');
        while (t.length() % 4 != 0) t += '=';
        return java.util.Base64.getDecoder().decode(t);
    }
    public static String encodeToString(byte[] bytes, int flags) {
        return java.util.Base64.getEncoder().encodeToString(bytes);
    }
}
