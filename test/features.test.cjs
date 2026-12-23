const test=require('node:test'),assert=require('node:assert/strict'),fs=require('fs'),vm=require('vm');
const html=fs.readFileSync(__dirname+'/../index.html','utf8'),script=html.match(/<script>([\s\S]*?)<\/script>/)[1];
const grab=(re)=>script.match(re)[0];
const formatHelpers=[grab(/function progressiveVideo\([\s\S]*?\n}/),grab(/function videoQuality\([\s\S]*?\n}/),grab(/function publishedVideoFiles\([\s\S]*?\n}/)].join('\n');
const ctx=vm.createContext({URLSearchParams,Number,Math,String,Array});
vm.runInContext([
  grab(/function syncTarget\([\s\S]*?\n}/),
  grab(/function positionFor\([\s\S]*?\n}/),
  grab(/function skipTarget\([\s\S]*?\n}/),
  grab(/function clampVolume\([^\n]*\n/),
  grab(/function validLanguageCode\([\s\S]*?\n}/),
  grab(/function buildShareHash\([\s\S]*?\n}/),
  grab(/function parseShareHash\([\s\S]*?\n}/),
].join('\n'),ctx);
const categoryRequests = [grab(/const pendingCategories[^\n]*/), grab(/function fetchCategoryJSON\([\s\S]*?\n}/)].join('\n');
const COLLS=['StudioMonthlyPrograms','VODStudio','VODMusicVideos'];

// --- synchronized start ---
test('syncTarget: furthest timestamp, inside the shortest video',()=>{
  assert.equal(ctx.syncTarget([0,0,0],[100,100,100]),0);
  assert.equal(ctx.syncTarget([5,12,7],[100,100,100]),12);
  assert.equal(ctx.syncTarget([50,60],[100,55]),54);
  assert.equal(ctx.syncTarget([NaN],[100]),0);
  assert.equal(ctx.syncTarget([],[]),0);
});

// --- volume ---
test('clampVolume bounds and defaults',()=>{
  assert.equal(ctx.clampVolume(0.4),0.4);assert.equal(ctx.clampVolume(7),1);assert.equal(ctx.clampVolume(-1),0);
  assert.equal(ctx.clampVolume('abc'),1);assert.equal(ctx.clampVolume(undefined),1);
});
test('one volume slider, one audible tile, native controls respected (static)',()=>{
  assert.ok(html.includes('id="vol"'));
  const m=grab(/function muteOthers\(except\) \{[\s\S]*?\n}/);
  assert.match(m,/x\.video\.muted = !on/);assert.match(m,/x\.video\.volume = masterVol/);
  const n=grab(/function onNativeVolume\(entry\) \{[\s\S]*?\n}/);
  assert.match(n,/setMasterVolume\(v\.volume\)/,'native volume drives the single slider');
  assert.match(script,/muteOthers\(audible === entry \? null : entry\)/,'speaker toggles');
  assert.match(script,/addEventListener\('volumechange'/);
});

// --- share link ---
test('share hash round trip',()=>{
  const h=ctx.buildShareHash(['LSE','ASL'],'VODStudio','pub-jwb-142_LSE_1_VIDEO');
  assert.equal(h,'l=LSE,ASL&c=VODStudio&p=pub-jwb-142_LSE_1_VIDEO');
  const r=ctx.parseShareHash('#'+h,COLLS);
  assert.deepEqual(JSON.parse(JSON.stringify(r)),{langs:[{code:'LSE',coll:'VODStudio',prog:'pub-jwb-142_LSE_1_VIDEO'},{code:'ASL',coll:'VODStudio',prog:'pub-jwb-142_LSE_1_VIDEO'}],sel:{coll:'VODStudio',key:'pub-jwb-142_LSE_1_VIDEO'}});
});
test('share hash validates everything and ignores junk',()=>{
  const P=(h)=>JSON.parse(JSON.stringify(ctx.parseShareHash(h,COLLS)));
  assert.equal(P(''),null);assert.equal(P('#x=1'),null);assert.equal(P('#l=../x,<script>,lower'),null);
  assert.deepEqual(P('#l=LSE,LSE,ASL'),{langs:[{code:'LSE'},{code:'ASL'}]},'deduplicated');
  assert.deepEqual(P('#l=LSE&c=Evil&p=a b'),{langs:[{code:'LSE'}]},'unknown collection and bad publication dropped');
  assert.deepEqual(P('#l=LSE&c=VODStudio&p=%3Cb%3E'),{langs:[{code:'LSE',coll:'VODStudio'}]});
  const many=Array.from({length:500},(_,i)=>'S'+i).join(',');assert.equal(P('#l='+many).langs.length,300);
});
test('share link is restored on navigation and saved only through an explicit button',()=>{
  assert.ok(html.includes('id="shareBtn"'));
  assert.match(script,/const state = shared \|\| loadState\(\)/);
  assert.match(script,/window\.addEventListener\('hashchange'/);
  assert.match(script,/if \(!saveState\(true\)\)/);
  assert.match(grab(/function saveState\([\s\S]*?\n}\n/),/if \(sharedView && !explicit\) return false/);
});

// --- jump to the same position ---
test('positionFor keeps the same relative position inside each video',()=>{
  assert.equal(ctx.positionFor(0.5,101),50);assert.equal(ctx.positionFor(1,101),100);assert.equal(ctx.positionFor(-3,101),0);
  assert.equal(ctx.positionFor(0.5,NaN),null);assert.equal(ctx.positionFor(0.5,0),null);
});
test('skipTarget moves all tiles to one timestamp, bounded',()=>{
  assert.equal(ctx.skipTarget([10,12],[100,100],10),22);
  assert.equal(ctx.skipTarget([10,12],[100,100],-30),0);
  assert.equal(ctx.skipTarget([95],[100,98],10),97);
});

// --- retry failed ---

// --- i18n for the new UI ---
const dictKeys=(lang)=>{const m=script.match(new RegExp('  '+lang+': \\{([\\s\\S]*?)\\n  \\}'));return [...m[1].matchAll(/(?:^|,)\s*(\w+):\s/gm)].map(x=>x[1]).sort();};
test('new keys exist in both languages',()=>{
  for(const k of ['syncing','syncSkipped','volLbl','shareBtn','shareCopied','sharePrompt','jumpLbl','back10','fwd10','posLbl','retryFailed']){
    assert.ok(dictKeys('es').includes(k)&&dictKeys('en').includes(k),k);}
  assert.deepEqual(dictKeys('es'),dictKeys('en'));
});
test('JS parses',()=>new vm.Script(script));

// ================= behavioural tests (fake videos, real functions from index.html) =================
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
class FV extends EventTarget{
  constructor(o={}){super();this._t=0;this.seekMode='ok';Object.assign(this,{src:'u',error:null,readyState:4,duration:100,paused:true,muted:true,volume:1,played:0},o);}
  get currentTime(){return this._t}
  set currentTime(x){
    if(this.seekMode==='never')return;
    setTimeout(()=>{this._t=this.seekMode==='wrong'?x+5:x;this.dispatchEvent(new Event('seeked'))},2);
  }
  pause(){this.paused=true} play(){this.paused=false;this.played++;return Promise.resolve()}
  ready(){this.readyState=4;this.dispatchEvent(new Event('loadeddata'))}
}
const mkEntry=(video)=>({video,tile:{classList:{contains:()=>false}},audioBtn:{textContent:'',setAttribute(k,v){this[k]=v;}}});
function syncWorld(videos){
  const notice={textContent:''};
  const c=vm.createContext({setTimeout,clearTimeout,Promise,Math,Number,Array,Map,Object,
    document:{getElementById:()=>notice},t:(k)=>k==='syncSkipped'?(n=>'skipped '+n):k,tiles:new Map(),maybeRetryMedia:()=>true,setStatus:(x,key)=>{x.statusKey=key}});
  vm.runInContext([
    grab(/function activeVideos\([^\n]*/),
    grab(/function normKey\([^\n]*/),
    grab(/function syncTarget\([\s\S]*?\n}/),
    grab(/function waitReady\([\s\S]*?\n}/),
    grab(/function seekTo\([\s\S]*?\n}/),
    grab(/function flashNotice\([\s\S]*?\n}/),
    grab(/const SYNC_TIMEOUTS[^\n]*/),
    grab(/let syncGen = 0[^\n]*/),
    grab(/function cancelSync\([^\n]*/),
    grab(/function snapshotOf\([^\n]*/),
    grab(/function stillValid\(s\) \{[\s\S]*?\n}/),
    grab(/function entryOf\([^\n]*/),
    grab(/function titleKey\([^\n]*/),
    grab(/function samePlaybackKey\([\s\S]*?\n}/),
    grab(/async function waitForStartup\([\s\S]*?\n}/),
    grab(/function playWithDeadline\([\s\S]*?\n}/),
    grab(/async function rejoinRecoveredVideo\([\s\S]*?\n}/),
    grab(/function trackLoopVideo\([\s\S]*?\n}/),
    grab(/function reviewPlaybackLoop\([\s\S]*?\n}/),
    grab(/async function startTogether\(selection = null, loopMembers = null\) \{[\s\S]*?\n}/),
    grab(/function onTilePause\([\s\S]*?\n}\n/),
    'SYNC_TIMEOUTS.ready=80;SYNC_TIMEOUTS.seek=80;SYNC_TIMEOUTS.settle=80;SYNC_TIMEOUTS.play=80;',
  ].join('\n'),c);
  videos.forEach((v,i)=>c.tiles.set('L'+i,mkEntry(v)));
  return {c,notice,run:(code)=>vm.runInContext(code,c)};
}
test('sync success: every ready tile seeks to the common time and plays',async()=>{
  const vs=[new FV({_t:5}),new FV({_t:12}),new FV({_t:7})];
  const w=syncWorld(vs);await w.run('startTogether()');
  assert.deepEqual(vs.map(v=>v.currentTime),[12,12,12]);assert.deepEqual(vs.map(v=>v.played),[1,1,1]);assert.equal(w.notice.textContent,'');
});
test('Pause all during the wait cancels: nothing seeks or plays afterwards',async()=>{
  const slow=new FV({readyState:0});const ok=new FV();
  const w=syncWorld([slow,ok]);const p=w.run('startTogether()');
  await sleep(10);w.run('cancelSync()');slow.ready();await p;await sleep(20);
  assert.equal(slow.played+ok.played,0);assert.equal(slow.currentTime,0);assert.equal(w.run('syncing'),false);
});
test('a newer sync supersedes the older one; only the newest plays',async()=>{
  const slow=new FV({readyState:0});const w=syncWorld([slow]);
  const p1=w.run('startTogether()');await sleep(10);const p2=w.run('startTogether()');slow.ready();await Promise.all([p1,p2]);await sleep(20);
  assert.equal(slow.played,1);
});
test('removing a tile during the wait: its video is not touched, the rest play',async()=>{
  const gone=new FV({readyState:0});const keep=new FV();
  const w=syncWorld([gone,keep]);const p=w.run('startTogether()');
  await sleep(10);w.c.tiles.delete('L0');gone.ready();await p;
  assert.equal(gone.played,0);assert.equal(gone.currentTime,0);assert.equal(keep.played,1);
});
test('changing a tile source during the wait excludes it',async()=>{
  const sw=new FV({readyState:0});const keep=new FV();
  const w=syncWorld([sw,keep]);const p=w.run('startTogether()');
  await sleep(10);sw.src='other';sw.ready();await p;
  assert.equal(sw.played,0);assert.equal(keep.played,1);assert.match(w.notice.textContent,/skipped 1/);
});
test('a tile marked with an error during the wait is skipped',async()=>{
  const bad=new FV({readyState:0});const keep=new FV();
  const w=syncWorld([bad,keep]);const p=w.run('startTogether()');
  await sleep(10);bad.error={code:4};bad.ready();await p;assert.equal(bad.played,0);assert.equal(keep.played,1);
});
test('not ready within the limit: skipped and reported, others still start',async()=>{
  const never=new FV({readyState:0});const keep=new FV();
  const w=syncWorld([never,keep]);await w.run('startTogether()');
  assert.equal(never.played,0);assert.equal(keep.played,1);assert.match(w.notice.textContent,/skipped 1/);
});
test('seek that never confirms (timeout) is not a sync: skipped, not played',async()=>{
  const stuck=new FV({seekMode:'never',_t:3});const keep=new FV({_t:9});
  const w=syncWorld([stuck,keep]);await w.run('startTogether()');
  assert.equal(stuck.played,0);assert.equal(keep.played,1);assert.match(w.notice.textContent,/skipped 1/);
});
test('seek confirmed but readback is wrong: skipped, not played',async()=>{
  const off=new FV({seekMode:'wrong'});const keep=new FV({_t:4});
  const w=syncWorld([off,keep]);await w.run('startTogether()');
  assert.equal(off.played,0);assert.equal(keep.played,1);assert.match(w.notice.textContent,/skipped 1/);
});
test('readiness lost after the seek: skipped, not played',async()=>{
  const v=new FV({_t:3});const keep=new FV({_t:9});
  const w=syncWorld([v,keep]);
  v.addEventListener('seeked',()=>{v.readyState=1});
  await w.run('startTogether()');assert.equal(v.played,0);assert.equal(keep.played,1);
});
test('manual pause clears one tile intent after synchronized play without restarting it',async()=>{
  const a=new FV(),b=new FV(); const w=syncWorld([a,b]);
  await w.run('startTogether()');assert.equal(a.played,1);assert.equal(b.played,1);
  a.pause();w.run("onTilePause(tiles.get('L0'))");
  assert.equal(w.c.tiles.get('L0').shouldPlay,false);
  assert.equal(w.c.tiles.get('L1').shouldPlay,true);assert.equal(b.paused,false);
  assert.equal(a.paused,true);assert.equal(a.played,1);
});
test('remove all cancels a pending sync',()=>{assert.match(script.match(/function clearTiles\(\) \{[\s\S]*?\n}\n/)[0],/cancelSync\(\)/);assert.match(script.match(/getElementById\('rmAll'\)\.addEventListener\('click'[\s\S]*?\n\}\);/)[0],/removeAllTiles\(\)/)});

// --- native volume with real volumechange events ---
function volWorld(){
  const slider={value:1};
  const c=vm.createContext({Math,Number,String,document:{getElementById:()=>slider},localStorage:{getItem:()=>null,setItem(){}},tiles:new Map()});
  vm.runInContext(['const VOL_KEY = \'k\';',grab(/function clampVolume\([^\n]*\n/),'let masterVol = 0.3; let audible = null;',
    grab(/function muteOthers\(except\) \{[\s\S]*?\n}/),grab(/function writeStored\([\s\S]*?\n}/),grab(/function setMasterVolume\(v\) \{[\s\S]*?\n}/),grab(/function onNativeVolume\(entry\) \{[\s\S]*?\n}/)].join('\n'),c);
  return {c,run:code=>vm.runInContext(code,c),slider};
}
test('new tile arriving unmuted at volume .8 with master .3 keeps .8 and silences the others',()=>{
  const w=volWorld();
  const a=new FV({muted:true,volume:0.3}),b=new FV({muted:true,volume:0.3}),n=new FV({muted:false,volume:0.8});
  const ents=[a,b,n].map(v=>Object.assign(mkEntry(v),{}));ents.forEach((e,i)=>w.c.tiles.set('L'+i,e));
  const entry=ents[2];
  entry.video.addEventListener('volumechange',()=>w.c.onNativeVolume(entry)); // the real wiring in addTile
  entry.video.dispatchEvent(new Event('volumechange'));
  assert.equal(n.volume,0.8,'native volume not overwritten');assert.equal(w.run('masterVol'),0.8);assert.equal(w.slider.value,0.8);
  assert.equal(a.muted,true);assert.equal(b.muted,true);assert.equal(n.muted,false);assert.equal(a.volume,0.8);
});
test('Apply synchronisation starts only the exact result, not another tile or a previous source',async()=>{
  const a=new FV(),b=new FV(),other=new FV();const w=syncWorld([a,b,other]);
  for(const [i,key] of ['pub-a_LSE_1_VIDEO','provider-other-key','pub-a_LSE_2_VIDEO'].entries()) {
    const x=w.c.tiles.get('L'+i);x.coll='Music';x.prog=key;
    if(i===1)x.items=[{naturalKey:key,agnostic:'pub-a_1_VIDEO'}];
  }
  w.c.tiles.get('L1').code='ASL';w.c.tiles.get('L1').coll='Movies';
  await w.run("startTogether({coll:'Music',key:'pub-a_1_VIDEO',alternatives:new Map([['ASL','Movies']])})");
  assert.deepEqual([a,b,other].map(v=>v.played),[1,1,0]);
  assert.equal(a.currentTime,b.currentTime);
});

test('Apply synchronisation discloses blocked playback without abandoning the other videos',async()=>{
  const blocked=new FV(),allowed=new FV();const w=syncWorld([blocked,allowed]);
  for(const x of w.c.tiles.values()){x.coll='BIBLE';x.prog='bible_43_3_16';x.startAt=20;}
  blocked.play=()=>Promise.reject(Object.assign(Error('requires a gesture'),{name:'NotAllowedError'}));
  await w.run("startTogether({coll:'BIBLE',key:'bible_43_3_16'})");
  assert.equal(allowed.played,1);assert.equal(allowed.currentTime,20);assert.equal(blocked.played,0);
  assert.match(w.notice.textContent,/playBlocked/);
});

test('synchronized whole-video loop waits for the longer tile and skips missing or failed participants',async()=>{
  const a=new FV({duration:9}),b=new FV({duration:14}),bad=new FV({duration:23}),missing=new FV({src:''});
  const w=syncWorld([a,b,bad,missing]);await w.run('startTogether()');
  a._t=9;a.paused=true;a.ended=true;b._t=8;bad.error={code:2};
  w.run('reviewPlaybackLoop()');await sleep(15);assert.equal(a.played,1);assert.equal(b.played,1);
  b._t=14;b.paused=true;b.ended=true;
  w.run('reviewPlaybackLoop()');await sleep(20);
  assert.deepEqual([a.played,b.played,bad.played,missing.played],[2,2,1,0]);
  assert.deepEqual([a.currentTime,b.currentTime],[0,0]);
});

test('pause or individual pause wins over the whole-video loop; a stalled player cannot block it',async()=>{
  const a=new FV({duration:9}),b=new FV({duration:14});const w=syncWorld([a,b]);await w.run('startTogether()');
  a._t=9;a.paused=true;a.ended=true;b.paused=true;
  w.run('cancelSync(); userPaused = true; reviewPlaybackLoop()');await sleep(15);
  assert.deepEqual([a.played,b.played],[1,1]);
  a.ended=false;b.paused=false;await w.run('startTogether()');
  a._t=9;a.paused=true;a.ended=true;
  w.run('for (const s of playbackLoop.members.values()) if (!s.v.ended) s.advancedAt -= 13000; reviewPlaybackLoop()');await sleep(25);
  assert.deepEqual([a.played,b.played],[3,2]);
});

test('a recovered exact video rejoins a moving peer without seeking or reloading another tile',async()=>{
  const recovering=new FV(),peer=new FV({paused:false}),different=new FV({paused:false});
  const w=syncWorld([recovering,peer,different]);
  [...w.c.tiles.values()].forEach((x,i)=>{x.code='L'+i;x.prog=['pub-sjjm_LSE_131_VIDEO','pub-sjj_ASL_131_VIDEO','pub-sn_ASL_131_VIDEO'][i];});
  peer._t=25;different._t=50;
  await w.run("rejoinRecoveredVideo(tiles.get('L0'),() => true)");
  assert.equal(recovering.played,1);assert.equal(recovering.currentTime,25);
  assert.deepEqual([peer.currentTime,peer.played,peer.paused,different.currentTime],[25,0,false,50]);
  recovering.paused=true;w.run('cancelSync(); userPaused=true;');await w.run("rejoinRecoveredVideo(tiles.get('L0'),() => true)");
  assert.equal(recovering.played,1);
});

test('native mute of the audible tile silences all; native volume change moves the slider',()=>{
  const w=volWorld();const a=new FV({muted:false,volume:0.3}),b=new FV({muted:true});
  const ents=[a,b].map(mkEntry);ents.forEach((e,i)=>w.c.tiles.set('L'+i,e));w.run('audible=tiles.get("L0")');
  a.volume=0.6;w.c.onNativeVolume(ents[0]);assert.equal(w.run('masterVol'),0.6);assert.equal(b.volume,0.6);
  a.muted=true;w.c.onNativeVolume(ents[0]);assert.equal(w.run('audible'),null);
});

// --- listing errors: partial results are kept, flagged and retried; empty is not a failure ---
function listWorld(handler){
  const c=vm.createContext({API:'A',fetchJSON:async(u)=>handler(u),Array,Promise});
  vm.runInContext([formatHelpers,categoryRequests,grab(/async function fetchCollection\([\s\S]*?\n}\n/),grab(/function reviveItem\([\s\S]*?\n}/),grab(/function cachedListing\([\s\S]*?\n}/)].join('\n'),c);return c;
}
const vid=(k)=>({type:'video',naturalKey:k,title:k,languageAgnosticNaturalKey:k});
test('concurrent collection callers share requests but keep independent stale-work guards', async () => {
  const pending = [], calls = [];
  const c = listWorld(url => { calls.push(url); return new Promise(resolve => pending.push(resolve)); });
  let live = true;
  const stale = c.fetchCollection('LSE', 'X', () => live);
  const kept = c.fetchCollection('LSE', 'X');
  assert.equal(calls.length, 1);
  live = false;
  pending.shift()({ category: { subcategories: [{ key: 'Y' }] } });
  assert.equal((await stale).length, 0);
  assert.equal(calls.length, 2);
  assert.match(calls[1], /\/LSE\/Y\?/);
  pending.shift()({ category: { media: [{ type: 'video', naturalKey: 'v', title: 'Video' }] } });
  assert.equal((await kept)[0].naturalKey, 'v');
});

test('category deduplication is in flight only; success and failure both allow a fresh request', async () => {
  let calls = 0;
  const c = listWorld(() => {
    calls += 1;
    if (calls === 3) throw new Error('HTTP 500');
    return { category: {} };
  });
  const pair = () => Promise.all([c.fetchCollection('LSE', 'X'), c.fetchCollection('LSE', 'X')]);
  assert.ok((await pair()).every(items => !items.failed));
  assert.equal(calls, 1);
  assert.ok((await pair()).every(items => !items.failed));
  assert.equal(calls, 2);
  assert.ok((await pair()).every(items => items.failed));
  assert.equal(calls, 3);
  assert.ok((await pair()).every(items => !items.failed));
  assert.equal(calls, 4);
});

test('one shared retry uses the same public category with its explicit page size on a fetch failure',async()=>{
  const calls=[];
  const c=listWorld(url=>{
    calls.push(url);
    if (!url.endsWith('&limit=500')) throw new TypeError('Failed to fetch');
    return {category:{media:[vid('exact')]}};
  });
  const both=await Promise.all([c.fetchCollection('LSE','X'),c.fetchCollection('LSE','X')]);
  assert.deepEqual(calls,['A/categories/LSE/X?detailed=1&clientType=www','A/categories/LSE/X?detailed=1&clientType=www&limit=500']);
  assert.ok(both.every(items=>items[0].naturalKey==='exact'));
});

test('fetchCollection: top-level failure is failed, genuinely empty is not',async()=>{
  let r=await listWorld(()=>{throw new Error('HTTP 500')}).fetchCollection('LSE','X');assert.equal(r.failed,true);assert.equal(r.length,0);
  r=await listWorld(()=>({category:{}})).fetchCollection('LSE','X');assert.ok(!r.failed&&!r.partial);assert.equal(r.length,0);
});
test('fetchCollection: a failing subcategory keeps the rest and is flagged partial (not failed, not silent)',async()=>{
  const c=listWorld((u)=>{
    if(u.includes('/SubBad'))throw new Error('HTTP 503');
    if(u.includes('/SubOk'))return {category:{media:[vid('b')]}};
    return {category:{media:[vid('a')],subcategories:[{key:'SubOk',name:'ok'},{key:'SubBad',name:'bad'}]}};
  });
  const r=await c.fetchCollection('LSE','X');
  assert.deepEqual(Array.from(r,x=>x.naturalKey),['a','b']);assert.equal(r.partial,true);assert.ok(!r.failed);
});
test('partial tiles count as failed, are retried list-only, and a failed refresh keeps the old list',()=>{
  assert.match(grab(/function isFailed\(x\)[^\n]*/),/x\.partial \|\| statusFailed\(x\)/);
  const r=grab(/async function retryEntry\(x\) \{[\s\S]*?\n}/);
  assert.match(r,/if \(x\.partial && \(!failedVideo || x\.video\.src\)\) await fillPrograms\(x, x\.prog, false, false, true\)/);
  assert.ok(r.indexOf('fillPrograms(x, x.prog, false, false, true)')<r.indexOf('await reloadFailedMedia'));
  const f=grab(/async function fillPrograms\([\s\S]*?\n}\n/);
  assert.match(f,/if \(items\.failed && listOnly\) return;/);
  assert.ok(f.indexOf('await Promise.all([fetchCollection')<f.lastIndexOf("sel.innerHTML = ''"),'the live list is fetched before the current one is cleared; the provisional cached fill is the only earlier clear');
  assert.match(f,/if \(listOnly\) \{ sel\.selectedIndex/,'list-only refresh never reloads the video');
  assert.match(f,/if \(items\.failed\) \{ setStatus\(entry, 'loadErr'/);
});
test('new keys incl. partialTip exist in both languages',()=>{for(const k of ['partialTip'])assert.ok(dictKeys('es').includes(k)&&dictKeys('en').includes(k),k)});
test('workflow checkout does not persist credentials',()=>{
  const w=fs.readFileSync(__dirname+'/../.github/workflows/test.yml','utf8');
  assert.match(w,/actions\/checkout@[0-9a-f]{40}\n\s+with:\n\s+persist-credentials: false/);
});

// ================= round 3: skipped tiles stay paused; strict publication + partial list =================
test('sync failure skips only the failed tile and respects a subsequent manual pause',async()=>{
  const stuck=new FV({seekMode:'never',_t:3});const keep=new FV({_t:9});
  const w=syncWorld([stuck,keep]);await w.run('startTogether()');
  assert.equal(w.run('syncing'),false);
  keep.pause();w.run("onTilePause(tiles.get('L1'))");
  assert.equal(stuck.played,0,'skipped tile is not played out of sync');assert.equal(keep.played,1,'the manual pause is not undone');
});
test('rejected play() counts as a failed sync and keeps the tile paused',async()=>{
  const bad=new FV();bad.play=()=>Promise.reject(new Error('NotAllowed'));const keep=new FV();
  const w=syncWorld([bad,keep]);await w.run('startTogether()');
  assert.match(w.notice.textContent,/skipped 1/);bad.play=function(){this.paused=false;this.played++;return Promise.resolve()};
  assert.equal(bad.played,0); assert.equal(bad.paused,true);
});
test('a new Sync re-evaluates skipped tiles',async()=>{
  const v=new FV({seekMode:'never',_t:3});const keep=new FV({_t:9});
  const w=syncWorld([v,keep]);await w.run('startTogether()');assert.equal(v.played,0);
  v.seekMode='ok';await w.run('startTogether()');assert.equal(v.played,1);assert.equal(v.currentTime,9);
});
test('sync that skips every tile starts none of them',async()=>{
  const a=new FV({readyState:0}),b=new FV({readyState:0});const w=syncWorld([a,b]);await w.run('startTogether()');
  assert.equal(a.played+b.played,0);assert.equal(w.notice.textContent,'skipped 2');
});

// --- integration: shared link -> subcategory holding the publication fails -> Retry succeeds -> same publication ---
function tileWorld(handler){
  const el=()=>({children:[],style:{},dataset:{},selectedIndex:0,textContent:'',title:'',value:'',
    classList:{_s:new Set(),add(x){this._s.add(x)},remove(x){this._s.delete(x)},contains(x){return this._s.has(x)},toggle(x,f){f?this._s.add(x):this._s.delete(x)}},
    appendChild(c){this.children.push(c)},replaceChildren(){this.children=[]},set innerHTML(v){this.children=[]},get innerHTML(){return ''}});
  const retryBtn=el();
  const c=vm.createContext({clearTimeout,setTimeout,Array,Promise,Map,Math,String,Number,Object,API:'A',LANG:'en',tiles:new Map(),fetchJSON:async u=>handler(u),
    document:{createElement:()=>el(),getElementById:()=>retryBtn},
    t:(k)=>k==='retryFailed'?(n=>'retry '+n):k,saveState(){},refreshGlobalPicker(){},sortTiles(){},rejoinRecoveredVideo:async()=>{}});
  vm.runInContext([formatHelpers,grab(/function normKey\([^\n]*/),grab(/const UI_SOURCES[^\n]*/),'const titleCache = new Map();',grab(/function titleKey\([^\n]*/),grab(/function uiTitles\([\s\S]*?\n}\n/),grab(/function localTitle\([^\n]*/),grab(/function localGroup\([^\n]*/),grab(/function pickFile\([\s\S]*?\n}/),categoryRequests,grab(/async function fetchCollection\([\s\S]*?\n}\n/),grab(/function reviveItem\([\s\S]*?\n}/),grab(/function cachedListing\([\s\S]*?\n}/),
    grab(/function pickRes\([\s\S]*?\n}/),grab(/function fileOptions\([\s\S]*?\n}/),'let qualityPref = 240;',
    grab(/function setStatus\([\s\S]*?\n}/),grab(/function statusFailed\([^\n]*/),grab(/function isFailed\([^\n]*/),grab(/function updateRetryUI\([\s\S]*?\n}/),
    grab(/function markUnavailable\([\s\S]*?\n}/),grab(/function holdIndeterminate\([\s\S]*?\n}/),grab(/function cancelRetry\([^\n]*\n/),grab(/async function loadTileProgram\([\s\S]*?\n}/),
    grab(/function setTileCollection\([\s\S]*?\n}\n/),grab(/async function fillPrograms\([\s\S]*?\n}\n/),grab(/async function retryEntry\([\s\S]*?\n}/),
    grab(/function canRetryMedia\([^\n]*/),grab(/function samePlaybackKey\([\s\S]*?\n}/),grab(/function waitReady\([\s\S]*?\n}/),'const SYNC_TIMEOUTS={ready:80};',
    grab(/const mediaRetryQueue[\s\S]*?(?=function scheduleRetry)/)].join('\n'),c);
  const video=new FV({src:''});video.removeAttribute=function(){this.src=''};video.load=function(){};
  const entry={code:'LSE',coll:'VODStudio',prog:'pub-x_LSE_1_VIDEO',video,tile:el(),sel:el(),selColl:el(),status:el(),items:[],note:{textContent:''},armWatchdog(){},resetRetry(){}};
  c.tiles.set('LSE',entry);
  return {c,entry,video};
}
const media=(k)=>({type:'video',naturalKey:k,languageAgnosticNaturalKey:k.replace('_LSE','') ,title:k,files:[{mimetype:'video/mp4',progressiveDownloadURL:'https://cdn/'+k+'_r240P.mp4'}]});
test('shared publication in a failed subcategory: held as incomplete, Retry resolves to the SAME publication',async()=>{
  let subOk=false;
  const w=tileWorld((u)=>{
    if(u.includes('/SubPub')){ if(!subOk)throw new Error('HTTP 503'); return {category:{media:[media('pub-x_LSE_1_VIDEO')]}}; }
    return {category:{media:[media('other_LSE_1_VIDEO')],subcategories:[{key:'SubPub',name:'g'}]}};
  });
  const e=w.entry;
  await w.c.fillPrograms(e,'pub-x_LSE_1_VIDEO',true);
  assert.equal(e.statusKey,'listIncomplete');assert.equal(e.status.classList.contains('err'),true,'visible error, retriable');
  assert.equal(e.prog,'pub-x_LSE_1_VIDEO','requested publication kept, not cleared');assert.equal(e.partial,true);assert.notEqual(e.statusKey,'noEquiv');
  assert.equal(w.c.isFailed(e),true);
  subOk=true;await w.c.retryEntry(e);
  assert.equal(e.partial,false);assert.equal(e.prog,'pub-x_LSE_1_VIDEO');assert.equal(e.video.src,'https://cdn/pub-x_LSE_1_VIDEO_r240P.mp4');
  assert.equal(e.tile.classList.contains('novideo'),false,'novideo cleared');assert.equal(w.c.isFailed(e),false);
});
test('a stale collection response cannot relabel or replace the latest tile selection',async()=>{
  let finish;const delay=new Promise(resolve=>finish=resolve);
  const w=tileWorld(url=>url.includes('/VODMusicVideos')?delay:{category:{media:[media('current_LSE_1_VIDEO')]}});
  const e=w.entry;e.video.src='older.mp4';w.c.setTileCollection(e,'VODMusicVideos');
  assert.equal(e.video.src,'','old content clears before the new label is shown');
  const stale=w.c.fillPrograms(e,'');
  w.c.setTileCollection(e,'VODStudio');await w.c.fillPrograms(e,'',false);
  assert.equal(e.video.src,'https://cdn/current_LSE_1_VIDEO_r240P.mp4');
  finish({category:{media:[media('late_LSE_1_VIDEO')]}});await stale;
  assert.equal(e.video.src,'https://cdn/current_LSE_1_VIDEO_r240P.mp4');assert.equal(e.coll,'VODStudio');
  assert.equal(e.items[0].naturalKey,'current_LSE_1_VIDEO');
});
test('retry requests a failed catalogue, but a known file failure retries only the same video',async()=>{
  let outage=true,requests=0,loads=0;
  const w=tileWorld(()=>{requests++;if(outage)throw Error('catalogue offline');return {category:{media:[media('chosen_LSE_1_VIDEO')]}};});
  const e=w.entry;e.video.load=()=>{loads++};e.video.src='wrong-old.mp4';w.c.setTileCollection(e,'VODMusicVideos','chosen_1_VIDEO');
  await w.c.fillPrograms(e,'chosen_1_VIDEO',true);
  assert.equal(e.catalogueFailed,true);assert.equal(e.video.src,'');assert.equal(e.want,'chosen_1_VIDEO');
  const first=requests;outage=false;await w.c.retryEntry(e);assert(requests>first);assert.equal(e.video.src,'https://cdn/chosen_LSE_1_VIDEO_r240P.mp4');assert.equal(e.catalogueFailed,false);
  const fetched=requests,loaded=loads;w.c.setStatus(e,'failMsg',undefined,true);await w.c.retryEntry(e);
  assert.equal(requests,fetched);assert.equal(loads,loaded+1);assert.equal(e.video.src,'https://cdn/chosen_LSE_1_VIDEO_r240P.mp4');
});
test('complete list without the publication is a definitive "not available"',async()=>{
  const w=tileWorld(()=>({category:{media:[media('other_LSE_1_VIDEO')]}}));
  await w.c.fillPrograms(w.entry,'pub-x_LSE_1_VIDEO',true);
  assert.equal(w.entry.statusKey,'noEquiv');assert.equal(w.entry.prog,'');
});
test('still-incomplete after Retry stays indeterminate and retriable',async()=>{
  const w=tileWorld((u)=>{if(u.includes('/SubPub'))throw new Error('x');return {category:{media:[],subcategories:[{key:'SubPub'}]}}});
  await w.c.fillPrograms(w.entry,'pub-x_LSE_1_VIDEO',true);await w.c.retryEntry(w.entry);
  assert.equal(w.entry.statusKey,'listIncomplete');assert.equal(w.entry.prog,'pub-x_LSE_1_VIDEO');assert.equal(w.c.isFailed(w.entry),true);
});
test('global apply and tap-to-retry use the same indeterminate handling; new key in both languages',()=>{
  assert.match(script,/else if \(x\.partial\) holdIndeterminate\(x, nk\)/);
  assert.match(script,/if \(status\.classList\.contains\('err'\) \|\| entry\.statusKey === 'slowLoading'\) retryEntry\(entry\)/);
  assert.ok(dictKeys('es').includes('listIncomplete')&&dictKeys('en').includes('listIncomplete'));
});

// ================= never show another video: black cell + "not available" =================
function worldWithSel(handler,sel){
  const w=tileWorld(handler);
  vm.runInContext('let SEL = '+JSON.stringify(sel||{coll:'',key:''})+';',w.c);
  return w;
}
const songs=(...ks)=>({category:{media:ks.map(media)}});
test('a requested publication missing from a complete list: black cell, no first-video fallback, even when not strict',async()=>{
  for(const strict of [true,false]){
    const w=tileWorld(()=>songs('rise-again_LSE_1_VIDEO','other_LSE_2_VIDEO'));
    await w.c.fillPrograms(w.entry,'pub-x_LSE_1_VIDEO',strict);
    assert.equal(w.video.src,'','nothing loaded');assert.equal(w.entry.tile.classList.contains('novideo'),true);
    assert.equal(w.entry.statusKey,'noEquiv');assert.equal(w.entry.want,'pub-x_LSE_1_VIDEO','request remembered');
  }
});
test('the remembered request is saved, so a reload cannot turn "not available" into the first video',async()=>{
  const saved=[];
  const w=tileWorld(()=>songs('rise-again_LSE_1_VIDEO'));w.c.saveState=()=>saved.push({prog:w.entry.prog,want:w.entry.want});
  await w.c.fillPrograms(w.entry,'pub-x_LSE_1_VIDEO',true);
  assert.deepEqual(saved.at(-1),{prog:'',want:'pub-x_LSE_1_VIDEO'});
  assert.match(grab(/function snapshotLanguages\([\s\S]*?\n}/),/want: x\.want \|\| ''/);
  // restoring {coll, prog:'', want}: strict on want
  const w2=tileWorld(()=>songs('rise-again_LSE_1_VIDEO'));
  await w2.c.fillPrograms(w2.entry,w2.entry.prog||'pub-x_LSE_1_VIDEO',true);
  assert.equal(w2.video.src,'');
  assert.match(script,/const wantKey = entry\.prog \|\| entry\.want \|\| inheritProg/);
});
test('when it exists in the list the tile loads exactly it and clears the request',async()=>{
  const w=tileWorld(()=>songs('rise-again_LSE_1_VIDEO','pub-x_LSE_1_VIDEO'));w.entry.want='pub-x_LSE_1_VIDEO';
  await w.c.fillPrograms(w.entry,'pub-x_LSE_1_VIDEO',true);
  assert.equal(w.video.src,'https://cdn/pub-x_LSE_1_VIDEO_r240P.mp4');assert.equal(w.entry.want,'');assert.equal(w.entry.tile.classList.contains('novideo'),false);
});
test('Retry of an unavailable tile uses the remembered request',()=>assert.match(grab(/async function retryEntry\([\s\S]*?\n}/),/fillPrograms\(x, x\.prog \|\| x\.want, !!\(x\.prog \|\| x\.want\)\)/));
test('new tiles take the mosaic selection strictly; only Apply to all writes the common selection',()=>{
  const a=grab(/async function addTile\([\s\S]*?\n}\n/);
  assert.match(a,/if \(SEL\.key\) \{[\s\S]*?inheritProg = SEL\.key;/);
  assert.doesNotMatch(a,/SEL = \{ coll: entry\.coll/,'changing a single tile cannot change the common selection');
  assert.match(script,/if \(!nk\) return;\s*SEL = \{ coll, key: nk \}/);
  assert.match(grab(/function saveState\([\s\S]*?\n}/),/JSON\.stringify\(\{ langs, sel: SEL, main: mainCode \}\)/);
});
test('an intermediate restore save keeps previously selected languages not yet mounted',()=>{
  const pending=new Map([['ASL',{code:'ASL',coll:'BIBLE',prog:'bible_19_23_2'}],['LSM',{code:'LSM',coll:'BIBLE',prog:'bible_19_23_2'}]]);
  let saved;const c=vm.createContext({tiles:new Map([['ISL',{code:'ISL',coll:'BIBLE',prog:'bible_19_23_2'}]]),pendingRestore:pending,sharedView:false,LS_KEY:'test',SEL:{coll:'BIBLE',key:'bible_19_23_2'},mainCode:'',writeStored(key,value){saved=JSON.parse(value)}});
  vm.runInContext(grab(/function snapshotLanguages\([\s\S]*?\n}\n/)+grab(/function saveState\([\s\S]*?\n}\n/),c);c.saveState();
  assert.deepEqual(saved.langs.map(x=>x.code),['ISL','ASL','LSM']);assert.equal(saved.langs[1].prog,'bible_19_23_2');
});
test('Apply replaces the queued restoration target before unmounted languages start loading',()=>{
  const first={code:'ISL',want:'bible_19_23_2'}, second={code:'ASL',prog:'old',coll:'VODStudio'}, third={code:'LSM',coll:'BIBLE',prog:'bible_19_23_2'};
  const pendingRestore=new Map([['ASL',second],['LSM',third]]),c=vm.createContext({pendingRestore});
  vm.runInContext(grab(/function updatePendingSelection\([\s\S]*?\n}\n/),c);c.updatePendingSelection('BIBLE','bible_19_23_3');
  assert.equal(first.want,'bible_19_23_2','mounted tiles are handled by the existing Apply worker');
  assert.deepEqual(JSON.parse(JSON.stringify([...pendingRestore.values()])),['ASL','LSM'].map(code=>({code,prog:'',coll:'BIBLE',want:'bible_19_23_3'})));
  assert.match(script,/updatePendingSelection\(coll, nk, alternatives\); saveState\(\)/);
  assert.match(script,/const l = pendingRestore\.get\(code\);[\s\S]{0,220}await addTile/);
});
test('sanitizeSel rejects junk',()=>{
  const c=vm.createContext({});vm.runInContext(grab(/function sanitizeSel\([\s\S]*?\n}/),c);
  assert.deepEqual(JSON.parse(JSON.stringify(c.sanitizeSel({coll:'VODMusicVideos',key:'pub-sjj_1_VIDEO'}))),{coll:'VODMusicVideos',key:'pub-sjj_1_VIDEO'});
  for(const bad of [null,{},{coll:'<x>',key:'a'},{coll:'A',key:'a b'},{coll:1,key:'a'}])assert.deepEqual(JSON.parse(JSON.stringify(c.sanitizeSel(bad))),{coll:'',key:''});
});
test('unavailable cell is black with translated text, no other video',()=>{
  assert.match(html,/\.tile\.novideo \.nomsg \{ display:flex;[^}]*background:#000/);
  assert.match(html,/\.tile\.novideo video \{ display:none; \}/);
  assert.match(script,/nomsg\.textContent = t\('naText'\)/);
  assert.match(script,/x\.nomsg\.textContent = t\(x\.tile\.classList\.contains\('verse-format-pending'\) \? 'verseFormatPending' : 'naText'\)/);
  assert.match(script,/naText: 'No disponible en esta lengua'/);
  assert.ok(dictKeys('es').includes('naText')&&dictKeys('en').includes('naText'));
});

test('older saved states are healed: blank-publication tiles in the selected collection become "not available", not first video',()=>{
  const init=script.slice(script.indexOf('async function restoreMosaic('));
  assert.match(init,/if \(!SEL\.key\) \{ const ref = restored\.find\(l => l\.prog\)/);
  assert.match(init,/!l\.prog && !l\.want && l\.coll === SEL\.coll\) \? \{ \.\.\.l, want: SEL\.key \}/);
});

// ================= titles follow the interface language =================
function titleWorld(byCode,lang){
  const calls=[];
  const c=vm.createContext({Array,Promise,Map,Math,String,Number,Object,API:'A',LANG:lang,tiles:new Map(),
    fetchJSON:async u=>{const code=u.split('/categories/')[1].split('/')[0];calls.push(code);const h=byCode[code];if(!h)throw new Error('HTTP 404');return h(u);}});
  vm.runInContext([formatHelpers,grab(/function normKey\([^\n]*/),categoryRequests,grab(/async function fetchCollection\([\s\S]*?\n}\n/),grab(/function reviveItem\([\s\S]*?\n}/),grab(/function cachedListing\([\s\S]*?\n}/),grab(/const UI_SOURCES[^\n]*/),'const titleCache = new Map();',
    grab(/function titleKey\([^\n]*/),grab(/function uiTitles\([\s\S]*?\n}\n/),grab(/function localTitle\([^\n]*/),grab(/function localGroup\([^\n]*/)].join('\n'),c);
  return {c,calls};
}
const own=(agn,title,group='')=>({naturalKey:agn.replace('_','_LSE_'),agnostic:agn,title,group});
const mk=(agn,title)=>({type:'video',naturalKey:agn.replace('_','_X_'),languageAgnosticNaturalKey:agn,title});
const listing=(group,...ms)=>()=>({category:{media:[],subcategories:[{key:'g',name:group,media:ms}]}});
test('English UI: Spanish sign-language titles are shown in English, groups too; Spanish UI keeps Spanish',async()=>{
  const lse=own('pub-osg_1_VIDEO','Vuelvan a vivir');
  const w=titleWorld({E:listing('Original Songs',mk('pub-osg_1_VIDEO','Rise Again')),ASL:listing('x'),S:listing('Canciones originales',mk('pub-osg_1_VIDEO','Vuelvan a vivir')),LSE:listing('x')},'en');
  const tm=await w.c.uiTitles('VODMusicVideos');
  assert.equal(w.c.localTitle(lse,tm),'Rise Again');assert.equal(w.c.localGroup({...lse,group:'Canciones originales'},tm),'Original Songs');
  const w2=titleWorld({E:listing('Original Songs',mk('pub-osg_1_VIDEO','Rise Again')),S:listing('Canciones originales',mk('pub-osg_1_VIDEO','Vuelvan a vivir')),ASL:listing('x'),LSE:listing('x')},'es');
  assert.equal(w2.c.localTitle(lse,await w2.c.uiTitles('VODMusicVideos')),'Vuelvan a vivir');
  assert.ok(w2.calls.every(c=>['S','LSE'].includes(c)),'Spanish UI never asks the English listing');assert.ok(w.calls.every(c=>['E','ASL'].includes(c)));
});
test('old songbook keys map to the renamed one (sjj -> sjjm), same songs',async()=>{
  const w=titleWorld({E:listing('Meetings',mk('pub-sjjm_1_VIDEO',"1. Jehovah's Attributes")),ASL:listing('x')},'en');
  const tm=await w.c.uiTitles('VODMusicVideos');
  assert.equal(w.c.localTitle(own('pub-sjj_1_VIDEO','1. Las cualidades principales de Jehová'),tm),"1. Jehovah's Attributes");
});
test('items only present in sign languages fall back to an English-locale sign language, then to their own title',async()=>{
  const w=titleWorld({E:listing('x'),ASL:listing('Sing to Jehovah—Meetings',mk('pub-sn_1_VIDEO','001 – Jehovah’s Attributes'))},'en');
  const tm=await w.c.uiTitles('VODMusicVideos');
  assert.equal(w.c.localTitle(own('pub-sn_1_VIDEO','001 – Atributos'),tm),'001 – Jehovah’s Attributes');
  assert.equal(w.c.localTitle(own('pub-zz_9_VIDEO','Título propio'),tm),'Título propio');
  assert.equal(w.c.localTitle(own('pub-zz_9_VIDEO','Título propio'),undefined),'Título propio');
});
test('failed title lookups are not cached and never break the list',async()=>{
  let fail=true;const w=titleWorld({E:()=>{if(fail)throw new Error('x');return listing('g',mk('pub-a_1_VIDEO','A'))()},ASL:()=>{if(fail)throw new Error('x');return {category:{}}}},'en');
  let tm=await w.c.uiTitles('C');assert.equal(tm.size,0);fail=false;tm=await w.c.uiTitles('C');assert.equal(tm.size,1);
});
test('labels use localTitle everywhere: tile lists, global list, and in-place relabel on language switch',()=>{
  assert.match(script,/o\.textContent = localTitle\(it, tm\)/);
  assert.match(script,/og\.label = localGroup\(arr\[0\], tm\)/);
  assert.doesNotMatch(script,/o\.textContent = it\.title/);
  assert.match(grab(/async function refreshGlobalPrograms\([\s\S]*?\n}\n/),/localTitle\(it, tm\)/);
  const sl=grab(/function setLang\([\s\S]*?\n}\n/);assert.match(sl,/for \(const x of tiles\.values\(\)\) relabelTile\(x\)/);
  const r=grab(/async function relabelTile\([\s\S]*?\n}\n/);assert.doesNotMatch(r,/x\.video|\.load\(\)|loadTileProgram|fillPrograms/,'switching language never touches the videos');
  assert.match(script,/if \(lang0 !== LANG\) tm = await uiTitles/);
});

// ================= nothing plays by itself: load paused, then play together =================
test('loading a tile never plays it; the source is set and the video waits paused',async()=>{
  const w=tileWorld(()=>songs('pub-x_LSE_1_VIDEO'));
  await w.c.fillPrograms(w.entry,'pub-x_LSE_1_VIDEO',true);
  assert.equal(w.video.src,'https://cdn/pub-x_LSE_1_VIDEO_r240P.mp4');assert.equal(w.video.played,0);assert.equal(w.video.paused,true);assert.equal(w.entry.shouldPlay,false);
});
test('a new publication on a playing tile loads paused too',async()=>{
  const w=tileWorld(()=>songs('a_LSE_1_VIDEO','b_LSE_2_VIDEO'));w.entry.shouldPlay=true;
  await w.c.fillPrograms(w.entry,'b_LSE_2_VIDEO',true);assert.equal(w.entry.shouldPlay,false);assert.equal(w.video.played,0);
});
test('retry of a failed tile reloads without playing',async()=>{
  const w=tileWorld(()=>songs('pub-x_LSE_1_VIDEO'));await w.c.fillPrograms(w.entry,'pub-x_LSE_1_VIDEO',true);
  w.entry.status.classList.add('err');w.entry.status.style.display='';w.entry.shouldPlay=true;
  await w.c.retryEntry(w.entry);assert.equal(w.video.played,0);assert.equal(w.entry.shouldPlay,false);
});
test('only Play all / Sync start playback; Pause all clears every intent',async()=>{
  const vs=[new FV(),new FV()];const w=syncWorld(vs);
  await sleep(5);assert.deepEqual(vs.map(v=>v.played),[0,0],'nothing plays before Play all');
  await w.run('startTogether()');assert.deepEqual(vs.map(v=>v.played),[1,1]);
  assert.equal([...w.c.tiles.values()].every(x=>x.shouldPlay),true);
  assert.match(script,/for \(const x of tiles\.values\(\)\) \{ x\.shouldPlay = false; x\.resumeAfterSwap = false; x\.video\.pause\(\); \}/);
});
test('static: no autoplay or periodic restart of paused players',()=>{
  assert.match(script,/video\.autoplay = false/);
  const plays=[...script.matchAll(/\.play\(\)/g)].length;
  assert.equal(plays,3,'startTogether also handles group repeats; recovery can start only the recovered exact video');
  const rs=grab(/function resumeAfterSwap\(entry\) \{[\s\S]*?\n}/);
  assert.match(rs,/if \(!userPaused\) entry\.video\.play\(\)/,'a playing tile keeps playing after a swap; Pause all still wins');
  assert.doesNotMatch(rs,/shouldPlay/,'app intent is not consulted: the element state rules');
  assert.match(grab(/function onVerseEnded[\s\S]*?\n}\n/),/!x\.shouldPlay/,'the third play() is only the verse-loop restart, gated on shouldPlay');
  assert.doesNotMatch(script,/autoResume/,'no timer may call play again merely because a tile is paused');
  assert.match(script,/video\.addEventListener\('loadeddata', loaded\)/,'a loaded paused tile does not stay on "Loading…"');
});

test('Remove all: stops a running Add-all loop and a restore, and a late list load never revives a tile',async()=>{
  assert.match(script,/function clearTiles\(\) \{\s*mosaicGen\+\+; stopAddingAll = true;/);
  assert.match(script,/if \(stopAddingAll \|\| gen !== mosaicGen\) break;/);
  assert.match(script,/if \(gen0 !== mosaicGen\) break;/);
  assert.match(script,/if \(tiles\.get\(entry\.code\) !== entry\) return;/);
  const mk=()=>({paused:false,pause(){this.paused=true},removeAttribute(){},load(){}});
  const removed=[];
  const c=vm.createContext({tiles:new Map(),pendingRestore:new Map(),selectionGen:0,clearTimeout,Promise,setTimeout,Array,
    updateRetryUI(){},updateCounter(){},saveState(){},refreshGlobalPicker(){},renderAddList(){},cancelSync(){c.cancelled=true},cancelled:false});
  vm.runInContext('let mosaicGen = 0; let stopAddingAll = false; let audible = {}; let mainCode = "L1"; const grid = {classList:{remove(){}}};'+grab(/function cancelRetry\([^\n]*\n/)+grab(/function clearTiles\(\) \{[\s\S]*?\n}\n/)+grab(/function removeAllTiles\(\) \{[\s\S]*?\n}\n/),c);
  const vids=[mk(),mk(),mk()];
  vids.forEach((v,i)=>c.tiles.set('L'+i,{video:v,tile:{remove(){removed.push(i)}}}));
  vm.runInContext('removeAllTiles()',c);
  assert.equal(c.tiles.size,0);assert.deepEqual(removed,[0,1,2]);assert.ok(vids.every(v=>v.paused));
  assert.equal(vm.runInContext('mosaicGen',c),1);assert.equal(vm.runInContext('stopAddingAll',c),true);
  assert.equal(vm.runInContext('audible',c),null);assert.ok(c.cancelled);
  // the guard in loadTileProgram: a removed entry is ignored
  const c2=vm.createContext({tiles:new Map(),SEL:{},clearTimeout});
  vm.runInContext(grab(/function cancelRetry\([^\n]*\n/)+grab(/async function loadTileProgram\(entry, item\) \{[\s\S]*?\n}\n/),c2);
  const ghost={code:'X',video:mk(),status:{},tile:{classList:{remove(){throw new Error('touched')},add(){}}}};
  await vm.runInContext('loadTileProgram',c2)(ghost,{naturalKey:'k',media:{}}); // not in tiles: returns before touching anything
  assert.equal(ghost.prog,undefined);
});

function retryWorld(){
  const c=vm.createContext({tiles:new Map(),setTimeout,clearTimeout,reloadFailedMedia(x){ x.video.load(); x.armWatchdog(); }});
  vm.runInContext(grab(/function cancelRetry\([^\n]*\n/)+grab(/function scheduleRetry\([\s\S]*?\n}\n/),c);
  const mkv=(src)=>({src,loads:0,load(){this.loads++}});
  return {c,mkv};
}
const wait=ms=>new Promise(r=>setTimeout(r,ms));
test('auto-retry: error then Remove all, the timer never restores the source',async()=>{
  const {c,mkv}=retryWorld();const x={code:'L',video:mkv('A'),armWatchdog(){this.armed=true}};c.tiles.set('L',x);
  c.scheduleRetry(x,20);c.tiles.clear();vm.runInContext('1',c);
  await wait(60);assert.equal(x.video.src,'A');assert.equal(x.video.loads,0);assert.ok(!x.armed);
  // and the explicit cancel clears the timer too
  const y={code:'M',video:mkv('A')};c.tiles.set('M',y);c.scheduleRetry(y,20);c.cancelRetry(y);await wait(60);assert.equal(y.video.loads,0);
});
test('auto-retry: error then another source, the timer never goes back to the old one',async()=>{
  const {c,mkv}=retryWorld();const x={code:'L',video:mkv('songA')};c.tiles.set('L',x);
  c.scheduleRetry(x,20);x.video.src='songB'; // no cancel: the identity guard alone must hold
  await wait(60);assert.equal(x.video.src,'songB');assert.equal(x.video.loads,0);
});
test('auto-retry: a live tile with the same source is reloaded once',async()=>{
  const {c,mkv}=retryWorld();const x={code:'L',video:mkv('songA'),armWatchdog(){this.armed=true}};c.tiles.set('L',x);
  c.scheduleRetry(x,20);await wait(60);assert.equal(x.video.src,'songA');assert.equal(x.video.loads,1);assert.ok(x.armed);
});
test('slow or unsupported media cannot enter the automatic retry queue; a confirmed network error enters once',()=>{
  const calls=[];const c=vm.createContext({setStatus:(x,s)=>calls.push(s),scheduleRetry:(x,ms)=>calls.push(ms)});
  vm.runInContext(grab(/function maybeRetryMedia\([\s\S]*?\n}/),c);
  const retry=vm.runInContext('maybeRetryMedia',c);
  const tile={classList:{contains:()=>false}}, x={tile,video:{src:'https://media.invalid/slow.mp4'}};
  assert.equal(retry(x),false); assert.equal(x.autoRetryUsed,undefined);
  for(const code of [1,3,4]){x.video.error={code}; assert.equal(retry(x),false);}
  x.video.error={code:2};assert.equal(retry(x),true);assert.equal(retry(x),false);
  assert.deepEqual(calls,['retrying',3000]);
  const watchdog=grab(/const armWatchdog = \(\) => \{[\s\S]*?\n  };/);
  assert.match(watchdog,/setStatus\(entry, 'slowLoading'\)/); assert.doesNotMatch(watchdog,/maybeRetryMedia|scheduleRetry|\.load\(|undefined, true/);
  assert.match(grab(/function reloadFailedMedia\([\s\S]*?\n}/),/automatic && v\.error\?\.code !== 2/);
});

test('auto-retry wiring: error handler uses scheduleRetry; source change, tile ✕ and Remove all cancel it',()=>{
  assert.match(script,/setStatus\(x, 'retrying'\);\s*scheduleRetry\(x, 3000\);/);
  assert.match(script.match(/async function loadTileProgram[\s\S]*?\n}\n/)[0],/cancelRetry\(entry\)/);
  assert.match(script,/cancelRetry\(entry\); video\.pause\(\)/);
  assert.match(script.match(/function clearTiles[\s\S]*?\n}\n/)[0],/cancelRetry\(x\)/);
  assert.match(script.match(/async function retryEntry[\s\S]*?\n}\n/)[0],/removed while queued/);
});

test('Pause all: after it nothing replays by itself, including tiles added later, until Play all',async()=>{
  const a=new FV(),b=new FV();const w=syncWorld([a,b]);
  await w.run('startTogether()');assert.equal(a.played,1);assert.equal(b.played,1);
  // the real Pause all handler
  const h=script.match(/getElementById\('pauseAll'\)\.addEventListener\('click', \(\) => \{([^\n]*)\}\);/)[1];
  w.run('(()=>{'+h+'})()');
  assert.ok(a.paused&&b.paused);assert.ok([...w.c.tiles.values()].every(x=>x.shouldPlay===false));
  const late=new FV();w.c.tiles.set('LATE',(function(v){return {video:v,tile:{classList:{contains:()=>false}},code:'LATE'}})(late));
  assert.equal(a.played,1);assert.equal(b.played,1);assert.equal(late.played,0,'a tile added after Pause all stays paused');
  // Play all starts everyone again, together
  await w.run('startTogether()');assert.equal(late.played,1);assert.equal(a.played,2);
});

// ---- Bible passage (book, chapter, verse) ----
function bibleCtx(extra){
  const c=vm.createContext(Object.assign({Map,Number,Math,String,Array,Object,Promise,JSON,encodeURIComponent,setTimeout,clearTimeout,LANG:'es'},extra||{}));
  vm.runInContext([formatHelpers,grab(/const PUBMEDIA[^\n]*/),grab(/const BIBLE_NAMES[^\n]*/),grab(/const BIBLE_CHAPTERS[^\n]*/),grab(/let BIBLE_TIMEOUT[^\n]*/),grab(/function bibleKey\([^\n]*/),grab(/function parseBibleKey\([\s\S]*?\n}\n/),grab(/function bibleLabel\([^\n]*/),grab(/function timeToSec\([^\n]*/),'const bibleCache = new Map();',grab(/function fetchBibleChapter\([\s\S]*?\n}\n/),grab(/function pickRes\([\s\S]*?\n}/),'let qualityPref = 240;'].join('\n'),c);
  return c;
}
test('Bible data: 66 books, 1189 chapters, names in ES and EN, strict keys',()=>{
  const c=bibleCtx();const run=x=>vm.runInContext(x,c);
  assert.equal(run('BIBLE_CHAPTERS.length'),66);assert.equal(run('BIBLE_CHAPTERS.reduce((a,b)=>a+b,0)'),1189);
  assert.equal(run('BIBLE_NAMES.es.length'),66);assert.equal(run('BIBLE_NAMES.en.length'),66);
  assert.equal(run('BIBLE_NAMES.es[42]'),'Juan');assert.equal(run('BIBLE_NAMES.en[42]'),'John');assert.equal(run('BIBLE_NAMES.es[18]'),'Salmos');
  assert.equal(run("bibleKey(43,3,16)"),'bible_43_3_16');assert.equal(run("bibleKey(43,3,0)"),'bible_43_3');
  assert.deepEqual(JSON.parse(run("JSON.stringify(parseBibleKey('bible_43_3_16'))")),{book:43,chapter:3,verse:16});
  assert.deepEqual(JSON.parse(run("JSON.stringify(parseBibleKey('bible_19_150'))")),{book:19,chapter:150,verse:0});
  for(const bad of ['bible_43_22','bible_67_1','bible_0_1','bible_43_0','bible_43_3_x','pub-sjjm_S_1_VIDEO','','bible_43_3_16_1','../x'])assert.equal(run('parseBibleKey('+JSON.stringify(bad)+')'),null,bad);
  assert.equal(run("bibleLabel({book:43,chapter:3,verse:16})"),'Juan 3:16');assert.equal(run("LANG='en';bibleLabel({book:43,chapter:3,verse:0})"),'John 3');
  assert.equal(run("timeToSec('00:03:17.664')"),197.664);assert.ok(Number.isNaN(run("timeToSec('x')")));
});
test('fetchBibleChapter: smallest file, verse markers from the entry that has them, 404 = none, network error = failed and not cached',async()=>{
  const body={files:{ASL:{MP4:[
    {track:3,file:{url:'https://cdn/x_ASL_03_r720P.mp4'},duration:582,markers:{markers:[{verseNumber:1,startTime:'00:00:02.035'},{verseNumber:16,startTime:'00:03:17.664'}]}},
    {track:3,file:{url:'https://cdn/x_ASL_03_r240P.mp4'},duration:582,markers:null},
    {track:3,file:{url:'https://cdn/x_ASL_03_r360P.mp4'},duration:582,markers:null}]}}};
  let mode='ok',calls=[];
  const c=bibleCtx({fetchJSON:async u=>{calls.push(u);if(mode==='ok')return body;if(mode==='404')throw new Error('HTTP 404');throw new Error('network')}});
  const r=await vm.runInContext("fetchBibleChapter('ASL',43,3)",c);
  assert.equal(r.state,'ok');assert.match(r.src,/r240P/);assert.equal(r.verses.get(16),197.664);assert.equal(r.verses.size,2);
  assert.match(calls[0],/langwritten=ASL&booknum=43&track=3/);
  await vm.runInContext("fetchBibleChapter('ASL',43,3)",c);assert.equal(calls.length,1,'cached');
  mode='404';assert.equal((await vm.runInContext("fetchBibleChapter('JSL',43,3)",c)).state,'none');
  mode='net';assert.equal((await vm.runInContext("fetchBibleChapter('ASL',44,3)",c)).state,'failed');
  mode='ok';assert.equal((await vm.runInContext("fetchBibleChapter('ASL',44,3)",c)).state,'ok','a failure is not cached');
  body.files.ASL.MP4=[{track:2,file:{url:'https://cdn/x_ASL_02_r240P.mp4'},duration:1,markers:null}];
  assert.equal((await vm.runInContext("fetchBibleChapter('ASL',43,4)",c)).state,'none','another chapter is never used');
});
function fillWorld(chapter){
  const log=[],side=[];
  const opt=()=>({});
  const sel={innerHTML:'',classList:{remove(){}},options:[],appendChild(o){this.options.push(o)},selectedIndex:-1,title:''};
  const c=bibleCtx({SEL:{coll:'',key:''},tiles:new Map(),saveState(){side.push('save')},cancelRetry(e){side.push('cancelRetry')},sortTiles(){},
    document:{createElement:()=>opt()},
    setStatus:(e,k,a,err)=>{(k==='loading'?side:log).push(k==='loading'?'loading':['status',k,!!err])},
    markUnavailable:(e,k)=>log.push(['unavailable',k]),
    loadTileProgram:async(e,it)=>log.push(['load',it.naturalKey,it.startAt,!!it.verseNote,it.bibleSrc]),
    __ch:chapter});
  vm.runInContext('fetchBibleChapter = async () => __ch;',c);
  vm.runInContext(grab(/function verseEnd\([\s\S]*?\n}\n/),c);
  vm.runInContext(grab(/async function fillBible\([\s\S]*?\n}\n/),c);
  const entry={code:'LSE',coll:'BIBLE',prog:'',want:'',sel,tile:{classList:{add(){},remove(){}}},video:{src:'old.mp4',paused:false,pauses:0,pause(){this.paused=true;this.pauses++},removeAttribute(){this.src=''},load(){}},note:{textContent:'x'},startAt:123,shouldPlay:true,items:[]};
  c.tiles.set('LSE',entry);
  return {c,entry,log,side};
}
test('Bible tile: loads exactly the requested chapter at its verse; no verse = chapter start; missing verse marker = unavailable cell',async()=>{
  const ok={state:'ok',src:'https://cdn/a_r240P.mp4',verses:new Map([[16,197.6]])};
  let w=fillWorld(ok);await vm.runInContext('fillBible',w.c)(w.entry,'bible_43_3_16');
  assert.deepEqual(w.log,[['load','bible_43_3_16',197.6,false,'https://cdn/a_r240P.mp4']]);
  w=fillWorld(ok);await vm.runInContext('fillBible',w.c)(w.entry,'bible_43_3');assert.deepEqual(w.log,[['load','bible_43_3',0,false,'https://cdn/a_r240P.mp4']]);
  w=fillWorld(ok);await vm.runInContext('fillBible',w.c)(w.entry,'bible_43_3_99');assert.deepEqual(w.log,[['unavailable','bible_43_3_99']],'no marker for the verse: black cell, the chapter is not loaded from its start');
  w=fillWorld({state:'ok',src:'https://cdn/a_r240P.mp4',verses:new Map()});await vm.runInContext('fillBible',w.c)(w.entry,'bible_43_3');assert.deepEqual(w.log,[['load','bible_43_3',0,false,'https://cdn/a_r240P.mp4']],'whole chapter is unchanged even without markers');
  w=fillWorld({state:'ok',src:'https://cdn/a_r240P.mp4',verses:new Map([[16,197.6],[17,210]])});await vm.runInContext('fillBible',w.c)(w.entry,'bible_43_3_17');assert.equal(w.log[0][0],'load');
});
test('Bible tile: language without the chapter is a black unavailable cell, never another passage; a failed request is retriable',async()=>{
  let w=fillWorld({state:'none'});await vm.runInContext('fillBible',w.c)(w.entry,'bible_43_3_16');
  assert.deepEqual(w.log,[['unavailable','bible_43_3_16']]);
  w=fillWorld({state:'failed'});await vm.runInContext('fillBible',w.c)(w.entry,'bible_43_3_16');
  assert.deepEqual(w.log,[['status','loadErr',true]]);assert.equal(w.entry.want,'bible_43_3_16');assert.equal(w.entry.prog,'bible_43_3_16');
  w=fillWorld({state:'ok',src:'https://cdn/a.mp4',verses:new Map()});await vm.runInContext('fillBible',w.c)(w.entry,'garbage');
  assert.equal(w.log[0][1],'bible_43_3','an invalid key falls back to the default passage, never to a video of another kind');
});
test('Bible tile: removed tile or replaced request is ignored',async()=>{
  const w=fillWorld({state:'ok',src:'https://cdn/a.mp4',verses:new Map()});
  const p=vm.runInContext('fillBible',w.c)(w.entry,'bible_43_3');w.c.tiles.clear();await p;assert.deepEqual(w.log,[]);
  const w2=fillWorld({state:'ok',src:'https://cdn/a.mp4',verses:new Map()});
  const p2=vm.runInContext('fillBible',w2.c)(w2.entry,'bible_43_3');w2.entry.coll='VODMusicVideos';await p2;assert.deepEqual(w2.log,[],'the tile moved to another section meanwhile');
});
test('Play all on a Bible passage starts each tile at its own verse; other videos keep the common timestamp',async()=>{
  const a=new FV({_t:0}),b=new FV({_t:0}),o=new FV({_t:50});
  const w=syncWorld([a,b,o]);w.c.tiles.get('L0').startAt=179.9;w.c.tiles.get('L1').startAt=197.6;
  await w.run('startTogether()');
  assert.equal(a.played,1);assert.equal(b.played,1);assert.equal(o.played,1);
  assert.ok(Math.abs(a._t-179.9)<0.01);assert.ok(Math.abs(b._t-197.6)<0.01);assert.ok(Math.abs(o._t-50)<0.01);
});
test('Bible wiring: collection, global selects, apply, share link, per-tile seek',()=>{
  assert.match(script,/\['BIBLE', t\('bibleColl'\)\]/);
  assert.match(script,/if \(entry\.coll === 'BIBLE'\) return fillBible\(entry, keepProg, listOnly\)/);
  assert.match(script,/if \(isBible\) \{[^\n]*await fillBible\(x, nk\); return; \}/);
  assert.match(script,/loadedmetadata', \(\) => \{[^\n]*\n[^\n]*checkReady[^\n]*\n\s*if \(entry\.swapPos != null\)/);
  assert.match(script,/else if \(entry\.startAt > 0 && Number\.isFinite\(video\.duration\)/);
  assert.match(script,/const targetOf = s =>/);
  const c=vm.createContext({URLSearchParams,Number,Math,String,Array});
  vm.runInContext([grab(/function validLanguageCode\([\s\S]*?\n}/),grab(/function buildShareHash\([\s\S]*?\n}/),grab(/function parseShareHash\([\s\S]*?\n}/)].join('\n'),c);
  const h=vm.runInContext("buildShareHash(['LSE','ASL'],'BIBLE','bible_43_3_16')",c);
  const r=vm.runInContext("parseShareHash("+JSON.stringify('#'+h)+",['BIBLE','VODBible'])",c);
  assert.deepEqual(JSON.parse(JSON.stringify(r)),{langs:[{code:'LSE',coll:'BIBLE',prog:'bible_43_3_16'},{code:'ASL',coll:'BIBLE',prog:'bible_43_3_16'}],sel:{coll:'BIBLE',key:'bible_43_3_16'}});
});
test('Bible tile: a slow answer for an older passage never overrides the newer request',async()=>{
  const w=fillWorld({state:'none'});
  let rel1;const slow=new Promise(r=>rel1=r);
  vm.runInContext('fetchBibleChapter = async (code, b, ch) => ch === 3 ? __slow : __fast;',w.c);
  w.c.__slow=slow;w.c.__fast={state:'ok',src:'https://cdn/new.mp4',verses:new Map()};
  const first=vm.runInContext('fillBible',w.c)(w.entry,'bible_43_3');
  await vm.runInContext('fillBible',w.c)(w.entry,'bible_43_4');
  rel1({state:'ok',src:'https://cdn/old.mp4',verses:new Map()});await first;
  assert.deepEqual(w.log,[['load','bible_43_4',0,false,'https://cdn/new.mp4']]);
});

test('"For all" follows the restored mosaic selection until the user picks a section by hand',()=>{
  const c=vm.createContext({});vm.runInContext(grab(/function pickGlobalColl\([\s\S]*?\n}\n/),c);
  const keys=['StudioMonthlyPrograms','VODMusicVideos','BIBLE'];const p=(...a)=>vm.runInContext('pickGlobalColl',c)(...a);
  assert.equal(p(keys,{coll:'BIBLE',key:'bible_19_23_4'},'BIBLE','StudioMonthlyPrograms',false),'BIBLE','restored passage: the picker shows the Bible, not the first option');
  assert.equal(p(keys,{coll:'VODMusicVideos',key:'k'},'VODMusicVideos','StudioMonthlyPrograms',false),'VODMusicVideos');
  assert.equal(p(keys,{coll:'BIBLE',key:'bible_19_23_4'},'BIBLE','VODMusicVideos',true),'VODMusicVideos','the user picked a section: it is kept');
  assert.equal(p(keys,{coll:'',key:''},'VODMusicVideos','',false),'VODMusicVideos','no selection: first tile section');
  assert.equal(p(keys,{coll:'GONE',key:'x'},'','',false),'','unknown section is ignored');
  assert.match(script,/addEventListener\('change', \(\) => \{\s*globTouched = true;/);
  assert.match(script,/pickGlobalColl\(keys, SEL/);
});

test('Bible tile: asking for a new passage stops the old one at once, before the API answers, and keeps the request',async()=>{
  const w=fillWorld({state:'none'});
  let rel;const hang=new Promise(r=>rel=r);w.c.__hang=hang;
  vm.runInContext('fetchBibleChapter = async () => __hang;',w.c);
  const e=w.entry;e.prog='bible_43_1';e.items=[{naturalKey:'bible_43_1'}];
  const pending=vm.runInContext('fillBible',w.c)(e,'bible_43_3_16');
  // the API has not answered yet
  assert.equal(e.video.paused,true);assert.ok(e.video.pauses>=1,'the old video was paused immediately');
  assert.equal(e.video.src,'','the old source was removed');assert.equal(e.startAt,undefined);assert.equal(e.shouldPlay,false);
  assert.equal(e.prog,'','nothing is signed as the old passage');assert.equal(e.want,'bible_43_3_16','the attempt is kept for Retry and saveState');
  assert.equal(e.items.length,0);assert.equal(e.note.textContent,'');
  assert.ok(w.side.includes('cancelRetry')&&w.side.includes('loading')&&w.side.includes('save'),'retry cancelled, loading shown, state saved');
  assert.equal(e.sel.options[0].value,'bible_43_3_16','the selector already shows the requested passage');
  rel({state:'ok',src:'https://cdn/n.mp4',verses:new Map([[16,50]])});await pending;
  assert.deepEqual(w.log,[['load','bible_43_3_16',50,false,'https://cdn/n.mp4']]);
});
test('Bible request that hangs becomes a retriable failure after the timeout',async()=>{
  const c=bibleCtx({fetchJSON:()=>new Promise(()=>{})});vm.runInContext('BIBLE_TIMEOUT = 30;',c);
  assert.equal((await vm.runInContext("fetchBibleChapter('LSE',43,3)",c)).state,'failed');
  vm.runInContext("fetchJSON = async () => ({files:{LSE:{MP4:[{track:3,file:{url:'https://cdn/a_r240P.mp4'},duration:1,markers:null}]}}})",c);
  assert.equal((await vm.runInContext("fetchBibleChapter('LSE',43,3)",c)).state,'ok','the timed-out failure is not cached');
  assert.match(script,/entry\.prog = ''; entry\.want = key;/);
});

// --- a chosen verse repeats instead of running on ---
test('verseEnd: next marker after the verse, none for the last verse',()=>{
  const c=vm.createContext({Infinity});vm.runInContext(grab(/function verseEnd\([\s\S]*?\n}\n/),c);
  const m=new Map([[1,0],[2,10],[3,25.5]]);c.m=m;
  assert.equal(vm.runInContext('verseEnd(m,10)',c),25.5);assert.equal(vm.runInContext('verseEnd(m,0)',c),10);
  assert.equal(vm.runInContext('verseEnd(m,25.5)',c),undefined);
});
function loopCtx(){
  const c=vm.createContext({Number,Promise,syncing:false,userPaused:false,tiles:new Map()});
  vm.runInContext([grab(/function loopVerse\([\s\S]*?\n}\n/),grab(/function onVerseSeek\([\s\S]*?\n}\n/),grab(/function onTilePlay\([\s\S]*?\n}\n/),grab(/function onTilePause\([\s\S]*?\n}\n/),grab(/function verseSeekWindow\([\s\S]*?\n}\n/),grab(/function verseSeekTarget\([\s\S]*?\n}\n/),grab(/function onVerseEnded\([\s\S]*?\n}\n/)].join('\n'),c);
  return c;
}
function loopTile(o){
  const v={paused:false,ended:false,seeking:false,currentTime:10,duration:100,src:'https://cdn/x.mp4',error:null,plays:0,play(){this.plays++;this.paused=false;return Promise.resolve()}};
  const x=Object.assign({code:'ASL',loop:true,startAt:10,endAt:25,shouldPlay:true,loopSrc:'https://cdn/x.mp4',tile:{classList:{contains:()=>false}},video:v},o);
  return x;
}
test('loopVerse wraps on a real crossing of endAt, even after a long throttled gap',()=>{
  const c=loopCtx(),run=x=>{c.x=x;return vm.runInContext('loopVerse(x)',c)};
  const x=loopTile();
  for(const t of [10,15,24.9]){x.video.currentTime=t;assert.equal(run(x),false);}
  x.video.currentTime=25.04;assert.equal(run(x),true);assert.equal(x.video.currentTime,10);
  const y=loopTile();y.video.currentTime=20;run(y);y.video.currentTime=40;assert.equal(run(y),true,'tab throttled for several seconds: crossing still detected');assert.equal(y.video.currentTime,10);
});
test('native seeks stay within the selected verse and do not fake a playback crossing',()=>{
  const c=loopCtx(),run=x=>{c.x=x;return vm.runInContext('loopVerse(x)',c)},seek=x=>{c.x=x;vm.runInContext('onVerseSeek(x)',c)};
  const x=loopTile();x.video.currentTime=15;run(x);
  x.video.currentTime=25.05;seek(x);assert.equal(x.video.currentTime,24.9);assert.equal(run(x),false);
  x.video.currentTime=60;seek(x);assert.equal(x.video.currentTime,24.9);
  x.video.currentTime=5;seek(x);assert.equal(x.video.currentTime,10);
  x.video.currentTime=12;seek(x);run(x);x.video.currentTime=25.2;assert.equal(run(x),true);assert.equal(x.video.currentTime,10);
  const y=loopTile();y.video.currentTime=24;run(y);y.video.currentTime=25.1;y.video.seeking=true;assert.equal(run(y),false,'mid-seek sample ignored');assert.equal(y.loopPrev,24);
  const whole=loopTile({loop:false});whole.video.currentTime=55;seek(whole);assert.equal(whole.video.currentTime,55);
});
test('loopVerse does nothing when paused, without loop, without an end marker, or with no previous sample',()=>{
  const c=loopCtx(),run=x=>{c.x=x;return vm.runInContext('loopVerse(x)',c)};
  for(const o of [{video:Object.assign(loopTile().video,{paused:true})},{loop:false},{endAt:undefined}]){
    const x=loopTile(o);x.video.currentTime=24;run(x);x.video.currentTime=26;assert.equal(run(x),false);assert.equal(x.video.currentTime,26);
  }
  const z=loopTile();z.video.currentTime=15;run(z);z.video.currentTime=30;c.syncing=true;assert.equal(run(z),false,'no wrap while syncing');c.syncing=false;
  const w=loopTile({loopSrc:'https://cdn/old.mp4'});w.video.currentTime=15;run(w);w.video.currentTime=30;assert.equal(run(w),false,'source changed');
  const x=loopTile();x.video.currentTime=26;assert.equal(run(x),false,'first sample after a (re)load is not a crossing');
});
test('polling complete videos never reads the native currentTime property', () => {
  const c = loopCtx();
  let reads = 0;
  c.x = loopTile({ loop: false });
  Object.defineProperty(c.x.video, 'currentTime', { get() { reads += 1; return 42; } });
  for (let i = 0; i < 10; i++) assert.equal(vm.runInContext('loopVerse(x)', c), false);
  assert.equal(reads, 0);
});
test('onVerseEnded: the last verse restarts only after natural playback to the chapter end; paused, stopped or non-loop tiles stay put',()=>{
  const c=loopCtx(),end=x=>{c.x=x;c.tiles=new Map([['ASL',x]]);return vm.runInContext('onVerseEnded(x)',c)};
  let x=loopTile({endAt:undefined});x.video.paused=true;x.video.ended=true;x.video.currentTime=99;x.loopPrev=99;
  assert.equal(end(x),true);assert.equal(x.video.plays,1);assert.equal(x.video.currentTime,10);
  x=loopTile({shouldPlay:false,endAt:undefined});x.video.paused=true;x.video.ended=true;x.video.currentTime=99;x.loopPrev=99;
  assert.equal(end(x),false);assert.equal(x.video.plays,0,'paused by the user (shouldPlay false): no play()');assert.equal(x.video.currentTime,99);
  x=loopTile({loop:false,endAt:undefined});x.video.currentTime=99;x.loopPrev=99;assert.equal(end(x),false);assert.equal(x.video.plays,0);
  x=loopTile({endAt:undefined});x.video.src='';x.loopPrev=99;assert.equal(end(x),false);assert.equal(x.video.plays,0);
  const none=(label,f)=>{const t=loopTile({endAt:undefined});t.video.paused=true;t.video.ended=true;t.video.currentTime=99;t.loopPrev=99;c.userPaused=false;c.syncing=false;f(t);assert.equal(end(t),false,label);assert.equal(t.video.plays,0,label);assert.equal(t.video.currentTime,99,label);c.userPaused=false;c.syncing=false;};
  none('Pause all',t=>{c.userPaused=true;});
  none('syncing',t=>{c.syncing=true;});
  none('source changed',t=>{t.video.src='https://cdn/other.mp4';});
  none('load error',t=>{t.video.error={code:2};});
  none('shown as unavailable',t=>{t.tile={classList:{contains:k=>k==='novideo'}};});
  x=loopTile({endAt:undefined});x.video.paused=true;x.video.ended=true;x.loopPrev=99;c.tiles=new Map([['ASL',loopTile()]]);c.x=x;assert.equal(vm.runInContext('onVerseEnded(x)',c),false,'stale entry (tile removed or replaced)');assert.equal(x.video.plays,0);
});
test('last verse: native play enables a natural loop, a native pause clears intent, and a seek cannot fake the end',()=>{
  const c=loopCtx();const x=loopTile({endAt:undefined,shouldPlay:false});c.x=x;c.tiles.set('ASL',x);
  const run=what=>vm.runInContext(what+'(x)',c);
  run('onTilePlay');assert.equal(x.shouldPlay,true);
  x.video.currentTime=35;run('loopVerse');
  x.video.currentTime=100;run('onVerseSeek');assert.equal(x.video.currentTime,35,'no unverified seek to the chapter end');
  x.video.currentTime=5;run('onVerseSeek');assert.equal(x.video.currentTime,35,'no seek before the verse');
  x.video.paused=true;run('onTilePause');assert.equal(x.shouldPlay,false);
  x.video.paused=false;run('onTilePlay');assert.equal(x.shouldPlay,true);
  x.video.currentTime=99;run('loopVerse');x.video.currentTime=100;x.video.paused=true;x.video.ended=true;
  run('onTilePause');assert.equal(x.shouldPlay,true,'an ended event is not a manual pause');
  run('loopVerse');assert.equal(x.loopPrev,99,'EOF does not overwrite the last playback sample');
  assert.equal(run('onVerseEnded'),true);assert.equal(x.video.plays,1);assert.equal(x.video.currentTime,10);
});
test('verse loop wiring: events call the handlers, chosen verse sets loop, a new source resets it, Pause all clears shouldPlay',()=>{
  assert.match(script,/video\.addEventListener\('ended', \(\) => \{\s*if \(entry\.loop\) onVerseEnded\(entry\)/);
  assert.match(script,/video\.addEventListener\('seeking', \(\) => onVerseSeek\(entry\)\)/);
  assert.match(script,/video\.addEventListener\('seeked', \(\) => onVerseSeek\(entry\)\)/);
  assert.match(script,/loop: !!\(p\.verse && Number\.isFinite\(start\)\)/);
  assert.match(script,/entry\.loop = !!\(item\.bibleSrc && item\.loop\)/);
  assert.match(script,/setInterval\(\(\) => \{ for \(const x of tiles\.values\(\)\) loopVerse\(x\)/);
  assert.equal((script.match(/entry\.loop = false/g)||[]).length,3,'a new source or a new collection resets the loop');
  assert.match(script,/pauseAll'\)\.addEventListener\('click', \(\) => \{[^\n]*x\.shouldPlay = false/);
});

// --- Publications (books and brochures) ---
function pubCtx(extra){
  const c=vm.createContext(Object.assign({Map,Number,Math,String,Array,Object,Promise,JSON,encodeURIComponent,setTimeout,clearTimeout,RegExp,LANG:'es'},extra||{}));
  vm.runInContext([formatHelpers,grab(/const PUB_MEDIA_URL[^\n]*/),grab(/let BIBLE_TIMEOUT[^\n]*/),grab(/const PUBS = \[[\s\S]*?\n\];/),grab(/const PUB_BY[^\n]*/),grab(/function pubKey\([^\n]*/),grab(/function parsePubKey\([\s\S]*?\n}\n/),grab(/function pubName\([^\n]*/),grab(/function pubLabel\([^\n]*/),'const pubCache = new Map();',grab(/function fetchPubMedia\([\s\S]*?\n}\n/),grab(/async function pubTrackTitles\([\s\S]*?\n}\n/),grab(/function pickRes\([\s\S]*?\n}/),'let qualityPref = 240;'].join('\n'),c);
  return c;
}
test('Publications: fixed list is well formed and keys are strictly validated',()=>{
  const c=pubCtx(),run=x=>vm.runInContext(x,c);
  assert.ok(run('PUBS.length')>=60);
  assert.equal(run('new Set(PUBS.map(p=>p[0])).size'),run('PUBS.length'),'codes are unique');
  assert.equal(run('PUBS.every(p=>/^[a-z0-9]{2,8}$/.test(p[0])&&Array.isArray(p[1])&&p[1].length>=1&&p[1].every(n=>Number.isInteger(n))&&p[1].every((n,i,a)=>i===0||n>a[i-1])&&p[2].length>2&&p[3].length>2)'),true);
  assert.equal(run("pubKey('lmdv',3)"),'pub_lmdv_3');
  assert.deepEqual(JSON.parse(run("JSON.stringify(parsePubKey('pub_lmdv_3'))")),{code:'lmdv',track:3});
  for(const bad of ['pub_lmdv_0','pub_lmdv_13','pub_nope_1','PUB_lmdv_1','pub_lmdv','bible_43_3','pub_lmdv_1_2','',null,'pub_lmdv_01x'])
    assert.equal(run('parsePubKey('+JSON.stringify(bad)+')'),null,String(bad));
  assert.equal(run("parsePubKey('pub_lmdv_12').track"),12,'last track of a 12-track publication');
  assert.equal(run("PUB_BY.get('ebtv')[1].length"),14);assert.equal(run("PUB_BY.get('ebtv')[1][13]"),103,'track numbers can have gaps: keys hold the position, not the number');
  assert.equal(run("parsePubKey('pub_ebtv_14').track"),14);assert.equal(run("parsePubKey('pub_ebtv_15')"),null);
  assert.equal(run("pubLabel({code:'lmdv',track:2},'T')"),'Hacer discípulos: una obra de amor (videos) - T');
  assert.equal(run("pubLabel({code:'jy',track:1},'ignored')"),run("pubName('jy')"),'single-video publications show only their name');
  c.LANG='en';assert.equal(run("pubName('lmdv')"),'Love People—Make Disciples—Videos');
});
function pubFile(track,res,title){return {track,title:title||('t'+track),file:{url:'https://cdn/x_ASL_'+String(track).padStart(2,'0')+'_r'+res+'P.mp4'}};}
test('fetchPubMedia: exact tracks only, smallest file, 404 = none, wrong track count = none, failure not cached',async()=>{
  let mode='ok',files,calls=[];
  const c=pubCtx({fetchJSON:async u=>{calls.push(u);if(mode==='404')throw new Error('HTTP 404');if(mode==='net')throw new Error('network');const lg=/langwritten=([A-Z]+)/.exec(u)[1];return {files:{[lg]:{MP4:files}}}}});
  const run=x=>vm.runInContext(x,c);
  files=[];for(let i=1;i<=12;i++)files.push(pubFile(i,720),pubFile(i,240));
  let r=await run("fetchPubMedia('ASL','lmdv')");
  assert.equal(r.state,'ok');assert.equal(r.tracks.size,12);assert.match(r.tracks.get(3).src,/_03_r240P/);assert.equal(r.tracks.get(3).title,'t3');
  assert.match(calls[0],/pub=lmdv&langwritten=ASL/);assert.match(calls[0],/fileformat=MP4/);
  await run("fetchPubMedia('ASL','lmdv')");assert.equal(calls.length,1,'cached');
  files=files.filter(f=>f.track!==7);
  assert.equal((await run("fetchPubMedia('ASL','ebtv')")).state,'none','ebtv expects its 14 track numbers, 11 given');
  files=[];for(const n of [1,2,3,4,5,6,7,8,9,10,11,12,13,103])files.push(pubFile(n,720),pubFile(n,240));
  r=await run("fetchPubMedia('LSE','ebtv')");assert.equal(r.state,'ok','gaps in track numbers are fine when they match');assert.ok(r.tracks.has(103));
  files=files.filter(f=>f.track!==13);
  assert.equal((await run("fetchPubMedia('LSF','ebtv')")).state,'none','13 of 14 tracks: pairing not verified, so the language is not used');
  files=[];for(const n of [1,2,3,4,5,6,7,8,9,10,11,12,13,104])files.push(pubFile(n,240));
  assert.equal((await run("fetchPubMedia('KSL','ebtv')")).state,'none','same count but a different track number (104 for 103): not paired');
  files=[];for(let i=1;i<=11;i++)files.push(pubFile(i,240));
  assert.equal((await run("fetchPubMedia('LSF','lmdv')")).state,'none','11 tracks where 12 are expected: never paired by guess');
  files=[];for(let i=1;i<=12;i++)files.push(pubFile(i===5?9:i,240));
  assert.equal((await run("fetchPubMedia('BSL','lmdv')")).state,'none','a missing track number (duplicate 9) is not paired');
  files=[pubFile(0,720,'Only'),pubFile(0,240,'Only')];
  r=await run("fetchPubMedia('DGS','jy')");assert.equal(r.state,'ok','single-video publication ignores the track number');assert.match([...r.tracks.values()][0].src,/r240P/);
  mode='404';assert.equal((await run("fetchPubMedia('JSL','lmdv')")).state,'none');
  mode='net';assert.equal((await run("fetchPubMedia('KSL','lmdv')")).state,'failed');
  mode='ok';files=[];for(let i=1;i<=12;i++)files.push(pubFile(i,240));
  assert.equal((await run("fetchPubMedia('KSL','lmdv')")).state,'ok','a failure is not cached');
  files=[{track:1,title:'x',file:{url:'http://insecure/x_r240P.mp4'}}];
  assert.equal((await run("fetchPubMedia('LSM','jy')")).state,'none','non-https files are ignored');
});
test('fetchPubMedia: a request that hangs becomes a retriable failure',async()=>{
  const c=pubCtx({fetchJSON:()=>new Promise(()=>{})});
  vm.runInContext('BIBLE_TIMEOUT = 30;',c);
  assert.equal((await vm.runInContext("fetchPubMedia('ASL','lmdv')",c)).state,'failed');
  assert.equal(vm.runInContext('pubCache.size',c),0,'not kept');
});
function pubFillWorld(answer){
  const log=[],side=[];
  const sel={innerHTML:'',classList:{remove(){}},options:[],appendChild(o){this.options.push(o)},selectedIndex:-1,title:''};
  const c=pubCtx({SEL:{coll:'',key:''},tiles:new Map(),saveState(){side.push('save')},cancelRetry(){side.push('cancelRetry')},sortTiles(){},
    document:{createElement:()=>({})},
    setStatus:(e,k,a,err)=>{(k==='loading'?side:log).push(k==='loading'?'loading':['status',k,!!err])},
    markUnavailable:(e,k)=>log.push(['unavailable',k]),
    loadTileProgram:async(e,it)=>log.push(['load',it.naturalKey,it.bibleSrc,it.startAt,it.title]),
    __a:answer});
  vm.runInContext('fetchPubMedia = async () => __a; pubTrackTitles = async () => new Map([[3,"Titulo 3"]]);',c);
  vm.runInContext(grab(/async function fillPub\([\s\S]*?\n}\n/),c);
  const entry={code:'LSE',coll:'PUBS',prog:'',want:'',sel,tile:{classList:{add(){},remove(){}}},video:{src:'old.mp4',paused:false,pauses:0,pause(){this.paused=true;this.pauses++},removeAttribute(){this.src=''},load(){}},note:{textContent:'x'},startAt:5,shouldPlay:true,items:[]};
  c.tiles.set('LSE',entry);
  return {c,entry,log,side};
}
test('Publication tile: loads exactly the requested track; missing track or language is the black cell; failure is retriable',async()=>{
  const ok={state:'ok',tracks:new Map([[3,{src:'https://cdn/t3_r240P.mp4',title:'own title'}]])};
  let w=pubFillWorld(ok);await vm.runInContext('fillPub',w.c)(w.entry,'pub_lmdv_3');
  assert.deepEqual(w.log,[['load','pub_lmdv_3','https://cdn/t3_r240P.mp4',0,'Hacer discípulos: una obra de amor (videos) - Titulo 3']],'title in the interface language');
  w=pubFillWorld(ok);await vm.runInContext('fillPub',w.c)(w.entry,'pub_lmdv_4');assert.deepEqual(w.log,[['unavailable','pub_lmdv_4']],'track missing: never another track');
  w=pubFillWorld({state:'none'});await vm.runInContext('fillPub',w.c)(w.entry,'pub_lmdv_3');assert.deepEqual(w.log,[['unavailable','pub_lmdv_3']]);
  w=pubFillWorld({state:'failed'});await vm.runInContext('fillPub',w.c)(w.entry,'pub_lmdv_3');
  assert.deepEqual(w.log,[['status','loadErr',true]]);assert.equal(w.entry.want,'pub_lmdv_3');assert.equal(w.entry.prog,'pub_lmdv_3');assert.equal(w.entry.video.src,'');assert.equal(w.entry.shouldPlay,false);
  w=pubFillWorld(ok);await vm.runInContext('fillPub',w.c)(w.entry,'garbage');assert.match(w.log[0][1],/^pub_[a-z0-9]+_1$/,'an invalid key falls back to a valid publication, never to another kind of video');
});
test('Publication tile: a position past a gap in the track numbers loads that track number',async()=>{
  const ok={state:'ok',tracks:new Map([[103,{src:'https://cdn/t103_r240P.mp4',title:'x'}],[13,{src:'https://cdn/t13_r240P.mp4',title:''}]])};
  let w=pubFillWorld(ok);await vm.runInContext('fillPub',w.c)(w.entry,'pub_ebtv_14');assert.equal(w.log[0][2],'https://cdn/t103_r240P.mp4','position 14 = track 103');
  w=pubFillWorld(ok);await vm.runInContext('fillPub',w.c)(w.entry,'pub_ebtv_13');assert.equal(w.log[0][2],'https://cdn/t13_r240P.mp4');
});
test('Publication tile: asking for a new publication stops the old video at once and a stale answer is ignored',async()=>{
  let release;const slow=new Promise(r=>release=r);
  const w=pubFillWorld(null);
  vm.runInContext('fetchPubMedia = () => __slow;',w.c);w.c.__slow=slow;
  const p=vm.runInContext('fillPub',w.c)(w.entry,'pub_lmdv_3');
  assert.equal(w.entry.video.src,'','old source removed before the API answers');assert.equal(w.entry.video.paused,true);assert.equal(w.entry.shouldPlay,false);assert.equal(w.entry.want,'pub_lmdv_3');assert.ok(w.side.includes('cancelRetry'));
  const p2=vm.runInContext('fillPub',w.c)(w.entry,'pub_lmdv_5'); // newer request replaces it
  release({state:'ok',tracks:new Map([[3,{src:'https://cdn/a.mp4',title:''}],[5,{src:'https://cdn/b.mp4',title:''}]])});
  await Promise.all([p,p2]);
  assert.equal(w.log.filter(l=>l[0]==='load').length,1);assert.equal(w.log.find(l=>l[0]==='load')[1],'pub_lmdv_5');
  const w2=pubFillWorld({state:'ok',tracks:new Map([[3,{src:'https://cdn/a.mp4',title:''}]])});
  const q=vm.runInContext('fillPub',w2.c)(w2.entry,'pub_lmdv_3');w2.c.tiles.delete('LSE');await q;
  assert.deepEqual(w2.log,[],'removed tile: nothing loaded');
});
test('Publications wiring: section, selection, apply, restore and strict statics',()=>{
  assert.match(script,/\['PUBS', t\('pubsColl'\)\]/);
  assert.match(script,/if \(entry\.coll === 'PUBS'\) return fillPub\(entry, keepProg, listOnly\)/);
  assert.match(script,/if \(isPubs\) \{[^\n]*await fillPub\(x, nk\); return; \}/);
  assert.match(script,/if \(gc\.value === 'PUBS'\) \{ await buildGlobalPubs\(\); return; \}/);
  const fp=grab(/async function fillPub\([\s\S]*?\n}\n/);
  assert.doesNotMatch(fp,/\.play\(\)/,'a publication never autoplays');
  assert.match(fp,/markUnavailable\(entry, key\)/);
  const fm=grab(/function fetchPubMedia\([\s\S]*?\n}\n/);
  assert.match(fm,/best\.size !== expected/,'track count must match exactly');
});

// --- Publications: review fixes ---
test('fetchPubMedia: a single-video publication with two different tracks is not paired',async()=>{
  const mk=(files)=>pubCtx({fetchJSON:async u=>({files:{DGS:{MP4:files}}})});
  let c=mk([pubFile(1,240),pubFile(2,240)]);
  assert.equal((await vm.runInContext("fetchPubMedia('DGS','jy')",c)).state,'none','two distinct tracks for a one-video publication');
  c=mk([pubFile(7,720),pubFile(7,240)]);
  const r=await vm.runInContext("fetchPubMedia('DGS','jy')",c);
  assert.equal(r.state,'ok','one real track, any number, several resolutions');assert.equal(r.tracks.size,1);
  assert.deepEqual([...r.tracks.keys()],[vm.runInContext("PUB_BY.get('jy')[1][0]",c)],'remapped to the expected track number');
});
function fakeDom(){
  const els={};
  const mk=(id)=>{const e={id,hidden:false,value:'',options:[],attrs:{},_html:'',
    get innerHTML(){return this._html},set innerHTML(v){this._html=v;this.options=[];},
    appendChild(o){this.options.push(o);if(this.options.length===1&&!this.value)this.value=o.value;},setAttribute(k,v){this.attrs[k]=v}};return e;};
  for(const id of ['globProg','gBook','gChap','gVerse','gPub','gTrack'])els[id]=mk(id);
  return {getElementById:id=>els[id],createElement:()=>({value:'',textContent:''}),els};
}
function pubUiCtx(){
  const document=fakeDom();
  const c=pubCtx({document,SEL:{coll:'',key:''},t:k=>k});
  vm.runInContext('pubTrackTitles = async () => new Map();',c);
  vm.runInContext([grab(/function showGlobalMode\([\s\S]*?\n}\n/),'let pubsUiLang = "", gtReq = 0;',grab(/async function fillGlobalTracks\([\s\S]*?\n}\n/),grab(/async function buildGlobalPubs\([\s\S]*?\n}\n/)].join('\n'),c);
  return {c,document};
}
test('Publications picker: after another section and back, the video list is shown again (same language)',async()=>{
  const {c,document}=pubUiCtx(),run=x=>vm.runInContext(x,c),els=document.els;
  run("showGlobalMode('pubs')");await run('buildGlobalPubs()');
  els.gPub.value='lmdv';await run('fillGlobalTracks(1)');
  els.gTrack.value='5';
  assert.equal(els.gTrack.hidden,false);assert.equal(els.gTrack.options.length,12);assert.equal(els.gPub.hidden,false);
  run("showGlobalMode('')"); // another section
  assert.equal(els.gPub.hidden,true);assert.equal(els.gTrack.hidden,true);
  run("showGlobalMode('pubs')");await run('buildGlobalPubs()'); // same interface language: early path
  assert.equal(els.gPub.hidden,false);assert.equal(els.gTrack.hidden,false,'video list visible again');assert.equal(els.gTrack.options.length,12);
  assert.equal(els.gTrack.value,'5','the previous choice is kept');assert.equal(els.gPub.value,'lmdv');
  els.gPub.value='jy';await run('fillGlobalTracks(1)');assert.equal(els.gTrack.hidden,true,'single-video publication has no video list');
  run("showGlobalMode('')");run("showGlobalMode('pubs')");await run('buildGlobalPubs()');assert.equal(els.gTrack.hidden,true);
  run("showGlobalMode('bible')");assert.equal(els.gPub.hidden,true);assert.equal(els.gBook.hidden,false);
});
test('Publication tile: without an interface-language title the label is neutral, never the tile\'s own language',async()=>{
  const ok={state:'ok',tracks:new Map([[3,{src:'https://cdn/t3_r240P.mp4',title:'예수께서 눈먼 사람을 고쳐 주시다'}]])};
  const w=pubFillWorld(ok);w.entry.code='KSL';w.c.tiles.clear();w.c.tiles.set('KSL',w.entry);
  vm.runInContext('pubTrackTitles = async () => new Map();',w.c); // neither ASL nor LSE has this publication
  await vm.runInContext('fillPub',w.c)(w.entry,'pub_lmdv_3');
  assert.equal(w.log[0][0],'load');assert.equal(w.log[0][4],'Hacer discípulos: una obra de amor (videos) - #3');
  assert.doesNotMatch(w.log[0][4],/예수/);
  assert.doesNotMatch(grab(/async function fillPub\([\s\S]*?\n}\n/),/tr\.title/,'the tile\'s own title is never used for labels');
});

// ================= v1.3.0: quality picker, full share link, shortcuts, metadata cache, featured tile, PiP =================
test('pickRes: highest at or below the preference, lowest when all are above, junk ignored',()=>{
  const c=vm.createContext({Array,Number,RegExp});
  vm.runInContext(formatHelpers+grab(/function pickRes\([\s\S]*?\n}/),c);
  const opts=[{url:'https://cdn/a_r240P.mp4',res:240},{url:'https://cdn/a_r480P.mp4',res:480},{url:'https://cdn/a_r720P.mp4',res:720}];
  assert.equal(c.pickRes(opts,240),'https://cdn/a_r240P.mp4');
  assert.equal(c.pickRes(opts,480),'https://cdn/a_r480P.mp4');
  assert.equal(c.pickRes(opts,720),'https://cdn/a_r720P.mp4');
  assert.equal(c.pickRes([{url:'https://cdn/a_r480P.mp4',res:480}],240),'https://cdn/a_r480P.mp4','all above: the lowest, never nothing');
  assert.equal(c.pickRes([],720),'');
  assert.equal(c.pickRes(null,240),'');
  assert.equal(c.pickRes([{url:'http://insecure/x.mp4',res:240},{url:'https://cdn/a_r360P.mp4',res:360}],240),'https://cdn/a_r360P.mp4','non-https ignored');
});
test('pickFile: 240p by default, the chosen quality when set, null without files',()=>{
  const c=vm.createContext({Array,Number,RegExp});
  vm.runInContext(formatHelpers+grab(/function pickRes\([\s\S]*?\n}/)+grab(/function fileOptions\([\s\S]*?\n}/)+'let qualityPref=240;'+grab(/function pickFile\([\s\S]*?\n}/),c);
  const media={files:[{mimetype:'video/mp4',progressiveDownloadURL:'https://cdn/a_r240P.mp4'},{mimetype:'video/mp4',progressiveDownloadURL:'https://cdn/a_r480P.mp4'},{mimetype:'video/mp4',progressiveDownloadURL:'https://cdn/a_r720P.mp4'}]};
  assert.equal(c.pickFile(media),'https://cdn/a_r240P.mp4','default stays the data-saving rendition');
  vm.runInContext('qualityPref=720;',c);
  assert.equal(c.pickFile(media),'https://cdn/a_r720P.mp4');
  assert.equal(c.pickFile({files:[]}),null);
});
test('fetchBibleChapter keeps every resolution for the quality picker; src stays the smallest',async()=>{
  const body={files:{ASL:{MP4:[
    {track:3,file:{url:'https://cdn/x_ASL_03_r720P.mp4'},duration:582,markers:null},
    {track:3,file:{url:'https://cdn/x_ASL_03_r240P.mp4'},duration:582,markers:null}]}}};
  const c=bibleCtx({fetchJSON:async()=>body});
  const r=await vm.runInContext("fetchBibleChapter('ASL',43,3)",c);
  assert.match(r.src,/r240P/);assert.deepEqual(JSON.parse(JSON.stringify(r.options.map(o=>o.res))),[240,720]);
});
test('fetchPubMedia keeps every resolution per track; src stays the smallest',async()=>{
  const files=[pubFile(0,720),pubFile(0,480),pubFile(0,240)];
  const c=pubCtx({fetchJSON:async()=>({files:{DGS:{MP4:files}}})});
  const r=await vm.runInContext("fetchPubMedia('DGS','jy')",c);
  const tr=[...r.tracks.values()][0];
  assert.match(tr.src,/r240P/);assert.deepEqual(JSON.parse(JSON.stringify(tr.options.map(o=>o.res))),[240,480,720]);
});
test('Bible tile: the quality preference picks the rendition when options exist',async()=>{
  const ok={state:'ok',src:'https://cdn/a_r240P.mp4',options:[{url:'https://cdn/a_r240P.mp4',res:240},{url:'https://cdn/a_r720P.mp4',res:720}],verses:new Map([[16,197.6]])};
  const w=fillWorld(ok);vm.runInContext('qualityPref=720;',w.c);
  await vm.runInContext('fillBible',w.c)(w.entry,'bible_43_3_16');
  assert.deepEqual(w.log,[['load','bible_43_3_16',197.6,false,'https://cdn/a_r720P.mp4']]);
});

// --- share link with the full mosaic state ---
test('share hash: per-tile publications ride along and survive a round trip',()=>{
  const c=vm.createContext({URLSearchParams,Number,Math,String,Array});
  vm.runInContext([grab(/function validLanguageCode\([\s\S]*?\n}/),grab(/function buildShareHash\([\s\S]*?\n}/),grab(/function parseShareHash\([\s\S]*?\n}/)].join('\n'),c);
  const h=vm.runInContext("buildShareHash(['LSE','ASL'],'VODStudio','pub-a_LSE_1_VIDEO',[{code:'ASL',coll:'BIBLE',prog:'bible_43_3_16'}])",c);
  assert.equal(h,'l=LSE,ASL&c=VODStudio&p=pub-a_LSE_1_VIDEO&t=ASL:BIBLE:bible_43_3_16');
  const r=JSON.parse(JSON.stringify(vm.runInContext('parseShareHash(\'#\' + '+JSON.stringify(h)+', [\'VODStudio\',\'BIBLE\'])',c)));
  assert.deepEqual(r,{langs:[{code:'LSE',coll:'VODStudio',prog:'pub-a_LSE_1_VIDEO'},{code:'ASL',coll:'BIBLE',prog:'bible_43_3_16'}],sel:{coll:'VODStudio',key:'pub-a_LSE_1_VIDEO'}});
});
test('share hash: per-tile overrides are validated one by one',()=>{
  const c=vm.createContext({URLSearchParams,Number,Math,String,Array});
  vm.runInContext([grab(/function validLanguageCode\([\s\S]*?\n}/),grab(/function buildShareHash\([\s\S]*?\n}/),grab(/function parseShareHash\([\s\S]*?\n}/)].join('\n'),c);
  const P=(h)=>JSON.parse(JSON.stringify(vm.runInContext('parseShareHash('+JSON.stringify(h)+', [\'VODStudio\',\'BIBLE\'])',c)));
  const bad=P('#l=LSE,ASL&c=VODStudio&p=x&t=XX:BIBLE:bible_1_1,ASL:NOPE:bible_1_1,ASL:BIBLE:bad key,LSE:BIBLE:bible_1_2_3');
  assert.deepEqual(bad,{langs:[{code:'LSE',coll:'BIBLE',prog:'bible_1_2_3'},{code:'ASL',coll:'VODStudio',prog:'x'}],sel:{coll:'VODStudio',key:'x'}},'unknown code, unknown collection and bad publication dropped');
  const noc=P('#l=LSE,ASL&c=VODStudio&p=x&t=ASL:BIBLE:');
  assert.deepEqual(noc,{langs:[{code:'LSE',coll:'VODStudio',prog:'x'},{code:'ASL',coll:'BIBLE'}],sel:{coll:'VODStudio',key:'x'}},'a per-tile collection without a program stays collection-only');
  const old=P('#l=LSE,ASL&c=VODStudio&p=x'); // links from before per-tile state still work
  assert.deepEqual(old,{langs:[{code:'LSE',coll:'VODStudio',prog:'x'},{code:'ASL',coll:'VODStudio',prog:'x'}],sel:{coll:'VODStudio',key:'x'}});
});
test('share button computes per-tile overrides from the live tiles',()=>{
  const h=grab(/getElementById\('shareBtn'\)\.addEventListener\('click'[\s\S]*?\n\}\);/);
  assert.match(h,/x\.coll !== refColl \|\| \(x\.prog \|\| x\.want \|\| ''\) !== refProg/);
  assert.match(h,/buildShareHash\(list\.map\(x => x\.code\), refColl, refProg, perTile\)/);
});

// --- metadata cache ---
function metaCtx(store){
  const c=vm.createContext({JSON,Date,Number,Object,Array,String,localStorage:store||{getItem:()=>null,setItem(){}}});
  vm.runInContext([grab(/function readStored\([\s\S]*?\n}/),grab(/function writeStored\([\s\S]*?\n}/),grab(/const META_KEY[^\n]*/),grab(/const META_LIMIT[^\n]*/),grab(/function metaEntries\([\s\S]*?\n}/),grab(/function metaRead\([\s\S]*?\n}/),grab(/function metaWrite\([\s\S]*?\n}/)].join('\n'),c);
  return c;
}
test('metadata cache: round trip, age limit, oversized entry never stored, oldest pruned first, storage failure tolerated',()=>{
  const store=new Map();
  const c=metaCtx({getItem:k=>store.get(k)??null,setItem:(k,v)=>store.set(k,v)});
  vm.runInContext("metaWrite('a',{x:1});metaWrite('b',{y:2});",c);
  assert.deepEqual(JSON.parse(JSON.stringify(vm.runInContext("metaRead('a').data",c))),{x:1});
  assert.ok(vm.runInContext("metaRead('a',3600000)",c),'fresh enough');
  vm.runInContext("const e=metaEntries();e['a'].ts=Date.now()-10000;localStorage.setItem(META_KEY,JSON.stringify({v:1,entries:e}));",c);
  assert.equal(vm.runInContext("metaRead('a',5000)",c),null,'older than the limit');
  assert.ok(vm.runInContext("metaRead('a',20000)",c),'inside the limit');
  vm.runInContext("metaWrite('big','x'.repeat(400*1024));",c);
  assert.equal(vm.runInContext("metaRead('big')",c),null,'an oversized entry is never stored');
  assert.equal(vm.runInContext("metaRead('a')",c),null,'oldest pruned first');
  const dead=metaCtx({getItem:()=>null,setItem(){throw new Error('QuotaExceededError')}});
  assert.equal(vm.runInContext("metaWrite('a',1)",dead),false);
  assert.equal(vm.runInContext("metaRead('a')",dead),null);
  const junk=metaCtx({getItem:()=>'{bad',setItem(){}});
  assert.equal(vm.runInContext("metaRead('a')",junk),null,'corrupt cache is ignored');
});
test('catalogue: a saved copy is used when the API fails, with its date shown; live data replaces it',async()=>{
  const note={textContent:''};
  const grabCat=()=>[grab(/function validLanguageCode\([\s\S]*?\n}/),'const API="A";let ALL_SIGN_LANGS=[];',grab(/function fmtDate\([\s\S]*?\n}/),grab(/function sanitizeCatalog\([\s\S]*?\n}/),grab(/function loadCatalog\([\s\S]*?\n}\n/)].join('\n');const flush=()=>new Promise(r=>setTimeout(r,20));
  const c=vm.createContext({Array,Object,Set,JSON,Date,Number,Promise,document:{getElementById:()=>note},renderAddList(){},t:k=>k==='catalogCached'?(d=>'cached '+d):k,
    fetchJSON:async()=>{throw new Error('HTTP 500')},
    metaRead:()=>({ts:1730000000000,data:[{code:'LSE',name:'Lengua de Signos Espanola'},{code:'../x',name:'bad'},{code:'ASL',name:'American Sign Language'}]}),
    metaWrite(){throw new Error('must not be called on failure')}});
  vm.runInContext(grabCat(),c);
  await vm.runInContext('loadCatalog()',c); // resolves at once: the saved copy is already applied
  assert.deepEqual(JSON.parse(JSON.stringify(vm.runInContext('ALL_SIGN_LANGS.map(l=>l.code)',c))),['LSE','ASL'],'saved catalogue validated');
  await flush(); // the background refresh has run by now
  assert.match(note.textContent,/^cached /,'the date of the saved copy is shown');
  const c2=vm.createContext({Array,Object,Set,JSON,Date,Number,Promise,document:{getElementById:()=>note},renderAddList(){},t:k=>k,
    fetchJSON:async()=>({languages:[{code:'BSL',name:'British Sign Language',isSignLanguage:true},{code:'EN',name:'English',isSignLanguage:false}]}),
    metaRead:()=>({ts:1,data:[{code:'LSE',name:'x'}]}),metaWrite(){c2.wrote=true}});
  vm.runInContext(grabCat(),c2);
  note.textContent='';
  await vm.runInContext('loadCatalog()',c2);
  await flush();
  assert.deepEqual(JSON.parse(JSON.stringify(vm.runInContext('ALL_SIGN_LANGS.map(l=>l.code)',c2))),['BSL'],'live data wins');
  assert.equal(note.textContent,'');assert.ok(c2.wrote,'the fresh catalogue is saved');
  const c3=vm.createContext({Array,Object,Set,JSON,Date,Number,Promise,document:{getElementById:()=>note},renderAddList(){},t:k=>k,fetchJSON:async()=>{throw new Error('x')},metaRead:()=>null,metaWrite(){}});
  vm.runInContext(grabCat(),c3);
  await vm.runInContext('loadCatalog()',c3);
  assert.deepEqual(JSON.parse(JSON.stringify(vm.runInContext('ALL_SIGN_LANGS',c3))),[],'no cache and a failed API: empty, as before');
});
test('fetchCollection: a saved listing fills the selector when the API is down, flagged with its date',async()=>{
  const saved=[{naturalKey:'k1',title:'T1',group:'g',agnostic:'a1',files:[{mimetype:'video/mp4',progressiveDownloadURL:'https://cdn/k1_r240P.mp4'},{mimetype:'video/mp4',progressiveDownloadURL:'http://insecure/x.mp4'}]}];
  const parts=()=>[formatHelpers,grab(/function slimItem\([\s\S]*?\n}/),grab(/function reviveItem\([\s\S]*?\n}/),grab(/function cachedListing\([\s\S]*?\n}/),categoryRequests,grab(/async function fetchCollection\([\s\S]*?\n}\n/),grab(/function reviveItem\([\s\S]*?\n}/),grab(/function cachedListing\([\s\S]*?\n}/)].join('\n');
  const c=vm.createContext({API:'A',Array,Promise,JSON,Date,Number,Object,
    fetchJSON:async()=>{throw new Error('HTTP 500')},
    metaRead:k=>k==='coll:LSE:X'?{ts:1730000000000,data:saved}:null,metaWrite(){}});
  vm.runInContext(parts(),c);
  const r=await c.fetchCollection('LSE','X');
  assert.ok(!r.failed,'the saved listing covers the outage');assert.equal(r.cachedTs,1730000000000);
  assert.equal(r[0].naturalKey,'k1');assert.equal(r[0].media.files.length,1,'non-https files dropped on revive');
  assert.equal(r[0].media.files[0].progressiveDownloadURL,'https://cdn/k1_r240P.mp4');
  const c2=vm.createContext({API:'A',Array,Promise,JSON,Date,Number,Object,fetchJSON:async()=>{throw new Error('HTTP 500')},metaRead:()=>null,metaWrite(){}});
  vm.runInContext(parts(),c2);
  const r2=await c2.fetchCollection('LSE','X');assert.equal(r2.failed,true,'without a saved copy the failure is reported as before');
  let wrote=null;
  const c3=vm.createContext({API:'A',Array,Promise,JSON,Date,Number,Object,
    fetchJSON:async()=>({category:{media:[{type:'video',naturalKey:'n1',title:'T',languageAgnosticNaturalKey:'a',files:[{mimetype:'video/mp4',progressiveDownloadURL:'https://cdn/n1_r240P.mp4'}]}]}}),
    metaRead:()=>null,metaWrite:(k,v)=>{wrote={k,v}}});
  vm.runInContext(parts(),c3);
  await c3.fetchCollection('LSE','Y');
  assert.equal(wrote.k,'coll:LSE:Y');assert.equal(wrote.v[0].files[0].progressiveDownloadURL,'https://cdn/n1_r240P.mp4');assert.ok(!('media' in wrote.v[0]),'slim entry, no full media object');
});

// --- quality selector ---
test('quality selector: element, options, persistence and live swap are wired',()=>{
  assert.ok(html.includes('id="quality"'));
  assert.match(script,/qualitySel\.addEventListener\('change'/);
  assert.match(script,/qualityPref = parseQuality\(readStored\(QUALITY_KEY\)\)/);
  assert.match(script,/writeStored\(QUALITY_KEY, String\(qualityPref\)\)/);
  const aq=grab(/function applyQuality\(\) \{[\s\S]*?\n}/);
  assert.match(aq,/if \(pending == null\) x\.resumeAfterSwap = !x\.video\.paused && !x\.video\.ended/,'real element state, captured once per swap chain');
  assert.match(aq,/x\.swapPos = pending != null \? pending/,'a pending position survives rapid swaps');
  assert.match(aq,/x\.loopSrc = url/,'verse loops follow the new resolution');
  assert.match(aq,/cancelRetry\(x\)/,'a pending retry belongs to the old resolution');
  assert.match(grab(/async function loadTileProgram\([\s\S]*?\n}\n/),/entry\.swapPos = null; entry\.resumeAfterSwap = false/,'a stale swap callback never moves a new program');
  const fj=grab(/async function fetchJSON\([\s\S]*?\n}/);
  assert.match(fj,/AbortController/);assert.match(fj,/setTimeout\(\(\) => ctrl\.abort\(\), timeoutMs\)/);assert.match(fj,/clearTimeout\(timer\)/,'network calls are bounded');
  const fp=grab(/async function fillPrograms\([\s\S]*?\n}\n/);
  assert.match(fp,/cachedListing\(code, coll\)/,'tile selector shows the saved listing while the network answers');
  assert.match(script,/cachedListing\(first\.code, coll\)/,'global picker shows the saved listing while the network answers');
});
test('applyQuality keeps position and real playback state; rapid swaps keep the pending position',()=>{
  const c=vm.createContext({Number,cancelRetry(){},tiles:new Map()});
  vm.runInContext([grab(/function pickRes\([\s\S]*?\n}/),'let qualityPref=480;',grab(/function applyQuality\(\) \{[\s\S]*?\n}/)].join('\n'),c);
  const mk=(src,paused)=>{let u=src;const e={fileOptions:[{url:'https://cdn/a_r240P.mp4',res:240},{url:'https://cdn/a_r480P.mp4',res:480},{url:'https://cdn/a_r720P.mp4',res:720}],shouldPlay:false,tile:{classList:{contains:()=>false}},armWatchdog(){},loopSrc:src,video:{paused,ended:false,currentTime:123,get src(){return u},set src(v){u=v;this.currentTime=0;this.paused=true},load(){this.loads=(this.loads||0)+1}}};return e;};
  const a=mk('https://cdn/a_r240P.mp4',false);c.tiles=new Map([['A',a]]); // started from its own native controls: shouldPlay stays false
  vm.runInContext('applyQuality()',c);
  assert.equal(a.video.src,'https://cdn/a_r480P.mp4');assert.equal(a.swapPos,123);assert.equal(a.resumeAfterSwap,true,'native playing keeps playing');assert.equal(a.video.loads,1);
  const b=mk('https://cdn/a_r240P.mp4',true);b.shouldPlay=true;c.tiles=new Map([['B',b]]); // paused from its native controls after Play all
  vm.runInContext('applyQuality()',c);
  assert.equal(b.resumeAfterSwap,false,'native pause stays paused even with shouldPlay true');assert.equal(b.swapPos,123);
  const d=mk('https://cdn/a_r240P.mp4',false);c.tiles=new Map([['D',d]]);
  vm.runInContext('applyQuality()',c);assert.equal(d.swapPos,123);
  vm.runInContext('qualityPref=720;',c);vm.runInContext('applyQuality()',c); // second swap before the first loaded: src reset currentTime to 0
  assert.equal(d.swapPos,123,'position survives rapid swaps');assert.equal(d.video.src,'https://cdn/a_r720P.mp4');assert.equal(d.resumeAfterSwap,true,'playback intent captured by the first swap survives');
  const e=mk('https://cdn/a_r720P.mp4',false);c.tiles=new Map([['E',e]]);
  vm.runInContext('applyQuality()',c);assert.equal(e.video.loads||0,0,'already at the preferred resolution: untouched');
});

// --- keyboard shortcuts ---
test('keyboard shortcuts: K/Space toggles play, S syncs, J/L and arrows skip; fields and buttons keep their keys',()=>{
  const h=grab(/document\.addEventListener\('keydown', \(e\) => \{ \/\/ mosaic shortcuts[\s\S]*?\n\}\);/);
  assert.match(h,/e\.ctrlKey \|\| e\.metaKey \|\| e\.altKey/);
  assert.match(h,/tag === 'INPUT' \|\| tag === 'SELECT' \|\| tag === 'TEXTAREA'/);
  assert.match(h,/tag === 'BUTTON' && \(e\.key === ' ' \|\| e\.key === 'Enter'\)/);
  assert.match(h,/k === ' ' \|\| k === 'k'\) \{ e\.preventDefault\(\); togglePlayAll\(\); \}/);
  assert.match(h,/k === 's'\) \{ e\.preventDefault\(\); startTogether\(\); \}/);
  assert.match(h,/k === 'j' \|\| e\.key === 'ArrowLeft'\) \{ e\.preventDefault\(\); skipAll\(-10\); \}/);
  assert.match(h,/k === 'l' \|\| e\.key === 'ArrowRight'\) \{ e\.preventDefault\(\); skipAll\(10\); \}/);
  assert.match(html,/id="playAll" title="K" aria-keyshortcuts="k"/);
  assert.match(html,/id="syncAll" title="S" aria-keyshortcuts="s"/);
  assert.match(html,/id="back10" title="J \/ ←" aria-keyshortcuts="j arrowleft"/);
});
test('togglePlayAll pauses when anything plays, otherwise starts together',async()=>{
  const vs=[new FV(),new FV()];const w=syncWorld(vs);
  vm.runInContext([grab(/function anyPlaying\(\) \{[^\n]*/),grab(/function togglePlayAll\(\) \{[\s\S]*?\n}/)].join('\n'),w.c);
  vm.runInContext('togglePlayAll()',w.c);
  await new Promise(r=>setTimeout(r,600)); // startTogether is fire-and-forget inside togglePlayAll; mock timeouts are 80ms
  assert.deepEqual(vs.map(v=>v.played),[1,1],'nothing played: starts together');
  vm.runInContext('togglePlayAll()',w.c);
  assert.ok(vs.every(v=>v.paused));assert.equal(vm.runInContext('userPaused',w.c),true,'playing: pauses like Pause all');
});

// --- featured (main) tile ---
test('featured tile: star button in the template, layout class, persistence, removal clears it',()=>{
  const tpl=script.match(/tile\.innerHTML = `([\s\S]*?)`;/)[1];
  assert.match(tpl,/<button class="main" title="\$\{t\('mainTip'\)\}" aria-label="\$\{t\('mainTip'\)\}" aria-pressed="false">/);
  assert.match(html,/#grid\.featured \.tile\.main \{ grid-column:1 \/ -1; \}/);
  const sm=grab(/function setMainTile\(code\) \{[\s\S]*?\n}/);
  assert.match(sm,/grid\.classList\.toggle\('featured', !!mainCode\)/);
  assert.match(sm,/x\.tile\.classList\.toggle\('main', on\)/);
  assert.match(sm,/sortTiles\(\)/,'featuring reorders: the featured tile leads, the rest stay reachable');
  assert.match(grab(/function sortTiles\(\) \{[\s\S]*?\n}/),/group\.findIndex\(x => x\.code === mainCode\)/,'the featured tile takes precedence only in its availability group');
  assert.doesNotMatch(sm,/video\.(load|pause|play)|currentTime/,'featuring is layout only: playback and position are untouched');
  assert.match(grab(/function saveState\([\s\S]*?\n}/),/main: mainCode/);
  assert.match(script,/if \(mainCode === lang\.code\) setMainTile\(''\)/,'removing the featured tile clears the layout');
  assert.match(script,/if \(\(!shared \|\| named\) && state\.main && validLanguageCode\(state\.main\)\) setMainTile\(state\.main\)/,'restored after the tiles');
});
test('setMainTile moves the featured tile to the top; the rest stay reachable and unfeaturing restores the order',()=>{
  const mk=code=>{const cls=new Set();return {code,status:{style:{display:'none'},classList:{contains:()=>false}},statusKey:'',tile:{classList:{toggle:(c,f)=>{f?cls.add(c):cls.delete(c)},contains:c=>cls.has(c)}},mainBtn:{classList:{toggle(){}},setAttribute(){},title:''}};};
  const a=mk('A'),b=mk('B'),d=mk('C');const gcl=new Set();const nodes=[a.tile,b.tile,d.tile];
  const grid={get children(){return nodes;},classList:{toggle:(x,f)=>{f?gcl.add(x):gcl.delete(x)}},appendChild(n){nodes.splice(nodes.indexOf(n),1);nodes.push(n);}};
  const c=vm.createContext({String,t:k=>k,grid,tiles:new Map([['A',a],['B',b],['C',d]]),saveState(){}});
  vm.runInContext('let mainCode = "";'+grab(/function tileGroup\(x\) \{[\s\S]*?\n}/)+grab(/function sortTiles\(\) \{[\s\S]*?\n}/)+grab(/function setMainTile\(code\) \{[\s\S]*?\n}/),c);
  const order=()=>nodes.map(n=>[a,b,d].find(e=>e.tile===n).code).join('');
  assert.equal(order(),'ABC');
  vm.runInContext("setMainTile('C')",c); // not the first tile: the featured one leads
  assert.equal(order(),'CAB');assert.ok(d.tile.classList.contains('main'));assert.ok(!a.tile.classList.contains('main'));assert.ok(gcl.has('featured'));
  vm.runInContext("setMainTile('A')",c); // switching moves the new featured tile up; the rest return to their added order
  assert.equal(order(),'ABC');assert.ok(a.tile.classList.contains('main'));assert.ok(!d.tile.classList.contains('main'));
  vm.runInContext("setMainTile('A')",c); // the same code again keeps it (the toggle lives in the button handler)
  assert.equal(order(),'ABC');
  vm.runInContext("setMainTile('')",c); // unfeaturing restores the sorted order
  assert.equal(order(),'ABC');assert.ok(!gcl.has('featured'));
  vm.runInContext("setMainTile('ZZ')",c);assert.equal(order(),'ABC');assert.ok(!gcl.has('featured'),'an unknown code clears');
});

test('cachedListing revives a saved listing with its date; absent or expired returns null',()=>{
  const saved=[{naturalKey:'k1',title:'T1',group:'g',agnostic:'a1',files:[{mimetype:'video/mp4',progressiveDownloadURL:'https://cdn/k1_r240P.mp4'}]}];
  const c=vm.createContext({Array,JSON,Date,Number,Object,metaRead:(k)=>k==='coll:LSE:X'?{ts:1000,data:saved}:null});
  vm.runInContext([formatHelpers,grab(/function reviveItem\([\s\S]*?\n}/),grab(/function cachedListing\([\s\S]*?\n}/)].join('\n'),c);
  const r=c.cachedListing('LSE','X');
  assert.equal(r.cachedTs,1000);assert.equal(r[0].media.files[0].progressiveDownloadURL,'https://cdn/k1_r240P.mp4');
  assert.equal(c.cachedListing('LSE','NOPE'),null);
});

// --- picture in picture ---
test('picture in picture: per-tile button, only when the browser supports it',()=>{
  const tpl=script.match(/tile\.innerHTML = `([\s\S]*?)`;/)[1];
  assert.match(tpl,/<button class="pip" title="\$\{t\('pipTip'\)\}" aria-label="\$\{t\('pipTip'\)\}" hidden>/,'hidden until support is known');
  assert.match(script,/if \('pictureInPictureEnabled' in document && document\.pictureInPictureEnabled\)/);
  assert.match(script,/video\.requestPictureInPicture\(\)\.catch\(\(\) => \{\}\)/);
  assert.match(script,/document\.exitPictureInPicture\(\)\.catch\(\(\) => \{\}\)/);
  assert.match(script,/video\.addEventListener\('enterpictureinpicture'/);
  assert.match(script,/video\.addEventListener\('leavepictureinpicture'/);
});

// --- v1.3.0 i18n ---
test('v1.3.0 keys exist in both languages',()=>{
  for(const k of ['qualLbl','qualTip','q240','q480','q720','mainTip','unmainTip','pipTip','gridLbl','catalogCached','listCached'])
    assert.ok(dictKeys('es').includes(k)&&dictKeys('en').includes(k),k);
});

// ================= review67 round 2 regressions =================
test('quality swap sequences: old Pause all then native play resumes; Pause all after the swap cancels',()=>{
  const c=vm.createContext({Number,Event,cancelRetry(){},tiles:new Map()});
  vm.runInContext([grab(/function pickRes\([\s\S]*?\n}/),'let qualityPref=480;let userPaused=false;',grab(/function applyQuality\(\) \{[\s\S]*?\n}/),grab(/function resumeAfterSwap\(entry\) \{[\s\S]*?\n}/)].join('\n'),c);
  const playLine=grab(/video\.addEventListener\('play'[^\n]*/);
  vm.runInContext(grab(/function onTilePlay\([\s\S]*?\n}\n/),c);
  const mkPlaying=()=>{const v=new FV({paused:false});v.load=()=>{};let u='https://cdn/a_r240P.mp4';Object.defineProperty(v,'src',{get:()=>u,set:x=>{u=x;v._t=0;v.paused=true}});return v;};
  const mkEntry2=v=>({fileOptions:[{url:'https://cdn/a_r240P.mp4',res:240},{url:'https://cdn/a_r480P.mp4',res:480}],shouldPlay:false,tile:{classList:{contains:()=>false}},video:v,armWatchdog(){},loopSrc:'https://cdn/a_r240P.mp4'});
  // Pause all long ago, then the user starts one tile from its native controls, then changes quality
  const v1=mkPlaying(),e1=mkEntry2(v1);c.video=v1;c.entry=e1;c.tiles=new Map([['A',e1]]);
  vm.runInContext(playLine,c);vm.runInContext('userPaused = true;',c);
  v1.dispatchEvent(new Event('play')); // the native control's play fires the listener
  assert.equal(vm.runInContext('userPaused',c),false,'a manual play supersedes an old Pause all');
  vm.runInContext('applyQuality()',c);assert.equal(e1.resumeAfterSwap,true);
  vm.runInContext('resumeAfterSwap(tiles.get("A"))',c);
  assert.equal(v1.played,1,'the natively started tile keeps playing after the swap');
  // Pause all AFTER the swap started still cancels the resume
  const v2=mkPlaying(),e2=mkEntry2(v2);c.video=v2;c.entry=e2;c.tiles=new Map([['B',e2]]);
  vm.runInContext(playLine,c);vm.runInContext('userPaused = false;',c);
  vm.runInContext('applyQuality()',c);assert.equal(e2.resumeAfterSwap,true);
  vm.runInContext('userPaused = true;',c);
  vm.runInContext('resumeAfterSwap(tiles.get("B"))',c);
  assert.equal(v2.played,0,'Pause all after the swap cancels the resume');
});
test('Pause all cancels each pending quality swap even when another tile starts manually',()=>{
  const slow={resumeAfterSwap:true,shouldPlay:true,video:new FV()}, fast={resumeAfterSwap:false,shouldPlay:true,video:new FV()};
  const c=vm.createContext({tiles:new Map([['slow',slow],['fast',fast]]),userPaused:false,cancelSync(){}});
  const pause=script.match(/getElementById\('pauseAll'\)\.addEventListener\('click', \(\) => \{([^\n]*)\}\);/)[1];
  vm.runInContext([grab(/function onTilePlay\([\s\S]*?\n}\n/),grab(/function resumeAfterSwap\([\s\S]*?\n}\n/),'function pauseAll(){'+pause+'}'].join('\n'),c);
  vm.runInContext('pauseAll();',c);assert.equal(slow.resumeAfterSwap,false);assert.equal(fast.resumeAfterSwap,false);
  fast.video.play();vm.runInContext('onTilePlay(tiles.get("fast"));resumeAfterSwap(tiles.get("slow"));',c);
  assert.equal(fast.video.played,1);assert.equal(slow.video.played,0);assert.equal(slow.video.paused,true);
});
test('a selection from the cached listing loads while the API hangs and wins over the late refresh',async()=>{
  let resolveLive;const live=new Promise(r=>{resolveLive=r});
  const w=tileWorld(()=>live); // every API call hangs until released
  w.c.metaRead=(k)=>k==='coll:LSE:VODStudio'?{ts:1000,data:[
    {naturalKey:'cachedA',title:'Cached A',group:'',agnostic:'cachedA',files:[{mimetype:'video/mp4',progressiveDownloadURL:'https://cdn/cachedA_r240P.mp4'}]},
    {naturalKey:'cachedB',title:'Cached B',group:'',agnostic:'cachedB',files:[{mimetype:'video/mp4',progressiveDownloadURL:'https://cdn/cachedB_r240P.mp4'}]}]}:null;
  w.c.fmtDate=(ts)=>'date'+ts;
  w.c.t=(k)=>k==='listCached'?(d=>'cached '+d):k;
  const e=w.entry;e.prog='';e.coll='VODStudio';
  const p=vm.runInContext('fillPrograms',w.c)(e,'',false,false,false);
  await new Promise(r=>setTimeout(r,20));
  assert.equal(e.items.length,2,'the saved listing is the working state, not just paint');
  assert.equal(e.sel.children.length,2);assert.equal(e.cachedListTs,1000,'the saved copy date rides along');
  const it=e.items.find(i=>i.naturalKey==='cachedB');
  assert.ok(it,'the chosen cached publication exists in items');
  await vm.runInContext('loadTileProgram',w.c)(e,it); // what the selector change does
  assert.equal(e.prog,'cachedB');assert.equal(w.video.src,'https://cdn/cachedB_r240P.mp4');assert.ok(!e.tile.classList.contains('novideo'),'loads, never noVideoPub');
  resolveLive({category:{media:[media('cachedA'),media('cachedB'),media('cachedC')]}});
  await p; // the late refresh must not override the choice
  assert.equal(e.prog,'cachedB');assert.equal(w.video.src,'https://cdn/cachedB_r240P.mp4','no reload over the user choice');
  assert.equal(e.sel.children.length,3,'the live list still replaced the options');
});


test('global publication search matches title words regardless of case, accents, or punctuation',()=>{
  const c=vm.createContext({});
  vm.runInContext([grab(/function publicationSearchKey\([\s\S]*?\n}\n/),grab(/function searchFromKey\([\s\S]*?\n}\n/),grab(/function normalizedSearchFields\([\s\S]*?\n}\n/),grab(/function rankSearchEntry\([\s\S]*?\n}\n/),grab(/function searchScore\([\s\S]*?\n}\n/)].join('\n'),c);
  const entries=[{value:'gwt',label:'«Tu palabra es la verdad». La Biblia libro a libro',aliases:['God’s Word Is Truth—A Handbook to the Bible','gwt']},{value:'example',label:'Guía para Éxodo'},{value:'different',label:'Otro vídeo'}];
  const match=q=>entries.filter(e=>c.searchScore(e,q)>0).map(e=>e.value);
  assert.deepEqual(match('verdad biblia'),['gwt']);assert.deepEqual(match('god s truth'),['gwt']);
  assert.deepEqual(match('GWT'),['gwt']);assert.deepEqual(match('EXODO'),['example']);
  assert.deepEqual(match('unknown'),[]);assert.deepEqual(match('   '),[]);assert.deepEqual(match('!!'),[]);
});

test('January publication uses only the exact reviewed track IDs, even as more tracks appear',async()=>{
  const c=pubCtx({fetchJSON:async u=>{
    const lang=new URL(u).searchParams.get('langwritten');
    if(lang==='ISG')throw new Error('HTTP 404');
    const tracks=lang==='ASL'?[1,4,260,270]:[260];
    return {files:{[lang]:{MP4:tracks.map(n=>pubFile(n,240))}}};
  }});
  const run=x=>vm.runInContext(x,c);
  assert.deepEqual(Array.from(run("PUB_BY.get('gwt')[1]")),[1,4,260]);
  assert.equal(run("parsePubKey('pub_gwt_3').track"),3);
  const asl=await run("fetchPubMedia('ASL','gwt')"), lsm=await run("fetchPubMedia('LSM','gwt')");
  assert.deepEqual([...asl.tracks.keys()],[1,4,260]);assert.deepEqual([...lsm.tracks.keys()],[260]);
  assert.equal((await run("fetchPubMedia('ISG','gwt')")).state,'none');
  const w=pubFillWorld({state:'none'});
  await vm.runInContext('fillPub',w.c)(w.entry,'pub_gwt_3');
  assert.deepEqual(w.log,[['unavailable','pub_gwt_3']]);assert.equal(w.entry.video.src,'');
  assert.equal(w.entry.sel.selectedIndex,0);assert.match(w.entry.sel.options[0].textContent,/Tu palabra es la verdad/);
});


test('live global catalogue refresh preserves a newly chosen key or leaves it unselected, never falling back',()=>{
  const c=vm.createContext({titleKey:r=>r.naturalKey});
  vm.runInContext(grab(/function globalProgramIndex\([\s\S]*?\n}\n/),c);
  const choose=vm.runInContext('globalProgramIndex',c), prior={naturalKey:'prior'}, next={naturalKey:'next'};
  assert.equal(choose([prior,next],'prior','next'),1);
  assert.equal(choose([prior],'prior','next'),-1);
  assert.equal(choose([prior],'prior',''),0);
  assert.equal(choose([],'prior','next'),-1);
});

test('Full Bible chapter accepts M4V-only files without enabling a new verse source',async()=>{
  const files={ISL:{M4V:[{booknum:66,pub:'nwt',track:21,file:{url:'https://cdn/re_r240P.m4v'},mimetype:'video/x-m4v',label:'240p',duration:632.565899},
    {booknum:66,pub:'nwt',track:21,file:{url:'https://cdn/re_r480P.m4v?download=true'},mimetype:'video/x-m4v',duration:632.565899,markers:{markers:[{verseNumber:4,startTime:'00:00:55.522'}]}},
    {booknum:65,pub:'nwt',track:21,file:{url:'https://cdn/wrong_r480P.m4v'},markers:{markers:[{verseNumber:5,startTime:'00:01:22.549'}]}}],
    '3GP':[{track:21,file:{url:'https://cdn/re_r144P.3gp'}}]}};
  const c=bibleCtx({fetchJSON:async url=>{assert.match(url,/fileformat=MP4%2CM4V/);return {files};}});
  const r=await vm.runInContext("fetchBibleChapter('ISL',66,21)",c);
  assert.equal(r.state,'ok');assert.match(r.src,/r240P\.m4v$/);assert.equal(r.verses.size,0);assert.equal(r.verseOptions.length,0);assert.equal(r.m4vOnly,true);
  assert.deepEqual(JSON.parse(JSON.stringify(r.options.map(x=>x.res))),[240,480]);
});

test('Book track pairing accepts M4V but ignores audio, 3GP and foreign-publication tracks',async()=>{
  const c=pubCtx({fetchJSON:async url=>{assert.match(url,/fileformat=MP4%2CM4V/);return {files:{LSE:{M4V:[
    {pub:'jy',track:148,title:'El camino',mimetype:'video/x-m4v',label:'240p',file:{url:'https://cdn/jy_r240P.m4v'}},
    {pub:'other',track:149,mimetype:'video/x-m4v',file:{url:'https://cdn/wrong.m4v'}}],
    MP4:[{pub:'jy',track:150,mimetype:'audio/mp4',file:{url:'https://cdn/audio.mp4'}}],
    '3GP':[{pub:'jy',track:151,mimetype:'video/3gpp',file:{url:'https://cdn/low.3gp'}}]}}};}});
  const r=await vm.runInContext("fetchPubMedia('LSE','jy')",c);
  assert.equal(r.state,'ok');assert.equal(r.tracks.get(148).src,'https://cdn/jy_r240P.m4v');assert.equal(r.tracks.get(148).res,240);
});

test('M4V survives Mediator metadata cache and quality selection, unlike audio or 3GP',()=>{
  const files=[{mimetype:'video/x-m4v',progressiveDownloadURL:'https://cdn/movie.m4v',label:'240p'},
    {mimetype:'video/mp4',progressiveDownloadURL:'https://cdn/movie_r480P.mp4?x=1'},
    {mimetype:'video/3gpp',progressiveDownloadURL:'https://cdn/movie_r144P.3gp'},
    {mimetype:'audio/mp4',progressiveDownloadURL:'https://cdn/audio.mp4'},
    {mimetype:'video/x-m4v',progressiveDownloadURL:'http://cdn/clear.m4v'}];
  const c=vm.createContext({files});
  vm.runInContext([formatHelpers,grab(/function slimItem\([\s\S]*?\n}/),grab(/function reviveItem\([\s\S]*?\n}/),grab(/function fileOptions\([\s\S]*?\n}/),grab(/function pickRes\([\s\S]*?\n}/)].join('\n'),c);
  const opts=vm.runInContext("fileOptions(reviveItem(slimItem({naturalKey:'a',title:'A',media:{files}})).media)",c);
  assert.deepEqual(JSON.parse(JSON.stringify(opts.map(x=>x.res))),[240,480]);
  c.opts=opts;assert.equal(vm.runInContext('pickRes(opts,240)',c),'https://cdn/movie.m4v');
});

test('M4V chapter can play from 0 and an exact verse explains that playback is not verified',async()=>{
  const r={state:'ok',src:'https://cdn/is_r240P.m4v',options:[{url:'https://cdn/is_r240P.m4v',res:240}],verseOptions:[],verses:new Map(),m4vOnly:true};
  let w=fillWorld(r);
  const fill=vm.runInContext('fillBible',w.c);
  await fill(w.entry,'bible_66_21');assert.deepEqual(w.log,[['load','bible_66_21',0,false,'https://cdn/is_r240P.m4v']]);
  w=fillWorld(r);w.entry.nomsg={textContent:''};w.c.t=k=>k;await vm.runInContext('fillBible',w.c)(w.entry,'bible_66_21_4');
  assert.equal(w.entry.video.src,'');assert.equal(w.entry.sel.selectedIndex,0);assert.deepEqual(w.log,[['unavailable','bible_66_21_4']]);assert.equal(w.entry.nomsg.textContent,'verseFormatPending');
});

// Shared Bible links can mount an unavailable language before a marked source exists.
function versePickerWorld(fetchBibleChapter, codes) {
  const options=[];
  const verse={value:'',appendChild(o){options.push(o);},set innerHTML(_) {options.length=0;this.value='';}};
  const fields={gBook:{value:'22'},gChap:{value:'1'},gVerse:verse};
  const c=vm.createContext({document:{getElementById:k=>fields[k],createElement:()=>({})},t:()=> 'Whole chapter',
    tiles:new Map(codes.map(k=>[k,{code:k}])),gvReq:0,verseSources:'',tileGroup:()=>0,fetchBibleChapter});
  vm.runInContext([grab(/function bibleLanguageCodes\([\s\S]*?\n}/),grab(/function numberedVerses[^\n]*/),grab(/async function fillGlobalVerses\([\s\S]*?\n}/)].join('\n'),c);
  return {fill:vm.runInContext('fillGlobalVerses',c),c,verse,options};
}
test('shared verse does not become the whole chapter while the first language has no markers',async()=>{
  let unblock;
  const initial=new Promise(resolve=>{unblock=resolve;});
  const w=versePickerWorld(code=>code==='ISG'?initial:Promise.resolve({state:'ok',verses:new Map([[1,1],[4,4],[6,6]])}),['ISG','ASL']);
  const fill=w.fill(4);
  assert.equal(w.verse.value,'4'); assert.deepEqual(w.options.map(o=>o.value),['','4']);
  unblock({state:'none'});await fill;
  assert.deepEqual(w.options.map(o=>o.value),['','1','4','6']);assert.equal(w.verse.value,'4');
});
test('late shared verse markers do not undo a manual chapter change or a whole-chapter choice',async()=>{
  let unblock; let calls=0;
  const initial=new Promise(resolve=>{unblock=resolve;});
  const w=versePickerWorld(()=> ++calls===1?initial:Promise.resolve({state:'ok',verses:new Map([[2,2]])}),['ASL']);
  const old=w.fill(4);await w.fill(0);
  unblock({state:'ok',verses:new Map([[1,1],[4,4]])});await old;
  assert.deepEqual(w.options.map(o=>o.value),['','2']);assert.equal(w.verse.value,'');
  const other=versePickerWorld(()=>Promise.resolve({state:'ok',verses:new Map([[1,1],[4,4]])}),['ASL']);
  const hydrated=other.fill(4);other.verse.value='';await hydrated;
  assert.equal(other.verse.value,'');
});
test('a newly added marked language hydrates a chapter without offering marker zero as a verse',async()=>{
  const w=versePickerWorld(code=>Promise.resolve(code==='ISG'?{state:'none'}:{state:'ok',verses:new Map([[0,0],[1,2],[2,7]])}),['ISG']);
  await w.fill(0);assert.deepEqual(w.options.map(o=>o.value),['']);
  w.c.tiles.set('ASL',{code:'ASL'});await w.fill(0);
  assert.deepEqual(w.options.map(o=>o.value),['','1','2']);assert.equal(w.verse.value,'');
  assert.match(script,/bibleLanguageCodes\(\)\.join\(','\) !== verseSources/);
});
// The toolbar works within the marked clip; the standalone full-video helpers remain unchanged.
function toolbarSeekWorld(wholeOnly = false) {
  const videos = [{currentTime:18,duration:120},{currentTime:40,duration:100},{currentTime:26,duration:80},{currentTime:29,duration:90},{currentTime:5,duration:110}];
  const entries = [{loop:true,startAt:18,endAt:36},{loop:true,startAt:24,endAt:44},
    {loop:true,startAt:26,endAt:undefined},{loop:false},{loop:false}];
  if(wholeOnly) for(const e of entries)e.loop=false;
  const moves=[];
  const c=vm.createContext({activeVideos:()=>videos,entryOf:v=>entries[videos.indexOf(v)],seekTo:(v,t)=>{moves.push([videos.indexOf(v),t]);v.currentTime=t;}});
  vm.runInContext(['syncTarget','positionFor','skipTarget','verseSeekWindow','verseSeekTarget','jumpAllTo','skipAll']
    .map(n=>grab(new RegExp('(?:async )?function '+n+'\\([\\s\\S]*?\\n}'))).join('\n'),c);
  return {c,moves};
}
test('toolbar slider and timed jumps keep each video inside its own verified verse bounds',async()=>{
  const {c,moves}=toolbarSeekWorld();
  await vm.runInContext('jumpAllTo(0.5)',c);
  assert.deepEqual(moves,[[0,27],[1,34],[3,44.5],[4,54.5]]);
  moves.length=0;await vm.runInContext('skipAll(10)',c);
  assert.deepEqual(moves,[[0,35.9],[1,43.9],[3,64.5],[4,64.5]]);
  moves.length=0;await vm.runInContext('skipAll(-100)',c);
  assert.deepEqual(moves,[[0,18],[1,24],[3,0],[4,0]]);
});
test('toolbar for whole videos keeps the prior full-duration percentages and common skip timestamp',async()=>{
  const {c,moves}=toolbarSeekWorld(true);
  await vm.runInContext('jumpAllTo(0.5)',c);
  assert.deepEqual(moves.map(x=>x[1]),[59.5,49.5,39.5,44.5,54.5]);
  moves.length=0;await vm.runInContext('skipAll(10)',c);
  assert.deepEqual(moves.map(x=>x[1]),[69.5,69.5,69.5,69.5,69.5]);
});

test('compact view keeps global, per-language and advanced actions distinct',()=>{
  assert.match(html,/id="playToggle"[^>]*aria-pressed="false"/);
  assert.match(html,/id="changeToggle"[^>]*aria-controls="globalChange"/);
  assert.match(html,/id="moreToggle"[^>]*aria-controls="advancedControls"/);
  assert.match(html,/id="addList" role="group"/);
  assert.match(script,/\.tile-choice/);assert.match(script,/t\('applyDone'\)/);
});

function typedCitationParser(){
  const c=vm.createContext({});
  vm.runInContext([grab(/const BIBLE_NAMES = [^\n]*/),grab(/const BIBLE_CHAPTERS = [^\n]*/),grab(/const NWT_VERSE_LAST = \[[\s\S]*?\n\];/),grab(/const NWT_VERSE_OMITTED = [^\n]*/),grab(/const BIBLE_CITATION_ALIASES = \{[\s\S]*?\n};/),grab(/function bibleBookToken\([\s\S]*?\n}/),grab(/function parseTypedBibleCitation\([\s\S]*?\n}/)].join('\n'),c);
  const parse=text=>JSON.parse(JSON.stringify(c.parseTypedBibleCitation(text)));
  return Object.assign(text=>parse(text).passage, { classify:parse });
}
test('typed Bible reference accepts explicit ES/EN names, familiar short forms and whole chapters',()=>{
  const parse=typedCitationParser();
  assert.deepEqual(parse('Jn 3:16'),{book:43,chapter:3,verse:16});
  assert.deepEqual(parse('Salmos 23:2'),{book:19,chapter:23,verse:2});
  assert.deepEqual(parse('Psalm 23'),{book:19,chapter:23,verse:0});
  assert.deepEqual(parse('  Éxodo  20 : 1 '),{book:2,chapter:20,verse:1});
  assert.deepEqual(parse('1Jn3:16'),{book:62,chapter:3,verse:16});
  assert.deepEqual(parse('Song of Solomon (Canticles) 1:4'),{book:22,chapter:1,verse:4});
});
test('typed Bible reference never guesses unknown names, invalid chapter bounds or unsupported ranges',()=>{
  const parse=typedCitationParser();
  for(const text of ['J 3:16','John 99','John 0:1','John 3:0','John 3:177','John 3:16-18','Salmos 23:2,3','Jn 3:','', '3 John 2:1'])assert.equal(parse(text),null,text);
});
test('the typed verse must exist in its NWT chapter independently of sign catalogue coverage',()=>{
  const parse=typedCitationParser();
  for(const text of ['Sal 23:17','Salmos 23:7','Jn 8:1','Lc 17:36','Jn 7:53','Salmos 119:177']) {
    assert.deepEqual(parse.classify(text),{ passage:null, nonexistent:true },text);
  }
  assert.deepEqual(parse('Sal 23:6'),{book:19,chapter:23,verse:6});
  assert.deepEqual(parse('Cantar 1:4'),{book:22,chapter:1,verse:4});
  assert.deepEqual(parse('Jn 8:12'),{book:43,chapter:8,verse:12});
  assert.deepEqual(parse('Salmos 119:176'),{book:19,chapter:119,verse:176});
});
test('numeric NWT index covers every configured chapter and its omission map is within bounds',()=>{
  const counts=JSON.parse(grab(/const NWT_VERSE_LAST = \[[\s\S]*?\n\];/).split(' = ')[1].replace(/,\n];$/,'\n]'));
  const omitted=JSON.parse(grab(/const NWT_VERSE_OMITTED = [^\n]*/).split(' = ')[1].slice(0,-1));
  const chapters=JSON.parse(grab(/const BIBLE_CHAPTERS = [^\n]*/).split(' = ')[1].slice(0,-1));
  assert.deepEqual(counts.map(x=>x.length),chapters);
  assert.ok(counts.flat().every(v=>Number.isInteger(v)&&v>=1&&v<=176));
  for(const [ref,verses] of Object.entries(omitted)) {
    const [b,c]=ref.split(':').map(Number);
    assert.equal(new Set(verses).size,verses.length);
    assert.ok(verses.every(v=>v>0&&v<=counts[b-1][c-1]));
  }
});
test('typing does not apply; choosing a Bible result updates exact selectors and starts via the selected key',()=>{
  assert.match(html,/id="globalQuery"[^>]*aria-controls="globalSearchResults"/);
  const typing=script.match(/searchField\.addEventListener\('input', \(\) => \{[\s\S]*?\n}\);/)[0];
  assert.doesNotMatch(typing,/applyMosaicSelection|startTogether/);
  const apply=grab(/async function applyMosaicSelection\([\s\S]*?\n}\n/);
  assert.match(apply,/const nk = chosen\?\.key \|\|/);
  assert.match(apply,/getElementById\('globColl'\)\.value = coll/);
  assert.match(apply,/if \(isBible\) \{ biblePickerEdited = true; bibleUiLang = ''; \}/);
  assert.match(apply,/void refreshGlobalPrograms\(nk\)/);
  assert.match(apply,/if \(playRequest === syncGen\) void startTogether\(\{coll,key:nk,alternatives\}\)/);
});

test('named opening remains disabled until startup has begun restoring the default',()=>{
  assert.match(html,/id="presetToggle"[^>]* disabled/);
  assert.match(script,/presetToggle\.addEventListener\('click', \(\) => \{\n  if \(presetToggle\.disabled\) return/);
  assert.match(script,/const initialRestore = restoreMosaic\(readSharedMosaic\(\)\);\n  presetToggle\.disabled = false/);
});

test('playback readiness counts each selected language once and distinguishes empty from failed',()=>{
  const c=vm.createContext({statusFailed:x=>x.err});
  vm.runInContext(grab(/function playbackReadiness\([\s\S]*?\n}/),c);
  const sample=({classes=[],video={},...extra}={})=>({tile:{classList:new Set(classes)},video:{...video},...extra});
  // The production classifier uses DOMTokenList.contains.
  const fixture=(data)=>{const x=sample(data);x.tile.classList.contains=name=>x.tile.classList.has(name);return x;};
  const counts=c.playbackReadiness([
    fixture({video:{src:'a.mp4',readyState:2}}),
    fixture({video:{src:'buffering.mp4',readyState:2,paused:false}}),
    fixture({video:{src:'b.mp4',readyState:1},statusKey:'checkReady'}),
    fixture({video:{src:'c.mp4',readyState:3,seeking:true}}),
    fixture({classes:['novideo']}),
    fixture({classes:['novideo','indet'],err:true}),
    fixture({video:{error:true}}),
    fixture({video:{error:true},statusKey:'retrying'}),
    fixture({video:{src:'s.mp4',readyState:1},err:true,statusKey:'slowMsg'}),
    fixture({classes:['novideo','verse-format-pending']}),
    fixture({bulkJob:{started:false}}),
  ],2);
  assert.deepEqual(JSON.parse(JSON.stringify(counts)),{ready:1,loading:7,unavailable:1,failed:2,unchecked:2});
  assert.deepEqual(JSON.parse(JSON.stringify(c.playbackReadiness([]))),{ready:0,loading:0,unavailable:0,failed:0,unchecked:0});
  assert.match(html,/id="playbackReadiness" role="status" aria-atomic="true"/);
});

test('selector Apply remains a separate, non-playing action with the search draft still visible',()=>{
  assert.match(script,/function useGlobalMenus\(\) \{ showSearchResults = false; \}/);
  assert.match(script,/gVerse'\)\.addEventListener\('change', \(\) => \{[^\n]+useGlobalMenus\(\);/);
  const applyButton=script.match(/getElementById\('globApply'\)\.addEventListener\('click', \(\) => \{[\s\S]*?\n}\);/)[0];
  assert.match(applyButton,/void applyMosaicSelection\(\)/);
  assert.match(html,/id="tForAll" for="globColl"/);
});


test('one never-resolving play is isolated and the healthy stream keeps playing',async()=>{
  const slow=new FV(), fast=new FV();
  slow.play=()=>{slow.paused=false;return new Promise(()=>{});};
  const w=syncWorld([slow,fast]);
  await w.run('startTogether()');
  assert.equal(w.run('syncing'),false); assert.equal(slow.paused,true); assert.equal(fast.paused,false);
  assert.equal(w.c.tiles.get('L0').statusKey,'stalledPlayback'); assert.equal(w.notice.textContent,'skipped 1');
  assert.equal(w.run('playbackLoop.members.size'),1);
});
test('a delayed old play timeout never pauses the new source',async()=>{
  const changed=new FV(), fast=new FV();
  changed.play=()=>{changed.paused=false;return new Promise(()=>{});};
  const w=syncWorld([changed,fast]); const attempt=w.run('startTogether()');
  await sleep(10); changed.src='new-program';
  await attempt; assert.equal(changed.paused,false); assert.equal(w.c.tiles.get('L0').statusKey,undefined);
});

test('large-grid startup lets the prepared cohort proceed without the slowest tile',async()=>{
  const late=new FV({readyState:0}), a=new FV(), b=new FV(); const w=syncWorld([late,a,b]);
  w.c.prepareBulkPlayback=async()=>0; w.c.tiles.get('L0').bulkManaged=true;
  w.run('SYNC_TIMEOUTS.ready=1000; SYNC_TIMEOUTS.bulkGrace=10;');
  await w.run('startTogether()');
  assert.deepEqual([late.played,a.played,b.played],[0,1,1]); assert.equal(w.notice.textContent,'skipped 1');
});
