"""Apply narrowly scoped edits to the pinned native bridges, always from HEAD."""
import subprocess,sys,shutil
from pathlib import Path
root=Path('vendor')/sys.argv[1]
android=root.name=='android'
folder=root/('tunnel/tools/libwg-go' if android else 'Sources/WireGuardKitGo')
def original(file):
    return subprocess.check_output(['git','-C',str(root),'show','HEAD:'+str(file.relative_to(root))],text=True)
def edit(text,old,new):
    if text.count(old)!=1: raise ValueError(old)
    return text.replace(old,new)
for item in ['transport.go','protect_android.go' if android else 'protect_ios.go']:
    shutil.copyfile(Path('bridge')/item,folder/item)
api=folder/('api-android.go' if android else 'api-apple.go')
src=original(api)
if android:
    shutil.copyfile('bridge/protect.c',folder/'protect.c')
    src=edit(src,'device := device.NewDevice(tun, conn.NewStdNetBind(), logger)','''transport, settings := newCarrier(settings)
    device := device.NewDevice(tun, transport, logger)
    transport.dev.Store(device)''')
    src=edit(src,'return C.CString(settings)','return C.CString(settings + report(handle.device))')
    file=root/'tunnel/src/main/java/org/amnezia/awg/backend/GoBackend.java'
    java=edit(file.read_text(),'final String goConfig = config.toAwgUserspaceString();','final String goConfig = carrierPrefix + config.toAwgUserspaceString();')
    file.write_text(edit(java,'public final class GoBackend implements Backend {','''public final class GoBackend implements Backend {
    public String carrierPrefix = "";
    @androidx.annotation.Keep
    public static boolean protectCarrier(int fd) {
        try { return vpnService.get(0, TimeUnit.NANOSECONDS).protect(fd); }
        catch(Exception ignored) { return false; }
    }
    public String carrierStatus() {
        if(currentTunnelHandle < 0) return "";
        String raw=awgGetConfig(currentTunnelHandle);
        if(raw!=null) for(String line:raw.split("\\n"))
            if(line.startsWith("sleek_status="))return line.substring(13);
        return "";
    }'''))
else:
    src=edit(src,'"github.com/amnezia-vpn/amneziawg-go/v3/conn"','')
    src=edit(src,'dev := device.NewDevice(tun, conn.NewStdNetBind(), logger)','''transport, config := newCarrier(C.GoString(settings))
    dev := device.NewDevice(tun, transport, logger)
    transport.dev.Store(dev)''')
    src=edit(src,'err = dev.IpcSet(C.GoString(settings))','err = dev.IpcSet(config)')
    src=edit(src,'return C.CString(settings)','return C.CString(settings + report(device.Device))')
    # The pinned iOS adapter re-applies the original endpoint on path changes.
    # Managed entries use numeric endpoints and the bridge owns peer selection.
    src=edit(src,'err := dev.IpcSet(C.GoString(settings))',"""if b, ok := dev.Bind().(*carrier); ok && b.routes[0]!=nil {return 0}
    err := dev.IpcSet(C.GoString(settings))""")
    adapter=root/'Sources/WireGuardKit/WireGuardAdapter.swift'
    swift=edit(original(adapter),'public class WireGuardAdapter {','''public class WireGuardAdapter {
    public var carrierPrefix = ""''')
    adapter.write_text(edit(swift,'wgTurnOn(wgConfig, tunnelFileDescriptor)','wgTurnOn(carrierPrefix + wgConfig, tunnelFileDescriptor)'))
api.write_text(src)
(folder/'go.mod').touch()
