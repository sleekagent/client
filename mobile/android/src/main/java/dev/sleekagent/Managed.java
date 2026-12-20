package dev.sleekagent;

import android.content.Context;
import android.content.SharedPreferences;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;
import java.io.*;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.security.*;
import java.security.spec.X509EncodedKeySpec;
import java.util.Base64;
import javax.crypto.*;
import javax.crypto.spec.GCMParameterSpec;
import javax.net.ssl.HttpsURLConnection;
import org.json.JSONObject;
import org.amnezia.awg.crypto.KeyPair;

final class Managed {
    private static final String PIN="MIIBojANBgkqhkiG9w0BAQEFAAOCAY8AMIIBigKCAYEA4FFrRy1he9rc09Vkx4M9f0HXH2hJtbbM2Oixc3DOP6KJTVEO49G2tlqN1CXZT91jB4NQDQLMzbDNSIh7WqSBNM/jKZqsrTWygTJju7q4nZyxCmCPyLrCBowalstv2tbEGcQt0DfakpR/WTtU3zH82WBzvMbdSnUHMw4MsVK0pXLX3Tg5UpTNVBnghXUC6TsF63t/O5hyRxal8YwFDESdrJtZAx0V6OaGckHzIVG3f/E3WyagDjbHh6+h4EEiZwxx0YwjeDgtiybNVSfvx0LX/vinYmAsXrah47ta4uTkU+1JnPKJ/oBmioWkfOrAL1p7RcsDf4fdBZ8bfVBdQEdQqOV/4aIb4VpOO1wqMg5714IazgN/753sncojqL/G4+0EeOIFP1JFXCmk3oAyBOJv+IU4Y2j6xtk1kW8eRN2DHRWntnmdgpFByu3okJAEAVsaJQxazSKNY5JO1Lt29Wqp4UFCXpwnB/wBQB6Ii8zYWL4Jw6pZsYdxTA2/1jQOMY4JAgMBAAE=";
    private static final String ORIGIN="https://sleekagent-preview.savage-apps.workers.dev/mobile/";
    private static final String ALIAS="sleek.mobile.v1";
    private final SharedPreferences prefs;
    Managed(Context c){prefs=c.getSharedPreferences(ALIAS,Context.MODE_PRIVATE);}
    boolean paired(){return prefs.contains("data");}
    private SecretKey key() throws Exception {
        KeyStore ks=KeyStore.getInstance("AndroidKeyStore");
        ks.load(null);
        if(ks.containsAlias(ALIAS))return (SecretKey)ks.getKey(ALIAS,null);
        KeyGenerator gen=KeyGenerator.getInstance("AES","AndroidKeyStore");
        gen.init(new KeyGenParameterSpec.Builder(ALIAS,KeyProperties.PURPOSE_ENCRYPT|KeyProperties.PURPOSE_DECRYPT)
            .setBlockModes(KeyProperties.BLOCK_MODE_GCM).setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE).setKeySize(256).build());
        return gen.generateKey();
    }
    void clear()throws Exception{
        KeyStore ks=KeyStore.getInstance("AndroidKeyStore");ks.load(null);
        ks.deleteEntry(ALIAS);
        if(!prefs.edit().clear().commit())throw new IOException();
    }
    private void store(JSONObject data)throws Exception{
        Cipher c=Cipher.getInstance("AES/GCM/NoPadding");
        c.init(Cipher.ENCRYPT_MODE,key());
        if(!prefs.edit().putString("iv",Base64.getEncoder().encodeToString(c.getIV()))
           .putString("data",Base64.getEncoder().encodeToString(c.doFinal(data.toString().getBytes(StandardCharsets.UTF_8)))).commit())throw new IOException();
    }
    private JSONObject load()throws Exception{
        Cipher c=Cipher.getInstance("AES/GCM/NoPadding");
        c.init(Cipher.DECRYPT_MODE,key(),new GCMParameterSpec(128,Base64.getDecoder().decode(prefs.getString("iv",""))));
        return new JSONObject(new String(c.doFinal(Base64.getDecoder().decode(prefs.getString("data",""))),StandardCharsets.UTF_8));
    }
    private static final class Unavailable extends IOException {}
    private JSONObject post(String route,JSONObject body)throws Exception{
        HttpsURLConnection c=(HttpsURLConnection)new URL(ORIGIN+route).openConnection();
        c.setInstanceFollowRedirects(false);c.setUseCaches(false);c.setRequestMethod("POST");c.setDoOutput(true);
        c.setRequestProperty("Content-Type","application/json");c.setConnectTimeout(4500);c.setReadTimeout(6000);
        try{
            try(OutputStream out=c.getOutputStream()){out.write(body.toString().getBytes(StandardCharsets.UTF_8));}
            int status=c.getResponseCode();
            if(status>=500)throw new Unavailable();
            if(status==403&&route.equals("feed"))clear();
            if(status!=200)throw new SecurityException();
            try(InputStream in=c.getInputStream()){
                ByteArrayOutputStream out=new ByteArrayOutputStream();
                byte[] buf=new byte[2048];
                for(int n;(n=in.read(buf))!=-1;){
                    if(out.size()+n>16384)throw new SecurityException();
                    out.write(buf,0,n);
                }
                return new JSONObject(out.toString("UTF-8"));
            }
        }catch(java.net.UnknownHostException|java.net.SocketTimeoutException|java.net.ConnectException e){throw new Unavailable();}
        finally{c.disconnect();}
    }
    void pair(String code)throws Exception{
        if(!code.matches("[a-f0-9]{32}"))throw new IOException();
        KeyPair pair=new KeyPair();
        byte[] bytes=new byte[32];new SecureRandom().nextBytes(bytes);
        StringBuilder token=new StringBuilder();
        for(byte x:bytes)token.append(String.format(java.util.Locale.ROOT,"%02x",x&255));
        JSONObject data=new JSONObject().put("token",token.toString()).put("pubkey",pair.getPublicKey().toBase64());
        String device=post("pair",new JSONObject(data.toString()).put("code",code)).getString("device");
        store(data.put("device",device).put("private",pair.getPrivateKey().toBase64()));
    }
    String submit(String summary)throws Exception{
        return post("report",new JSONObject().put("token",load().getString("token")).put("consent",true)
          .put("summary",summary).put("platform","android")).getString("id");
    }
    String refresh()throws Exception{
        JSONObject data=load(),envelope;
        try{envelope=post("feed",new JSONObject().put("token",data.getString("token")));}
        catch(Unavailable offline){envelope=data.getJSONObject("cached");}
        byte[] bytes=Base64.getDecoder().decode(envelope.getString("body"));
        Signature sig=Signature.getInstance("SHA256withRSA");
        sig.initVerify(KeyFactory.getInstance("RSA").generatePublic(new X509EncodedKeySpec(Base64.getDecoder().decode(PIN))));
        sig.update(bytes);
        if(!sig.verify(Base64.getDecoder().decode(envelope.getString("signature"))))throw new SecurityException();
        JSONObject p=new JSONObject(new String(bytes,StandardCharsets.UTF_8));
        long now=System.currentTimeMillis(),revision=p.getLong("revision"),issued=p.getLong("issued"),expires=p.getLong("expires");
        if(!"mobile-v1".equals(p.getString("kind"))||!p.getString("device").equals(data.getString("device"))||
          !p.getString("pubkey").equals(data.getString("pubkey"))||revision<1||revision<data.optLong("revision",0)||
          (revision==data.optLong("revision",0)&&!data.getJSONObject("cached").getString("body").equals(envelope.getString("body")))||
          issued>now+60000||expires<=now||expires<=issued||expires-issued>86400000||
          !p.getString("exit").equals(data.optString("exit",p.getString("exit")))||
          !p.getString("region").equals(data.optString("region",p.getString("region"))))throw new SecurityException();
        store(data.put("cached",envelope).put("revision",revision).put("exit",p.getString("exit")).put("region",p.getString("region")));
        return p.getString("config").replace("@DEVICE@",data.getString("private"));
    }
}
