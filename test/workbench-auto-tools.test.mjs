import test from 'node:test';
import assert from 'node:assert/strict';
import {runTask} from '../public/engine.js';
import {isTaskSubmitKey,runWorkbenchTool} from '../public/workbench-tools.js';
test('Enter submits, while modifiers, IME composition and repeated keys do not',()=>{
  assert.equal(isTaskSubmitKey({key:'Enter'}),true);
  for(const x of [{key:'Escape'},{shiftKey:true},{isComposing:true},{keyCode:229},{repeat:true},{ctrlKey:true}])
    assert.equal(isTaskSubmitKey({key:'Enter',...x}),false);
});
test('Workbench tools expose only bounded reads and fixed recipes',async()=>{
  const reads=[];
  const api=async p=>{reads.push(p);return {state:'running',guestBoot:'unconfirmed',secret:'hidden'};};
  assert.equal((await runWorkbenchTool('get_vm_status',{},api)).state,'running');
  assert.equal((await runWorkbenchTool('get_vm_status',{},api)).secret,undefined);
  assert.ok((await runWorkbenchTool('get_vm_status',{target:'another'},api)).error);
  assert.ok((await runWorkbenchTool('run_command',{},api)).error);
  assert.ok((await runWorkbenchTool('read_workbench_skill',{skill:'constructor'},api)).error);
  assert.equal((await runWorkbenchTool('read_workbench_skill',{skill:'diagnose'},api)).skill,'diagnose');
  assert.deepEqual(reads,['/api/kali-status','/api/kali-status']);
});
test('a capable model chooses its own tools even without attachments; plain models get text only',async()=>{
  const initial=globalThis.fetch,requests=[],used=[];
  const cfg={model:'mock-selected',prompt:'What is the VM status?',sources:[],context:4096,maxTokens:128,keepAlive:'0',autoTools:true};
  try{
    globalThis.fetch=async(path,opts)=>{
      if(path==='/api/kali-status')return Response.json({state:'running',guestBoot:'unconfirmed'});
      assert.equal(path,'/api/chat');
      const req=JSON.parse(opts.body);
      requests.push(req);
      const message=requests.length===1?{tool_calls:[{function:{name:'get_vm_status',arguments:{}}}]}:{content:'VM is running; guest is unconfirmed.'};
      return new Response(JSON.stringify({message,done:true})+'\n');
    };
    const x=await runTask(cfg,e=>{if(e.kind==='tool')used.push(e.name);});
    assert.deepEqual(used,['get_vm_status']);assert.match(x.answer,/unconfirmed/);
    assert.ok(requests[0].tools.some(x=>x.function.name==='read_workbench_skill'));
    assert.ok(!requests[0].tools.some(x=>x.function.name==='read_source'));
    assert.equal(requests[0].model,'mock-selected');
    const reply=requests[1].messages.find(x=>x.role==='tool');assert.match(reply.content,/running/);
    await runTask({...cfg,autoTools:false},()=>{});
    assert.equal(requests[2].tools,undefined);
  }finally{globalThis.fetch=initial;}
});
