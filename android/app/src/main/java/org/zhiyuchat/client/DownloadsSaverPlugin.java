package org.zhiyuchat.client;

import android.Manifest;
import android.content.ContentResolver;
import android.content.ContentValues;
import android.content.Context;
import android.net.Uri;
import android.os.Build;
import android.os.Environment;
import android.provider.MediaStore;
import android.util.Base64;

import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;

import java.io.File;
import java.io.FileOutputStream;
import java.io.OutputStream;

/**
 * 把「导出完整备份」生成的 ZIP 存进系统「下载/ZhiyuOpen」。
 * 安卓 10 及以上走 MediaStore，不需要存储权限；安卓 7~9 直接写公共下载目录，需要一次性授权。
 * 只做平台适配，不涉及应用的业务逻辑。
 */
@CapacitorPlugin(
    name = "DownloadsSaver",
    permissions = {
        @Permission(alias = "storage", strings = { Manifest.permission.WRITE_EXTERNAL_STORAGE })
    }
)
public class DownloadsSaverPlugin extends Plugin {

    private static final String FOLDER = "ZhiyuOpen";

    @PluginMethod
    public void save(PluginCall call) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q && getPermissionState("storage") != PermissionState.GRANTED) {
            requestPermissionForAlias("storage", call, "saveAfterPermission");
            return;
        }
        writeFile(call);
    }

    @PermissionCallback
    private void saveAfterPermission(PluginCall call) {
        if (getPermissionState("storage") == PermissionState.GRANTED) {
            writeFile(call);
        } else {
            call.reject("没有存储权限，无法写入下载目录");
        }
    }

    private void writeFile(PluginCall call) {
        String fileName = call.getString("fileName");
        String mimeType = call.getString("mimeType", "application/octet-stream");
        String data = call.getString("data");
        if (fileName == null || fileName.isEmpty() || fileName.contains("/") || fileName.contains("\\") || fileName.equals(".") || fileName.equals("..") || data == null) {
            call.reject("缺少文件名或备份数据");
            return;
        }
        byte[] bytes;
        try {
            bytes = Base64.decode(data, Base64.DEFAULT);
        } catch (IllegalArgumentException error) {
            call.reject("备份数据解码失败", error);
            return;
        }
        try {
            JSObject result = new JSObject();
            result.put("location", saveToDownloads(bytes, fileName, mimeType));
            call.resolve(result);
        } catch (Exception error) {
            call.reject("保存备份失败：" + error.getMessage(), error);
        }
    }

    private String saveToDownloads(byte[] bytes, String fileName, String mimeType) throws Exception {
        Context context = getContext();
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            ContentResolver resolver = context.getContentResolver();
            ContentValues values = new ContentValues();
            values.put(MediaStore.Downloads.DISPLAY_NAME, fileName);
            values.put(MediaStore.Downloads.MIME_TYPE, mimeType);
            values.put(MediaStore.Downloads.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS + "/" + FOLDER);
            values.put(MediaStore.Downloads.IS_PENDING, 1);
            Uri uri = resolver.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, values);
            if (uri == null) {
                throw new IllegalStateException("无法在下载目录创建文件");
            }
            try (OutputStream out = resolver.openOutputStream(uri)) {
                if (out == null) {
                    throw new IllegalStateException("无法打开下载目录中的文件");
                }
                out.write(bytes);
                out.flush();
            } catch (Exception error) {
                resolver.delete(uri, null, null);
                throw error;
            }
            ContentValues done = new ContentValues();
            done.put(MediaStore.Downloads.IS_PENDING, 0);
            resolver.update(uri, done, null, null);
            return Environment.DIRECTORY_DOWNLOADS + "/" + FOLDER + "/" + fileName;
        }
        File dir = new File(Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_DOWNLOADS), FOLDER);
        if (!dir.exists() && !dir.mkdirs()) {
            throw new IllegalStateException("无法创建下载目录");
        }
        File target = new File(dir, fileName);
        try (OutputStream out = new FileOutputStream(target)) {
            out.write(bytes);
            out.flush();
        }
        return target.getAbsolutePath();
    }
}
