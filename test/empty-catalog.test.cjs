'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const html = fs.readFileSync(__dirname + '/../index.html', 'utf8');
const extract = (name, multiline = true) => html.match(new RegExp('(?:async )?function ' + name + (multiline ? '\\([\\s\\S]*?\\n}' : '[^\\n]*')))[0];
const item = (title = 'Located programme') => ({naturalKey:'programme_1_VIDEO',title});
function fixture(LANG, entries = [], fetch = async code => [item(code)]) {
  let options = [];
  const select = {get options(){return options;},set innerHTML(_){options=[];},appendChild(option){options.push(option);},selectedIndex:-1};
  const section = {value:'VODStudio'};
  const lookups = [], translations = [];
  const context = vm.createContext({
    LANG, UI_SOURCES:{es:['S','LSE'],en:['E','ASL']}, tiles:new Map(entries.map(x=>[x.code,x])),
    document:{getElementById:id=>id==='globColl' ? section : select,createElement:()=>({})},
    globProgReq:0, globExplicitProgram:null, SEL:{coll:'',key:''}, renderCompactControls(){}, renderGlobalApply(){}, showGlobalMode(){}, cachedListing:()=>null,
    tileGroup:x=>x.group || 0, localTitle:(i,t)=>t?.get(i.naturalKey) || i.title,
    fetchCollection:async (code,coll,current)=>{lookups.push([code,coll]); return fetch(code,coll,current);},
    uiTitles:async coll=>{translations.push(coll); return new Map([['programme_1_VIDEO','Translated title']]);},
  });
  vm.runInContext(['normKey','titleKey','globalProgramIndex','applyGlobalProgramSelection','refreshGlobalPrograms'].map(n=>extract(n,!['normKey','titleKey'].includes(n))).join('\n'),context);
  return {context, select, lookups, translations, run:(k='')=>context.refreshGlobalPrograms(k)};
}
for (const [lang,code] of [['es','S'],['en','E']]) test('empty picker uses only the written interface catalogue: '+lang,async()=>{
  const w = fixture(lang); await w.run('programme_1_VIDEO');
  assert.deepEqual(w.lookups,[[code,'VODStudio']]); assert.deepEqual(w.translations,[]);
  assert.equal(w.context.tiles.size,0); assert.equal(w.select.selectedIndex,0);
  assert.equal(w.select.options[0].textContent,code);
});
test('with sign-language cards the picker still uses card listings in availability order',async()=>{
  const w=fixture('es',[{code:'LSE',group:2},{code:'ASL',coll:'VODStudio',items:[item()]}]); await w.run();
  assert.deepEqual(w.lookups,[]); assert.deepEqual(w.translations,['VODStudio']);
  assert.equal(w.select.options[0].textContent,'Translated title');
});
test('an older interface listing cannot overwrite the switched interface or newly added card',async()=>{
  let resolve; const waited = new Promise(r=>{resolve=r;});
  const w=fixture('es',[],code=>code==='S' ? waited : [item(code)]);
  const pending=w.run(); w.context.LANG='en'; await w.run(); resolve([item('Stale Spanish')]); await pending;
  assert.equal(w.select.options[0].textContent,'E');
  let resolveTile; const tileWaited=new Promise(r=>{resolveTile=r;});
  const z=fixture('es',[],()=>tileWaited); const old=z.run();
  z.context.tiles.set('ASL',{code:'ASL',coll:'VODStudio',items:[item()]}); await z.run(); resolveTile([item('Old Spanish')]); await old;
  assert.equal(z.select.options[0].textContent,'Translated title');
});
test('a saved title missing in the current interface catalogue remains the committed choice', async()=>{
  const saved = 'exclusive_1_VIDEO';
  const w = fixture('es', [], code=>code==='S' ? [item('Different Spanish programme')]
    : [item(),{naturalKey:saved,title:'Exclusive English programme'}]);
  w.context.SEL = {coll:'VODStudio',key:saved};
  await w.run(saved);
  assert.equal(w.select.selectedIndex,-1);
  assert.equal(w.context.globProgramMissing,true);
  assert.equal(w.context.SEL.key,saved);
  w.context.LANG='en'; await w.run();
  assert.equal(w.select.selectedIndex,1);
  assert.equal(w.select.options[1].textContent,'Exclusive English programme');
  assert.equal(w.context.globProgramMissing,false);
});
test('adding the first card without a saved programme does not suggest or commit a replacement', async()=>{
  const saved='exclusive_1_VIDEO';
  const w=fixture('en',[],async code=>code==='E' ? [{naturalKey:saved,title:'Exact programme'}] : [item()]);
  w.context.SEL={coll:'VODStudio',key:saved};
  await w.run(); assert.equal(w.select.options[w.select.selectedIndex].value,saved);
  w.context.tiles.set('LSE',{code:'LSE',coll:'VODStudio',items:[item()]});
  await w.run();
  assert.equal(w.select.selectedIndex,-1);
  assert.equal(w.context.globProgramMissing,true);
  assert.equal(w.context.SEL.key,saved);
});
