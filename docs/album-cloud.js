'use strict';

// One manual sync, one preview and at most one commit. Photo transfers must not
// be triggered by AtlasSync's timer, a saved token, a page load or a local edit.
const AlbumCloud = (() => {
  const model=typeof module!=='undefined' && module.exports ? require('./album-store').AlbumData : AlbumData;
  const media=typeof module!=='undefined' && module.exports ? require('./album-media') : AlbumMedia;
  const folder='shanhe-album';
  const maxIndex=16*1024*1024;
  const invalid=()=>{ throw Error('私有仓库中的相册目录不完整或有其他文件，已停止同步。'); };
  const stale=()=>{ throw Error('相册或仓库已变更。请重新检查并确认同步内容。'); };
  function sha(value) {
    if (typeof value!=='string' || !/^(?:[0-9a-f]{40}|[0-9a-f]{64})$/.test(value)) invalid();
    return value;
  }
  const filePath=id=>id+'.jpg';
  function entry(path,hash) { return {path,mode:'100644',type:'blob',sha:sha(hash)}; }

  class Session {
    constructor(api,store,signal,current=()=>true) {
      this.api=api;
      this.store=store;
      this.signal=signal;
      this.current=current;
      this.repo=api.repoId;
      this.base=api.base;
      this.branch='';
      this.confirmed=false;
      if (!Number.isSafeInteger(this.repo) || this.repo<=0 || !this.base) stale();
    }
    guard() {
      media.checkCancel(this.signal);
      if (!this.current() || this.api.repoId!==this.repo || this.api.base!==this.base ||
          this.api.controller?.signal.aborted) stale();
    }
    async check() {
      this.guard();
      const meta=await this.api.checkRepo();
      this.guard();
      if (meta.id!==this.repo || meta.private!==true || meta.visibility && meta.visibility!=='private' ||
          !meta.default_branch || this.branch && this.branch!==meta.default_branch) stale();
      this.branch=meta.default_branch;
    }
    async request(path,method='GET',body) {
      this.guard();
      if (method!=='GET') {
        if (!this.confirmed) throw Error('请先确认相册同步。');
        await this.check();
        if (this.snapshot!==model.encode(this.store.index)) stale();
      }
      this.guard();
      const result=await this.api.request(this.base+'/git/'+path,{method,body});
      this.guard();
      return result;
    }
    async tree(hash) {
      const result=await this.request('trees/'+sha(hash));
      if (!Array.isArray(result.tree) || result.truncated || result.sha!==hash) invalid();
      return result.tree;
    }
    async root() {
      const path=this.branch.split('/').map(encodeURIComponent).join('/');
      const ref=await this.request('ref/heads/'+path);
      if (ref.object?.type!=='commit') invalid();
      const head=sha(ref.object.sha);
      const commit=await this.request('commits/'+head);
      const tree=sha(commit.tree?.sha);
      const top=await this.tree(tree);
      const dir=top.find(item=>item.path===folder);
      if (dir && (dir.mode!=='040000' || dir.type!=='tree')) invalid();
      return {head,tree,path,subtree:dir?sha(dir.sha):null};
    }
    async blob(item,limit) {
      if (item?.type!=='blob' || item.mode!=='100644' || !Number.isSafeInteger(item.size) ||
          item.size<1 || item.size>limit) invalid();
      const data=await this.request('blobs/'+sha(item.sha));
      if (data.encoding!=='base64' || data.sha!==item.sha || data.size!==item.size ||
          typeof data.content!=='string' || data.content.length>limit*2+16) invalid();
      const bytes=media.from64(data.content);
      if (bytes.length!==item.size) invalid();
      return bytes;
    }
    async inspect() {
      await this.check();
      const root=await this.root();
      this.dir=root.subtree;
      this.files=new Map();
      let remote=new Map();
      if (this.dir) {
        const files=await this.tree(this.dir);
        for (const file of files) {
          if (this.files.has(file.path)) invalid();
          this.files.set(file.path,file);
        }
        const bytes=await this.blob(this.files.get('index.json'),maxIndex);
        try { remote=model.parse(JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes))); }
        catch { invalid(); }
        const active=model.visible(remote);
        if (active.length+1!==this.files.size) invalid();
        for (const row of active) {
          const file=this.files.get(filePath(row.id));
          if (file?.type!=='blob' || file.mode!=='100644' || file.size!==row.size) invalid();
          sha(file.sha);
        }
      }
      await this.store.refresh();
      this.guard();
      this.snapshot=model.encode(this.store.index);
      this.plan=model.plan(this.store.index,remote);
      this.remote=remote;
      return this.plan;
    }
    async publish(blobs) {
      const content=model.encode(this.plan.merged);
      if (new TextEncoder().encode(content).length>maxIndex) throw Error('相册索引过大，请先分批导出本地相册。');
      const tree=[{path:'index.json',mode:'100644',type:'blob',content}];
      for (const photo of model.visible(this.plan.merged)) {
        const path=filePath(photo.id);
        tree.push(entry(path,blobs.get(photo.id)||this.files.get(path)?.sha));
      }
      const directory=await this.request('trees','POST',{tree});
      const latest=await this.root();
      // Footprint sync is free to advance the branch while photos are transferred.
      // Reuse the newest parent only if no other device changed the album itself.
      if (latest.subtree!==this.dir) stale();
      const root=await this.request('trees','POST',{
        base_tree:latest.tree,
        tree:[{path:folder,type:'tree',mode:'040000',sha:sha(directory.sha)}]
      });
      const commit=await this.request('commits','POST',{
        message:'Sync private travel album',tree:sha(root.sha),parents:[latest.head]
      });
      try {
        await this.request('refs/heads/'+latest.path,'PATCH',{sha:sha(commit.sha),force:false});
      } catch(e) {
        if ([409,422].includes(e.status)) stale();
        throw e;
      }
    }
    async confirm(progress=()=>{}) {
      if (!this.plan || this.confirmed || this.snapshot!==model.encode(this.store.index)) stale();
      this.confirmed=true;
      await this.check();
      const root=await this.root();
      if (root.subtree!==this.dir) stale();
      const plan=this.plan;
      const incoming=new Map(), outgoing=new Map();
      const count=plan.download.length+plan.upload.length;
      let done=0;
      for (const id of plan.download) {
        progress('下载照片',done,count);
        const data=await this.blob(this.files.get(filePath(id)),model.maxBytes);
        incoming.set(id,await media.restore(plan.merged.get(id),data));
        done++;
      }
      for (const id of plan.upload) {
        progress('上传照片',done,count);
        const file=await this.store.image(id);
        if (file.size!==plan.merged.get(id).size || await media.idFor(file)!==id ||
            !media.viewingCopy(new Uint8Array(await file.arrayBuffer()),plan.merged.get(id))) {
          throw Error('本机照片内容不完整，已停止同步。');
        }
        const blob=await this.request('blobs','POST',{encoding:'base64',content:await media.base64(file)});
        outgoing.set(id,sha(blob.sha));
        done++;
      }
      if (plan.push) {
        progress('保存私有仓库版本',done,count);
        await this.publish(outgoing);
      }
      this.guard();
      if (plan.pull) {
        progress('更新本机相册',done,count);
        await this.store.merge(this.snapshot,plan.onDevice,incoming);
      }
      return plan;
    }
  }
  return {Session};
})();
if (typeof module!=='undefined' && module.exports) module.exports=AlbumCloud;
