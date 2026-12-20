const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const html=fs.readFileSync(__dirname+'/../index.html','utf8'),script=html.match(/<script>([\s\S]*?)<\/script>/)[1];
const f=name=>script.match(new RegExp('(?:async )?function '+name+'\\([\\s\\S]*?\\n}'))[0];
const plain=x=>JSON.parse(JSON.stringify(x));
const media=(key,title,type='video')=>({type,naturalKey:key,title});
function ctx(extra={}) {
  const c=vm.createContext({LANG:'es',tiles:new Map(),pendingRestore:new Map(),searchCatalogs:new Map(),searchSectionStore:new Map(),validLanguageCode:v=>/^[A-Z]{1,6}$/.test(v),UI_SOURCES:{es:['S','LSE'],en:['E','ASL']},
    URL,collectionsFor:()=>['BIBLE','PUBS','News','Music','Movies'].map(key=>[key,key]),
    renderGlobalSearch:()=>{},queueGlobalSearchRender:()=>{},
    BIBLE_NAMES:{en:['Genesis'],es:['Génesis']},parseTypedBibleCitation:q=>q==='Gen 1:1'?{passage:{book:1,chapter:1,verse:1}}:q==='Gen 1:32'?{nonexistent:true}:{}, bibleLabel:({book,chapter,verse})=>`${book}/${chapter}/${verse}`,bibleKey:(book,ch,v)=>`bible_${book}_${ch}_${v}`,
    PUBS:[['demo',[1,17],'Draft Book','Libro de prueba']],pubName:()=> 'Libro de prueba',t:()=> 'Vídeo',...extra});
  vm.runInContext("const PUB_BY = new Map(PUBS.map(p => [p[0], p])); const pendingSearchSections=[]; let activeSearchSections=0, searchDataRevision=0;\n"+['sanitizeSel','normKey','pubKey','parsePubKey','publicationSearchKey','searchScore','searchVideoMatch','searchVideoRows','readSearchVideoSection','currentSearchCodes','uniqueSearchCodes','getSearchCatalog','pumpSearchSections','scheduleSearchSection','loadSearchJob','searchBatch','loadSearchCatalog','searchCoverage','groupSearchVideos','uniqueSearchTargets','localSearchRows','globalSearchRows','searchCategoryName','searchOriginLabels','librarySearchUrl'].map(n=>n==='normKey'?script.match(/^function normKey[^\n]*/m)[0]:f(n)).join('\n'),c);
  return c;
}

test('one query can return a Bible reference, publications, or a video regardless of the selected section',()=>{
  const c=ctx();
  const state=c.getSearchCatalog('es');
  assert.equal(c.searchCoverage(state).started,false);
  const job=state.jobs.find(j=>j.code==='S'&&j.coll==='Music');
  job.result={out:[{coll:'Music',key:'song_2_VIDEO',label:'Libro de música'},{coll:'Music',key:'song_3_VIDEO',label:'Gen 1:1'}],partial:false};
  assert.deepEqual(plain(c.globalSearchRows('Gen 1:1',state).map(x=>x.key)),['bible_1_1_1','song_3_VIDEO']);
  assert.deepEqual(plain(c.globalSearchRows('Libro',state).map(x=>x.coll)).sort(),['Music','PUBS']);
  assert.equal(c.localSearchRows('Gen 1:32').length,0);
  assert.equal(c.localSearchRows('demo #2')[0].key,'pub_demo_2','position is distinct from the verified track number 17');
  assert.equal(c.localSearchRows('demo #17').length,0);
});

test('dedupe requires stable identity; a signed source can set the route without losing the translated title',()=>{
  const c=ctx();
  const rows=c.groupSearchVideos([
    {coll:'News',key:'same',label:'Título de referencia',priority:0},
    {coll:'Music',key:'same',label:'Título alternativo',priority:2},
    {coll:'Movies',key:'same',label:'Título de referencia',priority:2},
    {coll:'Movies',key:'different',label:'Título de referencia',priority:2},
  ]);
  assert.equal(rows.length,2);
  assert.equal(rows[0].coll,'Music');assert.equal(rows[0].label,'Título de referencia');
  assert.deepEqual(plain(c.searchVideoMatch(rows[0],'título alternativo')),{coll:'Music',key:'same',label:'Título alternativo',priority:2,rank:3});
  const match=c.uniqueSearchTargets([{coll:'News',key:'pub-demo_17_VIDEO',rank:2},{coll:'Music',key:'pub-other_17_VIDEO',rank:2},{coll:'PUBS',key:'pub_demo_2',rank:3}]);
  assert.deepEqual(plain(match.map(x=>x.key)),['pub_demo_2','pub-other_17_VIDEO']);
});

