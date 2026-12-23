'use strict';
// Compare identical, offline browser scenarios against the last deployed version.
const {execFileSync} = require('node:child_process');
const {mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync} = require('node:fs');
const {tmpdir} = require('node:os');
const {join} = require('node:path');
const {parseArgs} = require('node:util');
const {chromium} = require('playwright');

const {values:args} = parseArgs({options:{baseline:{type:'string'}, candidate:{type:'string',default:'index.html'}, output:{type:'string',default:'playback-report.json'}}});
if (!/^[a-f0-9]{7,40}$/i.test(args.baseline || '')) throw new Error('Pass --baseline with the deployed (or PR base) commit SHA.');
const sources = {
  baseline:execFileSync('git',['show',`${args.baseline}:index.html`],{encoding:'utf8'}),
  candidate:readFileSync(args.candidate,'utf8'),
};
const origin = 'https://mosaic-fixture.invalid';
const languages = ['ASL','SCR','LSC','LSE',...Array.from({length:106},(_,i)=>`T${i}`)];
const label = 'Offline playback fixture';
const clip = 'pub-offline_164_VIDEO';
const fixture = {languages:languages.map(code=>({code,name:`Fixture ${code}`,isSignLanguage:true}))};
const videoKey = code => `pub-offline_${code}_164_VIDEO`;
const category = 'VODMusicVideos';
const tmp = mkdtempSync(join(tmpdir(),'mosaic-playback-'));
let browser;

async function bootstrap(page, html, asset) {
  const errors = [];
  page.on('pageerror',error=>errors.push(String(error)));
  await page.addInitScript(() => localStorage.setItem('jwSignMosaic.quality','240'));
  await page.route('**/*',async route=>{
    const url = new URL(route.request().url());
    if (url.origin === origin && url.pathname === '/') return route.fulfill({body:html,contentType:'text/html; charset=utf-8'});
    if (url.origin === 'https://data.jw-api.org' && url.pathname.startsWith('/mediator/v1/languages/')) return route.fulfill({json:fixture});
    const match = url.origin === 'https://data.jw-api.org' && url.pathname.match(/^\/mediator\/v1\/categories\/([A-Z0-9]+)\/([^/]+)$/);
    if (match) {
      const [,code,key] = match;
      const media = key === category ? [{type:'video',naturalKey:videoKey(code),languageAgnosticNaturalKey:clip,title:label,files:[{mimetype:'video/mp4',progressiveDownloadURL:`${origin}/fixture/${code}_r240P.webm`}]}] : [];
      // List a progressive video; the intercepted test bytes carry their real WebM MIME type.
      return route.fulfill({json:{category:{media}}});
    }
    if (url.origin !== origin || !url.pathname.startsWith('/fixture/')) return route.fulfill({status:404,body:''});
    const range = route.request().headers().range?.match(/^bytes=(\d+)-(\d*)$/);
    if (!range) return route.fulfill({contentType:'video/webm',headers:{'accept-ranges':'bytes'},body:asset});
    const first = Number(range[1]), last = range[2] ? Math.min(Number(range[2]),asset.length-1) : asset.length-1;
    if (first >= asset.length || first > last) return route.fulfill({status:416,headers:{'content-range':`bytes */${asset.length}`},body:''});
    return route.fulfill({status:206,contentType:'video/webm',headers:{'accept-ranges':'bytes','content-range':`bytes ${first}-${last}/${asset.length}`},body:asset.subarray(first,last+1)});
  });
  await page.goto(`${origin}/#l=${languages.join(',')}&c=${category}&p=${clip}`,{waitUntil:'domcontentloaded'});
  await page.waitForFunction(expected=>typeof tiles !== 'undefined' && tiles.size === expected,languages.length,{timeout:20000});
  await page.locator('#moreToggle').click();
  if (!await page.locator('#playToggle').isEnabled()) throw new Error('Play button unavailable');
  if (await page.locator('video').count() !== languages.length) throw new Error('Incomplete mosaic');
  if (await page.evaluate(()=>[...tiles.values()].some(({video:v})=>!v.paused || v.currentTime))) throw new Error('Playback began before Play');
  return errors;
}

