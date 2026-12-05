const test=require('node:test');
const assert=require('node:assert/strict');
const six=require('../docs/six');
const records=require('../docs/records');
const catalog=require('../docs/data/catalog.json');
const byId=new Map(catalog.map(spot=>[spot.id,spot]));
const output=ids=>JSON.stringify({format:'shanhe-6a',version:1,ids});

test('the prompt includes the personal lists, an importable example and every mapped 5A once in the reference list',()=>{
  const marks={huangshan:{sixSeed:true,visited:true},jiuzhaigou:{sixAI:true},other:{want:true}};
  const prompt=six.prompt(catalog,marks);
  const [personal,reference]=prompt.split('\n本版地图完整 5A 参考名录，共 ');
  const [samples,existing]=personal.split('\n已收录的 AI 推荐');
  assert.match(samples,/huangshan \|/);assert.doesNotMatch(samples,/jiuzhaigou \|/);
  assert.match(existing,/jiuzhaigou \|/);
  const expected=catalog.filter(s=>s.level===5);
  const [title,...entries]=reference.split('\n');
  assert.match(title,new RegExp('^'+expected.length+' 处'));
  assert.equal(entries.pop(),'5A 名录结束（共 '+expected.length+' 处）');
  assert.deepEqual(entries,expected.map(s=>[s.id,s.officialName,s.province,s.city,s.type].join(' | ')));
  const lines=personal.split('\n');
  const rows=lines.filter(line=>/^[a-z0-9-]+ \| /.test(line));
  assert.deepEqual(rows.map(row=>row.split(' | ')[0]),['huangshan','jiuzhaigou']);
  const template=lines.indexOf(output([]));
  assert.ok(template>=0);
  const example=lines[template+1];
  assert.match(example,/^例如：/);
  assert.deepEqual(six.parse(example.slice('例如：'.length),byId),['mount-tai','suzhou-gardens']);
});

test('AI format validates the entire payload, accepts a JSON fence, and deduplicates',()=>{
  const wrap=String.fromCharCode(96).repeat(3);
  assert.deepEqual(six.parse(wrap+'json\n'+output(['huangshan','huangshan'])+'\n'+wrap,byId),['huangshan']);
  for(const bad of ['broken','[]',output(['huangshan','unknown']),output([catalog.find(s=>s.level===4).id]),
    output([' ']),output([{}]),'{"format":"shanhe-6a","version":2,"ids":[]}', '{"format":"shanhe-6a","version":1,"ids":[],"want":true}']){
    assert.throws(()=>six.parse(bad,byId));
  }
  assert.deepEqual(six.parse(output([]),byId),[]);
});

test('import resolves exact names and IDs to a unique 5A, preserving order and rejecting ambiguous names',()=>{
  const tai=byId.get('mount-tai');
  assert.deepEqual(six.parse(output(['苏州园林',tai.officialName,'mount-tai','suzhou-gardens',tai.name]),byId),['suzhou-gardens','mount-tai']);
  const spots=[
    {id:'first',name:'同名景区',displayName:'北山公园',level:5,province:'甲省',city:'甲市'},
    {id:'second',name:'同名景区',level:5,province:'乙省',city:'乙市'},
    {id:'third',name:'四级景区',level:4}
  ];
  const sample=new Map(spots.map(s=>[s.id,s]));
  assert.deepEqual(six.parse(output(['北山公园']),sample),['first']);
  assert.throws(()=>six.parse(output(['first','同名景区']),sample),/第 2 项.*first.*second/);
  assert.throws(()=>six.parse(output(['四级景区']),sample),/官方等级不是 5A/);
  assert.throws(()=>six.parse(output(['北山']),sample),/未匹配/);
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
