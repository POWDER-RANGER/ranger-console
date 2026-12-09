const state=document.querySelector('#kali-state');
const refresh=document.querySelector('#kali-refresh');
const stamp=document.querySelector('#kali-checked-at');
const start=document.querySelector('#kali-start');
const shutdown=document.querySelector('#kali-clean-shutdown');
const recoveryNote=document.querySelector('#kali-recovery-status');
const consoleButton=document.querySelector('#kali-open-console');
const consoleNote=document.querySelector('#kali-console-status');
const note=document.querySelector('#kali-note');
const report=document.querySelector('#msi-health');
const frame=document.querySelector('#kali-display-image');
const frameStatus=document.querySelector('#kali-display-status');
const frameToggle=document.querySelector('#kali-display-toggle');
let preview=true,frameUrl,frameBusy=false,frameGeneration=0;
function frameMessage(message){if(frameStatus.textContent!==message)frameStatus.textContent=message;}
function clearFrame(){
  frame.hidden=true;frame.removeAttribute('src');
  if(frameUrl)URL.revokeObjectURL(frameUrl);frameUrl=undefined;
}
async function refreshFrame(){
  if(frameBusy||!preview||document.hidden||!cap()||!(['running','paused'].includes(vm?.state)||vm?.starting))return;
  frameBusy=true;const generation=frameGeneration;
  try{
    const r=await fetch('/api/kali-display',{method:'POST',signal:AbortSignal.timeout(4200),
      headers:{'X-Workbench-Lease':cap()}});
    if(generation!==frameGeneration||!preview||document.hidden)return;
    if(r.status!==200){frameMessage('Waiting for Kali to produce a display…');return;}
    const blob=await r.blob();
    if(generation!==frameGeneration||!preview||document.hidden)return;
    const next=URL.createObjectURL(blob),old=frameUrl;
    frameUrl=next;frame.src=next;frame.hidden=false;
    if(old)URL.revokeObjectURL(old);
    frameMessage(vm?.state==='paused'?'VM paused · read-only preview':'Live preview · read-only');
  }catch{if(generation===frameGeneration&&preview)frameMessage('Display reconnecting…');}
  finally{frameBusy=false;}
}
function syncFrame(){
  if(!preview)return;
  if(!cap()){frameMessage('Open Workbench from its desktop shortcut to view Kali.');return;}
  if(!(['running','paused'].includes(vm?.state)||vm?.starting)){
    frameGeneration++;clearFrame();frameMessage('Start Kali here to show its desktop.');return;
  }
  void refreshFrame();
}
const cap=()=>sessionStorage.getItem('qwen-workbench-window-lease');
const labels={running:'Running',poweroff:'Powered off',paused:'Paused',saved:'Saved',
  aborted:'Stopped unexpectedly',starting:'Starting',stopping:'Stopping',
  saving:'Saving',restoring:'Restoring',teleporting:'Moving',stuck:'Stuck',unknown:'Unknown',
  unavailable:'Could not read VirtualBox status'};
const why={not_stopped:'The VM is not in a startable state.',
  another_vm_active:'Another VirtualBox VM is active. Shut it down yourself before starting Kali.',
  vm_inventory_unavailable:'Ranger Console could not verify that the VirtualBox slot is free. Refresh before starting.',
  not_enough_free_memory:'Not enough free RAM for Kali plus Windows headroom.',
  network_requires_review:'The VM network or port forwarding needs review.',
  unavailable:'VirtualBox status is unavailable.',already_starting:'Kali is already starting.',
  virtualbox_start_failed:'VirtualBox could not start Kali. Open VirtualBox to inspect the error.'};
