// Real release bytes and actual offline execution: a failed newer release save must
// not misrepresent the still-verified older release's availability.
const {chromium}=require('playwright'),{start}=require('./server.cjs'),assert=require('node:assert/strict'),fs=require('node:fs/promises'),os=require('node:os'),path=require('node:path');
(async()=>{
 const dir=await fs.mkdtemp(path.join(os.tmpdir(),'python-prior-copy-')),{buildOffline}=await import('../scripts/offline.mjs');
 const fixture=async label=>{
  const root=path.join(dir,label),source=path.resolve('dist');
  await fs.cp(source,root,{recursive:true,filter:file=>!['releases','sw.js','release.json'].includes(path.relative(source,file).split(path.sep)[0])});
  const html=await fs.readFile('web/index.html','utf8');await fs.writeFile(root+'/index.html',html.replace('</head>',`<!-- ${label} --></head>`));
  return {root,release:await buildOffline(root,{commit:label.repeat(40),date:'2026-11-23'})};
 };
 const a=await fixture('a'),b=await fixture('b');await fs.cp(a.root+'/releases/'+a.release.id,b.root+'/releases/'+a.release.id,{recursive:true});
 const current=dir+'/current';await fs.symlink(a.root,current);
 const corrupt=new Set(),blocked=new Set(),{server,url}=await start({root:current,corrupt,blocked}),browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||(require('node:fs').existsSync('/usr/bin/chromium')?'/usr/bin/chromium':chromium.executablePath()),headless:true});
 const evidence='test-results/header-status';await fs.mkdir(evidence,{recursive:true});
 try{
  const context=await browser.newContext({viewport:{width:390,height:900}});await context.addInitScript(()=>localStorage.setItem('python-foundry:runner-intro:1','1'));
  const p=await context.newPage();await p.goto(url+'?lesson=first-program');await p.waitForFunction(()=>!!window.pythonApp);
  await p.locator('#app-status-open').click();await p.locator('#download-update').click();await p.waitForFunction(()=>document.querySelector('#app-status-open .lab-header-badge')?.dataset.badge==='ready',null,{timeout:120000});await p.locator('#app-status-close').click();
  await fs.unlink(current);await fs.symlink(b.root,current);
  const newer=await context.newPage();await newer.goto(url+'?lesson=first-program');await newer.waitForFunction(id=>document.querySelector('meta[name=gpu-release]')?.content===id,b.release.id,{timeout:60000});
  await newer.locator('#app-status-open').click();
  const prior=async()=>{await newer.waitForFunction(()=>document.querySelector('#offline-status').textContent.includes('A different version is saved and ready to use offline.')&&document.querySelector('#app-status-open .lab-header-badge')?.dataset.badge==='ready',null,{timeout:60000});assert.match(await newer.locator('#app-status-open').getAttribute('aria-label'),/Different version saved offline/);};
  await prior();await newer.screenshot({path:evidence+'/prior-version-ready.png'});
  blocked.add('/releases/'+b.release.id+'/downloads/algorithmic-cost.zip');await newer.locator('#download-update').click();
  await newer.waitForFunction(()=>document.querySelector('#app-status-open .lab-header-badge')?.dataset.badge==='ready'&&/Different version saved offline.*paused/i.test(document.querySelector('#app-status-open').getAttribute('aria-label')),null,{timeout:120000});
  await newer.screenshot({path:evidence+'/prior-version-paused-update.png'});
  await newer.locator('#cancel-download').click();
  await newer.waitForFunction(()=>document.querySelector('#app-status-open .lab-header-badge')?.dataset.badge==='ready'&&!/paused/i.test(document.querySelector('#app-status-open').getAttribute('aria-label')),null,{timeout:120000});
  blocked.clear();corrupt.add('/releases/'+b.release.id+'/downloads/algorithmic-cost.zip');await newer.locator('#download-update').click();
  await newer.waitForFunction(()=>document.querySelector('#app-status-error').textContent.includes('did not match the release')&&!document.querySelector('#download-update').disabled,null,{timeout:60000});
  await prior();await newer.screenshot({path:evidence+'/prior-version-failed-update.png'});
  await context.setOffline(true);const old=await context.newPage();await old.goto(url+'?lesson=first-program');await old.waitForFunction(id=>document.querySelector('meta[name=gpu-release]')?.content===id&&window.pythonApp,a.release.id,{timeout:60000});
  await old.locator('#source-editor .cm-content').fill('print("prior verified A")');await old.locator('#run').click();await old.waitForFunction(()=>!pythonApp.busy(),null,{timeout:120000});assert.match(await old.locator('#output').textContent(),/prior verified A/);
  await old.waitForFunction(()=>document.querySelector('#app-status-open .lab-header-badge')?.dataset.badge==='ready');await old.screenshot({path:evidence+'/prior-version-cold-offline.png'});
  await context.close();
  corrupt.clear();await fs.unlink(current);await fs.symlink(a.root,current);
  const pendingContext=await browser.newContext({viewport:{width:390,height:900}}),staged=await pendingContext.newPage();
  await staged.goto(url+'?lesson=first-program');await staged.waitForFunction(id=>document.querySelector('meta[name=gpu-release]')?.content===id,a.release.id);
  await staged.waitForFunction(()=>document.querySelector('#app-status-open .lab-header-badge')?.dataset.badge==='neutral');
  await fs.unlink(current);await fs.symlink(b.root,current);
  await staged.locator('#app-status-open').click();await staged.locator('#app-status-details').evaluate(el=>el.open=true);await staged.locator('#check-update').click();
  await staged.waitForFunction(()=>document.querySelector('#app-status-summary').textContent==='Update available'&&!document.querySelector('#download-update').disabled,null,{timeout:60000});
  await staged.locator('#download-update').click();await staged.locator('#restart-update').waitFor({timeout:120000});
  await staged.waitForFunction(()=>document.querySelector('#app-status-open .lab-header-badge')?.dataset.badge==='ready',null,{timeout:60000});assert.match(await staged.locator('#app-status-open').getAttribute('aria-label'),/ready after restarting/);
  await staged.screenshot({path:evidence+'/pending-verified-only.png'});await pendingContext.close();
  console.log('PASS verified pending-only copy explicitly ready after restarting');
  console.log('PASS newer B prior-copy ready, real wrong-byte update retains A readiness, fresh offline A runs actual Python');
 }finally{await browser.close();await new Promise(resolve=>server.close(resolve));await fs.rm(dir,{recursive:true,force:true});}
})().catch(e=>{console.error(e);process.exitCode=1});
