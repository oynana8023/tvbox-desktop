package android.content;

import java.io.BufferedReader;
import java.io.File;
import java.io.FileReader;
import java.io.FileWriter;
import java.util.HashMap;
import java.util.Map;

/** Android SharedPreferences 兼容层（jar 内按接口引用） */
public interface SharedPreferences {
    String getString(String key, String def);
    boolean getBoolean(String key, boolean def);
    int getInt(String key, int def);
    long getLong(String key, long def);
    Map<String, ?> getAll();
    boolean contains(String key);
    Editor edit();

    interface Editor {
        Editor putString(String key, String value);
        Editor putBoolean(String key, boolean value);
        Editor putInt(String key, int value);
        Editor putLong(String key, long value);
        Editor remove(String key);
        Editor clear();
        boolean commit();
        void apply();
    }

    class Impl implements SharedPreferences {
        private final File file;
        private final Map<String, String> data = new HashMap<>();

        public Impl(File file) {
            this.file = file;
            if (file.exists()) {
                try (BufferedReader br = new BufferedReader(new FileReader(file))) {
                    String line;
                    while ((line = br.readLine()) != null) {
                        int i = line.indexOf('=');
                        if (i > 0) data.put(line.substring(0, i), line.substring(i + 1));
                    }
                } catch (Exception ignored) {}
            }
        }

        public String getString(String key, String def) { return data.getOrDefault(key, def); }
        public boolean getBoolean(String key, boolean def) {
            String v = data.get(key);
            return v == null ? def : Boolean.parseBoolean(v);
        }
        public int getInt(String key, int def) {
            String v = data.get(key);
            try { return v == null ? def : Integer.parseInt(v); } catch (Exception e) { return def; }
        }
        public long getLong(String key, long def) {
            String v = data.get(key);
            try { return v == null ? def : Long.parseLong(v); } catch (Exception e) { return def; }
        }
        public Map<String, ?> getAll() { return new HashMap<>(data); }
        public boolean contains(String key) { return data.containsKey(key); }
        public Editor edit() { return new EditorImpl(this); }

        static class EditorImpl implements Editor {
            private final Impl p;
            EditorImpl(Impl p) { this.p = p; }
            public Editor putString(String k, String v) { p.data.put(k, v); return this; }
            public Editor putBoolean(String k, boolean v) { p.data.put(k, String.valueOf(v)); return this; }
            public Editor putInt(String k, int v) { p.data.put(k, String.valueOf(v)); return this; }
            public Editor putLong(String k, long v) { p.data.put(k, String.valueOf(v)); return this; }
            public Editor remove(String k) { p.data.remove(k); return this; }
            public Editor clear() { p.data.clear(); return this; }
            public boolean commit() { apply(); return true; }
            public void apply() {
                try (FileWriter fw = new FileWriter(p.file)) {
                    for (Map.Entry<String, String> e : p.data.entrySet()) fw.write(e.getKey() + "=" + e.getValue() + "\n");
                } catch (Exception ignored) {}
            }
        }
    }
}
