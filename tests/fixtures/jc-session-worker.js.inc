// Inserted by jc-upgrade-check.py in a disposable, unpacked copy only.
if (method === "jc.internal.fixture" && process.env.JC_STEP==="return" && process.env.LINEY_DISABLE_AUTO_RESTORE==="1") {
  const chatId = "u"+"a".repeat(32), self = "u"+"c".repeat(32);
  const row = {from:chatId,to:self,toType:"USER",createdTime:1700000000000,contentType:0,text:"SYNTHETIC_FIXTURE"};
  try {
    if (request.params.step==="seed") {
      if (client || toolSessions.active || store.persistenceMode!=="wallet") throw Error("Unsafe fixture");
      client={base:{profile:{mid:self}},loads:0,ordinary:[],forbidden:[]};
      listenerAbort=new AbortController();
      pushHealthy=true;
      globalThis.fetch=async()=>{client.forbidden.push('fetch');throw Error("Offline")};
      for (const k of Object.keys(LineJsAdapter)) {
        if (typeof LineJsAdapter[k]==="function" && /fetch|send|download|markRead|readMessage|request|history|recentMessage/i.test(k))
          LineJsAdapter[k]=()=>{client.forbidden.push([auditMethod.getStore(),k]);throw Error("Offline")};
      }
      const picture=()=>new Blob([Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAUAAAAECAIAAADJUWIXAAAAEElEQVR4nGNITEpGRgwk8gHfNhb5TovIgAAAAABJRU5ErkJggg==","base64")],{type:"image/png"});
      LineJsAdapter.downloadMediaByE2EE=async()=>{client.loads++;return picture()};
      LineJsAdapter.downloadMessageData=async(_,args)=>{
        client.ordinary.push(auditMethod.getStore()+"/"+args.messageId);
        return picture();
      };
      LineJsAdapter.decryptE2EEMessage=async(_,message)=>message;
      for(const [name,fn] of Object.entries(LineJsAdapter)) {
        if (typeof fn!=="function") continue;
        LineJsAdapter[name]=function(...args) {
          if(auditMethod.getStore()==="jc.internal.session")client.forbidden.push(["jc.internal.session",name]);
          return fn.apply(this,args);
        };
      }
      talkSenderCache.set(chatId,{id:chatId,name:"Fixture"});
      markTalkSenderProfileChecked(chatId);
      database.upsertChat(ACCOUNT_ID,{id:chatId,name:"Fixture",kind:"dm",unread:0,lastMessageTime:1});
      const photo={...row,id:"880",text:"",contentType:1,chunks:["fixture"]};
      database.upsertMessage(ACCOUNT_ID,{id:"880",kind:"dm",chatId,raw:photo,isMine:false,senderId:chatId,
        createdTime:photo.createdTime,contentType:1,text:""});
    }
    if (request.params.step==="offline" || request.params.step==="polling" || request.params.step==="push") {
      pushHealthy=request.params.step==="push";
      talkPollObserved=request.params.step==="polling";
    }
    if (request.params.step==="control")
      await handleTalkOperation(client,{type:26,message:{...row,contentType:1,id:"879",createdTime:1}});
    if (request.params.step==="arrival") {
      const msg={...row,id:"881"};
      await handleTalkOperation(client,{type:26,message:msg});
      await handleTalkOperation(client,{type:26,message:msg});
      await handleTalkOperation(client,{type:159,message:{...row,id:"882"}});
      persistLiveMessage(chatId,"dm",{...row,id:"883",raw:{...row,id:"883"},isMine:false});
      await handleTalkOperation(client,{type:25,message:{...row,from:self,to:chatId,id:"884"}});
      await handleTalkOperation(client,{type:26,message:{...row,contentType:1,id:"885",createdTime:1}});
    }
    if (request.params.step==="rollback") {
      // Abort only this synthetic insert on this disposable SQLite connection.
      database.db.exec("CREATE TEMP TRIGGER reject_fixture BEFORE INSERT ON messages WHEN NEW.id='886' BEGIN SELECT RAISE(ABORT,'fixture rollback'); END");
      try {
        await handleTalkOperation(client,{type:26,message:{...row,id:"886"}});
      } finally {
        database.db.exec("DROP TRIGGER reject_fixture");
      }
      if(database.getMessage(ACCOUNT_ID,chatId,"886") || toolSessions.active)
        throw Error("Rejected commit remained visible or watch stayed active");
    }
    const result={chatId,loads:client.loads,ordinary:client.ordinary,forbidden:client.forbidden,active:toolSessions.active,
      pending:database.stats(ACCOUNT_ID).pending,unread:database.preview(ACCOUNT_ID,chatId).unread};
    emit({id,ok:true,result});
  } catch(err) {emit({id,ok:false,error:{message:"Fixture error "+err.message}})}
  return;
}
