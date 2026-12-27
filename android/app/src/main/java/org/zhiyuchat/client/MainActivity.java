package org.zhiyuchat.client;

import android.os.Bundle;

import androidx.core.splashscreen.SplashScreen;

import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {

    @Override
    public void onCreate(Bundle savedInstanceState) {
        // 启动图主题收尾：installSplashScreen 会读主题里的 postSplashScreenTheme，并在 super.onCreate 之前
        // 把 Activity 主题切回 AppTheme.NoActionBar。少了这一句，主题永远停在 Theme.SplashScreen，
        // 窗口底色就是启动图那张深蓝底图 → 状态栏和导航栏区域露出上下蓝边（0.9.10 的问题）。
        SplashScreen.installSplashScreen(this);
        // 备份保存到「下载/ZhiyuOpen」用的原生插件，必须在 super.onCreate 之前注册
        registerPlugin(DownloadsSaverPlugin.class);
        super.onCreate(savedInstanceState);
    }
}