let vm,host,poll;
function line(label,value){
  const row=document.createElement('div');
  const key=document.createElement('strong');key.textContent=label+': ';
  row.append(key,document.createTextNode(value));return row;
}
function renderHost(){
  report.replaceChildren();
  if(!host||host.state==='unavailable'){
    report.textContent='MSI health is unavailable.';return;
  }
  const fmt=x=>x?.availableGiB!=null&&x?.totalGiB!=null?x.availableGiB+' of '+x.totalGiB+' GiB free':'Unavailable';
  report.append(line('CPU',host.cpuPercent==null?'Unavailable':host.cpuPercent+'%'),
    line('RAM',fmt(host.memory)),line('System disk',fmt(host.disk)),
    line('Uptime',host.uptimeSeconds==null?'Unavailable':Math.floor(host.uptimeSeconds/60)+' min'));
}
async function update(){
  refresh.disabled=true;start.disabled=true;shutdown.disabled=true;
  try{
    const get=async path=>{const r=await fetch(path,{signal:AbortSignal.timeout(6500)});if(!r.ok)throw new Error();return r.json();};
    const results=await Promise.allSettled([get('/api/kali-status'),get('/api/msi-health')]);
    vm=results[0].status==='fulfilled'?results[0].value:null;
    host=results[1].status==='fulfilled'?results[1].value:null;
    state.textContent=vm?.guestBoot==='guest_service_up'?'Kali boot confirmed':vm&&Object.hasOwn(labels,vm.state)?labels[vm.state]:labels.unavailable;
    stamp.textContent=vm?.checkedAt?'Checked '+new Date(vm.checkedAt).toLocaleTimeString():'';
    note.textContent=!vm?why.unavailable:vm.startBlock?
      (vm.state==='running'?(vm.guestBoot==='guest_service_up'?'Kali guest services responded. The desktop preview is below.':'VirtualBox is running, but Kali boot is not yet confirmed.'):why[vm.startBlock]||'Start unavailable.'):
      cap()?'Starts Kali without a separate window after you confirm.':'Open Workbench using its desktop shortcut to enable Start.';
    if(vm?.starting && vm.state!=='running') note.textContent='VirtualBox accepted the start request. Cold startup may take a few minutes.';
    if(vm?.startFailure && !vm.starting && vm.state!=='running') note.textContent=why[vm.startFailure]||'VirtualBox could not start Kali.';
    const changing=vm?.starting||vm?.shutdownPending;
    if(changing&&!poll)poll=setInterval(()=>{if(!refresh.disabled)void update();},3000);
    if(!changing&&poll){clearInterval(poll);poll=undefined;}
    if(vm?.memoryMiB)note.textContent+=' Kali allocation: '+vm.memoryMiB+' MiB.';
    start.disabled=!vm||!!vm.startBlock||vm.starting||!cap();
    shutdown.disabled=vm?.state!=='running'||vm.starting||vm.shutdownPending||!cap();
    const cleanRetry=vm?.state==='poweroff'&&['ready','timed_out','failed','stopped_uncleanly'].includes(vm?.recovery);
    start.textContent=cleanRetry?'Start Kali once':'Start Kali';
    recoveryNote.textContent=cleanRetry?'Kali is powered off. You can start it once more. If recovery returns, stop and check the boot error.':({
      waiting:'Clean shutdown requested. Waiting for VirtualBox to confirm power off.',
      timed_out:'Kali did not confirm shutdown. No restart was attempted. Leave it running for review rather than ending the task.',
      stopped_uncleanly:'VirtualBox did not report a clean power-off. No restart was attempted.',
      failed:'Could not confirm a clean shutdown. No restart was attempted.',
      retry_used:'One manual retry was requested. If the recovery prompt returns, stop and check the boot error.'
    }[vm?.recovery]||'For a stuck boot, request a clean shutdown, wait for Powered off, then start once.');
    renderHost();
    syncFrame();
  }finally{refresh.disabled=false;}
}
if(state&&refresh&&stamp&&start&&shutdown&&recoveryNote&&consoleButton&&consoleNote&&note&&report&&frame&&frameStatus&&frameToggle){
  const enableConsole=()=>{consoleButton.disabled=!cap();};
  enableConsole();
  addEventListener('pageshow',enableConsole);
  consoleButton.addEventListener('click',async event=>{
    if(!event.isTrusted||consoleButton.disabled||!cap())return;
    consoleButton.disabled=true;
    consoleNote.textContent='Opening VirtualBox Manager…';
    try{
      const r=await fetch('/api/kali-open-console',{method:'POST',signal:AbortSignal.timeout(6000),headers:{'X-Workbench-Lease':cap()}});
      if(!r.ok)throw Error('Could not open Manager');
      consoleNote.textContent='In VirtualBox Manager, select Kali-zSecurity → Show for keyboard and mouse. Workbench has not restarted Kali.';
    }catch{consoleNote.textContent='Open VirtualBox Manager from Windows Start, then select Kali-zSecurity → Show if offered.';}
    finally{enableConsole();}
  });
  frameToggle.addEventListener('click',()=>{
    preview=!preview;frameGeneration++;frameToggle.textContent=preview?'Pause preview':'Resume preview';
    frameToggle.setAttribute('aria-pressed',String(preview));
    if(preview)syncFrame();else{clearFrame();frameMessage('Preview paused. Kali is unchanged.');}
  });
  document.addEventListener('visibilitychange',()=>{if(document.hidden){frameGeneration++;clearFrame();}else if(preview)void update();});
  setInterval(()=>{void refreshFrame();},1200);
  setInterval(()=>{if(!document.hidden&&!refresh.disabled&&!poll)void update();},8000);
  refresh.addEventListener('click',update);
  shutdown.addEventListener('click',async event=>{
    if(!event.isTrusted||shutdown.disabled||!cap()||!confirm('Request a clean shutdown of Kali-zSecurity? Save any work first. This will not force power off or restart the VM.'))return;
    shutdown.disabled=true;start.disabled=true;recoveryNote.textContent='Requesting a clean shutdown…';
    try{
      const res=await fetch('/api/kali-clean-shutdown',{method:'POST',signal:AbortSignal.timeout(10000),headers:{'X-Workbench-Lease':cap()}});
      await update();
      if(!res.ok)recoveryNote.textContent='Could not request a clean shutdown. No restart was attempted.';
    }catch{await update();recoveryNote.textContent='Shutdown could not be confirmed. Check the VM status; no restart was attempted.';}
  });
  start.addEventListener('click',async event=>{
    if(!event.isTrusted||start.disabled||!cap()||!confirm('Start Kali-zSecurity without a separate window and show its desktop here?'))return;
    start.disabled=true;note.textContent='Starting Kali in VirtualBox…';
    try{
      const res=await fetch('/api/kali-start',{method:'POST',signal:AbortSignal.timeout(26000),
        headers:{'X-Workbench-Lease':cap()}});
      const result=await res.json();
      await update();
      if(!res.ok||!result.ok)note.textContent=why[result.reason]||'Start was not authorized.';
    }catch{await update();note.textContent='Start request did not complete. Check VirtualBox before retrying.';}
  });
  update();
}

