const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),ts=require('typescript');
const exportsObject={};vm.runInNewContext(ts.transpileModule(fs.readFileSync(path.join(__dirname,'../src/chart-playback-clock.ts'),'utf8'),{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS}}).outputText,{exports:exportsObject});
const read=exportsObject.chartPlaybackPosition,clock=overrides=>({position:2,anchor:2,anchorMs:1000,playing:true,rate:1,useMedia:true,...overrides});

test('audible media clock is authoritative without wall-clock extrapolation or periodic snapping',()=>{
 const state=clock();assert.equal(read(state,100,{currentTime:2.013},1600),2.013);assert.equal(read(state,100,{currentTime:2.017},1800),2.017);
});
test('buffering and pending playback keep the chart still while media time is still',()=>{
 const state=clock();for(const now of [1000,1500,3000,9000])assert.equal(read(state,100,{currentTime:2},now),2);
});
test('paused chart keeps its committed position regardless of late media playback',()=>{
 assert.equal(read(clock({playing:false,position:4}),100,{currentTime:6},5000),4);
});
test('seeking and rate changes follow media time exactly, including backwards seeks',()=>{
 const state=clock({rate:1.5});assert.equal(read(state,100,{currentTime:12},2000),12);assert.equal(read(state,100,{currentTime:3},3000),3);assert.equal(read(state,100,{currentTime:3.025},3017),3.025);
});
test('silent preview retains rate-aware monotonic timing and duration clamping',()=>{
 const state=clock({useMedia:false,rate:1.5});assert.equal(read(state,100,null,3000),5);assert.equal(read(state,4,null,3000),4);assert.equal(read(state,100,{currentTime:99},3000),5);assert.equal(read(clock({useMedia:false,anchor:0}),100,null,0),0);
});
