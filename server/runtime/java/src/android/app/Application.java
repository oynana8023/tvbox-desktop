package android.app;

import android.content.Context;
import android.os.Bundle;
import java.io.File;

/** 桌面端 android.app.Application 兼容 stub：补齐 spider.jar 常用的生命周期注册与回调接口 */
public class Application extends Context {
    public interface ActivityLifecycleCallbacks {
        void onActivityCreated(Activity activity, Bundle savedInstanceState);
        void onActivityStarted(Activity activity);
        void onActivityResumed(Activity activity);
        void onActivityPaused(Activity activity);
        void onActivityStopped(Activity activity);
        void onActivitySaveInstanceState(Activity activity, Bundle outState);
        void onActivityDestroyed(Activity activity);
    }

    public Application() { super(); }
    public Application(File dir) { super(dir); }

    public void registerActivityLifecycleCallbacks(ActivityLifecycleCallbacks callback) { /* 桌面端无生命周期，忽略 */ }
    public void unregisterActivityLifecycleCallbacks(ActivityLifecycleCallbacks callback) { /* 忽略 */ }
    public void onTerminate() { /* 忽略 */ }
    public void onLowMemory() { /* 忽略 */ }
}
