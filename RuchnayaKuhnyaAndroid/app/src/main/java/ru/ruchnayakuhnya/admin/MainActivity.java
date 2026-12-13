package ru.ruchnayakuhnya.admin;

import android.Manifest;
import android.app.*;
import android.content.*;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.*;
import android.provider.Settings;
import android.view.*;
import android.webkit.*;
import android.widget.*;
import java.util.*;

public class MainActivity extends Activity {
    static final String URL="https://ruchnaya-kuhnya.vercel.app/admin-app.html";
    WebView web;
    TextView state;
    @Override public void onCreate(Bundle b){super.onCreate(b);getWindow().setStatusBarColor(0xff211b35);getWindow().setNavigationBarColor(0xff211b35);
        LinearLayout root=new LinearLayout(this);root.setOrientation(1);root.setBackgroundColor(0xfff6f5f8);
        LinearLayout bar=new LinearLayout(this);bar.setGravity(Gravity.CENTER_VERTICAL);bar.setPadding(16,8,12,8);bar.setBackgroundColor(0xff211b35);
        TextView title=new TextView(this);title.setText("🍳  Ручная кухня Елены");title.setTextColor(-1);title.setTextSize(17);title.setTypeface(null,1);bar.addView(title,new LinearLayout.LayoutParams(0,52,1));
        Button gear=new Button(this);gear.setText("⚙");gear.setTextSize(20);gear.setTextColor(-1);gear.setBackgroundColor(0x00211b35);bar.addView(gear);gear.setOnClickListener(v->startActivity(new Intent(this,SettingsActivity.class)));
        root.addView(bar);
        state=new TextView(this);state.setPadding(14,7,14,7);state.setTextSize(12);state.setTextColor(0xff51476b);root.addView(state);
        web=new WebView(this);web.setBackgroundColor(0xfff6f5f8);WebSettings s=web.getSettings();s.setJavaScriptEnabled(true);s.setDomStorageEnabled(true);s.setDatabaseEnabled(true);s.setLoadsImagesAutomatically(true);s.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        web.setWebViewClient(new WebViewClient(){@Override public void onPageFinished(WebView v,String url){syncCookieAndStatus();}});
        web.setWebChromeClient(new WebChromeClient());root.addView(web,new LinearLayout.LayoutParams(-1,0,1));setContentView(root);web.loadUrl(URL);
        if(Build.VERSION.SDK_INT>=33&&checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS)!=PackageManager.PERMISSION_GRANTED)requestPermissions(new String[]{Manifest.permission.POST_NOTIFICATIONS},77);
    }
    void syncCookieAndStatus(){String cookie=CookieManager.getInstance().getCookie(URL);if(cookie!=null&&!cookie.isEmpty())getSharedPreferences("monitor",0).edit().putString("cookie",cookie).apply();boolean on=getSharedPreferences("monitor",0).getBoolean("enabled",false);state.setText(on?"● Контроль заказов включён · проверка каждые 10 секунд":"○ Контроль заказов выключен");}
    @Override protected void onResume(){super.onResume();if(web!=null)web.postDelayed(this::syncCookieAndStatus,500);}
    @Override public void onBackPressed(){if(web!=null&&web.canGoBack())web.goBack();else super.onBackPressed();}
}
