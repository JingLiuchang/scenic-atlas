'use strict';

// The album has its own database and revisions. Neither photo data nor captions
// are part of the automatically synced travel records.
const AlbumData = (() => {
  const format = 'shanhe-photo-album';
  const version = 1;
  const maxBytes = 900 * 1024;
  const maxEdge = 2048;
  const captionLimit = 200;
  const isId = id => typeof id === 'string' && /^[0-9a-f]{64}$/.test(id);
  const time = n => Number.isSafeInteger(n) && n>0 && n<8640000000000000;
  const dateOK = date => {
    if (typeof date !== 'string') return false;
    if (!date) return true;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return false;
    const d = new Date(date+'T00:00:00Z');
    return Number.isFinite(d.getTime()) && d.toISOString().slice(0,10) === date;
  };
  function invalid() { throw Error('相册数据不完整或版本不兼容，原有照片已保留。'); }
  function clean(row) {
    if (!row || !isId(row.id) || !time(row.changed) || typeof row.writer!=='string' ||
        !/^[a-zA-Z0-9-]{1,64}$/.test(row.writer)) invalid();
    const {id, changed, writer} = row;
    if (row.deleted === true) return {id,changed,writer,deleted:true};
    const {spot,date,caption,liked,cover,added,width,height,size} = row;
    if (row.deleted !== undefined || typeof spot !== 'string' || !/^[a-z0-9][a-z0-9._-]{0,159}$/i.test(spot) ||
        !dateOK(date) || typeof caption !== 'string' || caption.length>captionLimit ||
        typeof liked !== 'boolean' || (cover!==0 && !time(cover)) || !time(added) ||
        ![width,height].every(n=>Number.isInteger(n) && n>0 && n<=maxEdge) ||
        !Number.isInteger(size) || size<1 || size>maxBytes) invalid();
    return {id,changed,writer,spot,date,caption,liked,cover,added,width,height,size};
  }

  function parse(doc) {
    if (doc?.format!==format || doc.version!==version || !Array.isArray(doc.photos) || doc.photos.length>30000) invalid();
    const index = new Map();
    for (const raw of doc.photos) {
      const row = clean(raw);
      if (index.has(row.id)) invalid();
      index.set(row.id,row);
    }
    return index;
  }
  const ordered = index => [...index.keys()].sort().map(id => clean(index.get(id)));
  const encode = index => JSON.stringify({format,version,photos:ordered(index)});
  function newer(a,b) {
    if (!a || !b) return a || b;
    if (a.changed !== b.changed) return a.changed>b.changed ? a : b;
    if (a.writer !== b.writer) return a.writer>b.writer ? a : b;
    return JSON.stringify(clean(a)) > JSON.stringify(clean(b)) ? a : b;
  }
  function plan(local,remote) {
    const merged = new Map();
    const upload = [], download = [], removeLocal = [], removeRemote = [];
    let editLocal=0, editRemote=0;
    for (const id of new Set([...local.keys(),...remote.keys()])) {
      const l = local.get(id), r = remote.get(id);
      const row = newer(l,r);
      // Never send a tombstone for a private, local-only photo the user discarded.
      if (row.deleted && !r) continue;
      merged.set(id,row);
      if (row.deleted) {
        if (l && !l.deleted) removeLocal.push(id);
        if (r && !r.deleted) removeRemote.push(id);
      } else if (!l || l.deleted) download.push(id);
      else if (!r || r.deleted) upload.push(id);
      else {
        if (l.size!==r.size || l.width!==r.width || l.height!==r.height) invalid();
        if (JSON.stringify(clean(l))!==JSON.stringify(clean(r))) {
          if (row===r) editLocal++;
          else editRemote++;
        }
      }
    }
    const onDevice = new Map(merged);
    for (const [id,row] of local) if (!merged.has(id) && row.deleted) onDevice.set(id,row);
    return {merged,onDevice,upload,download,removeLocal,removeRemote,editLocal,editRemote,
      push:encode(merged)!==encode(remote),pull:encode(onDevice)!==encode(local)};
  }
  function day(row) {
    if (row.date) return row.date;
    const d = new Date(row.added);
    return new Date(d.getTime()-d.getTimezoneOffset()*60000).toISOString().slice(0,10);
  }
  const newest = (a,b) => day(b).localeCompare(day(a)) || b.added-a.added || a.id.localeCompare(b.id);
  const visible = index => [...index.values()].filter(r=>!r.deleted).sort(newest);
  const featured = rows => rows.reduce((best,row)=>!best || row.cover>best.cover ? row : best,null);
  return {format,version,maxBytes,maxEdge,captionLimit,isId,dateOK,clean,parse,encode,plan,day,newest,visible,featured};
})();