test('cold catalogue loading is bounded, a partial source can retry, and other results stay usable',async()=>{
  const requests=[];let active=0,max=0,broken=true;
  const c=ctx({fetchCategoryJSON:async (code,key)=>{
    requests.push(`${code}/${key}`);active++;max=Math.max(max,active);
    await new Promise(r=>setTimeout(r,1));active--;
    if(code==='LSE'&&key==='Movies'&&broken)throw Error('invented failure');
    return {category:{key,media:[media(`${code}-${key}-good`,'Libre'),media('bad/path','Bad'),media('audio','Audio','audio')]}};
  }});
  const state=c.getSearchCatalog('es');assert.equal(requests.length,0);
  await Promise.all([c.loadSearchCatalog('es'),c.loadSearchCatalog('es')]);
  assert.equal(max,3);assert.equal(requests.length,6);
  const faulty=state.jobs.find(j=>j.code==='LSE'&&j.coll==='Movies');
  assert.equal(faulty.result.partial,true);
  assert.equal(c.globalSearchRows('Libre',state).length,5);
  assert.equal(c.globalSearchRows('Bad',state).length,0);
  broken=false;await c.loadSearchCatalog('es',true);
  assert.equal(requests.length,7);assert.equal(requests.at(-1),'LSE/Movies');
  assert.equal(c.globalSearchRows('Libre',state).length,6);
  await c.loadSearchCatalog('es');assert.equal(requests.length,7);
  c.LANG='en';await Promise.all([c.scheduleSearchSection('S','Music'),c.scheduleSearchSection('LSE','Music'),c.loadSearchCatalog('en')]);
  assert.equal(max,3,'the limit is shared by both locales');
});

test('truncated catalogues and failed children remain partial, while known titles stay available',async()=>{
  const requests=[];
  const c=ctx({fetchCategoryJSON:async (code,key)=>{
    requests.push(key);if(key==='Child')throw Error('invented failure');
    return {category:{key,media:[media('a-1_VIDEO','Title')],subcategories:[{key:'Child'},{key:'Empty',media:[],mediaCount:0}]},pagination:{totalCount:500}};
  }});
  const r=await c.readSearchVideoSection('S','News');
  assert.deepEqual(requests,['News','Child']);
  assert.deepEqual(plain(r),{out:[{coll:'News',key:'a-1_VIDEO',label:'Title',ref:'',year:''}],partial:true,unlistedChildren:0});
});

