package android.os;
/** 桌面端不执行 UI 线程回调，避免 spider.jar 的弹窗/Toast 逻辑触发 Android UI */
public class Handler {
    public Handler() {}
    public Handler(Looper looper) {}
    public boolean post(Runnable r) { return true; }
    public boolean postDelayed(Runnable r, long delay) { return true; }
}
