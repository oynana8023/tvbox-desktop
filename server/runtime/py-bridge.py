#!/usr/bin/env python3
"""TVBox / dr_py Python 蜘蛛桌面端桥接（每次进程执行一个动作）"""
import importlib.util
import json
import sys
import traceback

# Windows 下子进程 stdout 默认按系统代码页（GBK）编码，中文结果会让 Node 端按 UTF-8 解出乱码
for _stream in (sys.stdout, sys.stderr):
    try:
        _stream.reconfigure(encoding="utf-8", errors="replace")
    except Exception:
        pass

START = "__TVBOX_BRIDGE_START__"
END = "__TVBOX_BRIDGE_END__"


def main():
    if len(sys.argv) < 6:
        result = {"error": "参数不足"}
    else:
        path, ext, site_key, action = sys.argv[1:5]
        args = sys.argv[5:]
        try:
            spec = importlib.util.spec_from_file_location("tvbox_py_spider", path)
            mod = importlib.util.module_from_spec(spec)
            spec.loader.exec_module(mod)
            if hasattr(mod, "init"):
                try:
                    mod.init(ext)
                except TypeError:
                    try:
                        mod.init(None, ext)
                    except TypeError:
                        pass
            if action == "home":
                fn = getattr(mod, "home", None) or getattr(mod, "homeContent", None)
                result = fn("") if fn else {}
            elif action == "category":
                fn = getattr(mod, "category", None) or getattr(mod, "categoryContent", None)
                result = fn(args[0], int(args[1]), False, {}) if fn else {}
            elif action == "search":
                fn = getattr(mod, "search", None) or getattr(mod, "searchContent", None)
                result = fn(args[0], False, int(args[1]) if len(args) > 1 else 1) if fn else {}
            elif action == "detail":
                fn = getattr(mod, "detail", None) or getattr(mod, "detailContent", None)
                result = fn(args) if fn else {}
            elif action == "play":
                fn = getattr(mod, "play", None) or getattr(mod, "playerContent", None)
                result = fn(args[0], args[1], []) if fn else {}
            else:
                result = {"error": "未知动作: " + action}
            if isinstance(result, str):
                try:
                    result = json.loads(result)
                except Exception:
                    result = {"error": "PY 蜘蛛返回非 JSON"}
        except Exception as e:
            result = {"error": str(e), "stack": traceback.format_exc()}
    print(START)
    print(json.dumps(result, ensure_ascii=False, default=str))
    print(END)


if __name__ == "__main__":
    main()