class AlbumStore {
  constructor(scope,writer,onChange) {
    this.name = 'shanhe.album.v1:' + scope;
    this.writer = writer;
    this.onChange = onChange;
    this.index = new Map();
    this.rows = [];
    this.groups = new Map();
    this.queue = Promise.resolve();
  }
  async open() {
    this.db = await new Promise((resolve,reject) => {
      const q = indexedDB.open(this.name,1);
      q.onupgradeneeded = () => q.result.createObjectStore('album');
      q.onerror = () => reject(q.error);
      q.onblocked = () => reject(Error('其他页面正在升级相册。'));
      q.onsuccess = () => resolve(q.result);
    });
    this.db.onversionchange = () => this.db.close();
    if ('BroadcastChannel' in globalThis) try {
      this.channel = new BroadcastChannel(this.name);
      this.channel.onmessage = () => this.refresh().catch(()=>{});
    } catch {}
    await this.refresh();
  }
  accept(index) {
    this.index = index;
    this.rows = AlbumData.visible(index);
    this.groups = new Map();
    for (const row of this.rows) {
      if (!this.groups.has(row.spot)) this.groups.set(row.spot,[]);
      this.groups.get(row.spot).push(row);
    }
    this.onChange?.();
  }
  async read(key) {
    if (!this.db) throw Error('此浏览器无法打开本地相册。');
    const value = await new Promise((resolve,reject) => {
      const q = this.db.transaction('album').objectStore('album').get(key);
      q.onsuccess = () => resolve(q.result);
      q.onerror = () => reject(q.error);
    });
    return value;
  }
  async image(id,thumb=false) {
    if (!AlbumData.isId(id)) throw Error('照片编号无效。');
    const blob = await this.read((thumb?'thumb:':'photo:')+id);
    if (!(blob instanceof Blob) || !blob.size) throw Error('找不到这张照片，请重新打开相册或从备份恢复。');
    return blob;
  }
  enqueue(fn) {
    const task = this.queue.then(fn);
    this.queue = task.catch(()=>{});
    return task;
  }
  refresh() {
    return this.enqueue(async () => {
      const current = await this.read('index');
      this.accept(current ? AlbumData.parse(current) : new Map());
    });
  }
  // Metadata, thumbnails and full viewing copies are committed in one transaction.
  // A new tab can never observe a half-imported album, even on quota failure.
  transact(change,files=new Map()) {
    return this.enqueue(async () => {
      if (!this.db) throw Error('此浏览器无法保存照片。');
      let next, changed=false, result;
      await new Promise((resolve,reject) => {
        const tx = this.db.transaction('album','readwrite');
        const store = tx.objectStore('album');
        const get = store.get('index');
        get.onsuccess = () => {
          try {
            const old = get.result ? AlbumData.parse(get.result) : new Map();
            next = new Map(old);
            result = change(next);
            const encoded = AlbumData.encode(next);
            if (encoded === AlbumData.encode(old)) return;
            for (const [id,row] of next) {
              const prior = old.get(id);
              if (row.deleted && prior && !prior.deleted) {
                store.delete('photo:'+id);
                store.delete('thumb:'+id);
              } else if (!row.deleted && (!prior || prior.deleted)) {
                const pair = files.get(id);
                if (!pair?.full || !pair.thumb || pair.full.size!==row.size) throw Error('照片内容不完整，未保存。');
                store.put(pair.full,'photo:'+id);
                store.put(pair.thumb,'thumb:'+id);
              }
            }
            const data = JSON.parse(encoded);
            next = AlbumData.parse(data);
            store.put(data,'index');
            changed = true;
          } catch(error) { reject(error); tx.abort(); }
        };
        tx.oncomplete = () => resolve();
        tx.onabort = () => reject(tx.error || Error('本地相册写入失败。'));
      });
      this.accept(next);
      if (changed) this.channel?.postMessage('changed');
      return result;
    });
  }
  add(items,restore=false) {
    const files = new Map(items.map(item=>[item.row.id,item]));
    return this.transact(index => {
      const added = [];
      for (const item of items) {
        const row = item.row;
        const prior = index.get(row.id);
        if (prior && !prior.deleted) continue;
        const stamp = restore && !prior ? row :
          {...row,changed:Math.max(Date.now(),(prior?.changed||0)+1),writer:this.writer};
        index.set(row.id,AlbumData.clean(stamp));
        added.push(row.id);
      }
      return added;
    },files);
  }
  edit(row,patch) {
    return this.transact(index => {
      const current = index.get(row.id);
      if (!current || current.deleted || current.changed!==row.changed || current.writer!==row.writer) {
        throw Error('照片已在其他页面修改，请重新打开后再试。');
      }
      const changed = Math.max(current.changed+1,Date.now());
      const next = AlbumData.clean({...current,...patch,id:current.id,changed,writer:this.writer});
      index.set(current.id,next);
      return next;
    });
  }
  merge(snapshot,rows,files) {
    return this.transact(index => {
      if (AlbumData.encode(index)!==snapshot) throw Error('本机照片已变更，请重新检查同步。');
      for (const [id,item] of rows) index.set(id,item);
    },files);
  }
}
if (typeof module!=='undefined' && module.exports) module.exports={AlbumData,AlbumStore};
