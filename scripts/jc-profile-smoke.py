"""Drive the shipped UI and mock only the native reset decision in a disposable copy."""
import os
from pathlib import Path
import shutil
import subprocess
import tempfile
import sys
import time

root = Path(__file__).resolve().parents[1]
# Replace only the existing smoke branch in a scratch copy. No test switch
# that accepts a destructive confirmation is present in the shipped app.
probe = r"""
          const ui = await win.webContents.executeJavaScript('({language:document.documentElement.lang, locked:!!document.querySelector(".jc-wallet"), ordinary:!!document.querySelector(".auth-mode-switch"), reset:!!document.querySelector(".jc-profile-actions")})');
          console.log("UI",JSON.stringify(ui));
          if (process.env.JC_CAPTURE) {
            const image = await win.webContents.capturePage();
            await writeFile(process.env.JC_CAPTURE,image.toPNG(),{mode:0o600});
          }
          if (!ui.reset || ui.language!=="zh-TW") throw new Error("Missing reset or language");
          if (process.env.JC_CASE === "locked") {
            if(!ui.locked || ui.ordinary) throw new Error("Expected locked session");
            app.exit(0);
            return;
          }
          if(!ui.ordinary || ui.locked) throw new Error("Expected ordinary login");
          if (!existsSync(path.join(stateDir, "protected-v3.json"))) throw new Error("Missing protected database");
          const blocked = await win.webContents.executeJavaScript(`Promise.all(
            ["jc.internal.size","jc.internal.range","jc.internal.file","jc.internal.reset"].map(
              method => window.lineyDesktop.request(method, {}).then(()=>false, e=>String(e).includes("Private engine method"))))`);
          if (!blocked.every(Boolean)) throw new Error("Private methods exposed to the renderer");
          console.log("JC_PRIVATE_IPC_OK");
          let prompts=0;
          dialog.showMessageBox=async (_, opts)=>{
            if(opts.defaultId!==0 || opts.cancelId!==0 || opts.buttons[0]!=="取消")
              throw new Error("Unsafe confirmation defaults");
            return {response:prompts++};
          };
          const reset=()=>win.webContents.executeJavaScript('window.lineyDesktop.invoke("privacy_reset",{language:"zh-TW"})');
          if(await reset()!==false || !existsSync(path.join(stateDir,"fixture"))) throw new Error("Cancel changed profile");
          console.log("JC_CANCEL_OK");
          void reset().catch(error=>{
            if(!String(error).includes("frame was disposed")) app.exit(8);
          });
"""
with tempfile.TemporaryDirectory() as folder:
    base = Path(folder)
    for name in ["dist", "node_modules", "package.json", "branding", "assets"]:
        (base / name).symlink_to(root / name)
    shutil.copytree(root / "electron", base / "electron")
    main = base / "electron/main.mjs"
    text = main.read_text()
    start = text.index("          const checks=await win.webContents.executeJavaScript(")
    end = text.index("        }catch(e){console.error(\"LINEY_ELECTRON_SMOKE_ERROR", start)
    main.write_text((text[:start] + probe + text[end:]).replace(
        '  installPermissions(session.defaultSession, devUrl);',
        """  installPermissions(session.defaultSession, devUrl);
  session.defaultSession.webRequest.onBeforeRequest({urls:["http://*/*","https://*/*","ws://*/*","wss://*/*"]},
    (_detail, done) => {console.error("JC_UNEXPECTED_REMOTE_REQUEST");done({cancel:true});app.exit(9);});"""))
    for case in ["locked", "daily"]:
        home = base / case
        home.mkdir(mode=0o700)
        profile = home / "profiles/liney-jc-dev"
        profile.mkdir(parents=True)
        (profile / "fixture").write_text("synthetic")
        sentinel = home / "profiles/liney"
        sentinel.mkdir()
        (sentinel / "fixture").write_text("untouched")
        env = {"PATH":os.environ["PATH"], "HOME":str(home), "XDG_RUNTIME_DIR":str(home),
               "LINEY_JC_TEST_ROOT":str(home / "profiles"), "LINEY_ELECTRON_SMOKE":"1",
               "LINEY_DISABLE_AUTO_RESTORE":"1", "JC_CASE":case, "LANG":"zh_TW.UTF-8"}
        for name in ["CONFIG","DATA","CACHE","STATE"]:
            env["XDG_"+name+"_HOME"]=str(home/name)
        if len(sys.argv)>1:
            env["JC_CAPTURE"]=str(Path(sys.argv[1]).resolve()/(case+".png"))
        launch = ["xvfb-run","-a",str(root / "node_modules/electron/dist/electron"),".","--lang=zh-TW"]
        if case == "daily":
            launch = ["dbus-run-session","--","sh","-ec",
                      "printf %s synthetic | gnome-keyring-daemon --unlock --components=secrets >/dev/null\n"
                      "gnome-keyring-daemon --start --components=secrets >/dev/null\n"
                      'exec "$@"',"private-test",*launch]
        else:
            env["DBUS_SESSION_BUS_ADDRESS"]="unix:path="+folder+"/absent"
        result = subprocess.run(["timeout","25s",*launch],cwd=base,env=env,capture_output=True,text=True)
        print("\n".join(line for line in result.stdout.splitlines() if line.startswith(("UI {","JC_CANCEL","JC_PRIVATE"))))
        if result.returncode or "UI {" not in result.stdout:
            sys.exit(result.stderr[-700:] or f"exit {result.returncode}")
        assert (sentinel / "fixture").read_text()=="untouched"
        if case=="daily":
            assert "JC_CANCEL_OK" in result.stdout and "JC_PRIVATE_IPC_OK" in result.stdout
            assert not (profile/"fixture").exists()
            assert not (profile/"liney.sqlite").exists()
            assert not (profile/"session-v2.enc").exists()
            for _ in range(20):
                if not profile.exists():
                    break
                time.sleep(0.1)
            assert not profile.exists(), [p.name for p in profile.glob("*")]
            print("Reset verified, including post-exit cleanup")
        else:
            assert (profile/"fixture").read_text()=="synthetic"
