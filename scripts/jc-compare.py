"""Compare two built trees with identical harnesses and private synthetic profiles."""
import hashlib
import json
import os
from pathlib import Path
import statistics
import subprocess
import sys

if len(sys.argv) != 3 or not __debug__:
    sys.exit("Usage: python3 scripts/jc-compare.py PHASE2_ROOT OUTPUT.json")
base = Path(__file__).resolve().parents[1]
os.chdir(base)
os.environ["PATH"] = str(base/"node_modules/.bin") + ":" + os.environ["PATH"]
output = Path(sys.argv[2])
if output.exists():
    sys.exit("Choose a new report path to preserve prior results")

def sha(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()

def collect(command, prefix):
    proc = subprocess.run(command, check=True, capture_output=True, text=True, timeout=120)
    lines = [line.removeprefix(prefix) for line in proc.stdout.splitlines() if line.startswith(prefix)]
    if len(lines) != 3:
        sys.exit("Incomplete three-run comparison")
    return [json.loads(line) for line in lines]

def measure(path, condition):
    version = json.loads((path/"package.json").read_text())["version"]
    assert version == "1.3.25-jc." + condition[-1]
    inputs = ["package.json","bun.lock","electron/main.mjs","electron/dist/engine.mjs",
              "engine/database.ts","engine/media-cache.ts","dist/index.html"]
    inputs.extend(str(f.relative_to(path)) for f in sorted((path/"dist/assets").glob("index-*.js")))
    hashes = {name:sha(path/name) for name in inputs}
    print("Measuring",condition,version,flush=True)
    desktop = collect([sys.executable,"scripts/jc-bench.py",str(path)], "")
    chat = collect(["sh","scripts/jc-chat-bench.sh",str(path)], "JC_CHAT=")
    storage = collect(["bun","scripts/jc-storage-bench.ts",str(path)], "JC_STORAGE=")
    assert all(x["encrypted"] == (condition=="phase3") for x in storage)
    return dict(version=version,inputs=hashes,runs=[
        dict(id=f"RUN-20261215-03-offline-{condition}-r{i+1:02d}",desktop=d,chat=c,storage=s)
        for i,(d,c,s) in enumerate(zip(desktop,chat,storage))])

def summarize(group):
    def middle(fn):
        return statistics.median(fn(x) for x in group["runs"])
    metrics = {}
    for section,fields in (("desktop",["readyMs","workerMs","cpuPercent","rssMiB"]),
                           ("chat",["switchMs","inputMs","sendMs","receiveMs","fps"]),
                           ("storage",["upgradeMs","restartMs"])):
        for key in fields:
            metrics[key] = middle(lambda r:r[section][key])
    for key in ("search","read","insert","preview"):
        metrics[key+"Ms"] = middle(lambda r:r["storage"][key]["medianMs"])
    return metrics

baseline = measure(Path(sys.argv[1]).resolve(),"phase2")
candidate = measure(base,"phase3")
before, after = summarize(baseline), summarize(candidate)
limits = dict(readyMs=3000,workerMs=3000,cpuPercent=2,rssMiB=round(before["rssMiB"]*1.1,2),
              switchMs=150,inputMs=50,sendMs=100,receiveMs=200)
checks = {k:after[k] <= threshold for k,threshold in limits.items()}
checks["fps"] = after["fps"] >= 55
report = dict(study="STUDY-LINEY-003",experiment="EXP-20261215-03-offline",
              evaluation="EVAL-20261215-03-phase2",dataset="DATA-LINEY-synthetic-v1",
              owner="Liney JC",environment="Ubuntu 24.04 x86_64, Xvfb, no LINE account",
              question="Does local encryption preserve the Phase 2 desktop budgets?",
              execution_status="completed",runtime_validity="offline synthetic fixtures only",
              gate_outcome="pass" if all(checks.values()) else "fail",decision="private preview only",
              baseline=baseline,candidate=candidate,median={"phase2":before,"phase3":after},
              maxAllowed=limits,minFps=55,checks=checks,
              harness={f:sha(Path("scripts")/f) for f in ["jc-bench.py","jc-chat-bench.mjs",
                                                          "jc-chat-bench.sh","jc-storage-bench.ts","jc-compare.py"]})
output.write_text(json.dumps(report,indent=2)+"\n")
print(report["median"],report["gate_outcome"])
sys.exit(0 if all(checks.values()) else 1)
