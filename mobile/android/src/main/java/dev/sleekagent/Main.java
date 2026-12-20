package dev.sleekagent;

import android.app.Activity;
import android.app.AlertDialog;
import java.util.TreeMap;
import java.util.TreeSet;
import java.nio.charset.StandardCharsets;
import android.content.Intent;
import android.net.VpnService;
import android.os.Bundle;
import android.view.*;
import android.widget.*;
import java.io.*;
import java.util.Arrays;
import java.util.concurrent.Executors;
import org.amnezia.awg.backend.GoBackend;
import org.amnezia.awg.backend.Tunnel;
import org.amnezia.awg.config.Config;

public final class Main extends Activity {
    // The service tracks Tunnel identity. Keep one instance across rotation.
    private static final class Session implements Tunnel {
        volatile String direct;
        volatile String raw="", prefix="", report="";
        volatile boolean automatic=true, backup=false;
        volatile boolean reading;
        volatile State state = State.DOWN;
        volatile Config profile;
        volatile boolean busy;
        final TreeSet<String> selected = new TreeSet<>();
        boolean all;
        GoBackend backend;
        final java.util.concurrent.ExecutorService worker = Executors.newSingleThreadExecutor();
        public String getName() { return "SleekAgent"; }
        public void onStateChange(State next) { state = next; }
    }
    private static final Session vpn = new Session();
    private TextView status;
    private Button select, power, forget, scope, pairPhone, refreshPhone;
    private Managed managed;
    private void sync(String code){
        if(vpn.busy||vpn.state==Tunnel.State.UP)return;
        vpn.busy=true;vpn.profile=null;vpn.prefix="";vpn.report="";vpn.raw="";error=null;render();
        vpn.worker.execute(()->{
            try{
                if(code!=null)managed.pair(code);
                else loadManaged();
            }catch(Exception e){vpn.report=code!=null?"Pairing failed":"Update unavailable";}
            runOnUiThread(()->{vpn.busy=false;error=!vpn.report.isEmpty()?vpn.report:code!=null?"Paired. Refresh after gateway approval.":null;render();});
        });
    }
    private void loadManaged()throws Exception{
        String conf=managed.refresh();
        Config c=Config.parse(new ByteArrayInputStream(conf.getBytes(StandardCharsets.UTF_8)));
        if(!conf.startsWith("# SleekFallback=")||c.getPeers().size()!=1)throw new IOException();
        vpn.prefix="sleek="+conf.substring("# SleekFallback=".length(),conf.indexOf('\n'))+"\n";
        vpn.profile=c;
    }
    private void reset(){
        vpn.busy=true;vpn.profile=null;vpn.prefix="";vpn.raw="";vpn.report="";vpn.selected.clear();vpn.all=false;vpn.backup=false;vpn.automatic=true;automatic.setChecked(true);error=null;render();
        vpn.worker.execute(()->{
            try{managed.clear();}catch(Exception ignored){vpn.report="Could not clear credentials";}
            runOnUiThread(()->{vpn.busy=false;error=vpn.report.isEmpty()?null:vpn.report;render();});
        });
    }
    private String error;
    private CheckBox suggest, automatic, backup;
    private static String describe(String raw) {
        if(raw==null||!raw.matches("(udp2?|vless2?),(waiting|handshake|dialing),(none|timeout|stream|connect|tls|header),[0-9]{1,10},[0-9]{1,10}"))return "";
        String[] p=raw.split(",");
        return "Transport "+(p[0].startsWith("udp")?"AmneziaWG UDP":"AmneziaWG over VLESS TLS")+(p[0].endsWith("2")?" · Gateway 2":" · Gateway 1")+"\nState "+p[1]+"\nLast issue "+p[2]+"\nFallback attempts "+p[3]+"\nPath changes "+p[4];
    }
    private void diagnostics(){
        String snapshot=vpn.report;
        String body="Sleek Agent Android · 0.1 · API "+android.os.Build.VERSION.SDK_INT+"\n"+
            (vpn.state!=Tunnel.State.UP?"Disconnected\n":"")+
            (snapshot.isEmpty()?"No session details":snapshot);
        String safe=vpn.raw;
        var dialog=new AlertDialog.Builder(this).setTitle("Review diagnostics")
            .setMessage(body+"\n\nOnly these details will be shared. No addresses, keys or activity history.")
            .setNegativeButton("Close",null).setPositiveButton("Share report",(d,n)->{
                try { startActivity(Intent.createChooser(new Intent(Intent.ACTION_SEND).setType("text/plain")
                    .putExtra(Intent.EXTRA_TEXT,body),"Share report")); }
                catch(android.content.ActivityNotFoundException ignored){Toast.makeText(this,"No sharing app available",Toast.LENGTH_SHORT).show();}
            });
        if(managed.paired()&&!safe.isEmpty()&&describe(safe).equals(snapshot)){
            dialog.setNeutralButton("Send to support",(d,n)->new AlertDialog.Builder(this).setTitle("Submit diagnostic summary?")
                .setMessage("Send Android and the following fields linked to this device for seven days?\n"+snapshot)
                .setNegativeButton("Cancel",null).setPositiveButton("Send",(a,b)->vpn.worker.execute(()->{
                    String result;
                    try{result="Support reference "+managed.submit(safe);}catch(Exception e){result="Report could not be sent.";}
                    String text=result;runOnUiThread(()->{if(!isFinishing()&&!isDestroyed())new AlertDialog.Builder(this).setMessage(text).setPositiveButton("OK",null).show();});
                })).show());
        }
        dialog.show();
    }
    private String bypass;
    private void offerCountry() {
        if (!suggest.isChecked()) { change(true); return; }
        vpn.busy=true; render();
        vpn.worker.execute(()->{
            String detected=LocalRoutes.detect();
            runOnUiThread(()->{
                vpn.busy=false;
                if(isFinishing() || isDestroyed()) return;
                render();
                if(detected==null){ change(true); return; }
                String name=new java.util.Locale("",detected).getDisplayCountry();
                new AlertDialog.Builder(this).setTitle("Route IPs in "+name+" directly?")
                  .setMessage("For this connection, matching addresses bypass the VPN even in selected apps. Country estimates can be wrong.")
                  .setPositiveButton("Route directly",(dialog,n)->{bypass=detected;change(true);})
                  .setNegativeButton("Keep in VPN",(dialog,n)->change(true)).show();
            });
        });
    }
    private final Runnable refresh = new Runnable() {
        public void run() {
            if(!vpn.busy && !vpn.reading && vpn.state==Tunnel.State.UP){
                vpn.reading=true;
                vpn.worker.execute(()->{
                    try { String raw=vpn.backend.carrierStatus();String summary=describe(raw); if(!summary.isEmpty()){vpn.raw=raw;vpn.report=summary;if(raw.contains(",handshake,"))vpn.backup=raw.contains("2,handshake,");} }
                    catch(Exception ignored){ /* Keep the last valid snapshot. */ }
                    finally { vpn.reading=false; }
                });
            }
            render(); status.postDelayed(this, 2000);
        }
    };
    private TextView label(LinearLayout root, String value, int size) {
        TextView t = new TextView(this);
        t.setTextSize(size);
        t.setTextColor(0xff162d40);
        t.setText(value);
        t.setPadding(0,22,0,22);
        root.addView(t);
        return t;
    }
    private Button button(LinearLayout root,String value, View.OnClickListener action) {
        Button b = new Button(this);
        b.setText(value);
        b.setAllCaps(false);
        b.setOnClickListener(action);
        root.addView(b);
        return b;
    }
    public void onCreate(Bundle state) {
        super.onCreate(state);
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_SECURE);
        if(vpn.backend==null) vpn.backend = new GoBackend(getApplicationContext());
        ScrollView scroll = new ScrollView(this);
        LinearLayout root = new LinearLayout(this);
        root.setOrientation(LinearLayout.VERTICAL);
        int pad=(int)(24*getResources().getDisplayMetrics().density);
        root.setPadding(pad,pad*3,pad,pad*2);
        scroll.addView(root);
        label(root,"Sleek Agent",34);
        label(root,"AmneziaWG",18);
        scope=button(root,"Choose apps",v->chooseApps());
        suggest=new CheckBox(this);
        suggest.setText("Suggest local IP bypass using Cloudflare before connecting");
        suggest.setChecked(false);
        automatic=new CheckBox(this);
        automatic.setText("Automatic fallback");
        automatic.setChecked(vpn.automatic);
        automatic.setOnCheckedChangeListener((v,on)->vpn.automatic=on);
        root.addView(automatic);
        backup=new CheckBox(this);
        backup.setText("Try the second gateway first");
        backup.setOnCheckedChangeListener((v,on)->vpn.backup=on);
        root.addView(backup);
        if(android.os.Build.VERSION.SDK_INT>=33)root.addView(suggest);
        status=label(root,"Disconnected",22);
        managed=new Managed(getApplicationContext());
        pairPhone=button(root,"Pair phone",v->{
            EditText input=new EditText(this);
            input.setInputType(129);
            new AlertDialog.Builder(this).setTitle("Enter the code from Devices").setView(input)
              .setNegativeButton("Cancel",null).setPositiveButton("Pair",(d,i)->sync(input.getText().toString().trim())).show();
        });
        refreshPhone=button(root,"Refresh gateways",v->sync(null));
        select=button(root,"Import device profile",v->startActivityForResult(
            new Intent(Intent.ACTION_OPEN_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE)
            .setType("*/*").putExtra(Intent.EXTRA_LOCAL_ONLY,true),1));
        power=button(root,"Connect",v->{
            if(vpn.state==Tunnel.State.UP){ change(false);return; }
            Intent consent=VpnService.prepare(this);
            if(consent==null) offerCountry(); else startActivityForResult(consent,2);
        });
        forget=button(root,"Forget profile",v->reset());
        label(root,"Pair through Devices for managed updates. Paired credentials are stored encrypted. Manual files stay in memory.",16);
        button(root,"Review diagnostics",v->diagnostics());
        setContentView(scroll);
        render();
    }
    protected void onResume(){super.onResume();refresh.run();}
    protected void onPause(){status.removeCallbacks(refresh);super.onPause();}
    private void chooseApps() {
        if(vpn.busy||vpn.state==Tunnel.State.UP)return;
        var packages=getPackageManager();
        var apps=new TreeMap<String,String>();
        var launcher=new Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_LAUNCHER);
        for(var activity:packages.queryIntentActivities(launcher,0)){
            String id=activity.activityInfo.packageName;
            if(!getPackageName().equals(id)&&id.matches("[A-Za-z0-9_.]+"))
                apps.put(id,activity.loadLabel(packages)+" · "+id);
        }
        String[] ids=apps.keySet().toArray(new String[0]);
        boolean[] checked=new boolean[ids.length];
        for(int i=0;i<ids.length;i++)checked[i]=vpn.selected.contains(ids[i]);
        new AlertDialog.Builder(this).setTitle("Route all traffic from these apps")
            .setMultiChoiceItems(apps.values().toArray(new String[0]),checked,(d,i,value)->checked[i]=value)
            .setPositiveButton("Use selection",(d,n)->{
                vpn.all=false;vpn.selected.clear();
                for(int i=0;i<ids.length;i++)if(checked[i])vpn.selected.add(ids[i]);
                render();
            }).setNeutralButton("All apps",(d,n)->{
                vpn.selected.clear();vpn.all=true;render();
            }).setNegativeButton("Cancel",null).show();
    }
    private void render() {
        boolean on=vpn.state==Tunnel.State.UP;
        status.setText(vpn.busy?"Working…":error!=null?error:on?"Tunnel active · internet unverified"+(vpn.direct==null?"":" · Direct IPs in "+vpn.direct):vpn.profile!=null?"Ready to connect":"Choose your profile");
        String summary=vpn.report;
        if(on&&summary.startsWith("Transport ")&&!vpn.busy) {
            String[] fields=summary.split("\n");
            status.append("\n"+fields[0]+" · "+fields[1]);
        }
        automatic.setVisibility(!managed.paired()&&vpn.prefix.isEmpty()?View.GONE:View.VISIBLE);
        automatic.setEnabled(!vpn.busy&&!on);
        scope.setText(vpn.all?"All apps":vpn.selected.isEmpty()?"Choose apps":"Selected apps · "+vpn.selected.size());
        suggest.setEnabled(!on&&!vpn.busy);
        scope.setEnabled(!on&&!vpn.busy);
        pairPhone.setVisibility(managed.paired()?View.GONE:View.VISIBLE);
        pairPhone.setEnabled(!on&&!vpn.busy);
        refreshPhone.setVisibility(managed.paired()?View.VISIBLE:View.GONE);
        refreshPhone.setEnabled(!on&&!vpn.busy);
        select.setEnabled(!on&&!vpn.busy&&!managed.paired());
        forget.setEnabled((vpn.profile!=null||managed.paired())&&!on&&!vpn.busy);
        power.setEnabled(!vpn.busy&&(on||((vpn.profile!=null||managed.paired())&&(vpn.all||!vpn.selected.isEmpty()))));
        power.setText(on?"Disconnect":"Connect");
    }
    private void change(boolean up) {
        if(vpn.busy || (up && ((!managed.paired()&&vpn.profile==null)||(!vpn.all&&vpn.selected.isEmpty()))))return;
        final String country=bypass;
        bypass=null;
        final String include=vpn.all?null:String.join(", ",vpn.selected);
        vpn.busy=true;error=null;render();
        vpn.worker.execute(()->{
            boolean failed=false;
            try {
                if(up) vpn.backend.directRoutes=country==null?java.util.Collections.emptyList():LocalRoutes.get(country);
                if(up&&managed.paired()){vpn.profile=null;vpn.prefix="";loadManaged();}
                Config chosen=vpn.profile;
                if(up && include!=null){
                    String text=chosen.toAwgQuickString().replace("[Interface]\n","[Interface]\nIncludedApplications = "+include+"\n");
                    chosen=Config.parse(new ByteArrayInputStream(text.getBytes(StandardCharsets.UTF_8)));
                    if(!chosen.getInterface().getIncludedApplications().equals(vpn.selected))throw new IOException();
                }
                if(up){vpn.raw="";vpn.report="";}
                vpn.backend.carrierPrefix=up&&vpn.automatic?vpn.prefix:"";
                if(up&&vpn.automatic&&managed.paired()&&vpn.backup)vpn.backend.carrierPrefix=vpn.prefix.trim()+";backup\n";
                vpn.backend.setState(vpn,up?Tunnel.State.UP:Tunnel.State.DOWN,up?chosen:null);
                vpn.direct=up?country:null;
            }
            catch(Exception e){failed=true;vpn.report=up?"Start failed":"Stop failed";}
            finally{vpn.backend.carrierPrefix="";}
            boolean problem=failed;
            runOnUiThread(()->{vpn.busy=false;if(problem)error=up&&managed.paired()&&vpn.profile==null?"Gateway approval or refresh required. Use Refresh gateways.":country!=null?"Could not start with local routes. Reconnect and choose Keep in VPN.":"Could not change connection. Check your profile and VPN permission.";render();});
        });
    }
    protected void onActivityResult(int request,int result,Intent data){
        super.onActivityResult(request,result,data);
        if(result!=RESULT_OK){if(request==2)vpn.report="VPN permission declined";return;}
        if(request==2){offerCountry();return;}
        if(request!=1||managed.paired()||vpn.busy||vpn.state==Tunnel.State.UP||data==null||data.getData()==null||!"content".equals(data.getData().getScheme()))return;
        vpn.busy=true;error=null;vpn.profile=null;vpn.prefix="";vpn.report="";render();
        vpn.worker.execute(()->{
            byte[] bytes=new byte[65537];
            try(InputStream in=getContentResolver().openInputStream(data.getData())){
                int n=0,m;
                while(n<bytes.length && (m=in.read(bytes,n,bytes.length-n))>0)n+=m;
                if(n==bytes.length)throw new IOException();
                Config c=Config.parse(new ByteArrayInputStream(bytes,0,n));
                if(c.getPeers().size()!=1||!c.getPeers().get(0).getEndpoint().isPresent()
                    ||!c.getInterface().getExcludedApplications().isEmpty()||!c.getInterface().getIncludedApplications().isEmpty()
                    ||c.getInterface().getDnsServers().isEmpty()||c.getInterface().getAddresses().isEmpty())throw new IOException();
                int routes=0;
                for(var ip:c.getPeers().get(0).getAllowedIps()){
                    if(ip.getMask()!=0)throw new IOException();
                    routes|=ip.getAddress().getAddress().length==4?1:2;
                }
                if(routes!=3)throw new IOException();
                String prefix="";
                for(String line:new String(bytes,0,n,StandardCharsets.UTF_8).split("\\r?\\n")){
                    if(line.startsWith("# SleekFallback=")){
                        String code=line.substring("# SleekFallback=".length());
                        if(!prefix.isEmpty()||!code.matches("[a-zA-Z0-9.,:-]{1,400}"))throw new IOException();
                        prefix="sleek="+code+"\n";
                    }
                }
                vpn.prefix=prefix;
                vpn.profile=c;
            } catch(Exception e){vpn.profile=null;vpn.report="Profile rejected";}
            finally{Arrays.fill(bytes,(byte)0);}
            runOnUiThread(()->{vpn.busy=false;if(vpn.profile==null)error="Choose a single full-tunnel peer with IPv4, IPv6 and DNS.";render();});
        });
    }
}
