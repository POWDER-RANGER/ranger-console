const h = new URLSearchParams(location.hash.slice(1));
const key = 'qwen-workbench-window-lease';
const incoming = h.get('qwen-lease');
if (incoming && /^[a-f0-9]{64}$/.test(incoming)) {
  sessionStorage.setItem(key,incoming);
  h.delete('qwen-lease');
  history.replaceState(history.state,'',location.pathname+location.search+(h.size?'#'+h:''));
}
const token = sessionStorage.getItem(key);
const id = crypto.randomUUID();
const emit = (type,keepalive=false) => {
  if (token) fetch('/__lifecycle/'+type,{method:'POST',keepalive,
    headers:{'X-Workbench-Lease':token,'X-Workbench-Window':id}}).catch(()=>{});
};
if (token) {
  emit('ping');
  setInterval(()=>emit('ping'),10000);
  addEventListener('pageshow',()=>emit('ping'));
  addEventListener('pagehide',()=>emit('close',true));
}
