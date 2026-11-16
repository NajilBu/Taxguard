const {test}=require('node:test');
const assert=require('node:assert/strict');
const {spawn}=require('node:child_process');
const fs=require('node:fs');
const os=require('node:os');
const path=require('node:path');
const net=require('node:net');
const {Store}=require('./database.cjs');
const root=path.join(__dirname,'..');

test('PHP browser saves and desktop saves share SQLite; invalid and stale writes are rejected',async()=>{
  const file=path.join(fs.mkdtempSync(path.join(os.tmpdir(),'taxguard-api-')),'test.db');
  const listener=net.createServer();await new Promise(resolve=>listener.listen(0,'127.0.0.1',resolve));
  const port=listener.address().port;await new Promise(resolve=>listener.close(resolve));
  const server=spawn('C:\\xampp\\php\\php.exe',['-S',`127.0.0.1:${port}`,'-t',root],{
    windowsHide:true,env:{...process.env,TAXGUARD_DB_PATH:file,TAXGUARD_NODE_PATH:process.execPath},stdio:['ignore','ignore','pipe']
  });
  server.stderr.resume();
  let store;
  try{
    const url=`http://127.0.0.1:${port}/api.php`;
    let sessionToken='';
    async function request(action,data,revision,origin,token=sessionToken){
      const response=await fetch(url,{method:'POST',headers:{'Content-Type':'application/json',...(origin?{Origin:origin}:{})},body:JSON.stringify({action,data,revision,sessionToken:token})});
      return response.json();
    }
    let status;
    for(let i=0;i<40;i++){
      try{status=await request('auth:status');break}catch(error){if(i===39)throw error;await new Promise(r=>setTimeout(r,50));}
    }
    assert.equal(status.value.needsSetup,true);
    assert.equal((await request('load')).ok,false);
    assert.equal((await request('auth:setup',{company_name:'API Test Firm',username:'owner',password:'secure123'})).ok,true);
    assert.equal((await request('auth:status')).value.needsSetup,false);
    const login=await request('login',{username:'owner',password:'secure123'});assert.equal(login.value.authenticated,true);sessionToken=login.value.sessionToken;
    const loaded=await request('load');assert.equal(loaded.ok,true);assert.equal(loaded.value.clients.length,6);
    assert.equal((await request('users:save',{username:'staff',company_name:'API Test Firm',role:'Staff',password:'staff123'})).ok,true);
    const staffLogin=await request('login',{username:'staff',password:'staff123'}),staffToken=staffLogin.value.sessionToken;
    assert.equal((await request('load',undefined,undefined,undefined,staffToken)).ok,true);
    assert.equal((await request('data:export',{sections:['clients']},undefined,undefined,staffToken)).ok,true);
    for(const [action,data] of [['users:list'],['tasks:save',{obligationKey:'1:2026:2550-Q:Q1'}],['tasks:delete',{obligationKey:'1:2026:2550-Q:Q1'}],['email:settings:get'],['email:logs',{}],['company:profile:save',{name:'No'}],['clients:fields:save',{fields:['RDO']}],['calendar:save',{rule_type:'holiday'}],['forms',loaded.value.forms],['data:import',{payload:{},sections:[]}],['audit:list',{}]] ){
      const denied=await request(action,data,loaded.value.revision,undefined,staffToken);
      assert.equal(denied.ok,false,action);assert.match(denied.error,/Administrator access is required/,action);
    }
    assert.equal((await request('auth:setup',{company_name:'Other',username:'other',password:'secure123'})).ok,false);
    const state=loaded.value;state.clients[0].remarks='Saved through PHP';
    const saved=await request('save',state,state.revision);assert.equal(saved.ok,true);
    const users=await request('users:list'),staff=users.value.find(user=>user.username==='staff');
    const taskSaved=await request('tasks:save',{obligationKey:'1:2026:2550-Q:Q1',assignedUserId:staff.id,priority:'High',internalDueDate:'2026-04-20',notes:'API assignment'},saved.value);
    assert.equal(taskSaved.ok,true);assert.equal((await request('load')).value.assignments[0].assignedUsername,'staff');
    const audit=await request('audit:list',{});assert.equal(audit.ok,true);assert.ok(audit.value.some(row=>row.action==='save'&&row.username==='owner'));
    assert.ok(audit.value.some(row=>row.action==='tasks:save'&&row.username==='owner'));
    store=new Store(file,root);assert.equal(store.load().clients[0].remarks,'Saved through PHP');
    const forms=store.load().forms;forms[0].overrides={2026:{Q1:'2026-05-20'}};
    const updated=await request('forms',forms,taskSaved.value.revision);assert.equal(updated.ok,true);
    assert.equal(store.load().forms[0].overrides[2026].Q1,'2026-05-20');
    const desktop=store.load();desktop.clients[0].remarks='Saved through desktop';store.saveState(desktop,desktop.revision);
    const current=await request('load');assert.equal(current.value.clients[0].remarks,'Saved through desktop');
    assert.equal((await request('save',state,state.revision)).ok,false);
    const invalid=structuredClone(current.value);invalid.clients[0].tin='invalid';
    assert.equal((await request('save',invalid,current.value.revision)).ok,false);
    assert.deepEqual((await request('load')).value,current.value);
    assert.equal((await request('load',undefined,undefined,'https://unrelated.example')).ok,false);
    assert.equal((await request('logout')).value.signedOut,true);
    assert.equal((await request('load')).ok,false);
  }finally{store?.close();server.kill();}
});
