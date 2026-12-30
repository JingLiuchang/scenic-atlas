'use strict';

// Small in-memory Git Data API for the album tests. No HTTP or credentials.
const assert = require('node:assert/strict');
const {AlbumData} = require('../../docs/album-store');

class GitFixture {
  constructor() {
    this.serial = 0;
    this.objects = new Map();
    this.calls = [];
    this.repoId = 74;
    this.base = '/repos/test-visitor/test-data';
    this.meta = {name:'test-data',id:this.repoId,owner:{login:'test-visitor'},private:true,
      visibility:'private',default_branch:'main'};
    this.head = this.commit([this.blob('notes.txt','Unrelated')]);
  }
  save(data) {
    const sha = (++this.serial).toString(16).padStart(40,'0');
    this.objects.set(sha,{sha,...data});
    return sha;
  }
  get(sha) {
    assert.ok(this.objects.has(sha),'unknown Git object');
    return this.objects.get(sha);
  }
  blob(path,text) {
    const data = Buffer.from(text);
    const sha = this.save({size:data.length,encoding:'base64',content:data.toString('base64')});
    return {path,sha,size:data.length,type:'blob',mode:'100644'};
  }
  commit(entries) { return this.save({tree:{sha:this.save({tree:entries})}}); }
  root() { return this.get(this.get(this.head).tree.sha).tree; }
  files() {
    const dir = this.root().find(f=>f.path==='shanhe-album');
    return dir ? this.get(dir.sha).tree : [];
  }
  index() {
    const index = this.files().find(f=>f.path==='index.json');
    if (!index) return new Map();
    return AlbumData.parse(JSON.parse(Buffer.from(this.get(index.sha).content,'base64').toString()));
  }
  setAlbum(files) {
    const dir = {path:'shanhe-album',sha:this.save({tree:files}),type:'tree',mode:'040000'};
    this.head = this.commit([...this.root().filter(f=>f.path!==dir.path),dir]);
  }
  writes() { return this.calls.filter(c=>c.method!=='GET'); }
  async checkRepo() { return {...this.meta}; }
  async request(url,{method='GET',body}={}) {
    assert.ok(url.startsWith(this.base+'/git/'));
    const path = url.slice(this.base.length+5);
    this.calls.push({method,path});
    if (method==='GET') {
      if (path==='ref/heads/'+this.meta.default_branch) return {object:{type:'commit',sha:this.head}};
      assert.match(path,/^(trees|blobs|commits)\/[a-f0-9]{40}$/);
      return this.get(path.split('/')[1]);
    }
    assert.ok(this.meta.private && this.meta.visibility==='private');
    if (method==='POST' && path==='blobs') {
      assert.equal(body.encoding,'base64');
      return {sha:this.blob('',Buffer.from(body.content,'base64')).sha};
    }
    if (method==='POST' && path==='trees') {
      const tree = new Map((body.base_tree ? this.get(body.base_tree).tree : []).map(f=>[f.path,f]));
      for (const file of body.tree) {
        if (file.type==='tree') {
          assert.ok(body.base_tree);
          assert.equal(file.mode,'040000');
          this.get(file.sha);
          tree.set(file.path,file);
        } else {
          assert.equal(file.mode,'100644');
          tree.set(file.path,file.content ? this.blob(file.path,file.content) : {...file,size:this.get(file.sha).size});
        }
      }
      return {sha:this.save({tree:[...tree.values()]})};
    }
    if (method==='POST' && path==='commits') {
      assert.deepEqual(body.parents,[this.head]);
      assert.ok(Array.isArray(this.get(body.tree).tree));
      return {sha:this.save({tree:{sha:body.tree},parents:body.parents})};
    }
    if (method==='PATCH' && path==='refs/heads/'+this.meta.default_branch) {
      assert.equal(body.force,false);
      if (this.rejectPatch || this.get(body.sha).parents[0]!==this.head) {
        throw Object.assign(new Error('conflict'),{status:409});
      }
      this.head=body.sha;
      return {object:{sha:this.head}};
    }
    assert.fail(method+' '+path);
  }
}
module.exports = GitFixture;
