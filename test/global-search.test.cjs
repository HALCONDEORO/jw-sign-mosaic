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
  vm.runInContext("const PUB_BY = new Map(PUBS.map(p => [p[0], p])); const pendingSearchSections=[]; let activeSearchSections=0, searchDataRevision=0; const SEARCH_CANCELLED = new Error('Search work no longer needed');\n"+['sanitizeSel','normKey','titleKey','pubKey','parsePubKey','publicationSearchKey','searchFromKey','normalizedSearchFields','rankSearchEntry','searchScore','searchVideoMatch','searchVideoRows','readSearchVideoSection','currentSearchCodes','uniqueSearchCodes','getSearchCatalog','pumpSearchSections','scheduleSearchSection','loadSearchJob','searchQueue','searchConcurrency','searchCodeWanted','pauseSearchCatalog','loadSearchCatalog','searchCoverage','groupSearchVideos','uniqueSearchTargets','localSearchRows','globalSearchRows','searchCategoryName','searchOriginLabels','librarySearchUrl'].map(n=>['normKey','titleKey'].includes(n)?script.match(new RegExp('^function '+n+'[^\n]*','m'))[0]:f(n)).join('\n'),c);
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

test('the same new songbook track uses one stable identity without pairing the older songbook',()=>{
  const c=ctx(), rows=c.searchVideoRows([
    media('pub-sjj_LSE_131_VIDEO','New song'),{...media('pub-sjjm_S_131_VIDEO','Translation'),languageAgnosticNaturalKey:'pub-sjjm_131_VIDEO'},media('pub-sn_ASL_131_VIDEO','Different song')
  ],'Music');
  assert.deepEqual(plain(rows.map(r=>r.key)),['pub-sjjm_131_VIDEO','pub-sjjm_131_VIDEO','pub-sn_131_VIDEO']);
});

test('numeric search terms never match fragments of unrelated chapter, verse or year numbers',()=>{
  const c=ctx();
  assert.equal(c.searchScore({label:'2019-08 | Segunda visita (Juan 5:28, 29)'},'Juan 1:2'),-1);
  assert.equal(c.searchScore({label:'2020-01 | Ejemplo (Juan 1:2)'},'Juan 1:2'),1);
  assert.equal(c.searchScore({label:'Canción 1310'},'131'),-1);
});

