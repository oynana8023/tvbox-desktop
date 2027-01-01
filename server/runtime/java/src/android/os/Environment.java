package android.os;
import java.io.File;
public class Environment {
    public static final String MEDIA_MOUNTED = "mounted";
    public static File getExternalStorageDirectory() {
        return new File(System.getProperty("java.io.tmpdir"), "tvbox-desktop-spider");
    }
    public static String getExternalStorageState() { return MEDIA_MOUNTED; }
    public static File getDataDirectory() { return getExternalStorageDirectory(); }
}
