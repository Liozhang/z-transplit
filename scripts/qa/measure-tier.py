#!/usr/bin/env python3
"""实测某一档自检的进程内存峰值。

为什么不用 shell 采样：Git Bash 的 `$!` 不是原生 Windows 进程号，
`Get-Process -Id` 会立刻返回空，量出来恒为 0（2026-11-25 实测两次）。
这里由 Python 启动子进程，子进程号是确切的，再用 psapi 的
GetProcessMemoryInfo 读 PeakWorkingSetSize——这是内核维护的峰值，
比定时采样更可靠，采样再密也可能漏掉瞬时峰。

用法: measure-tier.py <tier> <workdir>
"""
import ctypes
import ctypes.wintypes as wt
import io
import json
import os
import shutil
import subprocess
import sys
import time

PSAPI = ctypes.WinDLL("psapi", use_last_error=True)
KERNEL = ctypes.WinDLL("kernel32", use_last_error=True)

PROCESS_QUERY_INFORMATION = 0x0400
PROCESS_VM_READ = 0x0010


class PROCESS_MEMORY_COUNTERS(ctypes.Structure):
    _fields_ = [
        ("cb", wt.DWORD),
        ("PageFaultCount", wt.DWORD),
        ("PeakWorkingSetSize", ctypes.c_size_t),
        ("WorkingSetSize", ctypes.c_size_t),
        ("QuotaPeakPagedPoolUsage", ctypes.c_size_t),
        ("QuotaPagedPoolUsage", ctypes.c_size_t),
        ("QuotaPeakNonPagedPoolUsage", ctypes.c_size_t),
        ("QuotaNonPagedPoolUsage", ctypes.c_size_t),
        ("PagefileUsage", ctypes.c_size_t),
        ("PeakPagefileUsage", ctypes.c_size_t),
    ]


def peak_working_set(pid):
    """内核记录的峰值工作集字节数；进程已退出时返回 None。"""
    h = KERNEL.OpenProcess(PROCESS_QUERY_INFORMATION | PROCESS_VM_READ, False, pid)
    if not h:
        return None
    try:
        counters = PROCESS_MEMORY_COUNTERS()
        counters.cb = ctypes.sizeof(counters)
        if not PSAPI.GetProcessMemoryInfo(
            h, ctypes.byref(counters), counters.cb
        ):
            return None
        return counters.PeakWorkingSetSize
    finally:
        KERNEL.CloseHandle(h)


def main():
    tier, workdir = sys.argv[1], sys.argv[2]
    src = os.path.join(
        os.path.dirname(os.path.abspath(__file__)),
        "..", "..", "addon", "scan-sidecar", "sidecar.py",
    )
    # 不清 workdir：rmtree 会跟进 models 联接把 2.5 GB 权重缓存一起删掉
    # （2026-11-25 差点踩到）。每次用新目录，只摘旧的联接。
    link = os.path.join(workdir, "models")
    if os.path.isdir(workdir):
        if os.path.islink(link) or os.path.isdir(link):
            # 联接用 rmdir 摘，不带 /S，不会碰目标内容
            subprocess.run(["cmd", "/c", "rmdir", link], capture_output=True)
        shutil.rmtree(workdir, ignore_errors=True)
    os.makedirs(workdir)
    shutil.copy(src, os.path.join(workdir, "sidecar.py"))
    # 可选补丁：把 accurate 档的 use_table_recognition 也关掉，用来量「表格
    # 子管线到底占多少内存」。只为测量存在，不进仓库，也不改 sidecar.py 本体。
    if os.environ.get("PATCH_DISABLE_TABLES"):
        p = os.path.join(workdir, "sidecar.py")
        t = io.open(p, encoding="utf-8").read()
        marker = '    "use_table_recognition": True,'
        assert marker in t, "补丁锚点没找到"
        t = t.replace(marker, '    "use_table_recognition": False,', 1)
        io.open(p, "w", encoding="utf-8", newline="").write(t)
        print("PATCHED: use_table_recognition -> False")
    if os.environ.get("PATCH_DISABLE_REGION"):
        p = os.path.join(workdir, "sidecar.py")
        t = io.open(p, encoding="utf-8").read()
        marker = '    "use_region_detection": True,'
        assert marker in t, "补丁锚点没找到"
        t = t.replace(marker, '    "use_region_detection": False,', 1)
        io.open(p, "w", encoding="utf-8", newline="").write(t)
        print("PATCHED: use_region_detection -> False")
    # 模型缓存指到默认位置，与真机安装同一套权重。mklink 只认反斜杠路径。
    cache = os.path.join(os.path.expanduser("~"), ".paddlex", "official_models")
    r = subprocess.run(
        ["cmd", "/c", "mklink", "/J", link.replace("/", "\\"),
         cache.replace("/", "\\")],
        capture_output=True,
    )
    if not os.path.isdir(link):
        print("FATAL: 模型缓存联接失败", file=sys.stderr)
        print(r.stdout.decode("utf-8", "replace"), file=sys.stderr)
        print(r.stderr.decode("utf-8", "replace"), file=sys.stderr)
        return 1

    env = dict(os.environ)
    env["PADDLE_PDX_DISABLE_MODEL_SOURCE_CHECK"] = "True"
    log = open(os.path.join(workdir, "selftest.log"), "wb")

    start = time.time()
    proc = subprocess.Popen(
        [sys.executable, "-u", "sidecar.py", "--selftest", "--models", tier],
        cwd=workdir,
        env=env,
        stdout=log,
        stderr=subprocess.STDOUT,
    )
    print(f"START pid={proc.pid} tier={tier}")

    # 内核维护峰值，轮询只是为了在进程退出前把它读出来
    last = 0
    while proc.poll() is None:
        v = peak_working_set(proc.pid)
        if v:
            last = v
        time.sleep(0.2)
    code = proc.returncode
    log.close()

    # 进程刚退出时句柄可能还有效，再读一次拿最终峰值
    final = peak_working_set(proc.pid)
    peak = max(last, final or 0)

    print(f"EXITCODE={code}")
    print(f"PEAK_BYTES={peak}")
    print(f"PEAK_MB={peak / 1048576:.0f}")
    print(f"PEAK_GB={peak / 1073741824:.2f}")
    print(f"ELAPSED_SEC={time.time() - start:.0f}")
    with open(os.path.join(workdir, "selftest.log"), "rb") as f:
        for raw in f:
            line = raw.decode("utf-8", "replace")
            if '"selftest"' in line or "Traceback" in line or "EXITCODE" in line:
                print("OUT " + line.strip()[:200])
    return 0


if __name__ == "__main__":
    sys.exit(main())
