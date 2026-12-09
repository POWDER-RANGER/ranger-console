import {spawn} from 'node:child_process';
import {join} from 'node:path';
import {getConfig} from './config.mjs';
export function makeOpenKaliConsole({launch=spawn,platform=process.platform,programFiles}={}){
  const manager=programFiles===undefined?getConfig().virtualbox.manager:join(programFiles,'Oracle','VirtualBox','VirtualBox.exe');
  return async function openConsole(){
    if(platform!=='win32')return {ok:false,reason:'console_unavailable'};
    try{
      await new Promise((resolve,reject)=>{
        // With no arguments the trusted local application opens Manager only.
        // No VM start, guest keyboard/mouse, network listener, or command shell.
        const child=launch(manager,[],{detached:true,stdio:'ignore',windowsHide:false,shell:false});
        child.once('error',reject);
        child.once('spawn',()=>{child.unref();resolve();});
      });
      return {ok:true};
    }catch{return {ok:false,reason:'console_unavailable'};}
  };
}
export const openKaliConsole=makeOpenKaliConsole();