test('search is lazy and staging a result never touches the active selection or playback',()=>{
  assert.equal((html.match(/id="globalQuery"/g)||[]).length,1);
  assert.doesNotMatch(html,/id="(?:globSearch|gCitation)"/);
  const stage=f('stageGlobalSearch');
  assert.match(stage,/globalSearchPick = \{ coll:result\.coll, key:result\.key, label:result\.label, origin/);
  assert.doesNotMatch(stage,/\b(?:SEL|saveState|fillPrograms|updatePendingSelection)\b/);
  assert.equal((script.match(/void loadSearchCatalog\(LANG\)/g)||[]).length,1);
  assert.doesNotMatch(f('loadSearchCatalog'),/searchField|sessionStorage|localStorage/);
});


test('homonyms keep distinct labels using only source reference and year, or the exact stable ID',()=>{
  const c=ctx();
  const rows=[
    {coll:'Music',key:'pub-demo_17_VIDEO',label:'Same Song',ref:'demo-17',year:'2026'},
    {coll:'Music',key:'pub-demo_1_VIDEO',label:'Same Song',ref:'demo-1',year:'2018'},
    {coll:'Music',key:'one',label:'Same Song',ref:'demo-1',year:'2018'},
    {coll:'Music',key:'two',label:'Same Song'},
    {coll:'Music',key:'rest',label:'Different'},
  ];
  assert.deepEqual(plain([...c.searchOriginLabels(rows).values()]),['Music · 2026 · demo-17','Music · 2018 · demo-1 · pub-demo_1_VIDEO','Music · 2018 · demo-1 · one','Music · two','Music']);
  const media=c.searchVideoRows([{...videoData(),firstPublished:'2026-11-02T19:53:09Z',printReferences:['demo-17.v','demo-17','invalid/path']}],'Music');
  function videoData(){return {type:'video',title:'Song',naturalKey:'pub-demo_ASL_17_VIDEO'};}
  assert.deepEqual(plain(media),[{coll:'Music',key:'pub-demo_17_VIDEO',label:'Song',ref:'demo-17',year:'2026'}]);
});

test('official full-text URL safely encodes only the current query on link activation',()=>{
  const c=ctx(),text=' Fe & amor #sí? ';
  for(const lang of ['es','en']) {
    const initial=new URL(c.librarySearchUrl(lang)),final=new URL(c.librarySearchUrl(lang,text));
    assert.equal(initial.searchParams.get('q'),'');
    assert.equal(final.host,'wol.jw.org');assert.equal(final.searchParams.get('q'),text.trim());
    assert.match(final.href,/%26.*%23.*%3F/);
    assert.equal([...final.searchParams].length,1);assert.equal(final.pathname,initial.pathname);
  }
  assert.match(script,/fullTextSearchLink\.addEventListener\('click',openLibrarySearch\)/);
  assert.match(script,/fullTextSearchLink\.addEventListener\('auxclick',openLibrarySearch\)/);
});


test('batches include only the reference and selected catalogues, then resume without refetching',async()=>{
  const requests=[];
  const c=ctx({tiles:new Map([['LSE',{}],['ISL',{}],['ASL',{}],['DGS',{}],['LSF',{}]]),pendingRestore:new Map([['BSL',{}]]),fetchCategoryJSON:async (code,key)=>{
    requests.push(`${code}/${key}`);
    return {category:{key,media:[media(`${code}-${key}-good`,code==='ISL'&&key==='Music'?'Solo en italiano':'Shared')]}};
  }});
  const state=c.getSearchCatalog('es');assert.equal(c.searchCoverage(state).started,false);
  assert.deepEqual(plain(state.codes),['S','LSE','ISL','ASL','DGS','LSF','BSL']);
  await c.loadSearchCatalog('es');assert.equal(requests.length,15);assert.equal(c.searchCoverage(state).complete,3);assert.equal(c.searchCoverage(state).pending,true);
  assert.equal(c.globalSearchRows('solo en italiano',state)[0].source,'ISL');
  await c.loadSearchCatalog('es');assert.equal(requests.length,21);assert.equal(c.searchCoverage(state).complete,7);assert.equal(c.searchCoverage(state).pending,false);assert.equal(new Set(requests).size,21);
  c.tiles.delete('ISL');const without=c.getSearchCatalog('es');assert.equal(c.searchCoverage(without).complete,6);assert.equal(c.globalSearchRows('solo en italiano',without).length,0);
  c.LANG='en';await c.loadSearchCatalog('en');assert.equal(requests.length,24,'only newly needed English reference source');
  assert(!requests.some(s=>s.startsWith('UNSELECTED/')));
});

test('a language removed during a batch does not start queued catalogue requests',async()=>{
  const requests=[];
  const c=ctx({tiles:new Map([['ISL',{}]]), fetchCategoryJSON:async (code,key)=>{
    requests.push(`${code}/${key}`);
    if(code==='ISL')c.tiles.delete('ISL');
    await new Promise(r=>setTimeout(r,2));
    return {category:{key,media:[]}};
  }});
  await c.loadSearchCatalog('es');
  assert.deepEqual(requests.filter(s=>s.startsWith('ISL/')),['ISL/News']);
  assert.deepEqual(plain(c.getSearchCatalog('es').codes),['S','LSE']);
});


test('data saver and normal both start with selected languages, with different strict request budgets',()=>{
  const sections=['VODProgramsEvents','VODMusicVideos','StudioMonthlyPrograms',...Array.from({length:12},(_,i)=>'Section'+i)];
  const c=ctx({tiles:new Map([['ISG',{}],['ASL',{}]]),collectionsFor:()=>sections.map(k=>[k,k])});
  const state=c.getSearchCatalog('es');
  for(const [saveData,expected] of [[true,6],[false,15]]) {
    const jobs=c.searchBatch(state,false,{saveData,first:true});
    assert.equal(jobs.length,expected);
    assert.deepEqual([...new Set(jobs.map(j=>j.code))],['ISG','ASL']);
    assert.deepEqual(plain(jobs.slice(0,2).map(j=>j.coll)),['VODProgramsEvents','VODProgramsEvents']);
    assert(jobs.find(j=>j.code==='ISG'&&j.coll==='VODMusicVideos'));
  }
});

test('a 404 listing is terminal for the visit, whereas temporary failures remain retryable',async()=>{
  const requests=[];let failed=true;
  const c=ctx({tiles:new Map([['ISG',{}]]),fetchCategoryJSON:async (code,key)=>{
    requests.push(`${code}/${key}`);
    if(code==='ISG'&&['Music','NoChild'].includes(key))throw Object.assign(Error('HTTP 404'),{status:404});
    if(code==='ISG'&&key==='Movies'&&failed)throw Object.assign(Error('HTTP 503'),{status:503});
    return {category:{key,media:[],subcategories:code==='ISG'&&key==='News'?[{key:'NoChild'}]:[]}};
  }});
  await c.loadSearchCatalog('es');const state=c.getSearchCatalog('es');const coverage=c.searchCoverage(state);
  assert.equal(coverage.unlisted,1);assert.equal(coverage.unlistedChildren,1);assert.equal(coverage.partial,true);
  assert.equal(coverage.byCode.find(c=>c.code==='ISG').complete,1);
  failed=false;await c.loadSearchCatalog('es',true);
  assert.equal(requests.filter(s=>s==='ISG/Music').length,1);assert.equal(requests.filter(s=>s==='ISG/NoChild').length,1);
  assert.equal(requests.filter(s=>s==='ISG/Movies').length,2);
  assert.equal(c.searchCoverage(state).partial,false);assert.equal(c.searchCoverage(state).unlisted,1);
});
