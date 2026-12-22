package com.suketech.pocketrouter;

import android.Manifest;
import android.annotation.SuppressLint;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.net.ConnectivityManager;
import android.net.Network;
import android.net.NetworkCapabilities;
import android.net.TrafficStats;
import android.net.wifi.WifiInfo;
import android.net.wifi.WifiManager;
import android.os.BatteryManager;
import android.os.Build;
import android.provider.Settings;
import android.telephony.CellSignalStrength;
import android.telephony.CellSignalStrengthLte;
import android.telephony.CellSignalStrengthNr;
import android.telephony.SignalStrength;
import android.telephony.TelephonyManager;
import androidx.core.content.ContextCompat;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;
import java.io.BufferedReader;
import java.io.FileReader;
import java.net.Inet4Address;
import java.net.InetAddress;
import java.net.NetworkInterface;
import java.util.Collections;
import java.util.Enumeration;

@CapacitorPlugin(
    name = "PocketRouter",
    permissions = {
        @Permission(alias = "phoneState", strings = { Manifest.permission.READ_PHONE_STATE }),
        @Permission(
            alias = "location",
            strings = {
                Manifest.permission.ACCESS_FINE_LOCATION,
                Manifest.permission.ACCESS_COARSE_LOCATION
            }
        ),
        @Permission(
            alias = "notifications",
            strings = { "android.permission.POST_NOTIFICATIONS" }
        )
    }
)
public class PocketRouterPlugin extends Plugin {

    @PluginMethod
    @Override
    public void checkPermissions(PluginCall call) {
        JSObject result = new JSObject();
        result.put("phoneState", toPermString(getPermissionState("phoneState")));
        result.put("location", toPermString(getPermissionState("location")));
        result.put("notifications", Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU
            ? toPermString(getPermissionState("notifications"))
            : "granted");
        call.resolve(result);
    }

    @PluginMethod
    @Override
    public void requestPermissions(PluginCall call) {
        requestAllPermissions(call, "permissionsCallback");
    }

    @PermissionCallback
    private void permissionsCallback(PluginCall call) {
        checkPermissions(call);
    }

    @SuppressLint("MissingPermission")
    @PluginMethod
    public void getRouterSnapshot(PluginCall call) {
        Context ctx = getContext();
        ConnectivityManager cm = (ConnectivityManager) ctx.getSystemService(Context.CONNECTIVITY_SERVICE);
        Network activeNetwork = cm != null ? cm.getActiveNetwork() : null;
        NetworkCapabilities caps = activeNetwork != null ? cm.getNetworkCapabilities(activeNetwork) : null;

        boolean connected = caps != null;
        boolean validatedInternet = caps != null
            && caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_VALIDATED);

        String transport = "NONE";
        if (caps != null) {
            if (caps.hasTransport(NetworkCapabilities.TRANSPORT_WIFI)) transport = "WIFI";
            else if (caps.hasTransport(NetworkCapabilities.TRANSPORT_CELLULAR)) transport = "CELLULAR";
            else if (caps.hasTransport(NetworkCapabilities.TRANSPORT_ETHERNET)) transport = "ETHERNET";
        }

        String networkType = "Offline";
        String carrierName = null;
        Integer dbm = null;
        int level = 0;
        Integer frequencyMhz = null;

        boolean hasPhonePerm = getPermissionState("phoneState") == PermissionState.GRANTED;

