const test = require('node:test');
const assert = require('node:assert/strict');
const {AlbumData:data,AlbumStore} = require('../docs/album-store');
const media = require('../docs/album-media');
const archive = require('../docs/album-archive');
const {Session} = require('../docs/album-cloud');
const GitFixture = require('./fixtures/album-git');
if (!globalThis.crypto) globalThis.crypto=require('node:crypto').webcrypto;

function photo(key,values={}) {
  return {id:key.repeat(64),spot:'jiuzhaigou',caption:'山中清晨',date:'2024-03-12',
    liked:false,cover:0,width:2,height:1,added:1,changed:2,writer:'device-A',size:30,...values};
}
const index=(...rows)=>new Map(rows.map(r=>[r.id,r]));
const removed=(row,changed)=>data.clean({...row,changed,deleted:true});
const parse=rows=>data.parse({format:data.format,version:data.version,photos:rows});

test('album index validates IDs, revisions, dimensions, Unicode captions and real dates',()=>{
  const row=photo('a',{caption:'春游 🍃 <照片>',date:'2024-02-29'});
  assert.equal(data.encode(parse([{...row,filename:'x',gps:'y'}])),data.encode(index(row)));
  assert.ok(data.dateOK(''));
  for (const patch of [{date:'2023-02-29'},{date:'2024-13-01'},{id:'../bad'},
    {spot:'x/y'},{changed:0},{writer:'x y'},{width:2049},{height:1.2},
    {size:data.maxBytes+1},{caption:'长'.repeat(201)},{deleted:false},{liked:1},{cover:-1}]) {
    assert.throws(()=>parse([{...row,...patch}]),/数据/);
  }
  assert.throws(()=>parse([row,row]));
  assert.throws(()=>data.parse({format:data.format,version:2,photos:[]}));
  assert.deepEqual(removed(row,9),{id:row.id,changed:9,writer:row.writer,deleted:true});
});

test('the gallery uses shoot day, newest addition, cover override and deletion independently',()=>{
  const a=photo('a',{added:200}), b=photo('b',{date:'2025-08-11'}), c=photo('c',{cover:5});
  const imgs=data.visible(index(c,removed(photo('d'),6),b,a));
  assert.deepEqual(imgs,[b,a,c]);
  assert.equal(data.featured(imgs),c);
  assert.equal(data.featured(imgs.slice(0,2)),b);
  const db=new AlbumStore('https://example.test/map/','device-A');
  db.accept(index(...imgs,photo('f',{spot:'huangshan'})));
  assert.equal(db.groups.size,2);
  assert.deepEqual(db.groups.get(a.spot),imgs);
  assert.notEqual(db.name,new AlbumStore('https://example.test/other/','device-A').name);
});

test('local changes, metadata updates, removals and remote photos merge without sending local-only deletions',()=>{
  const a=photo('a'), b=photo('b'), c=photo('c'), d=photo('d'), e=photo('e'), f=photo('f');
  const changed={...a,changed:9,liked:true};
  const local=index(changed,b,removed(c,5),e,removed(f,8));
  const remote=index(a,c,d,removed(e,4));
  const sync=data.plan(local,remote);
  assert.deepEqual(sync.upload,[b.id]);
  assert.deepEqual(sync.download,[d.id]);
  assert.deepEqual(sync.removeLocal,[e.id]);
  assert.deepEqual(sync.removeRemote,[c.id]);
  assert.equal(sync.editRemote,1);assert.equal(sync.editLocal,0);
  assert.ok(sync.push && sync.pull);
  assert.ok(!sync.merged.has(f.id) && sync.onDevice.has(f.id));
  assert.equal(data.encode(sync.merged),data.encode(index(changed,b,removed(c,5),d,removed(e,4))));
  const second=data.plan(sync.onDevice,sync.merged);
  assert.ok(!second.pull && !second.push);
  assert.throws(()=>data.plan(index(a),index({...a,size:a.size+1})),/数据/);
});

test('two devices converge on deterministic ties and explicit restores beat older deletions',()=>{
  const a=photo('a'), l=index(a), r=index({...a,writer:'device-B',caption:'新标题'});
  assert.equal(data.encode(data.plan(l,r).merged),data.encode(data.plan(r,l).merged));
  const restored=index({...a,changed:55}), deleted=index(removed(a,54));
  assert.deepEqual(data.plan(restored,deleted).upload,[a.id]);
  assert.deepEqual(data.plan(deleted,restored).download,[a.id]);
  const store=new AlbumStore('test','device-A');
  store.transact=change=>Promise.resolve().then(()=>change(r));
  return Promise.all([
    assert.rejects(store.merge(data.encode(l),l,new Map()),/重新检查/),
    assert.rejects(store.edit(a,{liked:true}),/已在其他页面修改/)
  ]);
});

