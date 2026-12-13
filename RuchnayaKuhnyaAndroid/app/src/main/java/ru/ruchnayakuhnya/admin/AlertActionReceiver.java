package ru.ruchnayakuhnya.admin;
import android.content.*;
public class AlertActionReceiver extends BroadcastReceiver {
 @Override public void onReceive(Context c,Intent i){
  if("ACK_ORDER".equals(i.getAction())){
   Intent s=new Intent(c,OrderMonitorService.class).setAction("ACK").putExtra("id",i.getStringExtra("id"));
   if(android.os.Build.VERSION.SDK_INT>=26)c.startForegroundService(s);else c.startService(s);
  }
 }
}
