const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const os=require('node:os');
const path=require('node:path');
const vm=require('node:vm');
const {Store}=require('./database.cjs');
const allocation=require('../form-allocation.js');
const root=path.join(__dirname,'..');
const catalog=require('../database/default-forms.json');
const base={id:1,name:'Allocation test',tin:'111-222-333-000',type:'Sole proprietorship',tax:'NVAT',status:'Active',start:'2025-01-01',forms:['2551-Q']};
const profile={type:base.type,tax:'NVAT',calendar:'calendar',income:'eight',percentage:'yes',compensation:'no',expanded:'no'};
test('Automatic inheritance uses the latest earlier year without replacing configured history',()=>{
  const c={...base,yearProfiles:{2026:{...profile,income:'regular',forms:['1702-Q']},2028:{...profile,income:'regular',forms:['2550-Q']}}};
  assert.deepEqual(allocation.forYear(c,2027).forms,['1702-Q']);
  assert.deepEqual(allocation.forYear(c,2028).forms,['2550-Q']);
  assert.deepEqual(allocation.forYear(c,2030).forms,['2550-Q']);
  assert.equal(allocation.forYear(c,2030).inheritedFrom,2028);
  assert.deepEqual(allocation.forYear(c,2025).forms,base.forms);
  assert.deepEqual(allocation.forYear({...c,status:'Closed'},2027).forms,[]);
  assert.equal(c.yearProfiles[2027],undefined);
});
test('Rollover preserves history, prevents repeats, and excludes elections and configured years',()=>{
  const state={clients:[{...base,yearProfiles:{2026:{...profile,income:'itemized',forms:['1701-Q','1701']}}}],filings:{'1:2026:1701-Q:Q1':{date:'2026-05-15'}}};
  const before=JSON.stringify(state);
  const next=allocation.rollover(state,2026,[1]);
  assert.equal(JSON.stringify(state),before);
  assert.deepEqual(next.filings,state.filings);
  assert.deepEqual(next.clients[0].yearProfiles[2027].forms,['1701-Q','1701']);
  assert.equal(next.clients.length,1);
  assert.throws(()=>allocation.rollover(next,2026,[1]),/no longer eligible/);
  for(const income of ['eight','mixedEight','osd']){
    const election={...state,clients:[{...base,yearProfiles:{2026:{...profile,income,forms:['1701A']}}}]};
    assert.match(allocation.rolloverPlan(election,2026)[0].reason,/Annual election/);
  }
  assert.throws(()=>allocation.rollover(state,2026,[]),/Select/);
  assert.throws(()=>allocation.rolloverPlan(state,9998),/source year/);
  assert.match(allocation.rolloverPlan({...state,filings:{'1:2027:1701-Q:Q1':{date:'2027-05-15'}}},2026)[0].reason,/recorded filings/);
  assert.match(allocation.rolloverPlan({...state,clients:[{...base,status:'Closed'}]},2026)[0].reason,/not active/);
});
test('Rolled profiles and original filings survive SQLite reopen',()=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'taxguard-rollover-')),file=path.join(dir,'test.db');
  let store=new Store(file,root);
  try{
    const state={clients:[{...base,yearProfiles:{2026:{...profile,income:'itemized',forms:['1701-Q']}}}],filings:{'1:2026:1701-Q:Q1':{date:'2026-05-15'}}};
    store.saveState(allocation.rollover(state,2026,[1]));
    store.close();store=new Store(file,root);
    const loaded=store.load();
    assert.deepEqual(loaded.clients[0].yearProfiles[2027].forms,['1701-Q']);
    assert.deepEqual(loaded.clients[0].yearProfiles[2026].forms,['1701-Q']);
    assert.deepEqual(Object.keys(loaded.filings),['1:2026:1701-Q:Q1']);
  }finally{store.close();}
});
test('Suggestions distinguish 8% elections, VAT, unknown NVAT, mixed income and regular corporations',()=>{
  const codes=p=>allocation.suggest(p,2026,catalog).suggestions.map(s=>s.code);
  assert.deepEqual(codes(profile),['1701-Q','1701A']);
  assert.deepEqual(codes({...profile,income:'mixedEight'}),['1701-Q','1701']);
  assert.deepEqual(codes({...profile,tax:'VAT'}),[]);
  assert.deepEqual(codes({...profile,income:'unknown',percentage:'unknown'}),[]);
  assert.deepEqual(codes({...profile,income:'regular',type:'Corporation',tax:'VAT'}),['1702-Q','1702-RT','2550-Q']);
  assert.deepEqual(codes({...profile,calendar:'fiscal'}),[]);
  assert.deepEqual(allocation.suggest(profile,2017,catalog).suggestions,[]);
  assert(!codes({...profile,income:'itemized'}).includes('0605'));
});
test('Allocation review fingerprints are stable and special cases are explicitly flagged',()=>{
  const first={...profile,forms:['1701A','1701-Q'],periods:{'1701-Q':['Q2','Q1']}},second={...profile,forms:['1701-Q','1701A'],periods:{'1701-Q':['Q1','Q2']}};
  assert.equal(allocation.reviewFingerprint(first),allocation.reviewFingerprint(second));
  const mixed=allocation.suggest({...profile,income:'mixedEight'},2026,catalog);
  assert.equal(mixed.requiresManualReview,true);assert.ok(mixed.issues.some(item=>item.code==='mixed-income'));
  const conflict=allocation.suggest({...profile,tax:'VAT',income:'eight'},2026,catalog);
  assert.equal(conflict.blocked,true);assert.ok(conflict.issues.some(item=>item.code==='eight-percent-conflict'&&item.severity==='blocked'));
  const fiscal=allocation.suggest({...profile,calendar:'fiscal'},2026,catalog);
  assert.equal(fiscal.requiresManualReview,true);assert.equal(fiscal.suggestions.length,0);
});
test('Year profiles survive reopen, preserve legacy years and reject removal of recorded filings atomically',()=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'taxguard-allocation-'));
  const filename=path.join(dir,'test.db');
  let store=new Store(filename,root);
  try{
    store.saveState({clients:[base],filings:{'1:2025:2551-Q:Q1':{date:'2025-04-25'}}});
    let state=store.load();
    state.clients[0].yearProfiles={2026:{...profile,forms:['1701-Q','1701A']}};
    store.saveState(state,state.revision);
    store.close();store=new Store(filename,root);
    state=store.load();
    assert.deepEqual(allocation.forYear(state.clients[0],2025).forms,['2551-Q']);
    assert.deepEqual(allocation.forYear(state.clients[0],2026).forms,['1701-Q','1701A']);
    assert.deepEqual(allocation.forYear(state.clients[0],2027).forms,['1701-Q']);
    assert.equal(allocation.forYear(state.clients[0],2027).income,'unknown');
    assert(allocation.forYear(state.clients[0],2027).reviewReason);
    const revision=state.revision;
    state.clients[0].name='Should roll back';
    state.clients[0].yearProfiles[2025]={...profile,forms:[]};
    assert.throws(()=>store.saveState(state,revision),/recorded filings/);
    assert.equal(store.load().clients[0].name,base.name);
    assert.equal(store.revision(),revision);
    state=store.load();
    state.clients[0].yearProfiles[2026].forms=['FAKE'];
    assert.throws(()=>store.saveState(state),/Unknown required form/);
    assert.equal(Object.keys(store.load().filings).length,1);
  }finally{
    store.close();
    if(path.dirname(path.resolve(dir))!==path.resolve(os.tmpdir())||!path.basename(dir).startsWith('taxguard-allocation-'))throw Error('Unexpected test directory');
    fs.rmSync(dir,{recursive:true,force:true});
  }
});
test('Obligations use the selected year and expanded withholding excludes quarter-end months',()=>{
  const source=fs.readFileSync(path.join(root,'app.js'),'utf8');
  const code=source.slice(source.indexOf('function baseDue('),source.indexOf("if(!database&&!localStorage"));
  const ctx=vm.createContext({TaxGuardAllocation:allocation,forms:catalog,year:2026,
    calendarRules:[],state:{clients:[{...base,yearProfiles:{2026:{...profile,forms:['0619-E'],periods:{'0619-E':allocation.expandedMonths}}}}],filings:{}}});
  vm.runInContext(code,ctx);
  const obs=ctx.obligations();
  assert.equal(obs.length,8);
  assert.equal(obs[2].p,'Apr');
  assert.equal(obs[2].due,'2026-05-11');
  assert.equal(obs[7].p,'Nov');
  ctx.year=2025;
  assert.equal(ctx.obligations().length,4);
  assert(ctx.obligations().every(o=>o.f.id==='2551-Q'));
});
