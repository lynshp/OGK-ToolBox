const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),ts=require('typescript');
const source=fs.readFileSync(path.join(__dirname,'../src/chart-player.tsx'),'utf8'),ast=ts.createSourceFile('chart-player.tsx',source,ts.ScriptTarget.Latest,true);
const declarations=['last','timing','soundEvents','upper'].map(name=>ast.statements.find(node=>node.name?.text===name).getText(ast)).join('\n');
const context={};vm.createContext(context);vm.runInContext(ts.transpileModule(declarations,{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS}}).outputText,context);
const preview=overrides=>({resolution:1920,tempos:[{tick:0,seconds:0,bpm:120}],scrollRanges:[],notes:[],lanes:[],...overrides});
function original(preview,t,tick,base=t.secondsAtTick(tick)*60){let value=base;for(const range of [...preview.scrollRanges].sort((a,b)=>a.startTick-b.startTick)){const a=Math.max(0,range.startTick),b=Math.min(tick,range.endTick);if(b>a)value+=(t.secondsAtTick(b)-t.secondsAtTick(a))*60*(range.multiplier-1)}return value;}
function close(actual,expected){assert.ok(Math.abs(actual-expected)<=1e-8+Math.abs(expected)*1e-10,`${actual} must match ${expected}`);}
function checkQueries(chart,ticks){const t=context.timing(chart);for(const tick of ticks){close(t.scrollAtTick(tick),original(chart,t,tick));const seconds=t.secondsAtTick(tick),s=Math.max(0,seconds),converted=t.tickAtSeconds(s);close(t.scrollAtSeconds(seconds),original(chart,t,converted,s*60));}return t;}

test('chart timing keeps constant tempo, negative time and empty scroll behavior',()=>{
 const t=checkQueries(preview({tempos:[]}),[-100,0,1,1920,19200]);assert.equal(t.secondsAtTick(1920),2);assert.equal(t.scrollAtSeconds(-1),0);
});

test('scroll endpoint sweep preserves overlapping, reverse, stopped and clamped ranges',()=>{
 const chart=preview({scrollRanges:[{startTick:400,endTick:900,multiplier:-1},{startTick:-200,endTick:600,multiplier:2},{startTick:200,endTick:800,multiplier:0},{startTick:600,endTick:1000,multiplier:.5},{startTick:200,endTick:200,multiplier:9},{startTick:100,endTick:-100,multiplier:5}]});
 checkQueries(chart,[-20,0,1,199.999,200,200.001,400,599.999,600,600.001,800,900,1000,1200]);
});

test('scroll accumulation remains equivalent across tempo changes and non-monotonic seeking',()=>{
 const chart=preview({tempos:[{tick:6000,bpm:180},{tick:0,seconds:0,bpm:120},{tick:1920,bpm:240},{tick:9000,bpm:0}],scrollRanges:[{startTick:1000,endTick:8000,multiplier:1.8},{startTick:1920,endTick:6000,multiplier:.25}]});
 checkQueries(chart,[10000,0,7000,1920,9000,1000,5999.9,6000,10000,3000]);
});

test('indexed queries match the original formula for many overlapping intervals',()=>{
 let state=42;const random=()=>((state=(Math.imul(state,1664525)+1013904223)>>>0)/4294967296);
 const chart=preview({tempos:[{tick:0,seconds:0,bpm:137},{tick:8000,bpm:211},{tick:23000,bpm:83}],scrollRanges:Array.from({length:600},()=>{const startTick=random()*30000-1000;return{startTick,endTick:startTick+random()*2000,multiplier:random()*4-1}})});
 checkQueries(chart,Array.from({length:1500},()=>random()*40000-500));
});

test('per-frame scroll queries never revisit the source range objects after indexing',()=>{
 let reads=0;const ranges=Array.from({length:1000},(_,i)=>({get startTick(){reads++;return i*20},get endTick(){reads++;return i*20+10},get multiplier(){reads++;return 1.5}}));
 const t=context.timing(preview({scrollRanges:ranges})),builtReads=reads;assert.ok(builtReads>0);
 for(let i=0;i<5000;i++){t.scrollAtTick(i*5);t.scrollAtSeconds(i/60)}assert.equal(reads,builtReads);
});

test('timing setup does not mutate chart tempos or scroll intervals',()=>{
 const chart=preview({tempos:[{tick:1920,bpm:180},{tick:0,seconds:0,bpm:120}],scrollRanges:[{startTick:100,endTick:300,multiplier:2},{startTick:0,endTick:200,multiplier:.5}]});
 const before=JSON.stringify(chart);context.timing(chart);assert.equal(JSON.stringify(chart),before);
});

test('note audio timing is unchanged by visual scroll speed ranges',()=>{
 const data={notes:[{kind:'Tap',tick:1920,x:0,laneKind:'Center'},{kind:'Hold',tick:3840,endTick:5760,x:0,laneKind:'Center'},{kind:'Bell',tick:7680,x:0}],lanes:[]};
 const plain=context.soundEvents(preview(data)),scrolled=context.soundEvents(preview({...data,scrollRanges:[{startTick:0,endTick:10000,multiplier:-.5}]}));
 assert.equal(JSON.stringify(scrolled),JSON.stringify(plain));assert.equal(plain[0].seconds,2);
});
