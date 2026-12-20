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
    private Button select, power, forget, scope;
    private String error;
    private final Runnable refresh = new Runnable() {
        public void run() { render(); status.postDelayed(this, 1000); }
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
        status=label(root,"Disconnected",22);
        select=button(root,"Import device profile",v->startActivityForResult(
            new Intent(Intent.ACTION_OPEN_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE)
            .setType("*/*").putExtra(Intent.EXTRA_LOCAL_ONLY,true),1));
        power=button(root,"Connect",v->{
            if(vpn.state==Tunnel.State.UP){ change(false);return; }
            Intent consent=VpnService.prepare(this);
            if(consent==null) change(true); else startActivityForResult(consent,2);
        });
        forget=button(root,"Forget profile",v->{vpn.profile=null;vpn.selected.clear();vpn.all=false;error=null;render();});
        label(root,"Use your private .conf file. This app keeps it in memory only. Remove the original file from shared storage after import.",16);
        setContentView(scroll);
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
        status.setText(vpn.busy?"Working…":error!=null?error:on?"Tunnel active · internet unverified":vpn.profile!=null?"Ready to connect":"Choose your profile");
        scope.setText(vpn.all?"All apps":vpn.selected.isEmpty()?"Choose apps":"Selected apps · "+vpn.selected.size());
        scope.setEnabled(!on&&!vpn.busy);
        select.setEnabled(!on&&!vpn.busy);
        forget.setEnabled(vpn.profile!=null&&!on&&!vpn.busy);
        power.setEnabled(!vpn.busy&&(on||(vpn.profile!=null&&(vpn.all||!vpn.selected.isEmpty()))));
        power.setText(on?"Disconnect":"Connect");
    }
    private void change(boolean up) {
        if(vpn.busy || (up && (vpn.profile==null||(!vpn.all&&vpn.selected.isEmpty()))))return;
        final String include=vpn.all?null:String.join(", ",vpn.selected);
        vpn.busy=true;error=null;render();
        vpn.worker.execute(()->{
            boolean failed=false;
            try {
                Config chosen=vpn.profile;
                if(up && include!=null){
                    String text=chosen.toAwgQuickString().replace("[Interface]\n","[Interface]\nIncludedApplications = "+include+"\n");
                    chosen=Config.parse(new ByteArrayInputStream(text.getBytes(StandardCharsets.UTF_8)));
                    if(!chosen.getInterface().getIncludedApplications().equals(vpn.selected))throw new IOException();
                }
                vpn.backend.setState(vpn,up?Tunnel.State.UP:Tunnel.State.DOWN,up?chosen:null);
            }
            catch(Exception e){failed=true;}
            boolean problem=failed;
            runOnUiThread(()->{vpn.busy=false;if(problem)error="Could not change connection. Check your profile and VPN permission.";render();});
        });
    }
    protected void onActivityResult(int request,int result,Intent data){
        super.onActivityResult(request,result,data);
        if(result!=RESULT_OK)return;
        if(request==2){change(true);return;}
        if(request!=1||vpn.busy||vpn.state==Tunnel.State.UP||data==null||data.getData()==null||!"content".equals(data.getData().getScheme()))return;
        vpn.busy=true;error=null;vpn.profile=null;render();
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
                vpn.profile=c;
            } catch(Exception e){vpn.profile=null;}
            finally{Arrays.fill(bytes,(byte)0);}
            runOnUiThread(()->{vpn.busy=false;if(vpn.profile==null)error="Choose a single full-tunnel peer with IPv4, IPv6 and DNS.";render();});
        });
    }
}
