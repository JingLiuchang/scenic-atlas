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
