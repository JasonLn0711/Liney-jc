"""Exercise an older Preview -> current -> rollback -> current on a private desktop."""
from pathlib import Path
import hashlib
import shutil
import os
import subprocess
import sys
import tempfile

os.umask(0o077)
root = Path(__file__).resolve().parents[1]
old = root / "release-electron/LineyJC-Electron-Preview-1.3.25-jc.6-amd64.deb"
if len(sys.argv) > 2:
    old = Path(sys.argv[2]).resolve()
new = Path(sys.argv[1]).resolve()

# Instrument only disposable copies of the packaged smoke branch.
probe = r"""
          const js=code=>win.webContents.executeJavaScript(code);
          const action=process.env.JC_STEP;
          if(!(await js('window.lineyDesktop.request("ping",{})')).pong)throw Error("Worker unavailable");
          const saved=await js('JSON.parse(localStorage.getItem("liney.settings"))');
          if(!saved||runtime.channel!=="preview")throw Error("Missing settings");
          if(action==="seed"){
            const settings=Object.fromEntries(Object.entries(saved).map(([key,value])=>[key,typeof value==="boolean"?!value:value]));
            Object.assign(settings,{startup:true,autoMedia:false,language:"zh-TW",density:"Compact",radius:"Soft",fixture:"preserved",callCameraDevice:"camera-A"});
            const values={"liney.settings":JSON.stringify(settings),"liney.autostart.explicit-opt-in.v1":"1","liney.openchat-media-default.v2":"applied","liney.localPins":'{"room":123}',"liney.themeMode":"dark"};
            await js('Object.entries('+JSON.stringify(values)+').forEach(([k,v])=>localStorage.setItem(k,v))');
            await writeFile(path.join(stateDir,"fixture.json"),JSON.stringify(values));
          }else{
            const values=JSON.parse(readFileSync(path.join(stateDir,"fixture.json")));
            for(const [k,v] of Object.entries(values)){
              if(k==="liney.settings"){
                for(const [name,expected] of Object.entries(JSON.parse(v))){
                  if(saved[name]!==expected)throw Error("Setting changed "+name);
                }
              }else if(await js("localStorage.getItem("+JSON.stringify(k)+")")!==v)throw Error("Changed "+k);
            }
            if(!privacy.status().enabled)throw Error("Lost privacy setting");
            console.log("PROFILE_FIELDS",Object.keys(saved).length);
          }
          if(process.env.JC_CHECK_DRAFTS==="1"){
            const chatId="room";
            const agent=(token,method,params={chatId})=>requestEngine("jc.internal.agent",{version:1,method,params,tokens:[token]});
            const fixture=path.join(stateDir,"synthetic-grants.json");
            if(action==="seed"){
              const {token:revoked}=await requestEngine("access.set",{chatId,scope:"draft"});
              const {token}=await requestEngine("access.set",{chatId,scope:"draft"});
              const draft=await agent(token,"drafts.create",{chatId,text:"fixture draft",replyTo:"123"});
              await agent(token,"drafts.update",{chatId,id:draft.id,text:"revised fixture",revision:1});
              await writeFile(fixture,JSON.stringify({revoked,token,id:draft.id}),{mode:0o600});
            }
            const {revoked,token,id}=JSON.parse(readFileSync(fixture));
            const snapshot=await js('window.lineyDesktop.request("preview.get",{chatId:"room"})');
            const draft=snapshot.drafts.find(d=>d.id===id);
            if(!draft || draft.revision!==2 || draft.text!=="revised fixture" || draft.replyTo!=="123" ||
               snapshot.scope!=="draft" || snapshot.unread!==2)throw Error("Draft or profile changed");
            if((await agent(token,"drafts.show",{chatId,id})).revision!==2)throw Error("Grant lost");
            if(await agent(revoked,"drafts.list").then(()=>true,()=>false))throw Error("Revocation lost");
            if((action==="new"||action==="return") && draft.source!=="tool")throw Error("Source missing");
            console.log("GRANT_DRAFT_OK",action);
          }
          if(action==="new"){
            const rpc=(method,params={})=>js("window.lineyDesktop.request("+JSON.stringify("localhistory."+method)+","+JSON.stringify(params)+")");
            if((await rpc("settings")).enabled)throw Error("Unexpected retention");
            await rpc("configure",{enabled:true,media:false,all:true,days:0,import:true});
            const result=await rpc("get",{id:"123",chatId:"room"});
            if(result.versions[0].body!=="offline upgrade")throw Error("Migration incomplete");
            powerMonitor.emit("lock-screen");
            if(await rpc("settings").then(()=>true,()=>false))throw Error("Lock failed");
            powerMonitor.emit("unlock-screen");
            if((await rpc("settings")).count!==1)throw Error("Unlock failed");
          }
          if(action==="return"){
            const result=await js('window.lineyDesktop.request("localhistory.get",{chatId:"room",id:"123"})');
            if(result.versions[0].body!=="offline upgrade")throw Error("Lost data on rollback");
          }
          const [major,minor,patch]=jcVersion.split(".").map(Number);
          if(action==="new" && (major>1 || (major===1 && minor>=14))){
            if(!await requestEngine("jc.internal.updateReady"))throw Error("Profile not eligible");
            if(await js('window.lineyDesktop.request("jc.internal.updateReady",{}).then(()=>true,()=>false)'))throw Error("Exposed private IPC");
            updateState.managed=false;
            updateState.status="available";
            const nextVersion=[major,minor,patch+1].join(".");
            updateState.candidate={version:nextVersion,linejs:"3.6.14",size:110000000,notes:"測試更新"};
            win.webContents.send("liney:desktop:event",{name:"liney:open-updater"});
            await new Promise(resolve=>setTimeout(resolve,800));
            const visible=await js('document.querySelector(".about-settings")?.innerText||""');

            if(!visible.includes("下載更新") || !visible.includes(nextVersion) || !visible.includes("LINEJS"))throw Error("Missing update controls");
            if(!await js('Array.from(document.querySelectorAll(".about-settings .setting-row")).every(row=>row.scrollWidth<=row.clientWidth+1)'))throw Error("Update panel overflow");
            console.log("UPDATE_UI_OK");
          }
          await session.defaultSession.flushStorageData();
          console.log("UPGRADE_OK",action);
          app.quit();
"""
with tempfile.TemporaryDirectory() as name:
    home = Path(name)
    env = dict(PATH=os.environ["PATH"], HOME=name, XDG_RUNTIME_DIR=name,
               XDG_DATA_HOME=str(home/"data"), XDG_CONFIG_HOME=str(home/"config"),
               XDG_CACHE_HOME=str(home/"cache"), LINEY_DISABLE_AUTO_RESTORE="1",
               LINEY_ELECTRON_SMOKE="1", LINEY_JC_TEST_ROOT=str(home/"profiles"))
    if os.environ.get("JC_CHECK_DRAFTS") == "1":
        env["JC_CHECK_DRAFTS"] = "1"
    def run(*args, **kwargs):
        subprocess.run(args, cwd=root, env=env, check=True, **kwargs)
    profile = home/"profiles/liney-jc-preview"
    profile.mkdir(parents=True, mode=0o700)
    config = home/"profiles/config/liney-jc-preview"
    config.mkdir(parents=True, mode=0o700)
    (config/"privacy-mode").write_text("1")
    (profile/"auth.json").write_text('{"accessToken":"offline-fixture"}')
    run("node_modules/.bin/bun","-e",'''
      import {LineyDatabase} from "./engine/database.ts";
      const db=new LineyDatabase(process.env.LINEY_JC_TEST_ROOT+"/liney-jc-preview/liney.sqlite");
      db.upsertChat("default",{id:"room",name:"Test",kind:"dm",unread:2,lastMessageTime:10});
      db.upsertMessage("default",{id:"123",chatId:"room",kind:"dm",senderId:"peer",text:"offline upgrade",createdTime:10,isMine:false});
      // The legacy plaintext fixture predates the recent send index and local history.
      for(const t of ["recent_sends","agent_grants","reply_drafts","history_items","history_files","history_versions","history_chunks","history_policy"])db.db.exec("DROP TABLE "+t);
      db.close();''')
    executables = []
    legacy = home/"config/autostart/liney-jc-preview.desktop"
    startup = legacy.with_name("io.github.jasonln0711.LineyJC.Preview.desktop")
    for package in [old,new]:
        with package.open("rb") as stream:
            sha = hashlib.file_digest(stream,"sha256").hexdigest()
        run("python3","scripts/jc-install-preview.py",package,sha,"--autostart")
        exe = Path(next(line for line in startup.read_text().splitlines() if line.startswith("Exec="))[6:-1]).resolve()
        if package == old:
            legacy.write_text(f'[Desktop Entry]\nType=Application\nName=Liney JC\nExec="{exe}"\nX-GNOME-Autostart-enabled=true\nTerminal=false\n')
        else:
            assert not legacy.exists() and exe != executables[0] and executables[0].is_file()
        executables.append(exe)
        resources = exe.parent/"resources"
        run("node_modules/.bin/asar","extract",resources/"app.asar",resources/"app")
        shutil.copytree(resources/"app.asar.unpacked", resources/"app", dirs_exist_ok=True)
        (resources/"app.asar").rename(resources/"probe.asar")
        main = resources/"app/electron/main.mjs"
        text = main.read_text()
        start = text.index("          const checks=await win.webContents.executeJavaScript(")
        end = text.index('        }catch(e){console.error("LINEY_ELECTRON_SMOKE_ERROR', start)
        test = probe
        if package == new and os.environ.get("JC_CHECK_SESSIONS") == "1":
            # The original package and the live profile are never patched.
            fixtures = root / "tests/fixtures"
            engine = resources / "app/electron/dist/engine.mjs"
            body = engine.read_text()
            anchor = 'if (method === "jc.internal.session") {'
            assert body.count(anchor) == 1
            assert body.count("        handle(request);") == 1
            body = ('import { AsyncLocalStorage } from "node:async_hooks";\n'
                    'const auditMethod = new AsyncLocalStorage();\n' +
                    body.replace("        handle(request);", "        auditMethod.run(request.method,()=>handle(request));"))
            engine.write_text(body.replace(anchor, (fixtures/"jc-session-worker.js.inc").read_text()+anchor))
            anchor = "          await session.defaultSession.flushStorageData();"
            test = test.replace(anchor,(fixtures/"jc-session-main.js.inc").read_text()+anchor)
            env["JC_CHECK_SESSIONS"] = "1"
        main.write_text(text[:start]+test+text[end:])
    bus=home/"bus.conf"
    bus.write_text("\n".join(line for line in Path("/usr/share/dbus-1/session.conf").read_text().splitlines() if "standard_session_servicedirs" not in line))
    desktop=["xvfb-run","-a"]
    if os.environ.get("JC_CHECK_WAYLAND") == "1":
        env.update(XDG_SESSION_TYPE="wayland", WLR_BACKENDS="headless", WLR_RENDERER="pixman",
                   WLR_LIBINPUT_NO_DEVICES="1", WLR_HEADLESS_OUTPUTS="1")
        desktop=["cage","--"]
    # The private keyring must start before Cage. A daemon started as
    # Cage's descendant would keep its application pipe open after exit.
    bootstrap = r'''
      printf %s synthetic | gnome-keyring-daemon --unlock --components=secrets >/dev/null
      gnome-keyring-daemon --start --components=secrets >/dev/null
      exec "$@"
    '''
    run("dbus-run-session","--config-file="+str(bus),"--","sh","-ec",bootstrap,"bus",
        *desktop,"sh","-ec",r'''
      ozone=
      if [ "$XDG_SESSION_TYPE" = wayland ]; then
        unset DISPLAY LD_LIBRARY_PATH
        test -n "$WAYLAND_DISPLAY"
        test -S "$XDG_RUNTIME_DIR/$WAYLAND_DISPLAY"
        ozone=--ozone-platform=wayland
      fi
      check() {
        JC_STEP=$1 timeout 25s "$2" $ozone >"$HOME/case.log" 2>&1 || { tail -15 "$HOME/case.log";exit 1; }
        grep "UPGRADE_OK $1" "$HOME/case.log"
        grep UPDATE_UI_OK "$HOME/case.log" || true
        grep PROFILE_FIELDS "$HOME/case.log" || true
        if [ "${JC_CHECK_SESSIONS:-}" = 1 ] && [ "$1" = return ]; then grep SESSION_OK "$HOME/case.log"; fi
        if [ "${JC_CHECK_DRAFTS:-}" = 1 ]; then grep GRANT_DRAFT_OK "$HOME/case.log"; fi
      }
      check seed "$1"
      check new "$2"
      check rollback "$1"
      check return "$2"
      touch "$HOME/upgrade-complete"
    ''',"check",*executables)
    if not (home/"upgrade-complete").is_file():
        sys.exit("Desktop exited before the upgrade sequence finished")
