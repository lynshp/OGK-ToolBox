const assert=require('node:assert/strict'),test=require('node:test'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),ts=require('typescript');
const source=fs.readFileSync(path.join(__dirname,'../src/library-section-queue.ts'),'utf8');
const code=ts.transpileModule(source,{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS}}).outputText;
const tick=()=>new Promise(setImmediate);
function harness(options={}){
 const calls=[],cancelled=[],loaded=[],failed=[],timers=[],cleared=[];let priority=[];
 const exports={};vm.runInNewContext(code,{exports,setTimeout:callback=>{timers.push(callback);return timers.length;},clearTimeout:id=>cleared.push(id)});
 const stop=exports.startLibrarySectionQueue({sections:['music','cards','characters','diagnostics'],prefix:'anonymous-root:1',priority:()=>priority,
  read:(kind,id)=>new Promise((resolve,reject)=>calls.push({kind,id,resolve,reject})),cancel:id=>cancelled.push(id),loaded:(kind,items)=>loaded.push({kind,items}),failed:(kind,error)=>failed.push({kind,error}),...options});
 return{calls,cancelled,loaded,failed,timers,cleared,stop,prioritize:kinds=>priority=kinds};
}
test('all unvisited sections load sequentially and empty data still completes',async()=>{
 const h=harness();assert.deepEqual(h.calls.map(call=>call.kind),['music']);
 for(const kind of ['music','cards','characters','diagnostics']){assert.equal(h.calls.at(-1).kind,kind);assert.equal(h.calls.length,h.loaded.length+1);h.calls.at(-1).resolve([]);await tick();}
 assert.deepEqual(h.loaded.map(item=>item.kind),['music','cards','characters','diagnostics']);assert.equal(h.failed.length,0);h.stop();assert.equal(h.cancelled.length,0);
});
test('newly visited page is prioritized without cancelling the current read',async()=>{
 const h=harness();h.prioritize(['characters']);h.calls[0].resolve([]);await tick();assert.equal(h.calls[1].kind,'characters');assert.equal(h.cancelled.length,0);h.stop();
});
test('one failed section does not stall the other unvisited pages',async()=>{
 const h=harness();const error=new Error('anonymous failure');h.calls[0].reject(error);await tick();assert.equal(h.failed[0].error,error);assert.equal(h.calls[1].kind,'cards');h.stop();
});
test('stopped or replaced queue cancels the read and ignores its late result',async()=>{
 const h=harness();h.stop();assert.deepEqual(h.cancelled,[h.calls[0].id]);h.calls[0].resolve([{id:'obsolete'}]);await tick();assert.equal(h.loaded.length,0);assert.equal(h.calls.length,1);
});
test('late rejection after cancellation cannot overwrite current loading errors',async()=>{
 const h=harness();h.stop();h.calls[0].reject(new Error('obsolete'));await tick();assert.equal(h.failed.length,0);
});
test('chart pause delays new reads and cleanup releases a paused queue',async()=>{
 let paused=true;const h=harness({paused:()=>paused});assert.equal(h.calls.length,0);paused=false;h.timers[0]();await tick();assert.equal(h.calls[0].kind,'music');paused=true;h.calls[0].resolve([]);await tick();assert.equal(h.calls.length,1);h.stop();await tick();assert.equal(h.calls.length,1);assert.ok(h.cleared.length);
});
