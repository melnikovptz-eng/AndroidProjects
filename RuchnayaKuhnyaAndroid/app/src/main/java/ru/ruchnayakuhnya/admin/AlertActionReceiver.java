package ru.ruchnayakuhnya.admin;
import android.content.*;
import android.app.*;
public class AlertActionReceiver extends BroadcastReceiver {
 @Override public void onReceive(Context c,Intent i){if("ACK_ORDER".equals(i.getAction())){Intent s=new Intent(c,OrderMonitorService.class).setAction("ACK");c.startService(s);NotificationManager nm=(NotificationManager)c.getSystemService(Context.NOTIFICATION_SERVICE);nm.cancel(OrderMonitorService.ALERT_ID+Math.abs(String.valueOf(i.getStringExtra("id")).hashCode()%10000));}}
}
