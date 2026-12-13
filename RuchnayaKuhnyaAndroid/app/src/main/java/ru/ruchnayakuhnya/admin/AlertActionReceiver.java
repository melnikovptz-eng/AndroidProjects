package ru.ruchnayakuhnya.admin;
import android.content.*;
import android.app.*;
public class AlertActionReceiver extends BroadcastReceiver {
 @Override public void onReceive(Context c,Intent i){if("ACK_ORDER".equals(i.getAction())){Intent s=new Intent(c,OrderMonitorService.class).setAction("ACK");if(android.os.Build.VERSION.SDK_INT>=26)c.startForegroundService(s);else c.startService(s);NotificationManager nm=(NotificationManager)c.getSystemService(Context.NOTIFICATION_SERVICE);String id=String.valueOf(i.getStringExtra("id"));nm.cancel(OrderMonitorService.ALERT_ID+Math.abs(id.hashCode()%10000));}}
}
