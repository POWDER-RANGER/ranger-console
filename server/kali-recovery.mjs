import {setTimeout as wait} from 'node:timers/promises';
export function createCleanRecovery({inspect,signal,isStarting,pause=wait,polls=20,interval=2000}){
  let phase='idle',busy=false;
  return {
    get busy(){return busy;},
    get phase(){return phase;},
    startBlock(state){
      if(busy)return 'shutdown_pending';
      if(['timed_out','failed','stopped_uncleanly','ready'].includes(phase)&&state!=='poweroff')return 'clean_shutdown_not_confirmed';
      return null;
    },
    noteStart(){if(['timed_out','failed','stopped_uncleanly','ready'].includes(phase))phase='retry_used';},
    async request(){
      if(busy||isStarting())return {ok:false,reason:'vm_busy'};
      busy=true;
      try{
        if((await inspect()).state!=='running'||isStarting()){busy=false;return {ok:false,reason:'vm_not_running'};}
        phase='waiting';
        await signal();
      }catch{phase='failed';busy=false;return {ok:false,reason:'shutdown_request_failed'};}
      void (async()=>{
        try{
          for(let i=0;i<polls;i++){
            const {state}=await inspect();
            if(state==='poweroff'){phase='ready';return;}
            if(state==='aborted'||state==='saved'){phase='stopped_uncleanly';return;}
            if(i+1<polls)await pause(interval);
          }
          phase='timed_out';
        }catch{phase='failed';}finally{busy=false;}
      })();
      return {ok:true,pending:true};
    },
  };
}
