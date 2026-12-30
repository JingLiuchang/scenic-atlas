const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const explore = require('../docs/explore');
const trip = require('../docs/trip');
const records = require('../docs/records');
const data = require('../docs/data/catalog.json');

test('the national index resolves every spot and city in the matching province pack', () => {
  const folder = path.join(__dirname,'../docs/data');
  const areas = new Map();
  for (const spot of data) {
    if (!areas.has(spot.provinceCode)) {
      const file = path.join(folder,'regions',spot.provinceCode + '.json');
      areas.set(spot.provinceCode,JSON.parse(fs.readFileSync(file,'utf8')));
    }
    const info = spot.source ? spot : areas.get(spot.provinceCode).details[spot.id];
    assert.ok(info?.description && info.source, spot.id);
    if (spot.visitTime) assert.ok(explore.visitHours(spot.visitTime) > 0,spot.visitTime);
  }
  const towns = JSON.parse(fs.readFileSync(path.join(folder,'cities.geojson'),'utf8')).features;
  for (const town of towns) {
    const {parent,code} = town.properties;
    const geometry = areas.get(parent).boundaries[code];
    assert.ok(geometry.coordinates.length && town.bbox.length === 4,code);
  }
});

test('combined search, duration ceilings, multiple themes and distance agree with the active status', () => {
  const seed = {level:5,type:'自然',province:'浙江',provinceCode:'330000',city:'杭州',cityCode:'330100'};
  const spots = [
    {...seed,id:'brook',name:'山间溪流',visitTime:'1–2 小时',highlights:['瀑布']},
    {...seed,id:'pond',name:'池塘',visitTime:'半天至一天',highlights:['湖泊']},
    {...seed,id:'hills',name:'山地公园',visitTime:'2–3 天',highlights:['森林公园']},
    {...seed,id:'unknown',name:'水乡',highlights:['湖泊']}
  ];
  for (const spot of spots) {
    spot.displayName = spot.name;
    explore.prepare(spot,'浙江省','杭州市');
  }
  const marks = {brook:{visited:true,sixSeed:true}, pond:{want:true}, hills:{sixAI:true}};
  const distances = new Map([['brook',20],['pond',8],['hills',214],['unknown',17]]);
  const filter = criteria => explore.filter(spots, {search:'',...criteria}, marks, distances).map(s=>s.id);
  assert.deepEqual(filter({search:' 杭州   瀑布 '}),['brook']);
  assert.deepEqual(filter({themes:['瀑布','湖泊'],duration:'8',order:'distance'}),['pond','brook']);
  assert.deepEqual(filter({themes:['湖泊'],duration:'4'}),[]);
  assert.deepEqual(filter({duration:'2',radius:20}),['brook']);
  assert.deepEqual(filter({duration:'long',level:'6',status:'unvisited'}),['hills']);
  assert.deepEqual(filter({status:'want',radius:5}),[]);
  assert.deepEqual(filter({footIds:new Set(['brook']),level:'4'}),[]);
  assert.deepEqual(filter({radius:100,order:'distance'}),['pond','unknown','brook']);
  assert.equal(explore.visitHours('1.5–2 小时'),2);
  assert.equal(explore.visitHours('1–2 天'),16);
  assert.equal(explore.visitHours('半天'),4);
  assert.equal(explore.visitHours('半天至一天'),8);
  assert.equal(explore.visitHours(null),null);
});

test('theme synonyms are searchable and mountain names do not match unrelated province names', () => {
  const cases = [
    ['故宫博物院',['明清宫殿'],['博物馆','文物古迹']],
    ['黄山',['峰林'],['山岳']],
    ['泰山',[],['山岳']],
    ['郁金香公园',['花卉观赏','林地风光'],['森林','赏花']],
    ['城市广场',[],[]]
  ];
  for (const [name,highlights,themes] of cases) {
    const s = {id:'spot',name,displayName:name,highlights};
    explore.prepare(s,'山东省','济南市');
    assert.deepEqual(s.themes,themes);
    assert.ok(explore.matches(s,themes));
  }
});

test('nearby excludes the selected spot and handles coincident locations', () => {
  const a = {lat:0,lng:0}, b = {lat:0,lng:1}, c = {lat:0,lng:0};
  const [first,second] = explore.nearest([a,b,c],a,2);
  assert.equal(first.spot,c);
  assert.equal(first.km,0);
  assert.ok(Math.abs(second.km-111.195)<0.01);
  assert.equal(explore.distanceLabel(0.321),'321 米');
});

function permutations(stops) {
  if (stops.length < 2) return [stops];
  return stops.flatMap((stop,i) => permutations(stops.filter((_,j)=>j!==i)).map(tail=>[stop,...tail]));
}

