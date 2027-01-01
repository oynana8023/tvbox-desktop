import org.objectweb.asm.ClassWriter;
import org.objectweb.asm.MethodVisitor;
import org.objectweb.asm.Opcodes;

import java.util.Arrays;
import java.util.HashSet;
import java.util.Set;

/**
 * 按需为缺失的 android.* 类生成最小兼容字节码。
 * 已编译的精确 stub 由父加载器优先加载，这里仅兜底 UI/监听器类。
 */
public class StubClassLoader extends ClassLoader implements Opcodes {
    private static final Set<String> INTERFACES = new HashSet<>(Arrays.asList(
        "android.content.DialogInterface$OnDismissListener",
        "android.content.DialogInterface$OnShowListener",
        "android.content.DialogInterface$OnKeyListener",
        "android.content.DialogInterface$OnCancelListener",
        "android.content.DialogInterface$OnClickListener",
        "android.content.ServiceConnection",
        "android.view.View$OnClickListener",
        "android.view.View$OnTouchListener",
        "android.view.View$OnLongClickListener",
        "android.widget.AdapterView$OnItemSelectedListener",
        "android.text.TextWatcher",
        "android.webkit.ValueCallback"
    ));

    public StubClassLoader(ClassLoader parent) { super(parent); }

    @Override
    protected Class<?> findClass(String name) throws ClassNotFoundException {
        if (!name.startsWith("android.")) throw new ClassNotFoundException(name);
        String internal = name.replace('.', '/');
        boolean isInterface = INTERFACES.contains(name) || name.contains("$On") || name.endsWith("Listener") || name.endsWith("Callback");
        ClassWriter cw = new ClassWriter(0);
        cw.visit(V1_8, ACC_PUBLIC | (isInterface ? ACC_INTERFACE | ACC_ABSTRACT : ACC_SUPER),
            internal, null, "java/lang/Object", null);
        if (isInterface) {
            cw.visitMethod(ACC_PUBLIC | ACC_ABSTRACT, "onDismiss", "(Landroid/content/DialogInterface;)V", null, null).visitEnd();
        } else {
            MethodVisitor mv = cw.visitMethod(ACC_PUBLIC, "<init>", "()V", null, null);
            mv.visitCode();
            mv.visitVarInsn(ALOAD, 0);
            mv.visitMethodInsn(INVOKESPECIAL, "java/lang/Object", "<init>", "()V", false);
            mv.visitInsn(RETURN);
            mv.visitMaxs(1, 1);
            mv.visitEnd();
        }
        cw.visitEnd();
        byte[] bytes = cw.toByteArray();
        return defineClass(name, bytes, 0, bytes.length);
    }
}
