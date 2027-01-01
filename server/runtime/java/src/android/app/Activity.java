package android.app;
import android.content.Context;
import java.io.File;
public class Activity extends Context {
    public Activity() { super(); }
    public Activity(File dir) { super(dir); }
    public void runOnUiThread(Runnable r) { if (r != null) r.run(); }
}
