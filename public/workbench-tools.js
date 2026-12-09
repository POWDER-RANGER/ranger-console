const recipes=Object.freeze({
  evidence:'Lead with material findings, cite the exact supplied source, then distinguish verified facts, inferences, and gaps.',
  diagnose:'State the observed symptom, isolate layers one at a time, and propose reversible checks. Do not pretend to execute a check.',
  plan:'Start with the outcome and constraints; sequence the next three actions with dependencies and observable acceptance criteria.',
  compare:'Compare options against the same criteria, call out unknowns, and recommend one with the deciding tradeoff.',
  draft:'Write for the stated audience; use supplied facts and mark missing details rather than inventing them.',
  extract:'Use the requested fields and types, keep source attribution, and use null or an explicit unknown for unsupported values.',
  review:'Rank issues by impact, cite evidence, separate confirmed defects from hypotheses, and give a focused next step.',
  handoff:'Capture current state, verified work, blockers, owner, and the next reversible action in a short handoff.'
});
const tool=(name,description,properties={},required=[])=>({
  type:'function',function:{name,description,parameters:{type:'object',properties,required,additionalProperties:false}}
});
export const workbenchTools=[
  tool('read_workbench_skill','Load a short method for this task only when useful. Choose evidence, diagnose, plan, compare, draft, extract, review, or handoff.',{
    skill:{type:'string',enum:Object.keys(recipes)}
  },['skill']),
  tool('get_windows_health','Read current CPU, RAM, disk, and uptime for this local Windows host. Use for local resource and performance questions.'),
  tool('get_vm_status','Read the enrolled VM state, guest readiness, and the last recovery outcome. Does not inspect the guest screen or change anything.'),
  tool('list_local_models','Read names and sizes of installed local models for model selection or capacity questions. Does not load any model.')
];
const onlyNumber=x=>Number.isFinite(x)?x:null;
const onlyString=(x,n=80)=>typeof x==='string'?x.slice(0,n):null;
export async function runWorkbenchTool(name,args,api,signal){
  if(!args||typeof args!=='object'||Array.isArray(args))return {error:'Invalid tool arguments.'};
  const keys=Object.keys(args);
  if(name==='read_workbench_skill'){
    if(keys.length!==1||!Object.hasOwn(recipes,args.skill))return {error:'Unknown Workbench skill.'};
    return {skill:args.skill,method:recipes[args.skill]};
  }
  if(keys.length)return {error:'This read-only tool accepts no arguments.'};
  try{
    if(signal?.aborted)throw signal.reason;
    const requestSignal=signal?AbortSignal.any([signal,AbortSignal.timeout(5500)]):AbortSignal.timeout(5500);
    if(name==='get_windows_health'){
      const h=await api('/api/msi-health',null,requestSignal);
      return {state:onlyString(h.state),cpuPercent:onlyNumber(h.cpuPercent),freeRamGiB:onlyNumber(h.memory?.availableGiB),
        totalRamGiB:onlyNumber(h.memory?.totalGiB),freeSystemDiskGiB:onlyNumber(h.disk?.availableGiB),uptimeSeconds:onlyNumber(h.uptimeSeconds)};
    }
    if(name==='get_vm_status'){
      const v=await api('/api/kali-status',null,requestSignal);
      return {state:onlyString(v.state),guestBoot:onlyString(v.guestBoot),recovery:onlyString(v.recovery),startBlock:onlyString(v.startBlock),
        memoryMiB:onlyNumber(v.memoryMiB),checkedAt:onlyString(v.checkedAt)};
    }
    if(name==='list_local_models'){
      const m=await api('/api/tags',null,requestSignal);
      return {models:Array.isArray(m.models)?m.models.slice(0,12).map(x=>({name:onlyString(x?.name),bytes:onlyNumber(x?.size)})):[]};
    }
  }catch{
    if(signal?.aborted)throw signal.reason;
    return {error:'The local read-only data source is unavailable.'};
  }
  return {error:'Unknown Workbench tool.'};
}
export function isTaskSubmitKey(event){
  return event.key==='Enter'&&!event.shiftKey&&!event.altKey&&!event.ctrlKey&&!event.metaKey&&!event.isComposing&&event.keyCode!==229&&!event.repeat;
}
