// Run after the last upgrade, exclusively in the disposable synthetic profile.
if (action === "return") {
  const {default:assert} = await import("node:assert/strict");
  const {watch,receiveImage} = await import(path.join(process.resourcesPath,"automation/session.mjs"));
  const endpoint = path.join(stateDir,"agent-session.sock");
  const fixture = step=>requestEngine("jc.internal.fixture",{step});
  const invoke = (method,params)=>js("window.lineyDesktop.request("+JSON.stringify(method)+","+JSON.stringify(params)+")");
  // Native compositors can acknowledge show() asynchronously. The real
  // action requires a visible preview, so wait for that UI precondition.
  const visible=async()=>{
    if(win.isMinimized())win.restore();
    win.show();
    for(let i=0;i<200;i++){
      if(win.isVisible() && !win.isMinimized())return;
      await new Promise(resolve=>setTimeout(resolve,10));
    }
    throw Error("Synthetic desktop was not remapped by its compositor. Visible="+win.isVisible()+
      " minimized="+win.isMinimized()+" focused="+win.isFocused()+" renderer="+await js("document.visibilityState"));
  };
  await visible();
  const seed = await fixture("seed");
  const {chatId}=seed;
  assert.equal(seed.active,false);
  assert.equal(seed.loads,0);
  assert(!existsSync(endpoint));
  assert(!isTrustedSender({senderFrame:{url:"lineyapp://app/index.html"},sender:{mainFrame:{}}}));
  await assert.rejects(invoke("jc.internal.session",{action:"stop"}));
  await assert.rejects(invoke("session.approve",{}));
  await assert.rejects(invoke("session.prepare",{chatId,viewId:"bad",purpose:"watch",proof:"other"}));
  let nativeCount=0;
  const original = dialog.showMessageBox;
  dialog.showMessageBox=async(owner,details)=>{
    assert.equal(owner,win);
    assert.equal(details.defaultId,0);
    assert.equal(details.cancelId,0);
    assert(details.detail.includes("Fixture"));
    nativeCount++;
    return {response:1};
  };
  const confirmNormally=dialog.showMessageBox;
  const prepare=async(image)=>{
    const viewId=randomUUID();
    const purpose=image?"image":"watch";
    const prepared=await invoke("session.prepare",{chatId,viewId,purpose,...image}).catch(()=>{
      throw Error("Failed to prepare "+purpose+" · native confirmations "+nativeCount+
        " · visible "+win.isVisible()+" · minimized "+win.isMinimized()+" · previous task "+!!toolSessions.task);
    });
    const identity={viewId,generation:prepared.generation};
    assert(!existsSync(endpoint));
    await invoke("session.arm",identity);
    assert(lstatSync(endpoint).isSocket());
    const pair=async code=>assert.equal(await invoke("session.confirm",{...identity,code,language:"zh-TW"}),true);
    return {pair,prepared,identity};
  };
  const close=async()=>{
    for(let i=0;i<100 && existsSync(endpoint);i++)await new Promise(r=>setTimeout(r,10));
    assert(!existsSync(endpoint));
    assert.equal((await fixture("state")).active,false);
  };
  // No active transport, no notification lease. An observed fallback can arm,
  // and changing the room grant closes even an unconfirmed request.
  await fixture("offline");
  const watchRequest=()=>invoke("session.prepare",{chatId,viewId:randomUUID(),purpose:"watch"});
  await assert.rejects(watchRequest());
  await close();
  await fixture("polling");
  await prepare();
  await invoke("access.set",{chatId,scope:"off"});
  await close();
  await fixture("push");
  process.argv.push("--jc-disable-watch");
  try {
    await assert.rejects(watchRequest());
    await close();
  } finally {
    process.argv.pop();
  }
  const delayed=await prepare();
  dialog.showMessageBox=async()=>{
    powerMonitor.emit("suspend");
    await close();
    powerMonitor.emit("resume");
    return {response:1};
  };
  await assert.rejects(watch({
    dir:stateDir,signal:AbortSignal.timeout(4000),onPair:delayed.pair,
    onBatch:async()=>assert.fail("Late confirmation must not deliver"),
  }),{code:"UNAVAILABLE"});
  await close();
  dialog.showMessageBox=confirmNormally;
  for (const event of ["lock-screen","suspend","hide"]) {
    const {identity}=await prepare();
    if(event==="hide")win.hide();
    else powerMonitor.emit(event);
    await close();
    await assert.rejects(invoke("session.confirm",{...identity,code:"000000",language:"en"}));
    if(event==="hide")await visible();
    else powerMonitor.emit(event==="suspend"?"resume":"unlock-screen");
    assert(!existsSync(endpoint));
  }
  const waitForDesktop=async id=>{
    for(let i=0;i<100;i++){
      const {ordinary}=await fixture("state");
      if (ordinary.includes("media.preview/"+id)) return;
      await new Promise(resolve=>setTimeout(resolve,20));
    }
    throw Error("Expected the desktop media request");
  };
  await fixture("control");
  await waitForDesktop("879");
  const {pair}=await prepare();
  const abort=new AbortController();
  const delivered=[];
  await assert.rejects(watch({
    dir:stateDir,signal:abort.signal,
    onPair:async code=>{await pair(code);await fixture("arrival")},
    onBatch:async events=>{delivered.push(...events);abort.abort()},
  }),{code:"CANCELLED"});
  await close();
  assert.deepEqual(delivered,[{seq:1,type:"message.arrived"},{seq:2,type:"message.arrived"}]);
  await waitForDesktop("885");
  const before=await fixture("state");
  assert.equal(before.loads,0);
  const messageId="880";
  await assert.rejects(invoke("session.prepare",{chatId,messageId,purpose:"image",ticket:"fake",viewId:"old"}));
  const {ticket}=await invoke("media.preview",{messageId,chatId,kind:"talk",verifySource:true,fromPreview:true});
  assert(ticket);
  process.argv.push("--jc-disable-images");
  try {
    await assert.rejects(prepare({messageId,ticket}));
    await close();
  } finally {
    process.argv.pop();
  }
  const image=await prepare({messageId,ticket});
  const output=await receiveImage({dir:stateDir,signal:new AbortController().signal,onPair:image.pair});
  await close();
  assert.equal(createHash("sha256").update(output.bytes).digest("hex"),image.prepared.image.sha256);
  assert.equal(nativeCount,2);
  const after=await fixture("state");
  const other=after.forbidden.filter(([rpc,action])=>!["chats.list","friends.list"].includes(rpc) ||
    !["fetchJoinedChats","fetchUsers"].includes(action));
  assert.deepEqual(other,[]);
  assert.deepEqual(after.ordinary,["media.preview/879","media.preview/885"]);
  assert.equal(after.loads,1);
  assert.equal(after.pending,0);
  assert.equal(before.unread,after.unread);
  const fault=await prepare();
  let failure, leaked=0;
  const result=watch({
    dir:stateDir,signal:AbortSignal.timeout(8000),onPair:fault.pair,
    onProgress:({stage})=>{
      if(stage==="watching" && !failure) {
        failure=new Promise(resolve=>setTimeout(resolve,50)).then(()=>fixture("rollback"));
        failure.catch(()=>{});
      }
    },
    onBatch:async events=>{leaked+=events.length},
  });
  await assert.rejects(result,{code:"GAP",partial:false});
  assert(failure);
  assert.equal((await failure).active,false);
  assert.equal(leaked,0);
  await close();
  const next=await prepare();
  await invoke("session.stop",{viewId:next.identity.viewId});
  await close();
  dialog.showMessageBox=original;
  console.log("SESSION_OK · Worker, IPC, real socket, fallback, revoke, late confirmation, switches, failed transaction, two arrivals, one PNG, zero extra downloads");
}
