package dalvik.system;

import java.net.URL;
import java.net.URLClassLoader;
import java.io.File;

/**
 * Android dalvik.system.DexClassLoader 桌面端兼容 stub：
 * 部分 TVBox 蜘蛛 JAR 会引用（甚至二级加载）dex，桌面端没有 ART，
 * 这里以 URLClassLoader 承接构造参数，加载失败时行为与类缺失一致。
 */
public class DexClassLoader extends URLClassLoader {
    public DexClassLoader(String dexPath, String optimizedDirectory, String librarySearchPath, ClassLoader parent) {
        super(buildUrls(dexPath), parent != null ? parent : DexClassLoader.class.getClassLoader());
    }

    private static URL[] buildUrls(String dexPath) {
        try {
            if (dexPath == null || dexPath.isEmpty()) return new URL[0];
            String[] parts = dexPath.split(File.pathSeparator);
            URL[] urls = new URL[parts.length];
            for (int i = 0; i < parts.length; i++) {
                urls[i] = new File(parts[i]).toURI().toURL();
            }
            return urls;
        } catch (Exception e) {
            return new URL[0];
        }
    }
}
