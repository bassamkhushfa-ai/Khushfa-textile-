'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {createEmployeeKappSaveHook}=require('../js/employee-kapp-save-hook');

test('debounces local KAPP saves and ignores remote apply callbacks',async()=>{
 const tasks=new Map();let nextId=0,commits=0;
 const target={__ksApplying:false};
 const hook=createEmployeeKappSaveHook({
  target,delayMs:10,
  setTimeout:fn=>{const id=++nextId;tasks.set(id,fn);return id;},
  clearTimeout:id=>tasks.delete(id),
  commit:async()=>{commits++;return{committed:true};}
 });
 target.__ksApplying=true;target.__ks();assert.equal(tasks.size,0);
 target.__ksApplying=false;target.__ks();target.__ks();
 assert.equal(tasks.size,1);
 const [id,run]=[...tasks.entries()][0];tasks.delete(id);run();
 await Promise.resolve();await Promise.resolve();
 assert.equal(commits,1);
 hook.stop();
 assert.equal(target.__ks,undefined);
});

test('serializes overlapping saves and schedules a follow-up commit',async()=>{
 const tasks=new Map();let nextId=0,release,commits=0;
 const target={};
 const hook=createEmployeeKappSaveHook({
  target,delayMs:5,
  setTimeout:fn=>{const id=++nextId;tasks.set(id,fn);return id;},
  clearTimeout:id=>tasks.delete(id),
  commit:()=>{commits++;if(commits===1)return new Promise(resolve=>{release=resolve;});return Promise.resolve({committed:true});}
 });
 const first=hook.flush();
 await Promise.resolve();
 target.__ks();
 release({committed:true});
 await first;await Promise.resolve();
 assert.equal(tasks.size,1);
 const [id,run]=[...tasks.entries()][0];tasks.delete(id);run();
 await Promise.resolve();await Promise.resolve();
 assert.equal(commits,2);
 hook.stop();
});

test('reports commit failures and restores a previous callback on stop',async()=>{
 const previous=()=>{};const target={__ks:previous};let reported=null;
 const hook=createEmployeeKappSaveHook({target,commit:async()=>{throw new Error('RULES_DENIED');},onError:e=>{reported=e;}});
 const result=await hook.flush();
 assert.equal(result.committed,false);
 assert.match(reported.message,/RULES_DENIED/);
 hook.stop();
 assert.equal(target.__ks,previous);
});
