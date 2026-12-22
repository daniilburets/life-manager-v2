// Regression test of the shipped sync path, without accessing a real account.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
const code = ts.transpileModule(readFileSync(new URL('../src/lib/sync.ts', import.meta.url), 'utf8'), {
  compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}
}).outputText;
const uid='synthetic-user', table='accounting_time';
const key='life_manager_sync_v4:'+uid+':'+table;
const historyKey=key+':history-v2';
const past='2025-01-01T10:00:00Z', today='2026-12-22T10:00:00Z';
const row=(id,when)=>({id,user_id:uid,description:id,started_at:when,ended_at:when,created_at:when,updated_at:when,is_deleted:false});
const data=Array.from({length:6505},(_,i)=>row('record'+String(i).padStart(5,'0'),past));
data.push(row('today',today),row('pending',past));
const cache=new Map([['today',row('today',today)],['pending',{...row('pending',past),description:'unsent draft'}]]);
const storage=new Map([[key,today]]);
const pending=[{id:1,record_id:'pending',table_name:table}];
const logs=[];
let blocked;
const db={
  table(name){assert.equal(name,table);return {
    count:async()=>cache.size,
    bulkGet:async(ids)=>ids.map(id=>cache.get(id)),
    bulkPut:async(rows)=>rows.forEach(r=>cache.set(r.id,r)),
  }},
  sync_queue:{where:()=>({equals:()=>({toArray:async()=>pending})}), orderBy:()=>({toArray:async()=>[]})},
  transaction:async(...args)=>args.at(-1)()
};
const supabase={
  auth:{getSession:async()=>({data:{session:{user:{id:uid}}}})},
  rpc:async()=>({error:null}),
  from(name){assert.equal(name,table);let threshold=null,cursor='';
    const q={select:()=>q,eq:()=>q,order:()=>q,limit:()=>q,gt:(_key,val)=>{cursor=val;return q},gte:(_key,val)=>{threshold=val;return q},
      then:async(resolve,reject)=>{
        try{logs.push({threshold,cursor});
          if(blocked){const pause=blocked;blocked=null;await pause;}
          resolve({data:data.filter(r=>(!cursor||r.id>cursor)&&(!threshold||r.updated_at>=threshold)).sort((a,b)=>a.id.localeCompare(b.id)).slice(0,500),error:null});
        }catch(e){reject(e);}
      }};
    return q;
  }
};
const exported={};
vm.runInNewContext(code,{exports:exported,require:name=>name==='./db'?{db,SYNCABLE_TABLES:[table]}:{supabase},navigator:{onLine:true},localStorage:{getItem:k=>storage.get(k)??null,setItem:(k,v)=>storage.set(k,v)},console,Map,Set,Date,Promise});

await exported.pullFromSupabase();
assert.equal(cache.size,6507,'backfilled old rows across 500-record boundary');
assert.equal(cache.get('pending').description,'unsent draft','pending local change preserved');
assert.equal(logs[0].threshold,null,'ignore obsolete v4 cursor on first upgraded pull');
assert.ok(storage.has(historyKey),'new cursor saved only after completed pull');

logs.length=0;cache.delete('record00000');
await exported.pullFromSupabase();
assert.notEqual(logs[0].threshold,null,'routine pulls remain incremental');
assert.equal(cache.has('record00000'),false,'incremental pull cannot recover old missing row');
await exported.fullSync(true);
assert.equal(cache.has('record00000'),true,'manual full sync restores missing history');
assert.equal(cache.get('pending').description,'unsent draft');

cache.delete('record00001');logs.length=0;
let release;blocked=new Promise(resolve=>{release=resolve});
const automatic=exported.fullSync();
const manual=exported.fullSync(true);
release();
await Promise.all([automatic,manual]);
assert.ok(logs.some(l=>l.threshold===null),'manual refresh queued behind normal sync');
assert.ok(cache.has('record00001'),'manual request recovered history even when automatic sync was running');
assert.equal(cache.get('pending').description,'unsent draft');
console.log('PASS restored partial time cache, pagination, incremental sync, pending edit preservation and concurrent manual recovery');