        if ("WIFI".equals(transport)) {
            networkType = "Wi-Fi";
            try {
                WifiManager wm = (WifiManager) ctx.getApplicationContext().getSystemService(Context.WIFI_SERVICE);
                if (wm != null) {
                    @SuppressWarnings("deprecation")
                    WifiInfo info = wm.getConnectionInfo();
                    if (info != null) {
                        int rssi = info.getRssi();
                        if (rssi != -127) {
                            dbm = rssi;
                            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
                                level = Math.max(0, Math.min(4, wm.calculateSignalLevel(rssi)));
                            } else {
                                @SuppressWarnings("deprecation")
                                int calc = WifiManager.calculateSignalLevel(rssi, 5);
                                level = Math.max(0, Math.min(4, calc));
                            }
                        }
                        if (info.getFrequency() > 0) frequencyMhz = info.getFrequency();
                        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
                            int std = info.getWifiStandard();
                            if (std == 7) networkType = "Wi-Fi 7";
                            else if (std == 6) networkType = "Wi-Fi 6";
                            else if (std == 5) networkType = "Wi-Fi 5";
                            else if (std == 4) networkType = "Wi-Fi 4";
                        }
                    }
                }
            } catch (Exception ignored) {
            }
        } else if ("CELLULAR".equals(transport)) {
            try {
                TelephonyManager tm = (TelephonyManager) ctx.getSystemService(Context.TELEPHONY_SERVICE);
                if (tm != null) {
                    String op = tm.getNetworkOperatorName();
                    if (op != null && !op.isEmpty()) carrierName = op;

                    if (hasPhonePerm && Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) {
                        networkType = mapDataNetworkType(tm.getDataNetworkType());
                    } else {
                        networkType = "Mobile Data";
                    }

                    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                        SignalStrength sig = tm.getSignalStrength();
                        if (sig != null) {
                            level = Math.max(0, Math.min(4, sig.getLevel()));
                            Integer nrDbm = null;
                            Integer lteDbm = null;
                            Integer fallbackDbm = null;
                            for (CellSignalStrength css : sig.getCellSignalStrengths()) {
                                if (fallbackDbm == null) fallbackDbm = css.getDbm();
                                if (css instanceof CellSignalStrengthNr) {
                                    int rsrp = ((CellSignalStrengthNr) css).getSsRsrp();
                                    if (rsrp != Integer.MAX_VALUE) nrDbm = rsrp;
                                } else if (css instanceof CellSignalStrengthLte) {
                                    int rsrp = ((CellSignalStrengthLte) css).getRsrp();
                                    if (rsrp != Integer.MAX_VALUE) lteDbm = rsrp;
                                }
                            }
                            if (nrDbm != null) dbm = nrDbm;
                            else if (lteDbm != null) dbm = lteDbm;
                            else dbm = fallbackDbm;
                        }
                    }
                }
            } catch (Exception ignored) {
                networkType = "Mobile Data";
            }
        } else if ("ETHERNET".equals(transport)) {
            networkType = "Ethernet";
            level = 4;
        }

        String quality = !connected
            ? "none"
            : level >= 4 ? "excellent" : level == 3 ? "good" : level == 2 ? "fair" : "poor";

        long totalRx = TrafficStats.getTotalRxBytes();
        long totalTx = TrafficStats.getTotalTxBytes();
        if (totalRx < 0) totalRx = 0;
        if (totalTx < 0) totalTx = 0;

        JSArray interfaces = readNetworkInterfaces();
        int[] arpInfo = readArpClients();

        Intent batteryIntent = ctx.registerReceiver(null, new IntentFilter(Intent.ACTION_BATTERY_CHANGED));
        Integer batteryPercent = null;
        boolean isCharging = false;
        if (batteryIntent != null) {
            int lvl = batteryIntent.getIntExtra(BatteryManager.EXTRA_LEVEL, -1);
            int scale = batteryIntent.getIntExtra(BatteryManager.EXTRA_SCALE, -1);
            if (lvl >= 0 && scale > 0) {
                batteryPercent = Math.round((lvl * 100f) / scale);
            }
            int status = batteryIntent.getIntExtra(BatteryManager.EXTRA_STATUS, -1);
            isCharging = status == BatteryManager.BATTERY_STATUS_CHARGING
                || status == BatteryManager.BATTERY_STATUS_FULL;
        }

        JSObject result = new JSObject();
        result.put("connected", connected);
        result.put("validatedInternet", validatedInternet);
        result.put("transport", transport);
        result.put("networkType", networkType);
        result.put("carrierName", carrierName);
        result.put("dbm", dbm);
        result.put("level", level);
        result.put("quality", quality);
        result.put("frequencyMhz", frequencyMhz);
        result.put("totalRxBytes", totalRx);
        result.put("totalTxBytes", totalTx);
        result.put("interfaces", interfaces);
        result.put("detectedClients", arpInfo[0]);
        result.put("clientListRestricted", arpInfo[1] == 1);
        result.put("keepAliveActive", RouterKeepAliveService.isRunning);
        result.put("keepAliveStartedAt", RouterKeepAliveService.isRunning
            ? RouterKeepAliveService.startedAtMs
            : null);
        result.put("batteryPercent", batteryPercent);
        result.put("isCharging", isCharging);
        result.put("isNative", true);
        result.put("timestamp", System.currentTimeMillis());
        call.resolve(result);
    }

    @PluginMethod
    public void setKeepAlive(PluginCall call) {
        Boolean enabledObj = call.getBoolean("enabled", false);
        boolean enabled = enabledObj != null && enabledObj;
        Intent serviceIntent = new Intent(getContext(), RouterKeepAliveService.class);

        if (enabled) {
            ContextCompat.startForegroundService(getContext(), serviceIntent);
            JSObject result = new JSObject();
            result.put("active", true);
            result.put("startedAt", RouterKeepAliveService.startedAtMs > 0
                ? RouterKeepAliveService.startedAtMs
                : System.currentTimeMillis());
            call.resolve(result);
        } else {
            getContext().stopService(serviceIntent);
            JSObject result = new JSObject();
            result.put("active", false);
            result.put("startedAt", null);
            call.resolve(result);
        }
    }

    @PluginMethod
    public void openHotspotSettings(PluginCall call) {
        Intent[] intents = new Intent[] {
            new Intent("android.settings.TETHER_SETTINGS"),
            new Intent(Intent.ACTION_MAIN)
                .setClassName("com.android.settings", "com.android.settings.TetherSettings"),
            new Intent(Settings.ACTION_WIRELESS_SETTINGS)
        };
        boolean opened = false;
        for (Intent intent : intents) {
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            try {
                if (intent.resolveActivity(getContext().getPackageManager()) != null) {
                    getContext().startActivity(intent);
                    opened = true;
                    break;
                }
            } catch (Exception ignored) {
            }
        }
        JSObject result = new JSObject();
        result.put("opened", opened);
        call.resolve(result);
    }

    private JSArray readNetworkInterfaces() {
        JSArray list = new JSArray();
        try {
            Enumeration<NetworkInterface> ifaces = NetworkInterface.getNetworkInterfaces();
            if (ifaces == null) return list;
            for (NetworkInterface nif : Collections.list(ifaces)) {
                if (!nif.isUp() || nif.isLoopback()) continue;
                String name = nif.getName();
                for (InetAddress addr : Collections.list(nif.getInetAddresses())) {
                    if (addr instanceof Inet4Address && !addr.isLoopbackAddress()) {
                        String ip = addr.getHostAddress();
                        if (ip == null) continue;
                        boolean isHotspotLike =
                            name.startsWith("swlan")
                            || name.startsWith("ap")
                            || name.startsWith("rndis")
                            || name.startsWith("softap")
                            || ip.startsWith("192.168.43.")
                            || ip.startsWith("192.168.44.");
                        JSObject item = new JSObject();
                        item.put("name", name);
                        item.put("ipv4", ip);
                        item.put("isHotspotLike", isHotspotLike);
                        list.put(item);
                    }
                }
            }
        } catch (Exception ignored) {
        }
        return list;
    }

    /**
     * Returns [clientCount, restrictedFlag (0/1)].
     * Android 10+ (API 29) restricts reading /proc/net/arp for regular apps.
     */
    private int[] readArpClients() {
        int count = 0;
        try (BufferedReader br = new BufferedReader(new FileReader("/proc/net/arp"))) {
            String line;
            boolean first = true;
            while ((line = br.readLine()) != null) {
                if (first) {
                    first = false;
                    continue;
                }
                String[] parts = line.trim().split("\\s+");
                if (parts.length >= 4 && !"00:00:00:00:00:00".equals(parts[3])) {
                    count++;
                }
            }
            return new int[] { count, 0 };
        } catch (Exception ignored) {
            return new int[] { 0, 1 };
        }
    }

    private String toPermString(PermissionState state) {
        if (state == PermissionState.GRANTED) return "granted";
        if (state == PermissionState.DENIED) return "denied";
        return "prompt";
    }

    private String mapDataNetworkType(int type) {
        switch (type) {
            case TelephonyManager.NETWORK_TYPE_NR: return "5G NR";
            case TelephonyManager.NETWORK_TYPE_LTE: return "4G LTE";
            case TelephonyManager.NETWORK_TYPE_HSPAP:
            case TelephonyManager.NETWORK_TYPE_HSPA:
            case TelephonyManager.NETWORK_TYPE_HSDPA:
            case TelephonyManager.NETWORK_TYPE_HSUPA: return "3G H+";
            case TelephonyManager.NETWORK_TYPE_UMTS: return "3G";
            case TelephonyManager.NETWORK_TYPE_EDGE: return "2G EDGE";
            case TelephonyManager.NETWORK_TYPE_GPRS: return "2G";
            default: return "Cellular";
        }
    }
}
