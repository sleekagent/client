package dev.sleekagent;

import android.net.IpPrefix;
import java.io.*;
import java.net.*;
import java.nio.charset.StandardCharsets;
import java.util.*;
import javax.net.ssl.HttpsURLConnection;

final class LocalRoutes {
    private static String fetch(String url, int limit) throws IOException {
        HttpsURLConnection conn = (HttpsURLConnection)new URL(url).openConnection();
        conn.setInstanceFollowRedirects(false);
        conn.setConnectTimeout(4500);
        conn.setReadTimeout(6500);
        conn.setUseCaches(false);
        try (InputStream in = conn.getInputStream()) {
            if (conn.getResponseCode()!=200) throw new IOException();
            ByteArrayOutputStream data = new ByteArrayOutputStream();
            byte[] buffer = new byte[8192];
            for (int n; (n=in.read(buffer))!=-1; ) {
                if(data.size()+n>limit) throw new IOException();
                data.write(buffer,0,n);
            }
            return data.toString("UTF-8");
        } finally { conn.disconnect(); }
    }
    static String detect() {
        try {
            for(String line:fetch("https://www.cloudflare.com/cdn-cgi/trace",8192).split("\\r?\\n"))
                if(line.matches("loc=[A-Z]{2}") && Arrays.asList(Locale.getISOCountries()).contains(line.substring(4)))
                    return line.substring(4);
        } catch(IOException ignored) {}
        return null;
    }
    static List<IpPrefix> get(String code) throws IOException {
        if(!code.matches("[A-Z]{2}")) throw new IOException();
        String text=fetch("https://raw.githubusercontent.com/MetaCubeX/meta-rules-dat/13d3b149e3000c7cc9c63101414ffaf77469b8f9/geo/geoip/"+code.toLowerCase(Locale.ROOT)+".list",5242880);
        ArrayList<IpPrefix> result=new ArrayList<>();
        for(String cidr:text.split("\\r?\\n")) {
            String[] parts=cidr.split("/");
            if(parts.length!=2 || !parts[0].matches("[0-9a-fA-F:.]+") || Integer.parseInt(parts[1])<4)
                throw new IOException();
            result.add(new IpPrefix(InetAddress.getByName(parts[0]),Integer.parseInt(parts[1])));
        }
        if(result.isEmpty()) throw new IOException();
        return result;
    }
}
