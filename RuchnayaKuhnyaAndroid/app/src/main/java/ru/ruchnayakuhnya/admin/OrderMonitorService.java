package ru.ruchnayakuhnya.admin;

import android.app.*;
import android.content.*;
import android.media.*;
import android.net.Uri;
import android.os.*;
import android.provider.Settings;
import org.json.*;
import java.io.*;
import java.net.*;
import java.util.*;

public class OrderMonitorService extends Service {
    static final String CHANNEL="order_monitor", ALERT="new_order_alert";
    static final int FOREGROUND_ID=4101, ALERT_ID=4102;
    Handler handler; MediaPlayer player; Ringtone oneShotRingtone; boolean first=true; String cookie="";
    Set<String> seen=new HashSet<>();
    Runnable poller=()->poll();
    @Override public void onCreate(){super.onCreate();handler=new Handler(Looper.getMainLooper());createChannels();}
    @Override public int onStartCommand(Intent intent,int flags,int startId){
        if(!getSharedPreferences("monitor",0).getBoolean("enabled",false)){stopSelf();return START_NOT_STICKY;}
        if(intent!=null&&("ACK".equals(intent.getAction())||"STOP_ALARM".equals(intent.getAction()))){startForeground(FOREGROUND_ID,foreground("Сигнал отключён · контроль продолжается"));stopAlarm();String id=intent.getStringExtra("id");if(id!=null){getSystemService(NotificationManager.class).cancel(ALERT_ID+Math.abs(id.hashCode()%10000));}return START_STICKY;}
        cookie=getSharedPreferences("monitor",0).getString("cookie","");
        Set<String> saved=getSharedPreferences("monitor",0).getStringSet("seen",null);
        if(saved!=null&&!saved.isEmpty()){seen=new HashSet<>(saved);first=false;}
        startForeground(FOREGROUND_ID,foreground("Ожидаем первый опрос…"));handler.removeCallbacks(poller);handler.post(poller);return START_STICKY;
    }
    void createChannels(){if(Build.VERSION.SDK_INT>=26){NotificationManager nm=getSystemService(NotificationManager.class);
        nm.createNotificationChannel(new NotificationChannel(CHANNEL,"Контроль заказов",NotificationManager.IMPORTANCE_LOW));
        NotificationChannel a=new NotificationChannel(ALERT,"Новые заказы",NotificationManager.IMPORTANCE_HIGH);a.enableVibration(false);a.setSound(null,null);nm.createNotificationChannel(a);}}
    Notification foreground(String text){return new Notification.Builder(this,CHANNEL).setSmallIcon(android.R.drawable.ic_menu_view).setContentTitle("Контроль заказов включён").setContentText(text).setOngoing(true).setContentIntent(PendingIntent.getActivity(this,1,new Intent(this,MainActivity.class),PendingIntent.FLAG_UPDATE_CURRENT|PendingIntent.FLAG_IMMUTABLE)).build();}
    void poll(){if(!getSharedPreferences("monitor",0).getBoolean("enabled",false)){stopSelf();return;}
        cookie=getSharedPreferences("monitor",0).getString("cookie",cookie);
        new Thread(()->{HttpURLConnection c=null;try{URL u=new URL(MainActivity.URL.replace("/admin-app.html","/api/orders"));c=(HttpURLConnection)u.openConnection();c.setConnectTimeout(7000);c.setReadTimeout(7000);c.setRequestMethod("GET");if(cookie.isEmpty())throw new IOException("Нет сессии. Откройте приложение и войдите в админку.");c.setRequestProperty("Cookie",cookie);c.setRequestProperty("Accept","application/json");
            int code=c.getResponseCode();if(code==401||code==403)throw new IOException("Сессия истекла. Откройте приложение и войдите снова.");if(code!=200)throw new IOException("Сервер ответил: "+code);
            ByteArrayOutputStream out=new ByteArrayOutputStream();try(InputStream in=c.getInputStream()){byte[] b=new byte[4096];int n;while((n=in.read(b))>0)out.write(b,0,n);}JSONArray arr=new JSONObject(out.toString("UTF-8")).optJSONArray("orders");if(arr==null)arr=new JSONArray();
            ArrayList<JSONObject> fresh=new ArrayList<>();Set<String> current=new HashSet<>();for(int i=0;i<arr.length();i++){JSONObject o=arr.getJSONObject(i);String id=o.optString("id");current.add(id);if(first)seen.add(id);else if(!seen.contains(id)&&"awaiting_confirmation".equals(o.optString("status")))fresh.add(o);}
            seen.addAll(current);first=false;while(seen.size()>1000)seen.remove(seen.iterator().next());
            getSharedPreferences("monitor",0).edit().putStringSet("seen",new HashSet<>(seen)).putLong("last_check",System.currentTimeMillis()).apply();
            handler.post(()->{updateForeground("Связь есть · проверено "+new java.text.SimpleDateFormat("HH:mm:ss",Locale.getDefault()).format(new Date()));for(JSONObject o:fresh)alert(o);});
        }catch(Exception e){handler.post(()->updateForeground("Нет связи: "+e.getMessage()));}finally{if(c!=null)c.disconnect();}
        }).start();
        handler.postDelayed(poller,10000);
    }
    void updateForeground(String text){getSystemService(NotificationManager.class).notify(FOREGROUND_ID,foreground(text));}
    void alert(JSONObject o){String id=o.optString("id"),name=o.optString("name","Клиент"),total=o.optString("total","");Intent ack=new Intent(this,AlertActionReceiver.class).setAction("ACK_ORDER").putExtra("id",id);PendingIntent pi=PendingIntent.getBroadcast(this,id.hashCode(),ack,PendingIntent.FLAG_UPDATE_CURRENT|PendingIntent.FLAG_IMMUTABLE);
        Notification n=new Notification.Builder(this,ALERT).setSmallIcon(android.R.drawable.ic_dialog_info).setContentTitle("Новый заказ №"+id).setContentText(name+" · "+total+" ₽").setStyle(new Notification.BigTextStyle().bigText("Новый заказ №"+id+"\n"+name+"\nСумма: "+total+" ₽")).setAutoCancel(false).addAction(android.R.drawable.ic_menu_agenda,"Заказ принят — выключить звук",pi).setContentIntent(PendingIntent.getActivity(this,2,new Intent(this,MainActivity.class),PendingIntent.FLAG_UPDATE_CURRENT|PendingIntent.FLAG_IMMUTABLE)).build();
        getSystemService(NotificationManager.class).notify(ALERT_ID+Math.abs(id.hashCode()%10000),n);
        if(getSharedPreferences("monitor",0).getBoolean("vibrate",true)){Vibrator v=(Vibrator)getSystemService(VIBRATOR_SERVICE);if(v!=null&&v.hasVibrator())v.vibrate(VibrationEffect.createWaveform(new long[]{0,450,180,450},-1));}
        if(getSharedPreferences("monitor",0).getBoolean("sound",true)){if(getSharedPreferences("monitor",0).getBoolean("repeat",true))startAlarm();else playOneShot();}}
    void startAlarm(){if(player!=null&&player.isPlaying())return;try{Uri uri=Settings.System.DEFAULT_ALARM_ALERT_URI;player=new MediaPlayer();player.setDataSource(this,uri);player.setAudioAttributes(new AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_ALARM).setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION).build());player.setLooping(true);player.prepare();player.start();}catch(Exception ignored){testSound(this);}}
    void playOneShot(){stopOneShot();try{Uri u=Settings.System.DEFAULT_ALARM_ALERT_URI;oneShotRingtone=RingtoneManager.getRingtone(this,u);if(oneShotRingtone!=null)oneShotRingtone.play();}catch(Exception ignored){}}
    void stopOneShot(){if(oneShotRingtone!=null){try{oneShotRingtone.stop();}catch(Exception ignored){}oneShotRingtone=null;}}
    void stopAlarm(){stopOneShot();if(player!=null){try{if(player.isPlaying())player.stop();player.release();}catch(Exception ignored){}player=null;}}
    static void testSound(Context c){try{Uri u=Settings.System.DEFAULT_ALARM_ALERT_URI;Ringtone r=RingtoneManager.getRingtone(c,u);if(r!=null)r.play();}catch(Exception ignored){}}
    @Override public void onDestroy(){handler.removeCallbacks(poller);stopAlarm();super.onDestroy();}
    @Override public android.os.IBinder onBind(Intent i){return null;}
}
