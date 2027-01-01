package android.net;

/** 桌面端 android.net.NetworkInfo 兼容 stub */
public class NetworkInfo {
    public static final int TYPE_WIFI = 1;
    public static final int TYPE_MOBILE = 0;
    public static final int TYPE_ETHERNET = 9;

    public int getType() { return TYPE_ETHERNET; }
    public boolean isConnected() { return true; }
    public boolean isConnectedOrConnecting() { return true; }
    public boolean isAvailable() { return true; }
    public boolean isFailover() { return false; }
    public Object getState() { return android.net.NetworkInfo.State.CONNECTED; }
    public Object getDetailedState() { return android.net.NetworkInfo.DetailedState.CONNECTED; }

    public enum State { CONNECTED, CONNECTING, DISCONNECTED, DISCONNECTING, SUSPENDED, UNKNOWN }
    public enum DetailedState { CONNECTED, CONNECTING, AUTHENTICATING, OBTAINING_IPADDR, CONNECTED_FAILED, DISCONNECTED, DISCONNECTING, FAILED, IDLE, SCANNING, SUSPENDED, BLOCKED }
}
