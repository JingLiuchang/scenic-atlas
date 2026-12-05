const test=require('node:test');
const assert=require('node:assert/strict');
const six=require('../docs/six');
const records=require('../docs/records');
const catalog=require('../docs/data/catalog.json');
const byId=new Map(catalog.map(spot=>[spot.id,spot]));
const output=ids=>JSON.stringify({format:'shanhe-6a',version:1,ids});

test('the complete 5A catalogue and first-hand samples travel in the prompt',()=>{
  const marks={huangshan:{sixSeed:true,visited:true},jiuzhaigou:{sixAI:true},other:{want:true}};
  const prompt=six.prompt(catalog,marks);
  const [personal,official]=prompt.split('本版完整 5A 名录');
  const [samples,existing]=personal.split('已收录的 AI 推荐');
  assert.match(samples,/huangshan \|/);assert.doesNotMatch(samples,/jiuzhaigou \|/);
  assert.match(existing,/jiuzhaigou \|/);
  assert.deepEqual(official.split('\n').slice(1).map(row=>row.split(' | ')[0]),catalog.filter(s=>s.level===5).map(s=>s.id));
});

test('AI format validates the entire payload, accepts a JSON fence, and deduplicates',()=>{
  const wrap=String.fromCharCode(96).repeat(3);
  assert.deepEqual(six.parse(wrap+'json\n'+output(['huangshan','huangshan'])+'\n'+wrap,byId),['huangshan']);
  for(const bad of ['broken','[]',output(['huangshan','unknown']),output([catalog.find(s=>s.level===4).id]),
    output(['黄山']),output([{}]),'{"format":"shanhe-6a","version":2,"ids":[]}', '{"format":"shanhe-6a","version":1,"ids":[],"want":true}']){
    assert.throws(()=>six.parse(bad,byId));
  }
  assert.deepEqual(six.parse(output([]),byId),[]);
});

test('manual selections mark visited and track only the user’s changes',()=>{
  const before=new Set(['a','b']),after=new Set(['b','c']);
  assert.deepEqual(six.seedChanges(before,after),[
    {id:'c',field:'visited',value:true},{id:'c',field:'sixSeed',value:true},{id:'a',field:'sixSeed',value:false}]);
});

test('six ratings round-trip through backups and merge with old records and offline removals',()=>{
  const flag=(value,t)=>({value,t,by:'device'});
  const old={format:'shanhe-atlas-records',version:1,home:null,spots:{huangshan:{want:flag(true,1)}}};
  const additions=records.empty();
  additions.spots.huangshan={sixAI:flag(true,4)};
  additions.spots.jiuzhaigou={sixSeed:flag(true,3),visited:flag(true,3)};
  const combined=records.merge(records.parse(old),additions);
  const encoded=JSON.parse(records.encode(combined));
  assert.equal(encoded.version,2);
  const state=records.display(records.parse(encoded)).marks;
  assert.deepEqual(state.huangshan,{visited:false,want:true,sixAI:true});
  assert.deepEqual(state.jiuzhaigou,{visited:true,want:false,sixSeed:true});
  const removed=records.empty();removed.spots.huangshan={sixAI:flag(false,5)};
  assert.deepEqual(records.display(records.merge(removed,combined)).marks.huangshan,{visited:false,want:true});
  assert.equal(JSON.parse(records.encode(records.parse(old))).version,1);
});
