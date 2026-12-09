import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {spawn} from 'node:child_process';
import {readFile,mkdtemp,rm} from 'node:fs/promises';
import {existsSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {setTimeout as wait} from 'node:timers/promises';
const root=new URL('../public/',import.meta.url),seen=[];
const edge=[process.env['ProgramFiles(x86)'],process.env.ProgramFiles].filter(Boolean).map(p=>join(p,'Microsoft','Edge','Application','msedge.exe')).find(existsSync);
if(!edge){console.log('SKIP: Microsoft Edge not installed; browser regression requires the MSI.');process.exit(0);}
const dir=await mkdtemp(join(tmpdir(),'ranger-console-browser-'));
const staticFiles=new Set(['/','/engine.js','/app.js','/lifecycle.js','/kali-panel.js','/style.css','/workbench-tools.js','/model-routing.js','/ranger-avatar.png']);
const server=createServer(async(req,res)=>{
 const path=new URL(req.url,'http://127.0.0.1').pathname;
 function send(data){res.setHeader('Content-Type','application/json');res.end(JSON.stringify(data));}
 if(path==='/api/tags')return send({models:[{name:'fixture-local:1b',size:100}]});
 if(path==='/api/show')return send({capabilities:['completion','tools'],parameters:'num_ctx 8192'});
 if(path==='/api/msi-health')return send({state:'available',cpuPercent:20,memory:{availableGiB:4,totalGiB:16}});
 if(path==='/api/kali-status')return send({state:'running',guestBoot:'unconfirmed',startBlock:'not_stopped'});
 if(path==='/api/chat'){
  let body='';for await(const c of req)body+=c;
  const data=JSON.parse(body);seen.push(data);
  const message=seen.length===1?{tool_calls:[{function:{name:'get_vm_status',arguments:{}}}]}:{content:'Verified browser fixture answer.'};
  res.setHeader('Content-Type','application/x-ndjson');return res.end(JSON.stringify({message,done:true})+'\n');
 }
 if(!staticFiles.has(path)){res.statusCode=404;return res.end();}
 const name=path==='/'?'index.html':path.slice(1);
 res.setHeader('Content-Type',({html:'text/html',js:'text/javascript',css:'text/css',png:'image/png'})[name.split('.').at(-1)]);
 res.end(await readFile(new URL(name,root)));
});
await new Promise(r=>server.listen(0,'127.0.0.1',r));
const url='http://127.0.0.1:'+server.address().port;
const browser=spawn(edge,['--headless','--disable-gpu','--no-first-run','--remote-debugging-port=0','--user-data-dir='+dir,url],{windowsHide:true,stdio:'ignore'});
let ws;
try{
 let port,tabs;
 for(let i=0;i<55;i++){try{port=(await readFile(join(dir,'DevToolsActivePort'),'utf8')).split(/\r?\n/)[0];tabs=await (await fetch('http://127.0.0.1:'+port+'/json/list')).json();if(tabs.some(t=>t.type==='page'))break;}catch{}await wait(100);}
 const tab=tabs?.find(t=>t.type==='page');assert.ok(tab);
 ws=new WebSocket(tab.webSocketDebuggerUrl);await new Promise((resolve,reject)=>{ws.addEventListener('open',resolve,{once:true});ws.addEventListener('error',reject,{once:true});});
 let id=0;const pending=new Map();
 ws.addEventListener('message',event=>{const j=JSON.parse(event.data);const cb=pending.get(j.id);if(cb){pending.delete(j.id);cb(j);}});
 function send(method,params){return new Promise((resolve,reject)=>{const i=++id;pending.set(i,j=>j.error?reject(Error(j.error.message)):resolve(j.result));ws.send(JSON.stringify({id:i,method,params}));});}
 async function ev(expression){const x=await send('Runtime.evaluate',{expression,returnByValue:true});if(x.exceptionDetails)throw Error(x.exceptionDetails.text);return x.result.value;}
 async function until(expr){for(let i=0;i<55;i++){if(await ev(expr))return;await wait(100);}throw Error('Timed out '+expr);}
 await until("document.title==='Ranger Console'&&document.querySelector('#model')?.value==='fixture-local:1b'");
 await until("document.querySelector('.brand-avatar')?.naturalWidth===256");
 assert.equal(await ev("document.querySelectorAll('[data-intent]').length"),4);
 assert.equal(await ev("document.querySelector('#ask-qwen-dashboard')===null"),true);
 const p=await ev("(() => {const b=document.querySelector('[data-intent=diagnose]'); b.scrollIntoView({block:'center'});const r=b.getBoundingClientRect();return [r.x+r.width/2,r.y+r.height/2]})()");
 await send('Input.dispatchMouseEvent',{type:'mousePressed',x:p[0],y:p[1],button:'left',clickCount:1});
 await send('Input.dispatchMouseEvent',{type:'mouseReleased',x:p[0],y:p[1],button:'left',clickCount:1});
 assert.match(await ev("document.querySelector('#prompt').value"),/diagnose/);
 function enter(modifiers){return send('Input.dispatchKeyEvent',{type:'keyDown',modifiers,key:'Enter',code:'Enter',windowsVirtualKeyCode:13,text:'\r',unmodifiedText:'\r'}).then(()=>send('Input.dispatchKeyEvent',{type:'keyUp',modifiers,key:'Enter',code:'Enter',windowsVirtualKeyCode:13}));}
 await enter(8);
 assert.match(await ev("document.querySelector('#prompt').value"),/\n/);
 assert.equal(seen.length,0);
 await enter(0);
 await until("document.body.innerText.includes('Verified browser fixture answer.')");
 assert.equal(seen.length,2);
 assert.equal(seen[0].model,'fixture-local:1b');
 assert.ok(seen[0].tools.some(x=>x.function.name==='get_vm_status'));
 assert.match(seen[1].messages.find(x=>x.role==='tool').content,/running/);
 console.log('Edge verified: Ranger branding/avatar, four intent buttons, Shift+Enter newline, Enter ran, model selected a read-only tool and displayed the result.');
}finally{
 ws?.close();
 browser.kill();
 server.close();
 await rm(dir,{recursive:true,force:true,maxRetries:4,retryDelay:200}).catch(()=>{});
}