function jpegWithDate(date,little) {
  const t=Buffer.alloc(96);
  const u16=(pos,v)=>little?t.writeUInt16LE(v,pos):t.writeUInt16BE(v,pos);
  const u32=(pos,v)=>little?t.writeUInt32LE(v,pos):t.writeUInt32BE(v,pos);
  t.write(little?'II':'MM');u16(2,42);u32(4,8);u16(8,1);
  u16(10,0x8769);u16(12,4);u32(14,1);u32(18,26);
  u16(26,1);u16(28,0x9003);u16(30,2);u32(32,20);u32(36,44);
  t.write(date+' 12:31:17\0',44);
  return Buffer.concat([Buffer.from([255,216,255,225,0,t.length+8]),Buffer.from('Exif\0\0'),t,Buffer.from([255,217])]);
}

test('JPEG shoot dates support both byte orders and skip malformed headers or impossible dates',()=>{
  for (const little of [true,false]) {
    const bytes=jpegWithDate('2024:10:03',little);
    assert.equal(media.exifDay(bytes),'2024-10-03');
    assert.equal(media.exifDay(bytes.subarray(0,32)),'');
    assert.equal(media.exifDay(jpegWithDate('2024:11:31',little)),'');
    bytes.fill(255,16,20);
    assert.equal(media.exifDay(bytes),'');
  }
  assert.deepEqual(media.dimensions(4000,3000,2048),[2048,1536]);
  assert.deepEqual(media.dimensions(12,20,520),[12,20]);
  assert.deepEqual(media.dimensions(1,5000,520),[1,520]);
});

test('large JPEG, PNG and GIF inputs are rejected before allocating pixels',()=>{
  const png=Buffer.alloc(24);
  png.writeUInt32BE(0x89504e47);png.writeUInt32BE(12000,16);png.writeUInt32BE(9000,20);
  const gif=Buffer.alloc(24);
  gif.write('GIF89a');gif.writeUInt16LE(16000,6);gif.writeUInt16LE(12000,8);
  const jpeg=Buffer.alloc(24);
  jpeg.writeUInt32BE(0xffd8ffc2);jpeg.writeUInt16BE(11,4);jpeg.writeUInt16BE(16000,7);jpeg.writeUInt16BE(12000,9);
  for (const bytes of [png,gif,jpeg]) assert.throws(()=>media.preflight(bytes),/像素/);
  png.writeUInt32BE(4000,16);
  assert.doesNotThrow(()=>media.preflight(png));
});

// Minimal JPEG header for binary framing tests. Real decoding is browser-only.
async function prepared() {
  const bytes=Buffer.from([255,216,255,192,0,11,8,0,1,0,2,1,1,17,0,255,218,0,8,1,1,0,0,63,0,42,255,217]);
  const blob=new Blob([bytes],{type:'image/jpeg'});
  const id=await media.idFor(blob);
  const row=photo('a',{id,size:blob.size,caption:'</script><img src=x> 山川💚'});
  const store={index:index(row),async refresh(){},async image(key){assert.equal(key,id);return blob;}};
  return {store,row,bytes};
}
if (!globalThis.FileReader) globalThis.FileReader=class {
  async readAsDataURL(blob) {
    this.result='data:;base64,'+Buffer.from(await blob.arrayBuffer()).toString('base64');
    this.onload();
  }
};

test('album reader counts UTF-8 bytes, escapes captions, detects corruption, respects cancellation',async()=>{
  const {store,row,bytes}=await prepared();
  assert.ok(media.viewingCopy(bytes,row));
  assert.ok(!media.viewingCopy(bytes,{...row,width:42}));
  const metadata=jpegWithDate('2025:08:17',true).subarray(2,-2);
  const exif=Buffer.concat([bytes.subarray(0,2),metadata,bytes.subarray(2)]);
  assert.ok(!media.viewingCopy(exif,{...row,size:exif.length}));
  const cleaned=await media.cleanJPEG(new Blob([exif],{type:'image/jpeg'}));
  assert.deepEqual(Buffer.from(await cleaned.arrayBuffer()),bytes);
  const file=await archive.build(store,[row],()=> '九寨沟');
  const [part]=await archive.inspect(file);
  assert.deepEqual(part.row,row);
  assert.deepEqual(Buffer.from(await file.slice(part.from,part.to).text(),'base64'),bytes);
  assert.ok(!(await file.text()).includes('</script><img src=x>'));
  await assert.rejects(archive.inspect(file.slice(0,-1)),/完整/);
  const damage=new Blob([file.slice(0,part.from),'xxxxx',file.slice(part.from+5)]);
  await assert.rejects(archive.read(damage,[part]),/完整/);
  const controller=new AbortController();
  controller.abort();
  await assert.rejects(archive.build(store,[row],()=>'',controller.signal),{name:'AbortError'});
  await assert.rejects(archive.read(file,[part],controller.signal),{name:'AbortError'});
});

