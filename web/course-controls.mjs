// One CPU-based Python worker per reading window; lesson navigation leaves it warm.
import {mountRuntimeRecovery} from './runtime-recovery.mjs';
import {saveReadingState} from './experiment-state.mjs';
const key='python-foundry:runner-idle',introKey='python-foundry:runner-intro:1',choices=[5,15,30,60];
let minutes=30;try{const saved=Number(localStorage.getItem(key));if(choices.includes(saved))minutes=saved;}catch{}
let acknowledged=false;try{acknowledged=localStorage.getItem(introKey)==='1';}catch{}
let actionLabel='Run code';
let wasmBytes=null,lastRunMs=null,worker,pending,lastUsed=0,expiry,phase='Stopped',generation=0,origin;
const button=document.querySelector('#code-runner-open'),summary=document.querySelector('#runner-summary');
const availability=document.createElement('p');availability.className='lab-header-announcement';availability.setAttribute('role','status');document.body.append(availability);
const dialog=document.createElement('dialog');dialog.id='code-runner-dialog';dialog.setAttribute('aria-labelledby','runner-title');
dialog.innerHTML=`<div class="runner-heading"><h2 id="runner-title">Code runner</h2><button type="button" data-close>Close</button></div><p data-state role="status">Click Run in a lesson to start the code runner automatically.</p><dl class="runner-measures"><div><dt><abbr title="WebAssembly">WASM</abbr> memory allocated</dt><dd data-memory>0.0 MiB</dd></div><div><dt>Last run</dt><dd data-timing>No completed run</dd></div></dl><p class="runner-measure-note">Memory is the last reported Python WASM allocation, excluding other browser memory. Time includes runtime startup and execution.</p><label class="runner-timeout" for="runner-idle">Keep ready between runs<select id="runner-idle" aria-describedby="runner-idle-help">${choices.map(n=>`<option value="${n}">${n} minutes</option>`).join('')}</select></label><p class="runner-setting-note" id="runner-idle-help">Frees memory after this time without a run. Saved in this browser.</p><div class="runner-actions"><button type="button" data-start>Start code runner</button><button type="button" data-stop hidden>Free memory</button></div><p class="runner-setting-note">Stopping keeps your code, predictions, results and generated files. A run is stopped after 30 seconds.</p>`;
document.body.append(dialog);
// Runner settings are a dismissible, nonmodal panel. Keep introductions and recovery modal.
function mountRunnerPanel(button,dialog){
 dialog.classList.add('code-runner-panel');
 button.setAttribute('aria-controls',dialog.id);button.setAttribute('aria-expanded','false');
 const fit=()=>{
  if(!dialog.open)return;
  const anchor=button.getBoundingClientRect(),height=window.visualViewport?.height??innerHeight;
  // The header may scroll offscreen while settings are open. Keep the panel
  // reachable at the viewport edge, re-anchoring when the header returns.
  dialog.style.top=Math.max(8,Math.min(anchor.bottom+8,height-dialog.offsetHeight-8))+'px';
  dialog.style.left=Math.max(8,Math.min(anchor.right-dialog.offsetWidth,innerWidth-dialog.offsetWidth-8))+'px';
 };
 let returnFocus=button;
 const reveal=target=>{
  const r=target.getBoundingClientRect(),height=window.visualViewport?.height??innerHeight;
  if(r.top<0||r.bottom>height||r.left<0||r.right>innerWidth)target.scrollIntoView({block:'center',inline:'nearest',behavior:'instant'});
 };
 const close=(restore=false)=>{
  if(dialog.open)dialog.close();
  button.setAttribute('aria-expanded','false');
  if(restore){
   let target=returnFocus?.isConnected?returnFocus:button;
   target.focus({preventScroll:true});
   if(document.activeElement!==target){target=button;target.focus({preventScroll:true});}
   // Close/Escape from inside the panel must return visible keyboard focus.
   // Outside dismissal does not change the learner's scroll position.
   reveal(target);
  }
 };
 const open=()=>{if(dialog.open)return;returnFocus=document.activeElement===document.body||document.activeElement.closest('dialog:not([open])')?button:document.activeElement;dialog.show();button.setAttribute('aria-expanded','true');fit();dialog.querySelector('[data-close]').focus({preventScroll:true});};
 dialog.addEventListener('close',()=>{if(!dialog.open)button.setAttribute('aria-expanded','false');});
 document.addEventListener('pointerdown',event=>{if(dialog.open&&!dialog.contains(event.target)&&!button.contains(event.target))close();});
 document.addEventListener('keydown',event=>{if(event.key==='Escape'&&dialog.open&&!document.querySelector('dialog:modal')){event.preventDefault();close(dialog.contains(document.activeElement));}});
 addEventListener('resize',fit);addEventListener('scroll',fit,{passive:true});
 // The in-app router uses history.pushState, which does not fire hashchange.
 // It owns destination heading focus; closing settings must not restore focus.
 addEventListener('python-foundry:route',()=>close());addEventListener('hashchange',()=>close());
 if(typeof ResizeObserver==='function')new ResizeObserver(fit).observe(dialog);
 return {open,close,reveal,toggle:()=>dialog.open?close(true):open()};
}
const panel=mountRunnerPanel(button,dialog);
const intro=document.createElement('dialog');intro.id='runner-intro';intro.setAttribute('aria-labelledby','runner-intro-title');intro.innerHTML='<h2 id="runner-intro-title">Code runs on your device</h2><p>Python and your Python program use this device’s CPU and memory. The runner stays ready between lessons to make later runs faster.</p><p data-time></p><p>Use <strong>Code runner</strong> in the header to change the time or free memory sooner. Your code, predictions, results and generated files are kept.</p><button type="button" class="primary" data-back>Continue run</button><button type="button" data-settings>Runner settings</button>';document.body.append(intro);
const recovery=mountRuntimeRecovery({save:saveReadingState,beforeOpen(){
 const active=document.activeElement,fromPanel=dialog.open&&dialog.contains(active),focus=intro.open?origin:fromPanel?button:active;
 if(intro.open)intro.close('cancel');panel.close();if(fromPanel)panel.reveal(button);return focus;
 },runLabel:()=>actionLabel});