async function trackPresentation(page) {
  await page.evaluate(()=>{
    window.mosaicPresentation = new WeakMap();
    for (const {video:v} of tiles.values()) {
      if (!v.requestVideoFrameCallback) throw new Error('Browser cannot report frame presentation');
      const onFrame = (_now,frame) => {
        window.mosaicPresentation.set(v,{count:frame.presentedFrames,mediaTime:frame.mediaTime});
        v.requestVideoFrameCallback(onFrame);
      };
      v.requestVideoFrameCallback(onFrame);
    }
  });
}
async function sample(page) {
  return page.evaluate(()=>Object.fromEntries([...tiles.values()].map(({code,video:v,statusKey})=>{
    const bounds=v.getBoundingClientRect(), q=v.getVideoPlaybackQuality();
    const visible=Math.min(innerHeight,bounds.bottom)-Math.max(0,bounds.top)>32 && Math.min(innerWidth,bounds.right)-Math.max(0,bounds.left)>32;
    return [code,{t:v.currentTime,frames:q.totalVideoFrames-q.droppedVideoFrames,visible,presentation:window.mosaicPresentation.get(v),paused:v.paused,status:statusKey,error:v.error?.code??null}];
  })));
}
async function watchPeersDuringRetry(page) {
  await page.evaluate(()=>{
    const peers=Array.from(tiles.values()).filter(({code})=>code!=='ASL');
    const events=['pause','seeking','emptied','loadstart'];
    const violations=[];
    const last=new Map(peers.map(({code,video})=>[code,video.currentTime]));
    const listeners=peers.map(({code,video})=>{
      const onEvent=e=>violations.push(`${code}:${e.type}`);
      for (const name of events) video.addEventListener(name,onEvent);
      return [video,onEvent];
    });
    const timer=setInterval(()=>{
      for (const {code,video} of peers) {
        if (video.paused || video.currentTime < last.get(code)-0.05) violations.push(`${code}:interrupted clock`);
        last.set(code,video.currentTime);
      }
    },100);
    window.endMosaicRetryWatch=()=>{
      clearInterval(timer);
      for (const [video,onEvent] of listeners) for (const name of events) video.removeEventListener(name,onEvent);
      return [...new Set(violations)];
    };
  });
}
function sameRunning(before, after, excludes = []) {
  return languages.filter(code=>!excludes.includes(code) && !after[code].paused && !after[code].error && after[code].t-before[code].t>=0.5);
}
async function examine(html,asset,scenario) {
  let page;
  let metrics={scenario,passed:false};
  try {
    page=await browser.newPage({locale:'es-ES',viewport:{width:1440,height:900}});
    const errors=await bootstrap(page,html,asset);
    await trackPresentation(page);
    const start=Date.now();
    await page.locator('#playToggle').click();
    await page.waitForFunction(expected=>[...tiles.values()].filter(({video:v})=>!v.paused && v.currentTime>=0.5).length===expected,languages.length,{timeout:23000});
    metrics.allAdvancedMs=Date.now()-start;
    const initial=await sample(page);
    if (scenario==='stall') {
      // Simulate the real browser symptom: playback is unpaused, the clock and decoded frame are frozen, no network error is reported.
      await page.evaluate(()=>{
        const v=tiles.get('ASL').video, current=v.currentTime;
        Object.defineProperty(v,'currentTime',{configurable:true,get:()=>current});
        Object.defineProperty(v,'readyState',{configurable:true,get:()=>2});
        v.dispatchEvent(new Event('waiting'));
      });
      try { await page.waitForFunction(()=>tiles.get('ASL').video.paused && !document.getElementById('retryFailed').hidden,null,{timeout:14500}); }
      catch {
        const state=await sample(page); metrics.healthyWhileStalled=sameRunning(initial,state,['ASL']).length;
        throw new Error(`Stalled video not isolated with a retry: paused=${state.ASL.paused}, status=${state.ASL.status}`);
      }
      metrics.healthyWhileStalled=sameRunning(initial,await sample(page),['ASL']).length;
      if (metrics.healthyWhileStalled!==languages.length-1) throw new Error('The stalled video interrupted healthy peers');
      await page.evaluate(()=>{
        const v=tiles.get('ASL').video; delete v.currentTime; delete v.readyState;
      });
      await watchPeersDuringRetry(page);
      await page.locator('#retryFailed').click();
      await page.waitForFunction(()=>{
        const v=tiles.get('ASL').video, other=tiles.get('SCR').video;
        return !v.paused && !other.paused && v.currentTime>5 && Math.abs(v.currentTime-other.currentTime)<=0.85;
      },null,{timeout:9500});
      metrics.rejoined=true;
    }
    const before=await sample(page);
    await page.waitForTimeout(1250);
    const later=await sample(page); metrics.advancing=sameRunning(before,later).length;
    const visible=languages.filter(code=>before[code].visible && later[code].visible);
    metrics.visible=visible.length;
    metrics.presenting=visible.filter(code=>{
      const a=before[code].presentation,b=later[code].presentation;
      return a && b && b.count>a.count && b.mediaTime>a.mediaTime;
    }).length;
    if (!metrics.visible || metrics.presenting!==metrics.visible) throw new Error(`${metrics.presenting}/${metrics.visible} visible videos submitted advancing frames for presentation`);
    if (scenario==='stall') {
      metrics.peerInterruptions=await page.evaluate(()=>window.endMosaicRetryWatch());
      if (metrics.peerInterruptions.length) throw new Error(`Retry interrupted healthy peers: ${metrics.peerInterruptions.join(', ')}`);
    }
    if (metrics.advancing!==languages.length) throw new Error(`${metrics.advancing}/${languages.length} advanced on their playback clocks`);
    await page.locator('#playToggle').click();
    await page.waitForFunction(()=>[...tiles.values()].every(({video:v})=>v.paused),null,{timeout:3000});
    const stopped=await sample(page); await page.waitForTimeout(450);
    const still=await sample(page); metrics.pauseStable=languages.every(code=>still[code].paused&&Math.abs(still[code].t-stopped[code].t)<0.04);
    if (!metrics.pauseStable) throw new Error('A stream advanced after Pause');
    if (errors.length) throw new Error(errors.join('; '));
    metrics.passed=true;
  } catch (err) { metrics.error=String(err.message||err); }
  finally { await page?.close(); }
  return metrics;
}

