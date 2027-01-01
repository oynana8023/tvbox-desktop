package android.net;

import android.content.Context;

/** 桌面端 android.net.ConnectivityManager 兼容 stub：桌面网络视为始终可用 */
public class ConnectivityManager {
    public static final int TYPE_WIFI = 1;
    public static final int TYPE_MOBILE = 0;
    public static final int TYPE_ETHERNET = 9;

    public ConnectivityManager() {}

    public NetworkInfo getActiveNetworkInfo() { return new NetworkInfo(); }
    public NetworkInfo getNetworkInfo(int type) { return new NetworkInfo(); }
    public Object getActiveNetwork() { return null; }
    public Object getNetworkCapabilities(Object network) { return null; }
    public boolean isActiveNetworkMetered() { return false; }
    public Object getAllNetworks() { return new Object[0]; }

    public static Object from(Context ctx) { return new ConnectivityManager(); }
}