export const runtimeRecovery=recovery;
function state(value){phase=value;summary.textContent=value;
 const category=value==='Ready'?'ready':value==='Could not start'?'unavailable':worker||pending?'busy':'neutral';
 if(button.dataset.runnerStatus!==category){const label={ready:'ready',busy:'busy',neutral:'not initialised',unavailable:'unavailable'}[category];button.dataset.runnerStatus=category;button.setAttribute('aria-label','Code runner: '+label);button.title='Code runner: '+label;availability.textContent='Code runner: '+label;}
 window.dispatchEvent(new CustomEvent('code-runner-state',{detail:value}));dialog.querySelector('[data-state]').textContent=value==='Stopped'?'Click Run in a lesson to start the code runner automatically.':value;const start=dialog.querySelector('[data-start]'),stop=dialog.querySelector('[data-stop]');
 const next=worker?stop:start,previous=worker?start:stop;
 next.hidden=false;stop.textContent=pending?(pending.preparing?'Stop startup':'Stop run'):'Free memory';
 if(dialog.open&&document.activeElement===previous)next.focus();
 previous.hidden=true;dialog.querySelector('[data-memory]').textContent=!worker?'0.0 MiB':(wasmBytes==null?'Unavailable':(wasmBytes/1048576).toFixed(1)+' MiB');dialog.querySelector('[data-timing]').textContent=lastRunMs==null?'No completed run':(lastRunMs/1000).toFixed(1)+' s';}
