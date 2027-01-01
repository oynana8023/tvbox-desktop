package android.content.pm;
public class PackageManager {
    public static final int PERMISSION_GRANTED = 0;
    public static final int PERMISSION_DENIED = -1;
    public static class NameNotFoundException extends Exception {
        public NameNotFoundException() { super("Package not found"); }
        public NameNotFoundException(String s) { super(s); }
    }
    public PackageInfo getPackageInfo(String name, int flags) throws NameNotFoundException { return new PackageInfo(); }
    public ApplicationInfo getApplicationInfo(String name, int flags) throws NameNotFoundException { return new ApplicationInfo(); }
    public CharSequence getApplicationLabel(ApplicationInfo info) { return "TVBox Desktop"; }
    public CharSequence getApplicationLabel() { return "TVBox Desktop"; }
}
