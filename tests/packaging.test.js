const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const vm = require('node:vm');
const {execFileSync} = require('node:child_process');
const {gunzipSync} = require('node:zlib');

const root = path.join(__dirname,'..');
const site = path.join(root,'docs');
const source = file => fs.readFileSync(path.join(site,file),'utf8');

function checkBundle(html) {
  assert.doesNotMatch(html,/<script src=|<link rel="stylesheet"|function offlineDownload/);
  assert.match(html,/window\.ATLAS_LOCAL =/);
  assert.match(html,/class ScenicMap/);
  assert.match(html,/class AlbumStore/);
  assert.match(html,/id="album-extras">[\s\S]*?const AlbumMedia[\s\S]*?const AlbumForms[\s\S]*?<\/template>/);
  assert.match(html,/\.album-heading\s*\{/);
  const files = JSON.parse(html.match(/id="atlas-files">([^<]+)<\/script>/)[1]);
  const expected = [];
  for (const dir of ['assets','data','data/regions']) {
    for (const file of fs.readdirSync(path.join(site,dir))) {
      if (/\.(?:jpg|webp|json|geojson)$/.test(file)) expected.push(dir+'/'+file);
    }
  }
  assert.deepEqual(Object.keys(files).sort(),expected.sort());
  for (const [name,raw] of Object.entries(files)) {
    const bytes = Buffer.from(raw,'base64');
    const data = name.startsWith('data/') ? gunzipSync(bytes) : bytes;
    assert.ok(data.equals(fs.readFileSync(path.join(site,name))),name);
  }
  for (const script of html.matchAll(/<script>([\s\S]*?)<\/script>/g)) {
    assert.doesNotThrow(()=>new vm.Script(script[1]));
  }
}

test('Python single-file build embeds every data file and asset intact', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(),'atlas-test-'));
  try {
    const file = path.join(dir,'offline.html');
    execFileSync('python3',[path.join(root,'scripts/build_single.py'),file]);
    checkBundle(fs.readFileSync(file,'utf8'));
  } finally {
    fs.rmSync(dir,{recursive:true,force:true});
  }
});

test('unlisted images and personal records are not copied into a public map', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(),'atlas-allowlist-'));
  try {
    const data = path.join(dir,'data');
    const assets = path.join(dir,'assets');
    fs.mkdirSync(data);
    fs.mkdirSync(assets);
    fs.writeFileSync(path.join(data,'features.json'),JSON.stringify([{photo:'public.jpg'}]));
    fs.writeFileSync(path.join(data,'catalog.json'),JSON.stringify([{provinceCode:'510000'}]));
    fs.writeFileSync(path.join(assets,'personal.jpg'),'private');
    fs.writeFileSync(path.join(data,'atlas-records.json'),'private');
    const command = [
      'import json, runpy, sys',
      'from pathlib import Path',
      'paths = runpy.run_path(sys.argv[1])["public_files"](Path(sys.argv[2]))',
      'print(json.dumps(paths))'
    ].join('\n');
    const files=JSON.parse(execFileSync('python3',['-c',command,path.join(root,'scripts/build_single.py'),dir],{encoding:'utf8'}));
    assert.ok(files.includes('assets/public.jpg'));
    assert.ok(files.includes('data/regions/510000.json'));
    assert.ok(!files.includes('assets/personal.jpg'));
    assert.ok(!files.includes('data/atlas-records.json'));
  } finally {
    fs.rmSync(dir,{recursive:true,force:true});
  }
});

function browserPacker() {
  const context = vm.createContext({
    catalog:JSON.parse(source('data/catalog.json')),
    features:JSON.parse(source('data/features.json')),
    Blob, Response, CompressionStream,
    FileReader:class {
      async readAsDataURL(blob) {
        this.result = 'data:;base64,' + Buffer.from(await blob.arrayBuffer()).toString('base64');
        this.onload();
      }
    },
    async fetch(raw) {
      const name = raw.split('?')[0];
      assert.match(name,/^(?:[\w-]+\.(?:html|css|js)|data\/(?:regions\/)?[\w-]+\.(?:geo)?json|assets\/[\w.-]+\.(?:jpg|webp))$/);
      return new Response(fs.readFileSync(path.join(site,name)));
    }
  });
  for (const name of ['regions.js','offline.js']) vm.runInContext(source(name),context,{filename:name});
  return context;
}

test('in-browser download uses public files only, works without DOM or private storage, and reports progress', async () => {
  const context = browserPacker();
  const progress = [];
  const blob = await context.buildOfflinePage(new AbortController().signal,(done,total)=>progress.push([done,total]));
  assert.equal(progress.length,progress.at(-1)[1]);
  assert.ok(progress.every(([done,total],index)=>done===index+1 && total===progress.length));
  checkBundle(await blob.text());
});

test('do not export mixed versions of the site or silently skip a missing asset', async () => {
  const context = browserPacker();
  const fetch = context.fetch;
  const pack = () => context.buildOfflinePage(new AbortController().signal,()=>{});
  context.fetch = async () => new Response(source('index.html').replace('app.js?v=','app.js?v=0'));
  await assert.rejects(pack,/version/);
  context.fetch = name => name.startsWith('assets/terrain.webp') ? new Response('',{status:404}) : fetch(name);
  await assert.rejects(pack,/terrain\.webp/);
});

test('album tools wait for their dependencies and retry only the failed requests',async()=>{
  const calls=[],messages=[],ready=[];
  const files=new Map([...source('index.html').matchAll(/<span data-tool="(\w+)"><script src="([a-z-]+\.js)\?v=\d+">/g)]
    .map(match=>[match[1],match[2]]));
  const stubs={querySelector(selector) {
    const src=files.get(selector.match(/"(\w+)"/)[1]);
    assert.ok(src);
    return {src,hasAttribute:key=>key==='src'};
  }};
  const panel={open:false,addEventListener(){}};
  const context=vm.createContext({
    $:selector=>selector==='#album-extras'?{content:stubs}:panel,
    document:{
      createElement:()=>({remove(){}}),addEventListener(){},
      head:{append(script) {
        calls.push(script.src);
        const first=calls.filter(src=>src===script.src).length===1;
        if (first && ['album-media.js','album-archive.js'].includes(script.src)) return script.onerror();
        if (script.src!=='album-forms.js') vm.runInContext(source(script.src),context);
        script.onload();
      }}
    },
    AlbumData:require('../docs/album-store').AlbumData,
    AlbumStore:class { async open(){} },recordStore:{writer:'test'},
    syncScope:()=>'local',view:{page:'explore'},byId:new Map(),
    AlbumForms:{add(){ready.push('add');},backup(api){ready.push('backup');return api.loadCloud();}},
    toast:message=>messages.push(message)
  });
  vm.runInContext(source('album.js'),context);
  const album=vm.runInContext('PhotoAlbum',context);
  const click=action=>album.handle({dataset:{album:action},isConnected:true,closest:()=>null});
  await album.start();
  assert.deepEqual(calls,[]);
  await click('add');
  assert.deepEqual(ready,[]);
  await click('add');
  assert.deepEqual(ready,['add'],messages.join(' '));
  assert.deepEqual(calls,['album-media.js','album-forms.js','album-media.js']);
  await click('backup');
  assert.equal(messages.length,2);
  assert.ok(messages.every(msg=>msg.includes('重试')));
  await click('backup');
  assert.deepEqual(ready,['add','backup']);
  assert.deepEqual(calls.slice(3),['album-archive.js','album-archive.js','album-cloud.js']);
});