test('the planner minimizes open-path distance, fixing the first stop only without a home', () => {
  const spots = [{lat:30,lng:122},{lat:32,lng:119},{lat:30,lng:120},{lat:34,lng:117},{lat:29,lng:123}];
  const snapshot = structuredClone(spots);
  for (const start of [null,{lat:34,lng:116}]) {
    const actual = trip.optimize(spots,start);
    const routes = permutations(spots).filter(route => start || route[0] === spots[0]);
    const shortest = Math.min(...routes.map(route=>trip.length(route,start)));
    assert.equal(new Set(actual).size,spots.length);
    assert.ok(Math.abs(trip.length(actual,start)-shortest)<1e-6);
    assert.deepEqual(trip.optimize(actual,start),actual);
  }
  assert.deepEqual(spots,snapshot);
  assert.deepEqual(trip.optimize([]),[]);
  const many = data.slice(0,records.tripLimit);
  const ordered = trip.optimize(many,many[4]);
  assert.equal(new Set(ordered).size,many.length);
  assert.ok(trip.length(ordered,many[4]) <= trip.length(many,many[4]));
});

test('return journeys include the final leg and minimize the closed path', () => {
  const stops = data.slice(0,6);
  for (const origin of [null,{lat:30,lng:120}]) {
    const ordered = trip.optimize(stops,origin,true);
    const first = origin || stops[0];
    if (!origin) assert.equal(ordered[0],first);
    const total = trip.length(ordered,origin,true);
    const best = Math.min(...permutations(stops).map(p => trip.length(p,origin,true)));
    assert.ok(Math.abs(total-best)<1e-6);
    assert.ok(Math.abs(total-trip.length([...ordered,first],origin))<1e-6);
  }
  assert.equal(trip.length([],null,true),0);
  assert.equal(trip.length([stops[0]],null,true),0);
});

test('shared itineraries contain public stop IDs, keep fork paths and omit private and local fields', () => {
  const spots = [{displayName:'西湖',city:'杭州',id:'west-lake',note:'机密',lat:1,lng:2},{displayName:'黄山',city:'黄山',id:'huangshan'}];
  const link = new URL('https://example.github.io/my-atlas/?private=one#spot=old');
  const text = trip.share(spots,link);
  assert.doesNotMatch(text,/机密|private|old|lat|lng/);
  const url = new URL(text.split('\n').at(-1));
  assert.equal(url.pathname,'/my-atlas/');
  assert.equal(new URLSearchParams(url.hash.slice(1)).get('trip'),'west-lake,huangshan');
  assert.doesNotMatch(trip.share(spots,new URL('file:///private/atlas.html')),/file:|private/);
});

test('travel notes and ordered trips survive v1 and v2 merges, backups and offline deletions', () => {
  const cell = (value,t) => ({value,t,by:'phone'});
  const note = {note:'春日游湖',date:'2024-02-29'};
  const doc = records.parse({...records.empty(),trip:cell(['lake','park'],10),
    spots:{lake:{journal:cell(note,12),visited:cell(true,12)}}});
  const old = records.parse({format:doc.format,version:1,home:null,spots:{lake:{want:cell(true,13)}}});
  const rated = records.parse({format:doc.format,version:2,home:null,spots:{park:{sixAI:cell(true,14)}}});
  const merged = records.merge(doc,old,rated);
  const encoded = JSON.parse(records.encode(merged));
  assert.equal(encoded.version,3);
  const read = records.display(records.parse(encoded));
  assert.deepEqual(read.trip,['lake','park']);
  assert.deepEqual(read.marks.lake,{visited:true,want:true,journal:note});
  assert.ok(read.marks.park.sixAI);
  const removed = records.parse({...records.empty(),trip:cell([],20),spots:{lake:{journal:cell(null,21)}}});
  const restored = records.display(records.merge(removed,merged));
  assert.deepEqual(restored.trip,[]);
  assert.equal(restored.marks.lake.journal,undefined);
  assert.equal(restored.marks.lake.visited,true);
  assert.equal(records.encode(records.merge(merged,removed)),records.encode(records.merge(removed,merged)));
  assert.equal(JSON.parse(records.encode(rated)).version,2);
  assert.equal(JSON.parse(records.encode(old)).version,1);
  for (const bad of [[1],['same','same'],['__proto__'],Array.from({length:13},(_,i)=>String(i))]) {
    assert.throws(()=>records.parse({...records.empty(),trip:cell(bad,1)}));
  }
  for (const bad of [{date:'2025-02-29',note:''},{date:'',note:'x'.repeat(401)},{date:1,note:'a'}]) {
    assert.throws(()=>records.parse({...records.empty(),spots:{lake:{journal:cell(bad,1)}}}));
  }
});
