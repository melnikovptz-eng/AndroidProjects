package ru.ruchnayakuhnya.admin;

import android.app.*;
import android.content.*;
import android.net.Uri;
import android.os.*;
import android.provider.Settings;
import android.widget.*;
import android.webkit.CookieManager;

public class SettingsActivity extends Activity {
    android.content.SharedPreferences p;
    LinearLayout box;
    int purple=0xff6b45d8;
    @Override public void onCreate(Bundle b){super.onCreate(b);p=getSharedPreferences("monitor",0);getWindow().setStatusBarColor(0xff211b35);getWindow().setNavigationBarColor(0xff211b35);
        ScrollView scroll=new ScrollView(this);box=new LinearLayout(this);box.setOrientation(1);box.setPadding(18,18,18,28);box.setBackgroundColor(0xfff6f5f8);scroll.addView(box);setContentView(scroll);
        TextView head=new TextView(this);head.setText("Настройки приложения");head.setTextSize(24);head.setTypeface(null,1);head.setTextColor(0xff211b35);box.addView(head);
        TextView desc=new TextView(this);desc.setText("Фоновый контроль заказов без Firebase. Для работы нужен активный вход в админку.");desc.setTextColor(0xff817b91);desc.setPadding(0,5,0,16);box.addView(desc);
        Switch monitor=addSwitch("Следить за заказами","Проверять сервер каждые 10 секунд",p.getBoolean("enabled",false));monitor.setOnCheckedChangeListener((v,on)->{p.edit().putBoolean("enabled",on).apply();if(on)startMonitor();else stopMonitor();});
        addInfo("Интервал проверки","10 секунд. Изменять интервал не требуется — он фиксирован для быстрого обнаружения заказа.");
        Switch sound=addSwitch("Громкий сигнал","Звуковой сигнал при новом заказе. Выключение сразу останавливает текущий сигнал.",p.getBoolean("sound",true));sound.setOnCheckedChangeListener((v,on)->{p.edit().putBoolean("sound",on).apply();if(!on){Intent stop=new Intent(this,OrderMonitorService.class).setAction("STOP_ALARM");if(Build.VERSION.SDK_INT>=26)startForegroundService(stop);else startService(stop);}});
        Switch repeat=addSwitch("Повторять сигнал","Звук продолжается до нажатия «Заказ принят — выключить звук»",p.getBoolean("repeat",true));repeat.setOnCheckedChangeListener((v,on)->p.edit().putBoolean("repeat",on).apply());
        Switch vibrate=addSwitch("Вибрация","Вибрировать при новом заказе",p.getBoolean("vibrate",true));vibrate.setOnCheckedChangeListener((v,on)->p.edit().putBoolean("vibrate",on).apply());
        addButton("Проверить соединение сейчас",()->{if(!p.getBoolean("enabled",false)){new AlertDialog.Builder(this).setMessage("Сначала включите «Следить за заказами».").setPositiveButton("ОК",null).show();return;}startMonitor();});
        addButton("Тестовый сигнал",()->OrderMonitorService.testSound(this));
        addButton("Остановить текущий сигнал",()->{Intent stop=new Intent(this,OrderMonitorService.class).setAction("STOP_ALARM");if(Build.VERSION.SDK_INT>=26)startForegroundService(stop);else startService(stop);});
        addButton("Разрешить работу без ограничений батареи",()->{try{startActivity(new Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS, Uri.parse("package:"+getPackageName())));}catch(Exception e){startActivity(new Intent(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS));}});
        addButton("Открыть настройки уведомлений Android",()->{Intent i=new Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS);i.putExtra(Settings.EXTRA_APP_PACKAGE,getPackageName());startActivity(i);});
        addInfo("Важно для TECNO","Разрешите уведомления, автозапуск и работу в фоне. Исключите приложение из энергосбережения. Android может задерживать сетевые проверки в режиме Doze; гарантировать ровно 10 секунд при любых системных ограничениях нельзя.");
        addInfo("Состояние","Контроль работает только после входа в админку. Если сессия истечёт, откройте приложение и войдите снова.");
    }
    Switch addSwitch(String title,String sub,boolean checked){LinearLayout card=new LinearLayout(this);card.setOrientation(1);card.setPadding(14,10,14,10);card.setBackgroundColor(-1);LinearLayout.LayoutParams lp=new LinearLayout.LayoutParams(-1,-2);lp.bottomMargin=9;box.addView(card,lp);TextView t=new TextView(this);t.setText(title);t.setTextSize(16);t.setTypeface(null,1);t.setTextColor(0xff211b35);card.addView(t);TextView d=new TextView(this);d.setText(sub);d.setTextColor(0xff817b91);card.addView(d);Switch sw=new Switch(this);sw.setChecked(checked);card.addView(sw);return sw;}
    void addInfo(String title,String value){TextView t=new TextView(this);t.setText(title+"\n"+value);t.setTextColor(0xff51476b);t.setPadding(14,12,14,12);t.setBackgroundColor(0xffebe6f7);LinearLayout.LayoutParams lp=new LinearLayout.LayoutParams(-1,-2);lp.bottomMargin=10;box.addView(t,lp);}
    void addButton(String text,Runnable run){Button b=new Button(this);b.setText(text);b.setTextColor(-1);b.setBackgroundTintList(android.content.res.ColorStateList.valueOf(purple));LinearLayout.LayoutParams lp=new LinearLayout.LayoutParams(-1,-2);lp.bottomMargin=9;box.addView(b,lp);b.setOnClickListener(v->run.run());}
    void startMonitor(){String cookie=CookieManager.getInstance().getCookie(MainActivity.URL);if(cookie!=null&&!cookie.isEmpty())p.edit().putString("cookie",cookie).apply();CookieManager.getInstance().flush();Intent i=new Intent(this,OrderMonitorService.class);if(Build.VERSION.SDK_INT>=26)startForegroundService(i);else startService(i);}
    void stopMonitor(){stopService(new Intent(this,OrderMonitorService.class));}
}