(async()=>{
  try {
    const filename=join(tmp,'fixture.webm');
    execFileSync('ffmpeg',['-hide_banner','-loglevel','error','-f','lavfi','-i','testsrc2=size=96x64:rate=8','-t','65','-an','-c:v','libvpx','-b:v','65k','-pix_fmt','yuv420p',filename]);
    const asset=readFileSync(filename);
    browser=await chromium.launch(process.env.MOSAIC_CHROMIUM ? {executablePath:process.env.MOSAIC_CHROMIUM} : {});
    const report={baselineCommit:args.baseline,browser:browser.version(),languages:languages.length,fixture:'synthetic WebM, listings intercepted; no live requests',baseline:[],candidate:[]};
    for (const [name,html] of Object.entries(sources)) {
      for (const scenario of ['healthy','stall']) {
        const result=await examine(html,asset,scenario);
        report[name].push(result); console.log(name,JSON.stringify(result));
      }
    }
    mkdirSync(require('node:path').dirname(args.output),{recursive:true});
    writeFileSync(args.output,JSON.stringify(report,null,2)+'\n');
    if (report.candidate.some(item=>!item.passed)) process.exitCode=1;
  } finally { await browser?.close(); rmSync(tmp,{recursive:true,force:true}); }
})().catch(err=>{console.error(err);process.exitCode=1;});