test('normalization cache is reused on warm queries and replaced when the catalogue changes',()=>{
  const c=ctx();
  const names=[], normalize=c.publicationSearchKey;
  c.publicationSearchKey=x=>{names.push(x);return normalize(x);};
  const state=c.getSearchCatalog('es');
  const job=state.jobs.find(j=>j.code==='S'&&j.coll==='Music');
  const song=(label)=>({out:[{coll:'Music',key:'song_2_VIDEO',label}],partial:false});
  job.result=song('Canción 131');
  assert.deepEqual(plain(c.globalSearchRows('cancion 131',state).map(x=>x.rank)),[3]);
  const cache=state.normalizedTitles;
  names.length=0;
  assert.deepEqual(plain(c.globalSearchRows('canción',state).map(x=>x.rank)),[2]);
  assert.equal(state.normalizedTitles,cache);
  assert.deepEqual(names,['canción']);
  assert.equal(c.globalSearchRows('130',state).length,0);
  job.result=song('Música 99'); vm.runInContext('searchDataRevision++',c);
  assert.equal(c.globalSearchRows('cancion 131',state).length,0);
  assert.notEqual(state.normalizedTitles,cache);
  assert.deepEqual(plain(c.globalSearchRows('musica 99',state).map(x=>x.rank)),[3]);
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

test('an exact video uses its confirmed section in each selected language, never a same-title substitute',()=>{
  const c=ctx();
  const rows=c.groupSearchVideos([
    {coll:'News',key:'shared',label:'Match',catalogue:'LSE',priority:2},
    {coll:'Music',key:'shared',label:'Other language',catalogue:'ASL',priority:2},
    {coll:'Movies',key:'different',label:'Match',catalogue:'BSL',priority:2},
  ]);
  const result=c.searchVideoMatch(rows[0],'Match');
  assert.equal(result.coll,'News');assert.deepEqual(plain([...result.alternatives]),[['ASL','Music']]);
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
  c.LANG='en';await Promise.all([c.scheduleSearchSection('E','Music'),c.scheduleSearchSection('ASL','Music'),c.loadSearchCatalog('en')]);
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

test('only a chosen search result commits; its exact label replaces the query and controls remain available',()=>{
  assert.equal((html.match(/id="globalQuery"/g)||[]).length,1);
  assert.doesNotMatch(html,/id="(?:globSearch|gCitation|globalSearchToggle)"/);
  const calls=[], field={value:'Juan'}, c=vm.createContext({searchField:field,showSearchResults:true,searchRenderKey:'old',
    stagedSearchLabel:r=>r.label,pauseSearchCatalog:()=>calls.push('pause'),applyMosaicSelection:r=>calls.push(r.key),
    renderGlobalSearch:()=>calls.push('render'),document:{getElementById:id=>({focus:()=>calls.push(id)})}});
  vm.runInContext(f('chooseGlobalResult'),c);
  c.chooseGlobalResult({coll:'BIBLE',key:'bible_43_1_2',label:'Juan 1:2'});
  assert.equal(field.value,'Juan 1:2');assert.equal(c.showSearchResults,false);
  assert.deepEqual(calls,['pause','bible_43_1_2','render','globColl']);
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


test('one search covers every section of only the reference and selected catalogues without refetching',async()=>{
  const requests=[];
  const c=ctx({tiles:new Map([['LSE',{}],['ISL',{}],['ASL',{}],['DGS',{}],['LSF',{}]]),pendingRestore:new Map([['BSL',{}]]),fetchCategoryJSON:async (code,key)=>{
    requests.push(`${code}/${key}`);
    return {category:{key,media:[media(`${code}-${key}-good`,code==='ISL'&&key==='Music'?'Solo en italiano':'Shared')]}};
  }});
  const state=c.getSearchCatalog('es');assert.equal(c.searchCoverage(state).started,false);
  assert.deepEqual(plain(state.codes),['S','LSE','ISL','ASL','DGS','LSF','BSL']);
  await c.loadSearchCatalog('es');assert.equal(requests.length,21);assert.equal(c.searchCoverage(state).complete,7);assert.equal(c.searchCoverage(state).pending,false);
  assert.equal(c.globalSearchRows('solo en italiano',state)[0].source,'ISL');
  assert.deepEqual(requests.slice(0,6),['S/News','LSE/News','S/Music','LSE/Music','S/Movies','LSE/Movies']);
  await c.loadSearchCatalog('es');assert.equal(requests.length,21);assert.equal(new Set(requests).size,21);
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


test('one request to search runs past the old batch limit, including with Data Saver',async()=>{
  const sections=['VODProgramsEvents','VODMusicVideos','StudioMonthlyPrograms',...Array.from({length:12},(_,i)=>'Section'+i)];
  for(const [saveData,expected] of [[true,1],[false,3]]) {
    const requests=[];let active=0,max=0;
    const c=ctx({navigator:{connection:{saveData}},tiles:new Map([['ISG',{}],['ASL',{}]]),collectionsFor:()=>sections.map(k=>[k,k]),fetchCategoryJSON:async(code,key)=>{
      requests.push(`${code}/${key}`);active++;max=Math.max(max,active);
      await new Promise(r=>setTimeout(r,1));active--;
      return {category:{key,media:[media(`${code}-${key}-1`,'Late ' + key)]}};
    }});
    await c.loadSearchCatalog('es');
    assert.equal(max,expected);assert.equal(requests.length,60);
    assert.equal(c.searchCoverage(c.getSearchCatalog('es')).pending,false);
    assert.equal(c.globalSearchRows('Late Section11',c.getSearchCatalog('es')).length,4);
  }
});

test('Pause stops the remaining queue, preserves results, and resumes without duplicate requests',async()=>{
  const requests=[];
  const c=ctx({navigator:{connection:{saveData:true}},fetchCategoryJSON:async(code,key)=>{
    requests.push(`${code}/${key}`);
    if(requests.length===2)c.pauseSearchCatalog();
    return {category:{key,media:[media(`${code}-${key}-1`,'Candidate ' + key)]}};
  }});
  const state=c.getSearchCatalog('es');
  await c.loadSearchCatalog('es');
  assert.equal(state.paused,true);assert.equal(c.searchCoverage(state).pending,true);
  assert.equal(c.globalSearchRows('Candidate News',state).length,2);
  assert.equal(requests.length,2);
  await c.loadSearchCatalog('es');
  assert.equal(state.paused,false);assert.equal(c.searchCoverage(state).pending,false);
  assert.equal(requests.length,6);assert.equal(new Set(requests).size,6);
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

function cancellationWorld(refs){
  const requests=[];
  const c=ctx({LANG:'A',UI_SOURCES:refs,navigator:{connection:{saveData:true}},collectionsFor:()=>[['Music','Music']],
    fetchCategoryJSON:(code,key)=>new Promise(resolve=>requests.push({code,key,release:(subcategories=[])=>resolve({category:{key,media:[],subcategories}})}))});
  const tick=()=>new Promise(setImmediate);
  const go=l=>{c.LANG=l;return c.loadSearchCatalog(l);};
  const list=()=>requests.map(x=>x.code+'/'+x.key);
  return {c,go,tick,requests,list};
}

test('obsolete queued search work is skipped, shared operation survives, and a dropped language can be searched again',async()=>{
  const w=cancellationWorld({A:['X'],B:['B','X'],C:['C','X']});
  const a=w.go('A'),b=w.go('B'),c=w.go('C');
  assert.deepEqual(w.list(),['X/Music']);
  w.requests[0].release();await w.tick();
  assert.deepEqual(w.list(),['X/Music','C/Music']);
  assert.equal(w.c.getSearchCatalog('B').jobs.find(x=>x.code==='B').result,null);
  w.requests[1].release();await Promise.all([a,b,c]);
  const restored=w.go('B');await w.tick();
  assert.deepEqual(w.list(),['X/Music','C/Music','B/Music']);
  w.requests[2].release();await restored;
});

test('dropping a language stops unsent children but does not abort a request already in flight',async()=>{
  const w=cancellationWorld({A:['A'],B:['B']});
  const a=w.go('A');w.requests[0].release([{key:'First'},{key:'Second'}]);await w.tick();
  const b=w.go('B');assert.deepEqual(w.list(),['A/Music','A/First']);
  w.requests[1].release();await w.tick();
  assert.deepEqual(w.list(),['A/Music','A/First','B/Music']);
  assert.equal(w.c.getSearchCatalog('A').jobs[0].result,null);
  w.requests[2].release();await Promise.all([a,b]);
});