test('a keepsake contains only selected images, public names and opted-in fields, and cannot be mistaken for a backup',async()=>{
  const {store,row}=await prepared();
  const build=extra=>archive.build(store,[row],()=> '九寨沟',undefined,undefined,
    {title:'秋天的山水',note:'</script><foo>',...extra});
  const file=await build({});
  const text=await file.text();
  assert.match(text,/秋天的山水/);
  assert.doesNotMatch(text,/device-A|2024-03-12|山川|jiuzhaigou|<\/script><foo>|"liked"|"writer"|"changed"/);
  assert.ok(!text.includes(row.id));
  await assert.rejects(archive.inspect(file),/影集/);
  const withInfo=await (await build({dates:true,captions:true})).text();
  assert.match(withInfo,/2024-03-12/);
  assert.match(withInfo,/山川/);
  assert.doesNotMatch(withInfo,/device-A/);
});

test('manual upload requires the preview, keeps unrelated files and reuses unchanged images',async()=>{
  const git=new GitFixture(), {store,row}=await prepared();
  const session=new Session(git,store);
  await assert.rejects(session.confirm(),/重新检查/);
  await assert.rejects(session.request('trees','POST',{}),/确认/);
  const plan=await session.inspect();
  assert.deepEqual(plan.upload,[row.id]);assert.deepEqual(git.writes(),[]);
  const latestNote=git.blob('atlas-records.json','new unrelated revision');
  git.head=git.commit([...git.root(),latestNote]);
  await session.confirm();
  assert.ok(git.root().includes(latestNote));
  assert.equal(git.files().length,2);
  assert.deepEqual(git.index().get(row.id),row);
  await assert.rejects(session.confirm(),/重新检查/);
  store.index=index({...row,liked:true,changed:14});
  const edit=new Session(git,store);
  assert.equal((await edit.inspect()).editRemote,1);
  await edit.confirm();
  assert.equal(git.index().get(row.id).liked,true);
  store.index=index(removed(row,16));
  const del=new Session(git,store);
  assert.deepEqual((await del.inspect()).removeRemote,[row.id]);
  await del.confirm();
  assert.equal(git.writes().filter(r=>r.path==='blobs').length,1);
  assert.deepEqual(git.files().map(f=>f.path),['index.json']);
  assert.ok(git.index().get(row.id).deleted);
});

test('sync stops on visibility, identity, branch, local changes, disconnect or cancellation before writing',async()=>{
  const git=new GitFixture(), {store,row}=await prepared();
  for (const [field,value] of [['private',false],['visibility','internal'],['id',89],['default_branch','other']]) {
    const before=git.meta[field];
    const session=new Session(git,store);
    await session.inspect();git.meta[field]=value;
    await assert.rejects(session.confirm(),/重新检查/);git.meta[field]=before;
  }
  const session=new Session(git,store);
  await session.inspect();store.index=index(removed(row,3));
  await assert.rejects(session.confirm(),/重新检查/);
  await assert.rejects(new Session(git,store,null,()=>false).inspect(),/重新检查/);
  const controller=new AbortController();
  controller.abort();
  await assert.rejects(new Session(git,store,controller.signal).inspect(),{name:'AbortError'});
  assert.deepEqual(git.writes(),[]);
});

test('unexpected files, concurrent edits and a non-fast-forward update never overwrite a branch',async()=>{
  const git=new GitFixture(), {store}=await prepared();
  const session=new Session(git,store);
  await session.inspect();git.rejectPatch=true;
  const first=git.head;
  await assert.rejects(session.confirm(),/重新检查/);
  assert.equal(git.head,first);
  git.rejectPatch=false;
  const second=new Session(git,store);
  await second.inspect();
  git.setAlbum([git.blob('index.json',data.encode(new Map())),git.blob('unrelated.txt','leave intact')]);
  const head=git.head;
  await assert.rejects(second.confirm(),/重新检查/);
  await assert.rejects(new Session(git,store).inspect(),/目录/);
  assert.equal(git.head,head);
});
