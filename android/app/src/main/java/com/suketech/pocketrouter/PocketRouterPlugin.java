package com.suketech.pocketrouter;

import android.content.pm.PackageManager;

import android.Manifest;
import android.annotation.SuppressLint;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.net.ConnectivityManager;
import android.net.Network;
import android.net.NetworkCapabilities;
import android.net.TrafficStats;
import android.net.wifi.ScanResult;
import android.net.wifi.WifiInfo;
import android.net.wifi.WifiManager;
import android.os.BatteryManager;
import android.os.Build;
import android.provider.Settings;
import android.telephony.CellIdentityLte;
import android.telephony.CellIdentityNr;
import android.telephony.CellInfo;
import android.telephony.CellInfoLte;
import android.telephony.CellInfoNr;
import android.telephony.CellSignalStrength;
import android.telephony.CellSignalStrengthLte;
import android.telephony.CellSignalStrengthNr;
import android.telephony.SignalStrength;
import android.telephony.SubscriptionInfo;
import android.telephony.SubscriptionManager;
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
import java.io.InputStreamReader;
import java.net.Inet4Address;
import java.net.InetAddress;
import java.net.InetSocketAddress;
import java.net.NetworkInterface;
import java.net.Socket;
import java.util.ArrayList;
import java.util.Collections;
import java.util.Enumeration;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.concurrent.Callable;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.TimeUnit;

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
        Integer dataSimSlot = null;
        String dataSimLabel = null;
        JSArray simSlots = new JSArray();
        Integer dbm = null;
        Integer rsrqDb = null;
        Integer sinrDb = null;
        String cellularBand = null;
        int level = 0;
        Integer frequencyMhz = null;

        boolean hasPhonePerm = getPermissionState("phoneState") == PermissionState.GRANTED;
        boolean hasLocationPerm = getPermissionState("location") == PermissionState.GRANTED;

        // Always resolve Dual-SIM metadata & Active Mobile Data Subscription ID
        int dataSubId = resolveActiveDataSubId();
        String dataSimMccMnc = null;

        if (hasPhonePerm && Build.VERSION.SDK_INT >= Build.VERSION_CODES.LOLLIPOP_MR1) {
            try {
                SubscriptionManager sm = (SubscriptionManager) ctx.getSystemService(Context.TELEPHONY_SUBSCRIPTION_SERVICE);
                if (sm != null) {
                    List<SubscriptionInfo> subs = sm.getActiveSubscriptionInfoList();
                    if (subs != null) {
                        for (SubscriptionInfo sub : subs) {
                            boolean isData = sub.getSubscriptionId() == dataSubId;
                            int slot1Based = sub.getSimSlotIndex() + 1;
                            String disp = sub.getDisplayName() != null ? sub.getDisplayName().toString().trim() : "";
                            String carr = sub.getCarrierName() != null ? sub.getCarrierName().toString().trim() : "";

                            JSObject sObj = new JSObject();
                            sObj.put("slotIndex", slot1Based);
                            sObj.put("displayName", !disp.isEmpty() ? disp : carr);
                            sObj.put("carrierName", carr);
                            sObj.put("isDataSim", isData);
                            simSlots.put(sObj);

                            if (isData) {
                                dataSimSlot = slot1Based;
                                carrierName = !carr.isEmpty() ? carr : (!disp.isEmpty() ? disp : null);
                                if (!disp.isEmpty() && !carr.isEmpty() && !disp.equalsIgnoreCase(carr)) {
                                    dataSimLabel = "SIM " + slot1Based + " • " + disp + " (" + carr + ")";
                                } else {
                                    dataSimLabel = "SIM " + slot1Based + " • " + (!disp.isEmpty() ? disp : carr);
                                }
                                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                                    String mcc = sub.getMccString();
                                    String mnc = sub.getMncString();
                                    if (mcc != null && mnc != null) {
                                        dataSimMccMnc = mcc + mnc;
                                    }
                                }
                            }
                        }
                    }
                }
            } catch (Exception ignored) {
            }
        }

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
                TelephonyManager baseTm = (TelephonyManager) ctx.getSystemService(Context.TELEPHONY_SERVICE);
                // CRITICAL DUAL-SIM FIX: Bind TelephonyManager strictly to the Active Data SIM!
                TelephonyManager dataTm = baseTm;
                if (baseTm != null && Build.VERSION.SDK_INT >= Build.VERSION_CODES.N
                    && dataSubId != SubscriptionManager.INVALID_SUBSCRIPTION_ID) {
                    dataTm = baseTm.createForSubscriptionId(dataSubId);
                }

                if (dataTm != null) {
                    if (carrierName == null) {
                        String op = dataTm.getNetworkOperatorName();
                        if (op != null && !op.isEmpty()) carrierName = op;
                    }
                    if (dataSimMccMnc == null) {
                        String netOp = dataTm.getNetworkOperator();
                        if (netOp != null && netOp.length() >= 5) {
                            dataSimMccMnc = netOp;
                        }
                    }

                    if (hasPhonePerm && Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) {
                        networkType = mapDataNetworkType(dataTm.getDataNetworkType());
                    } else {
                        networkType = "Mobile Data";
                    }

                    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                        SignalStrength sig = dataTm.getSignalStrength();
                        if (sig != null) {
                            level = Math.max(0, Math.min(4, sig.getLevel()));
                            for (CellSignalStrength css : sig.getCellSignalStrengths()) {
                                if (css instanceof CellSignalStrengthNr) {
                                    CellSignalStrengthNr nr = (CellSignalStrengthNr) css;
                                    if ("4G LTE".equals(networkType)) networkType = "5G NSA";
                                    if (nr.getSsRsrp() != Integer.MAX_VALUE) dbm = nr.getSsRsrp();
                                    if (nr.getSsRsrq() != Integer.MAX_VALUE) rsrqDb = nr.getSsRsrq();
                                    if (nr.getSsSinr() != Integer.MAX_VALUE) sinrDb = nr.getSsSinr();
                                } else if (css instanceof CellSignalStrengthLte) {
                                    CellSignalStrengthLte lte = (CellSignalStrengthLte) css;
                                    if (dbm == null && lte.getRsrp() != Integer.MAX_VALUE) dbm = lte.getRsrp();
                                    if (rsrqDb == null && lte.getRsrq() != Integer.MAX_VALUE) rsrqDb = lte.getRsrq();
                                    if (sinrDb == null && lte.getRssnr() != Integer.MAX_VALUE) {
                                        int rawSnr = lte.getRssnr();
                                        sinrDb = Math.abs(rawSnr) > 50 ? Math.round(rawSnr / 10f) : rawSnr;
                                    }
                                }
                            }
                        }
                    }

                    // Filter registered cells strictly by Active Data SIM's MCC+MNC so SIM 2 does not leak in
                    if (hasLocationPerm) {
                        List<CellInfo> cells = dataTm.getAllCellInfo();
                        if (cells != null) {
                            String fallbackBand = null;
                            for (CellInfo ci : cells) {
                                if (!ci.isRegistered()) continue;

                                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q && ci instanceof CellInfoNr) {
                                    CellIdentityNr idNr = (CellIdentityNr) ((CellInfoNr) ci).getCellIdentity();
                                    String cellOp = safeConcat(idNr.getMccString(), idNr.getMncString());
                                    String decoded = decodeNrBand(idNr.getNrarfcn());
                                    if (decoded != null) {
                                        if (matchesOperator(dataSimMccMnc, cellOp)) {
                                            cellularBand = decoded;
                                            // Also refine dBm/RSRQ/SINR from exact matching NR cell if missing
                                            CellSignalStrengthNr nrSig = (CellSignalStrengthNr) ((CellInfoNr) ci).getCellSignalStrength();
                                            if (dbm == null && nrSig.getSsRsrp() != Integer.MAX_VALUE) dbm = nrSig.getSsRsrp();
                                            if (rsrqDb == null && nrSig.getSsRsrq() != Integer.MAX_VALUE) rsrqDb = nrSig.getSsRsrq();
                                            if (sinrDb == null && nrSig.getSsSinr() != Integer.MAX_VALUE) sinrDb = nrSig.getSsSinr();
                                            break;
                                        } else if (fallbackBand == null) {
                                            fallbackBand = decoded;
                                        }
                                    }
                                } else if (ci instanceof CellInfoLte) {
                                    CellIdentityLte idLte = ((CellInfoLte) ci).getCellIdentity();
                                    String cellOp = Build.VERSION.SDK_INT >= Build.VERSION_CODES.P
                                        ? safeConcat(idLte.getMccString(), idLte.getMncString())
                                        : null;
                                    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) {
                                        String decoded = decodeLteBand(idLte.getEarfcn());
                                        if (decoded != null) {
                                            if (matchesOperator(dataSimMccMnc, cellOp)) {
                                                if (cellularBand == null) cellularBand = decoded;
                                                CellSignalStrengthLte lteSig = ((CellInfoLte) ci).getCellSignalStrength();
                                                if (dbm == null && lteSig.getRsrp() != Integer.MAX_VALUE) dbm = lteSig.getRsrp();
                                                if (rsrqDb == null && lteSig.getRsrq() != Integer.MAX_VALUE) rsrqDb = lteSig.getRsrq();
                                                if (sinrDb == null && lteSig.getRssnr() != Integer.MAX_VALUE) {
                                                    int rawSnr = lteSig.getRssnr();
                                                    sinrDb = Math.abs(rawSnr) > 50 ? Math.round(rawSnr / 10f) : rawSnr;
                                                }
                                            } else if (fallbackBand == null) {
                                                fallbackBand = decoded;
                                            }
                                        }
                                    }
                                }
                            }
                            if (cellularBand == null) {
                                cellularBand = fallbackBand;
                            }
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

        int[] wifiCongestion = readNearbyWifiCongestion(ctx, hasLocationPerm);

        JSObject bandDiagnosis = buildBandDiagnosis(
            connected,
            transport,
            networkType,
            cellularBand,
            dbm,
            rsrqDb,
            sinrDb,
            wifiCongestion[0],
            wifiCongestion[1]
        );

        String quality = !connected
            ? "none"
            : level >= 4 ? "excellent" : level == 3 ? "good" : level == 2 ? "fair" : "poor";

        long totalRx = Math.max(0L, TrafficStats.getTotalRxBytes());
        long totalTx = Math.max(0L, TrafficStats.getTotalTxBytes());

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
        result.put("dataSimSlot", dataSimSlot);
        result.put("dataSimLabel", dataSimLabel);
        result.put("simSlots", simSlots);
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
        result.put("bandDiagnosis", bandDiagnosis);
        result.put("isNative", true);
        result.put("timestamp", System.currentTimeMillis());
        call.resolve(result);
    }

    private int resolveActiveDataSubId() {
        int subId = SubscriptionManager.INVALID_SUBSCRIPTION_ID;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            subId = SubscriptionManager.getActiveDataSubscriptionId();
        }
        if (subId == SubscriptionManager.INVALID_SUBSCRIPTION_ID
            && Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) {
            subId = SubscriptionManager.getDefaultDataSubscriptionId();
        }
        return subId;
    }

    private String safeConcat(String a, String b) {
        if (a == null || b == null) return null;
        return a + b;
    }

    private boolean matchesOperator(String targetMccMnc, String cellMccMnc) {
        if (targetMccMnc == null || cellMccMnc == null) return true;
        return targetMccMnc.equals(cellMccMnc);
    }

    @PluginMethod
    public void scanConnectedDevices(PluginCall call) {
        ExecutorService outer = Executors.newSingleThreadExecutor();
        outer.execute(() -> {
            String gatewayIp = findHotspotGatewayIp();
            if (gatewayIp == null) {
                JSObject empty = new JSObject();
                empty.put("hotspotSubnet", null);
                empty.put("gatewayIp", null);
                empty.put("devices", new JSArray());
                empty.put("scannedAt", System.currentTimeMillis());
                empty.put("note", "ยังไม่พบอินเทอร์เฟซ Hotspot (swlan0/ap0) — กรุณาเปิด Mobile Hotspot ก่อนสแกน");
                call.resolve(empty);
                return;
            }

            String[] octets = gatewayIp.split("\\.");
            if (octets.length != 4) {
                call.reject("Invalid gateway IP: " + gatewayIp);
                return;
            }
            String prefix = octets[0] + "." + octets[1] + "." + octets[2] + ".";
            String subnet = prefix + "0/24";

            Map<String, String> neighMacs = readIpNeighMap(prefix);

            ExecutorService pool = Executors.newFixedThreadPool(36);
            List<Future<JSObject>> futures = new ArrayList<>();

            for (int host = 1; host <= 254; host++) {
                final String ip = prefix + host;
                if (ip.equals(gatewayIp)) continue;
                Callable<JSObject> task = () -> probeHost(ip, neighMacs.get(ip));
                futures.add(pool.submit(task));
            }

            pool.shutdown();
            JSArray devices = new JSArray();
            try {
                pool.awaitTermination(8, TimeUnit.SECONDS);
                for (Future<JSObject> f : futures) {
                    if (f.isDone() && !f.isCancelled()) {
                        try {
                            JSObject dev = f.get();
                            if (dev != null) devices.put(dev);
                        } catch (Exception ignored) {
                        }
                    }
                }
            } catch (InterruptedException ignored) {
                Thread.currentThread().interrupt();
            } finally {
                pool.shutdownNow();
            }

            JSObject result = new JSObject();
            result.put("hotspotSubnet", subnet);
            result.put("gatewayIp", gatewayIp);
            result.put("devices", devices);
            result.put("scannedAt", System.currentTimeMillis());
            if (devices.length() == 0) {
                result.put("note", "ไม่พบอุปกรณ์ที่ตอบสนองในวง " + subnet + " (บางเครื่องอาจปิด ICMP/Firewall)");
            }
            call.resolve(result);
        });
        outer.shutdown();
    }

    private JSObject probeHost(String ip, String knownMac) {
        long start = System.currentTimeMillis();
        boolean alive = false;
        String hint = "Client Device";

        try {
            InetAddress addr = InetAddress.getByName(ip);
            if (addr.isReachable(220)) {
                alive = true;
            }
            if (!alive) {
                int[] ports = new int[] { 62078, 5353, 80, 443, 445, 22, 5555 };
                for (int port : ports) {
                    try (Socket s = new Socket()) {
                        s.connect(new InetSocketAddress(ip, port), 140);
                        alive = true;
                        hint = inferHintFromPort(port);
                        break;
                    } catch (Exception ignored) {
                    }
                }
            }
            if (!alive && knownMac != null) {
                alive = true;
            }
            if (!alive) return null;

            long rtt = Math.max(1L, System.currentTimeMillis() - start);
            String hostName = null;
            try {
                String canonical = addr.getCanonicalHostName();
                if (canonical != null && !canonical.equals(ip)) {
                    hostName = canonical;
                    hint = inferHintFromHostname(canonical, hint);
                }
            } catch (Exception ignored) {
            }

            JSObject obj = new JSObject();
            obj.put("ip", ip);
            obj.put("hostname", hostName);
            obj.put("mac", knownMac);
            obj.put("rttMs", rtt);
            obj.put("deviceHint", hint);
            obj.put("source", knownMac != null ? "arp" : "subnet_scan");
            return obj;
        } catch (Exception ignored) {
            return null;
        }
    }

    private String inferHintFromPort(int port) {
        switch (port) {
            case 62078: return "iPhone / iPad";
            case 445: return "Windows PC";
            case 22: return "Mac / Linux";
            case 5555: return "Android (ADB)";
            case 80:
            case 443: return "Web / IoT Device";
            default: return "Client Device";
        }
    }

    private String inferHintFromHostname(String name, String fallback) {
        String low = name.toLowerCase();
        if (low.contains("iphone") || low.contains("ipad")) return "iPhone / iPad";
        if (low.contains("macbook") || low.contains("imac") || low.contains(".local")) return "Apple / macOS";
        if (low.contains("galaxy") || low.contains("android") || low.contains("pixel")) return "Android";
        if (low.contains("desktop") || low.contains("laptop") || low.contains("win")) return "Windows PC";
        return fallback;
    }

    private String findHotspotGatewayIp() {
        String fallbackLan = null;
        try {
            Enumeration<NetworkInterface> ifaces = NetworkInterface.getNetworkInterfaces();
            if (ifaces == null) return null;
            for (NetworkInterface nif : Collections.list(ifaces)) {
                if (!nif.isUp() || nif.isLoopback()) continue;
                String name = nif.getName();
                for (InetAddress addr : Collections.list(nif.getInetAddresses())) {
                    if (addr instanceof Inet4Address && !addr.isLoopbackAddress()) {
                        String ip = addr.getHostAddress();
                        if (ip == null) continue;
                        boolean isAp = name.startsWith("swlan")
                            || name.startsWith("ap")
                            || name.startsWith("softap")
                            || name.startsWith("wlan_ap")
                            || ip.startsWith("192.168.43.")
                            || ip.startsWith("192.168.44.")
                            || ip.startsWith("192.168.183.")
                            || ip.startsWith("192.168.137.");
                        if (isAp) return ip;
                        if (ip.startsWith("192.168.") && fallbackLan == null) {
                            fallbackLan = ip;
                        }
                    }
                }
            }
        } catch (Exception ignored) {
        }
        return fallbackLan;
    }

    private Map<String, String> readIpNeighMap(String prefix) {
        Map<String, String> map = new HashMap<>();
        try {
            Process p = Runtime.getRuntime().exec(new String[] { "ip", "neigh", "show" });
            try (BufferedReader br = new BufferedReader(new InputStreamReader(p.getInputStream()))) {
                String line;
                while ((line = br.readLine()) != null) {
                    if (!line.startsWith(prefix)) continue;
                    String[] parts = line.trim().split("\\s+");
                    if (parts.length >= 5 && "lladdr".equals(parts[3])) {
                        if (!line.contains("FAILED") && !line.contains("INCOMPLETE")) {
                            map.put(parts[0], parts[4]);
                        }
                    }
                }
            }
            p.destroy();
        } catch (Exception ignored) {
        }
        return map;
    }

    @SuppressLint("MissingPermission")
    private int[] readNearbyWifiCongestion(Context ctx, boolean hasLocationPerm) {
        int count24 = 0;
        int count5 = 0;
        if (!hasLocationPerm) return new int[] { 0, 0 };
        try {
            WifiManager wm = (WifiManager) ctx.getApplicationContext().getSystemService(Context.WIFI_SERVICE);
            if (wm != null) {
                List<ScanResult> scans = wm.getScanResults();
                if (scans != null) {
                    for (ScanResult sr : scans) {
                        if (sr.frequency >= 2400 && sr.frequency <= 2500) count24++;
                        else if (sr.frequency >= 4900 && sr.frequency <= 5900) count5++;
                    }
                }
            }
        } catch (Exception ignored) {
        }
        return new int[] { count24, count5 };
    }

    private JSObject buildBandDiagnosis(
        boolean connected,
        String transport,
        String networkType,
        String cellularBand,
        Integer dbm,
        Integer rsrqDb,
        Integer sinrDb,
        int nearby24,
        int nearby5
    ) {
        boolean isSlowRisk = false;
        String verdict;
        String recommendation;

        if (!connected) {
            isSlowRisk = true;
            verdict = "ไม่ได้เชื่อมต่อเครือข่าย";
            recommendation = "ตรวจสอบซิมข้อมูลมือถือ (SIM 1/2) หรือเปิด Mobile Data";
        } else if ("CELLULAR".equals(transport)) {
            boolean weakSignal = dbm != null && dbm <= -108;
            boolean highNoise = (sinrDb != null && sinrDb <= 3) || (rsrqDb != null && rsrqDb <= -14);
            boolean lowBand5g = cellularBand != null && (cellularBand.startsWith("n28") || cellularBand.startsWith("B28") || cellularBand.startsWith("B8"));

            if (weakSignal || highNoise) {
                isSlowRisk = true;
                verdict = weakSignal
                    ? "สัญญาณมือถืออ่อน (" + dbm + " dBm)"
                    : "คลื่นรบกวน/เสาหนาแน่น (SINR " + sinrDb + " dB)";
                recommendation = "ย้ายมือถือไปวางใกล้หน้าต่างหรือจุดที่โล่งขึ้น และสลับ Hotspot เป็น 5 GHz";
            } else if (lowBand5g) {
                isSlowRisk = true;
                verdict = "เกาะย่านคลื่นต่ำ " + cellularBand;
                recommendation = "คลื่น 700/900 MHz ส่งไกลแต่แบนด์วิดท์แคบกว่า n41/n78 (2600/3500 MHz) อาจทำความเร็วได้ไม่เต็มสปีด";
            } else if (nearby24 >= 8) {
                isSlowRisk = true;
                verdict = "ย่าน 2.4 GHz รอบข้างแออัด (" + nearby24 + " AP)";
                recommendation = "คลื่นมือถือปกติ — แนะนำตั้ง Hotspot เป็นย่าน 5 GHz (และระวัง Bluetooth ชนย่าน 2.4 GHz)";
            } else {
                verdict = cellularBand != null
                    ? "ย่าน " + cellularBand + " ทำงานปกติ"
                    : networkType + " ทำงานปกติ";
                recommendation = "หากเปิด Bluetooth ค้างไว้ แนะนำตั้ง Hotspot เป็นย่าน 5 GHz เพื่อลดอาการปิงแกว่ง";
            }
        } else {
            if (nearby24 >= 8) {
                isSlowRisk = true;
                verdict = "ย่าน 2.4 GHz รอบข้างหนาแน่น (" + nearby24 + " AP)";
                recommendation = "แนะนำใช้ย่าน 5 GHz เพื่อลดสัญญาณรบกวน";
            } else {
                verdict = networkType + " ทำงานปกติ";
                recommendation = "สัญญาณอยู่ในเกณฑ์ดี ไม่พบคอขวดจากย่านความถี่";
            }
        }

        JSObject obj = new JSObject();
        obj.put("cellularBand", cellularBand);
        obj.put("rsrqDb", rsrqDb);
        obj.put("sinrDb", sinrDb);
        obj.put("nearby24GhzAps", nearby24);
        obj.put("nearby5GhzAps", nearby5);
        obj.put("isSlowRisk", isSlowRisk);
        obj.put("verdict", verdict);
        obj.put("recommendation", recommendation);
        return obj;
    }

    private String decodeNrBand(int nrarfcn) {
        if (nrarfcn <= 0 || nrarfcn == Integer.MAX_VALUE) return null;
        if (nrarfcn >= 151600 && nrarfcn <= 160600) return "n28 (700 MHz)";
        if (nrarfcn >= 499200 && nrarfcn <= 537999) return "n41 (2600 MHz)";
        if (nrarfcn >= 620000 && nrarfcn <= 653333) return "n78 (3500 MHz)";
        if (nrarfcn >= 422000 && nrarfcn <= 434000) return "n1 (2100 MHz)";
        if (nrarfcn >= 361000 && nrarfcn <= 376000) return "n3 (1800 MHz)";
        return "NR #" + nrarfcn;
    }

    private String decodeLteBand(int earfcn) {
        if (earfcn < 0 || earfcn == Integer.MAX_VALUE) return null;
        if (earfcn <= 599) return "B1 (2100 MHz)";
        if (earfcn >= 1200 && earfcn <= 1949) return "B3 (1800 MHz)";
        if (earfcn >= 3450 && earfcn <= 3799) return "B8 (900 MHz)";
        if (earfcn >= 9210 && earfcn <= 9659) return "B28 (700 MHz)";
        if (earfcn >= 38650 && earfcn <= 39649) return "B40 (2300 MHz)";
        if (earfcn >= 39650 && earfcn <= 41589) return "B41 (2600 MHz)";
        return "LTE #" + earfcn;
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
                            || ip.startsWith("192.168.44.")
                            || ip.startsWith("192.168.183.");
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

    @PluginMethod
    public void scanNearbyEnvironment(PluginCall call) {
        Context ctx = getContext();
        if (ctx == null) {
            call.reject("Context unavailable");
            return;
        }

        boolean hasFineLocation =
            ContextCompat.checkSelfPermission(ctx, Manifest.permission.ACCESS_FINE_LOCATION)
                == PackageManager.PERMISSION_GRANTED;
        if (!hasFineLocation) {
            JSObject res = new JSObject();
            res.put("devices", new JSArray());
            res.put("scannedAt", System.currentTimeMillis());
            res.put("note", "กรุณาอนุญาตสิทธิ์ตำแหน่ง (Location) เพื่ออ่านรายชื่อ Wi-Fi รอบข้าง");
            call.resolve(res);
            return;
        }

        WifiManager wifiManager =
            (WifiManager) ctx.getApplicationContext().getSystemService(Context.WIFI_SERVICE);
        if (wifiManager == null) {
            JSObject res = new JSObject();
            res.put("devices", new JSArray());
            res.put("scannedAt", System.currentTimeMillis());
            res.put("note", "ไม่พบตัวรับสัญญาณ Wi-Fi ในอุปกรณ์");
            call.resolve(res);
            return;
        }

        boolean scanTriggered = false;
        try {
            @SuppressWarnings("deprecation")
            boolean started = wifiManager.startScan();
            scanTriggered = started;
        } catch (Throwable ignored) {
            // Android throttles startScan() to 4x / 2 min; getScanResults() still returns cached APs
        }

        List<ScanResult> rawResults;
        try {
            rawResults = wifiManager.getScanResults();
        } catch (SecurityException se) {
            JSObject res = new JSObject();
            res.put("devices", new JSArray());
            res.put("scannedAt", System.currentTimeMillis());
            res.put("note", "สิทธิ์ตำแหน่งไม่เพียงพอสำหรับอ่านรายการ Wi-Fi");
            call.resolve(res);
            return;
        }

        if (rawResults == null || rawResults.isEmpty()) {
            JSObject res = new JSObject();
            res.put("devices", new JSArray());
            res.put("scannedAt", System.currentTimeMillis());
            res.put("note", "ไม่พบสัญญาณ Wi-Fi รอบข้าง (ตรวจสอบว่าเปิด Wi-Fi และ Location ของเครื่องแล้ว)");
            call.resolve(res);
            return;
        }

        // Deduplicate by BSSID (keep strongest RSSI)
        Map<String, ScanResult> bestByBssid = new HashMap<>();
        for (ScanResult sr : rawResults) {
            if (sr == null) continue;
            String key = (sr.BSSID != null && !sr.BSSID.isEmpty())
                ? sr.BSSID.toLowerCase()
                : ((sr.SSID != null ? sr.SSID : "hidden") + ":" + sr.frequency);
            ScanResult prev = bestByBssid.get(key);
            if (prev == null || sr.level > prev.level) {
                bestByBssid.put(key, sr);
            }
        }

        List<ScanResult> sorted = new ArrayList<>(bestByBssid.values());
        Collections.sort(sorted, (a, b) -> Integer.compare(b.level, a.level));

        long now = System.currentTimeMillis();
        JSArray devices = new JSArray();
        int limit = Math.min(sorted.size(), 40);
        for (int i = 0; i < limit; i++) {
            ScanResult sr = sorted.get(i);
            boolean is5g = sr.frequency >= 4900;
            int ch = prFrequencyToChannel(sr.frequency);
            String sec = prParseWifiSecurity(sr.capabilities);
            String ssid = (sr.SSID != null && !sr.SSID.trim().isEmpty())
                ? sr.SSID.trim()
                : "(ซ่อนชื่อ SSID)";
            String bssid = (sr.BSSID != null && !sr.BSSID.isEmpty()) ? sr.BSSID : ("ap-" + i);

            JSObject item = new JSObject();
            item.put("id", "wifi:" + bssid.toLowerCase());
            item.put("name", ssid);
            item.put("kind", is5g ? "wifi_5" : "wifi_24");
            item.put("rssiDbm", sr.level);
            item.put(
                "detail",
                (ch > 0 ? "CH " + ch + " · " : "") + (is5g ? "5 GHz" : "2.4 GHz") + " · " + sec
            );
            item.put("seenAt", now);
            item.put("source", "native_wifi");
            devices.put(item);
        }

        JSObject res = new JSObject();
        res.put("devices", devices);
        res.put("scannedAt", now);
        if (!scanTriggered) {
            res.put("note", "แสดงผลจากแคชล่าสุดของ Android (ระบบจำกัดความถี่สแกน Wi-Fi 4 ครั้ง/2 นาที)");
        }
        call.resolve(res);
    }

    private int prFrequencyToChannel(int freqMhz) {
        if (freqMhz == 2484) return 14;
        if (freqMhz >= 2412 && freqMhz <= 2472) return (freqMhz - 2407) / 5;
        if (freqMhz >= 5170 && freqMhz <= 5895) return (freqMhz - 5000) / 5;
        if (freqMhz >= 5955 && freqMhz <= 7115) return (freqMhz - 5950) / 5;
        return 0;
    }

    private String prParseWifiSecurity(String caps) {
        if (caps == null) return "Open";
        String u = caps.toUpperCase();
        if (u.contains("SAE") || u.contains("WPA3")) return "WPA3";
        if (u.contains("WPA2") || u.contains("RSN")) return "WPA2";
        if (u.contains("WPA")) return "WPA";
        if (u.contains("WEP")) return "WEP";
        return "Open";
    }

}
