import assert from "node:assert/strict";
import {test} from "node:test";
import {targetArgs,treeRows,SessionManagement} from "../src/session-management.ts";
import type {ExtensionAPI,ExtensionContext,ExtensionCommandContext} from "@earendil-works/pi-coding-agent";
test("targets are scoped to the current session and reject paths and unknown keys",()=>{
  assert.deepEqual(targetArgs('{"sessionId":"s","target":"entry"}',"session_fork","s"),{sessionId:"s",target:"entry"});
  for(const raw of ['{"sessionId":"old","target":"e"}','{"sessionId":"s","target":"../x"}','{"sessionId":"s","target":"e","extra":true}'])assert.throws(()=>targetArgs(raw,"session_resume","s"));
  assert.throws(()=>targetArgs('{"sessionId":"s","target":"e"}',"session_close","s"));
});
test("tree reports branches and fork eligibility without recursion",()=>{
  const entries=[{id:"a",parentId:null,type:"message",message:{role:"user",content:"A"}},{id:"b",parentId:"a",type:"message",message:{role:"assistant",content:"B"}},{id:"c",parentId:"a",type:"message",message:{role:"user",content:"C"}}];
  const tree=treeRows(entries,"c",0);
  assert.deepEqual(tree.rows.map(r=>[r.id,r.depth,r.active,r.leaf,r.forkable]),[["a",0,true,false,true],["b",1,false,false,false],["c",1,true,true,true]]);
});
test("lifecycle dispatch uses an unguessable one-use ticket and owner context",async()=>{
  let dispatched="";let calls=0;
  const pi={getCommands:()=>[{name:"gentle-session-bridge",source:"extension"}],sendUserMessage:(s:string)=>{dispatched=s;}};
  const ctx={cwd:process.cwd(),isIdle:()=>true,hasPendingMessages:()=>false,isProjectTrusted:()=>true,sessionManager:{getSessionId:()=>"s"},newSession:async()=>{calls++;return {cancelled:false}}};
  const manager=new SessionManagement(pi as unknown as ExtensionAPI,()=>ctx as unknown as ExtensionContext,()=>true,()=>new Set());
  try {
    await manager.perform("session_new",'{"sessionId":"s"}');
    assert.equal(await manager.dispatch("wrong",ctx as unknown as ExtensionCommandContext),false);
    assert.equal(manager.pending,true);
    await new Promise(r=>setTimeout(r,180));
    assert.match(dispatched,/^\/gentle-session-bridge dispatch-/);
    const token=dispatched.split("dispatch-")[1]!;
    assert.equal(await manager.dispatch(token,ctx as unknown as ExtensionCommandContext),true);
    assert.equal(await manager.dispatch(token,ctx as unknown as ExtensionCommandContext),false);
    assert.equal(calls,1);assert.equal(manager.latest?.status,"completed");
  }finally{manager.dispose();}
});
test("disabled controller cancels queued operations before dispatch",async()=>{
  let enabled=true;let sent=0;
  const pi={getCommands:()=>[{name:"gentle-session-bridge",source:"extension"}],sendUserMessage:()=>{sent++;}};
  const ctx={isIdle:()=>true,hasPendingMessages:()=>false,sessionManager:{getSessionId:()=>"s"}};
  const manager=new SessionManagement(pi as unknown as ExtensionAPI,()=>ctx as unknown as ExtensionContext,()=>enabled,()=>new Set());
  try {await manager.perform("session_new",'{"sessionId":"s"}');enabled=false;await new Promise(r=>setTimeout(r,180));assert.equal(sent,0);assert.equal(manager.latest?.status,"cancelled");}finally{manager.dispose();}
});

test("session history exposes only page metadata and blocks already active sessions",async()=>{
  const files=Array.from({length:45},(_,i)=>({id:"saved-"+i,path:"/private/session-"+i+".jsonl",cwd:"/project",modified:new Date("2026-01-01"),messageCount:1,firstMessage:"Hello"}));
  const pi={getCommands:()=>[{name:"gentle-session-bridge",source:"extension"}],sendUserMessage:()=>{}};
  const ctx={cwd:"/project",sessionManager:{getSessionId:()=>"s",getSessionDir:()=>"/private"}};
  const manager=new SessionManagement(pi as unknown as ExtensionAPI,()=>ctx as unknown as ExtensionContext,()=>true,()=>new Set(["saved-41"]),async()=>files);
  try {
    const result=await manager.read("session_history",'{"offset":40}') as {rows:{id:string;active:boolean}[];total:number};
    assert.equal(result.total,45);assert.equal(result.rows.length,5);assert.equal(result.rows[1]?.active,true);
    assert.ok(!JSON.stringify(result).includes("/private"));
    await assert.rejects(manager.perform("session_resume",'{"sessionId":"s","target":"saved-41"}'),/already active/);
  }finally{manager.dispose();}
});
test("tree pagination and active branches remain consistent",()=>{
  const entries=Array.from({length:45},(_,i)=>({id:"e"+i,parentId:i===0?null:"e"+(i-1),type:"message",message:{role:"user",content:"x"}}));
  const result=treeRows(entries,"e44",40);
  assert.equal(result.total,45);assert.equal(result.rows.length,5);assert.equal(result.rows[0]?.depth,40);assert.equal(result.rows[4]?.leaf,true);
});