function touch(){lastUsed=Date.now();clearTimeout(expiry);if(worker&&!pending)expiry=setTimeout(checkIdle,minutes*60000);}
function checkIdle(){if(worker&&!pending&&Date.now()-lastUsed>=minutes*60000)stopRunner('Stopped after inactivity');else if(worker&&!pending)expiry=setTimeout(checkIdle,Math.max(10,minutes*60000-(Date.now()-lastUsed)));}
export function stopRunner(message='Stopped'){
 if(intro.open)intro.close('cancel');
 const job=pending;pending=null;generation++;clearTimeout(expiry);if(job)clearTimeout(job.timer);worker?.terminate();worker=null;wasmBytes=null;state(message);job?.callback({type:'cancelled',message});
}
function failure(data){const job=pending;pending=null;clearTimeout(expiry);clearTimeout(job?.timer);worker?.terminate();worker=null;wasmBytes=null;state('Could not start');job?.callback(data);recovery.open();}
function createWorker(){
 if(worker)return;worker=new Worker(new URL('./worker.js',import.meta.url),{type:'module'});const instance=worker;
 worker.onerror=event=>{if(worker!==instance)return;event.preventDefault();failure({type:'error',startup:true,message:event.message||'Python worker could not start.'});};
 worker.onmessage=({data})=>{
  if(worker!==instance)return;const job=pending;if(!job)return;
  if(data.type==='status'){
   state(data.stage==='loading'?'Starting':'Running');
   if(data.stage==='running'){clearTimeout(job.timer);job.timer=setTimeout(()=>stopRunner('Run stopped after 30 seconds.'),30000);}
   job.callback(data);return;
  }
  if(data.type==='output'){job.callback(data);return;}
  if(Number.isFinite(data.wasmBytes))wasmBytes=data.wasmBytes;
  if(data.startup||data.runtimeLoad){failure(data);return;}
  if(data.type==='done'&&data.result?.ok&&!job.preparing)lastRunMs=performance.now()-job.started;pending=null;clearTimeout(job.timer);state('Ready');touch();job.callback(data);
 };
}
function begin(data,callback){
 if(pending)throw Error('Another program is running. Stop it before starting another run.');
 clearTimeout(expiry);
 // Own the operation before Worker construction or posting, which can fail synchronously.
 pending={callback,preparing:data.type==='prepare',started:performance.now(),timer:setTimeout(()=>failure({type:'error',startup:true,text:'Python startup did not finish within two minutes. Check your connection and retry.'}),120000)};
 try{createWorker();state('Starting');worker.postMessage(data);}
 catch(error){failure({type:'error',startup:true,text:error.message});}
}
export async function execute(data,callback){
 if(pending)throw Error('Another program is running. Stop it before starting another run.');actionLabel=data.actionLabel||'Run code';

 if(!worker&&!acknowledged){
  origin=document.activeElement;intro.querySelector('[data-time]').textContent=`It stops after ${minutes} minutes without a run.`;
  intro.showModal();
  return new Promise(resolve=>{
   const continueRun=()=>{intro.removeEventListener('close',continueRun);if(intro.returnValue==='cancel'){callback({type:'cancelled',message:'Run cancelled.'});resolve();return;}acknowledged=true;try{localStorage.setItem(introKey,'1');}catch{}begin(data,callback);resolve();};intro.returnValue='';intro.addEventListener('close',continueRun,{once:true});
  });
 }
 begin(data,callback);
}
button.onclick=()=>{origin=button;panel.toggle();};
dialog.querySelector('[data-close]').onclick=()=>panel.close(true);
dialog.querySelector('[data-start]').onclick=()=>{
 actionLabel='Start runner in Code runner';acknowledged=true;try{localStorage.setItem(introKey,'1');}catch{}
 try{begin({type:'prepare'},()=>{});}catch(error){dialog.querySelector('[data-state]').textContent=error.message;}
};
dialog.querySelector('[data-stop]').onclick=()=>stopRunner();
dialog.querySelector('#runner-idle').value=String(minutes);
dialog.querySelector('#runner-idle').onchange=event=>{minutes=Number(event.target.value);try{localStorage.setItem(key,String(minutes));dialog.querySelector('#runner-idle-help').textContent='Frees memory after this time without a run. Saved in this browser.';}catch{dialog.querySelector('#runner-idle-help').textContent='Applies to this tab. The browser could not save this setting.';}if(worker&&!pending)checkIdle();};
intro.addEventListener('cancel',event=>{event.preventDefault();intro.close('cancel');origin?.focus();});intro.querySelector('[data-back]').onclick=()=>intro.close('run');intro.querySelector('[data-settings]').onclick=()=>{intro.close('cancel');panel.open();};
document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='visible')checkIdle();});
addEventListener('pagehide',()=>stopRunner());
const theme=document.querySelector('#theme');
function themeLabel(){theme.textContent=document.documentElement.dataset.theme==='dark'?'Light theme':'Dark theme';}themeLabel();
theme.onclick=()=>{document.documentElement.dataset.theme=document.documentElement.dataset.theme==='dark'?'light':'dark';try{localStorage.setItem('python-foundry-theme',document.documentElement.dataset.theme);}catch{}themeLabel();};
state('Stopped');
export const runnerBusy=()=>!!pending||intro.open;
// Observable identity is useful for verifying warm reuse without exposing memory claims.
export const runnerIdentity=()=>({generation,ready:!!worker&&!pending,state:phase});
