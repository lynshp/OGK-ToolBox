const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path'), Module = require('node:module'), ts = require('typescript');
function load(name) {
  const file = path.resolve(__dirname, '../src', name + '.ts'), m = new Module(file, module);
  m.paths = module.paths; m._compile(ts.transpileModule(fs.readFileSync(file,'utf8'), { compilerOptions:{ target:ts.ScriptTarget.ES2022, module:ts.ModuleKind.CommonJS } }).outputText,file);
  return m.exports;
}
const { gameCardData, gameTechnicalGrade } = load('player-game-card-data');
const score = extra => ({musicId:10,difficulty:3,techScore:1000000,fullCombo:true,fullBell:true,allBreak:false,...extra});
const entry = extra => ({music:{title:'Fixture',rating:{charts:[{difficulty:3,platinumMax:2000}]}},score:score(extra),constant:Math.fround(14.2),rate1000:16200,stars:5});
test('game card uses source rank boundaries and preserves recorded or unknown ranks',()=>{
  const cases=[[0,'D'],[499999,'D'],[500000,'C'],[700000,'B'],[750000,'BB'],[800000,'BBB'],[850000,'A'],[900000,'AA'],[940000,'AAA'],[969999,'AAA'],[970000,'S'],[990000,'SS'],[1000000,'SSS'],[1007500,'SSS+']];
  for(const [value,grade]of cases)assert.equal(gameTechnicalGrade(score({techScore:value})),grade);
  assert.equal(gameTechnicalGrade(score({techScoreRank:6,techScore:1010000})),'A');
  assert.equal(gameTechnicalGrade(score({techScoreRank:0})),'—');
  assert.equal(gameTechnicalGrade(score({techScoreRank:99})),'—');
});
test('game card never mixes sample values or independent rank/OD maxima',()=>{
  const data=gameCardData(entry({battleScore:0,maxOverKill:0,battleScoreRank:5,allBreak:true}),{id:'old',limit:50},1);
  assert.equal(data.constant,'14.2');assert.equal(data.battle,'0');assert.equal(data.overDamage,'0.00');
  assert.equal(data.battleRank,'秀');assert.equal(data.fullCombo,'AB');assert.equal(data.contribution,'+0.32400');assert.equal(data.platinum,undefined);
  const missing=gameCardData(entry({}),{id:'new',limit:10},2);
  assert.equal(missing.battle,undefined);assert.equal(missing.overDamage,undefined);assert.equal(missing.battleRank,'—');assert.equal(missing.fullCombo,'FC');
});
test('platinum region uses the actual score, denominator and stars only for platinum group',()=>{
  const chart=entry({platinumScore:0}), data=gameCardData(chart,{id:'platinum',limit:50},1);
  assert.deepEqual(data.platinum,{score:'0',maximum:'2,000',stars:5,starPattern:5});
  chart.score.platinumScoreStar=6;assert.equal(gameCardData(chart,{id:'platinum',limit:50},1).platinum.starPattern,6);delete chart.score.platinumScoreStar;
  delete chart.music.rating;delete chart.stars;delete chart.score.platinumScore;
  assert.deepEqual(gameCardData(chart,{id:'platinum',limit:50},1).platinum,{score:undefined,maximum:undefined,stars:undefined,starPattern:undefined});
});
test('footer comes from the matching catalog chart and absent metadata stays unknown',()=>{
  const chart=entry({});chart.music.charts=[{difficulty:2,creator:'Other',mainBpm:120},{difficulty:3,creator:' Actual author ',mainBpm:140.5}];
  const data=gameCardData(chart,{id:'old',limit:50},1);assert.equal(data.designer,'Actual author');assert.equal(data.bpm,'140');
  chart.music.charts[1].mainBpm=0;chart.music.charts[1].creator='';const missing=gameCardData(chart,{id:'old',limit:50},1);assert.equal(missing.bpm,undefined);assert.equal(missing.designer,'—');
});
