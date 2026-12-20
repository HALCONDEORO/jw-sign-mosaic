const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const html = fs.readFileSync(__dirname + '/../index.html', 'utf8');
const script = html.match(/<script>([\s\S]*?)<\/script>/)[1];
const grab = name => name === 'clampVolume' ? script.match(/function clampVolume[^\n]*/)[0] : script.match(new RegExp('function ' + name + '\\([\\s\\S]*?\\n}'))[0];
function context(storage, blockedGetter = false) {
  const ctx = vm.createContext({});
  if (blockedGetter) Object.defineProperty(ctx, 'localStorage', { get() { throw new Error('SecurityError'); } });
  else ctx.localStorage = storage;
  vm.runInContext(['readStored', 'writeStored', 'loadState', 'snapshotLanguages', 'saveState', 'clampVolume', 'setMasterVolume'].map(grab).join('\n') + `
    const LS_KEY = 'jwSignMosaic.v2';
    const DEFAULT_CODES = ['LSE', 'ASL'];
    const VOL_KEY = 'jwSignMosaic.vol';
    let SEL = { coll: 'VODStudio', key: 'pub-test' };
    let mainCode = '';
    let sharedView = false;
    const video = { volume: 1 };
    const tiles = new Map([['LSE', {code:'LSE', coll:'VODStudio', prog:'pub-test', video}]]);
    const pendingRestore = new Map();
    const slider = {value: 1};
    const document = {getElementById: () => slider};
    let masterVol = 1;
  `, ctx);
  return ctx;
}
test('storage access denied by the property getter falls back safely', () => {
  const ctx = context(null, true);
  assert.equal(ctx.readStored('x'), null);
  assert.equal(ctx.writeStored('x', 'y'), false);
  assert.equal(ctx.loadState().langs[0].code, 'LSE');
  assert.doesNotThrow(() => ctx.saveState());
  assert.doesNotThrow(() => ctx.setMasterVolume(0.3));
  assert.equal(vm.runInContext('video.volume', ctx), 0.3);
  assert.equal(vm.runInContext('slider.value', ctx), 0.3);
});
test('unavailable storage global does not throw', () => {
  const ctx = context(undefined);
  delete ctx.localStorage;
  assert.equal(ctx.readStored('x'), null);
  assert.equal(ctx.writeStored('x', 'y'), false);
});
test('quota errors do not prevent changing the live volume or saving state', () => {
  const ctx = context({getItem: () => null, setItem() { throw new Error('QuotaExceededError'); }});
  assert.doesNotThrow(() => ctx.saveState());
  ctx.setMasterVolume(0.7);
  assert.equal(vm.runInContext('video.volume', ctx), 0.7);
});
test('available storage retains preferences and v2 publication selection', () => {
  const store = new Map();
  const ctx = context({getItem: k => store.get(k) ?? null, setItem: (k,v) => store.set(k,v)});
  assert.equal(ctx.writeStored('lang', 'en'), true);
  assert.equal(ctx.readStored('lang'), 'en');
  assert.equal(ctx.readStored('missing'), null);
  ctx.saveState();
  assert.equal(ctx.loadState().sel.key, 'pub-test');
  assert.equal(ctx.loadState().langs[0].code, 'LSE');
  ctx.setMasterVolume(0.6);
  assert.equal(store.get('jwSignMosaic.vol'), '0.6');
});
test('bad v2 JSON can still migrate the v1 language list', () => {
  const ctx = context({getItem: k => k === 'jwSignMosaic.v2' ? '{bad' : '[{"code":"BSL"}]'});
  assert.equal(ctx.loadState().langs[0].code, 'BSL');
});
test('every preference access uses guarded helpers, including startup and language changes', () => {
  assert.equal([...script.matchAll(/localStorage\.getItem\(/g)].length, 1);
  assert.equal([...script.matchAll(/localStorage\.setItem\(/g)].length, 1);
  assert.match(script, /let LANG = \(readStored\('jwSignMosaic.lang'\)/);
  assert.match(script, /const savedVol = readStored\(VOL_KEY\)/);
  assert.match(grab('setLang'), /writeStored\('jwSignMosaic.lang', l\)/);
});

test('startup defaults survive blocked storage and preserve the browser language', () => {
  const ctx = context(null, true);
  ctx.navigator = {language: 'en-GB'};
  vm.runInContext(script.match(/let LANG = [^\n]*/)[0] + '\n' + script.match(/const savedVol = [^\n]*/)[0], ctx);
  assert.equal(vm.runInContext('LANG', ctx), 'en');
  assert.equal(vm.runInContext('savedVol', ctx), null);
});
test('language changes update the live UI even when persistence fails', () => {
  const ctx = context(null, true);
  vm.runInContext("let LANG = 'es'; let translated = false; const applyI18n = () => { translated = true; }; const refreshGlobalPicker = () => {}; const renderAddList = () => {}; const setMainTile = () => {}; tiles.clear();", ctx);
  vm.runInContext(grab('setLang'), ctx);
  ctx.setLang('en');
  assert.equal(vm.runInContext('LANG', ctx), 'en');
  assert.equal(vm.runInContext('translated', ctx), true);
});

test('shared visits do not overwrite the local mosaic until explicitly saved',()=>{
  const store=new Map();const ctx=context({getItem:k=>store.get(k)??null,setItem:(k,v)=>store.set(k,v)});
  ctx.saveState();const original=store.get('jwSignMosaic.v2');
  vm.runInContext(`sharedView=true;tiles.clear();tiles.set('ASL',{code:'ASL',coll:'BIBLE',prog:'bible_19_23_2'});SEL={coll:'BIBLE',key:'bible_19_23_2'};`,ctx);
  assert.equal(ctx.saveState(),false);assert.equal(store.get('jwSignMosaic.v2'),original);
  assert.equal(ctx.saveState(true),true);assert.equal(ctx.loadState().langs[0].code,'ASL');assert.equal(ctx.loadState().sel.key,'bible_19_23_2');
});
test('an intentionally empty mosaic stays empty on the next load',()=>{
  const store=new Map(); const ctx=context({getItem:k=>store.get(k)??null,setItem:(k,v)=>store.set(k,v)});
  vm.runInContext('tiles.clear();saveState();',ctx);assert.equal(ctx.loadState().langs.length,0);
});

function presetContext(storage){
  const c=context(storage);c.collectionsFor=()=>[['BIBLE','Bible'],['PUBS','Publications']];
  const oneLine=script.match(/const PRESETS_KEY[^\n]*/)[0];
  const names=['validatePresetState','readNamedMosaics','sanitizeSel','validLanguageCode'];
  vm.runInContext([oneLine,...['presetNameText','presetNameKey','saveNamedMosaics'].map(n=>script.match(new RegExp('function '+n+'[^\\n]*'))[0]),...names.map(grab)].join('\n'),c);return c;
}
test('named mosaics persist independently, validate IDs and never overwrite the default key',()=>{
  const store=new Map(),c=presetContext({getItem:k=>store.get(k)??null,setItem:(k,v)=>store.set(k,v)});
  c.saveState();const before=store.get('jwSignMosaic.v2');
  const state={langs:[{code:'ASL',coll:'BIBLE',prog:'bible_19_23_2'},{code:'../x',coll:'BIBLE'},{code:'ASL',coll:'PUBS'}],sel:{coll:'BIBLE',key:'bible_19_23_2'},main:'ASL'};
  assert.equal(c.saveNamedMosaics([{name:'  Psalms  ',state},{name:'psalms',state},{name:'John',state:{...state,sel:{coll:'BIBLE',key:'bible_43_3_16'}}}]),true);
  const rows=JSON.parse(JSON.stringify(c.readNamedMosaics()));assert.deepEqual(rows.map(r=>r.name),['Psalms','John']);assert.deepEqual(rows[0].state.langs.map(x=>x.code),['ASL']);assert.equal(rows[1].state.sel.key,'bible_43_3_16');assert.equal(rows[0].state.main,'ASL');assert.equal(store.get('jwSignMosaic.v2'),before);
});
test('invalid or blocked named mosaic storage leaves an empty local list without throwing',()=>{
  const c=presetContext({getItem:()=>'{bad',setItem(){throw Error('blocked')}});
  assert.equal(c.readNamedMosaics().length,0);assert.equal(c.saveNamedMosaics([]),false);
});
