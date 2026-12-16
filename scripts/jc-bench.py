"""Measure a built desktop checkout in a disposable profile without a session bus."""
import json
import os
import pathlib
import shutil
import subprocess
import sys
import tempfile

root = pathlib.Path(sys.argv[1] if len(sys.argv) > 1 else ".").resolve()
entry = 'win.webContents.once("did-finish-load",()=>{'
probe = """win.webContents.once("did-finish-load",async()=>{
      await win.webContents.executeJavaScript(
        'new Promise(resolve=>requestAnimationFrame(function check(){ if(window.lineyDesktop && document.querySelector(".auth-modal button:enabled")) requestAnimationFrame(()=>resolve(true)); else requestAnimationFrame(check) }))'
      );
      const readyMs = Math.round(process.uptime()*1000);
      await ensureEngine();
      const pong=await requestEngine("ping");
      if(!pong?.pong) throw new Error("Worker unavailable");
      const workerMs=Math.round(process.uptime()*1000);
      await new Promise(resolve=>setTimeout(resolve,2000));
      const pids = app.getAppMetrics().map(x=>x.pid);
      function ticks(){
        return pids.reduce((sum,pid)=>{
          const fields=requireFs.readFileSync('/proc/'+pid+'/stat','utf8').split(') ')[1].split(' ');
          return sum+Number(fields[11])+Number(fields[12]);
        },0)
      }
      const before=ticks(), start=performance.now();
      await new Promise(resolve=>setTimeout(resolve,5000));
      const cpu=(ticks()-before)*100000/Number(process.env.JC_TICKS)/(performance.now()-start);
      const rss=app.getAppMetrics().reduce((sum,m)=>sum+m.memory.workingSetSize,0)/1024;
      console.log('JC_PERF='+JSON.stringify({readyMs,workerMs,cpuPercent:+cpu.toFixed(2),rssMiB:+rss.toFixed(1)}));
"""
for run in range(3):
    with tempfile.TemporaryDirectory() as folder:
        temp = pathlib.Path(folder)
        for name in ["dist", "node_modules", "package.json", "branding", "assets"]:
            (temp / name).symlink_to(root / name)
        shutil.copytree(root / "electron", temp / "electron")
        main = temp / "electron/main.mjs"
        src = main.read_text()
        assert src.count(entry) == 1
        main.write_text('import * as requireFs from "node:fs";\n' + src.replace(entry, probe))
        env = {"PATH": os.environ["PATH"], "JC_TICKS": str(os.sysconf("SC_CLK_TCK")),
               "LINEY_ELECTRON_SMOKE": "1", "LINEY_ELECTRON_SMOKE_SKIP_SHORTCUT_INPUT": "1",
               "DBUS_SESSION_BUS_ADDRESS": "unix:path=" + folder + "/no-bus",
               "XDG_RUNTIME_DIR": folder, "LINEY_JC_TEST_ROOT": folder}
        for key in ["CONFIG", "DATA", "STATE", "CACHE"]:
            env["XDG_" + key + "_HOME"] = folder + "/" + key
        result = subprocess.run(["timeout", "25s", "xvfb-run", "-a", str(root / "node_modules/electron/dist/electron"), "."],
                                cwd=temp, env=env, capture_output=True, text=True)
        if result.returncode:
            sys.exit(result.stderr[-1200:] or f"exit {result.returncode}")
        line = next(s for s in result.stdout.splitlines() if s.startswith("JC_PERF="))
        print(json.dumps({"run": run + 1, **json.loads(line[8:])}), flush=True)
