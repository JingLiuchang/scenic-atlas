'use strict';

// An exported album is both a standalone reader and an importable file. The
// importer reads only the bounded JSON and base64 sections, never HTML or JS.
const AlbumArchive = (() => {
  const model = typeof module!=='undefined' && module.exports ? require('./album-store').AlbumData : AlbumData;
  const media = typeof module!=='undefined' && module.exports ? require('./album-media') : AlbumMedia;
  const signature = '<!doctype html>\n<!--shanhe-album-v1:';
  const storySignature = '<!doctype html>\n<!--shanhe-photo-story-v1:';
  const closeScript = '</scr'+'ipt>';
  const header = '-->\n<html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">'+
    '<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; img-src data:; style-src \'unsafe-inline\'; script-src \'unsafe-inline\'; base-uri \'none\'; form-action \'none\'">'+
    '<title>山河图志 · 旅行相册</title><script type="application/json" id="album-index">';
  const body = closeScript + '<script type="application/octet-stream" id="album-bytes">';
  const end = '<!--shanhe-album-complete-->';
  const maxHeader = 16*1024*1024;
  const byteCount = text => new TextEncoder().encode(text).length;
  const width = 8;
  const style = [
    '*{box-sizing:border-box}body{margin:0;background:#f4f5ee;color:#183c32;font:15px/1.55 system-ui,sans-serif}',
    'header,main{max-width:1120px;margin:auto;padding:28px 24px}header{display:flex;align-items:center;justify-content:space-between;gap:10px}',
    'main{display:grid;grid-template-columns:repeat(auto-fill,minmax(218px,1fr));gap:18px;padding-top:0}',
    'h1,h2,p{margin:0}h1,h2{font-family:"Songti SC",serif;letter-spacing:.06em}h2{grid-column:1/-1;font-size:19px;margin-top:8px}',
    'header p,small{color:#61756b;font-size:13px}button{border:0;cursor:pointer;font:inherit;color:inherit;border-radius:12px}',
    '#play{background:#164a3e;color:white;padding:10px 16px;font-size:14px;white-space:nowrap}',
    'main button{background:white;text-align:left;padding:7px 7px 12px;box-shadow:0 1px 5px #17391e14;overflow:hidden;align-self:start}',
    'main img{display:block;width:100%;aspect-ratio:4/3;background:#dbe6dc;object-fit:cover;border-radius:8px;margin-bottom:7px}',
    'b,small,main p{display:block;margin:3px 6px;overflow-wrap:anywhere}main p{font-size:13px;color:#41685c;white-space:pre-line}',
    'dialog{background:#101c19;color:#fffef6;max-height:none;max-width:none;width:100vw;height:100dvh;padding:6px;border:0;inset:0;margin:0}',
    'dialog[open]{display:grid;grid-template-rows:auto minmax(0,1fr) auto;gap:10px}dialog img{height:100%;width:100%;object-fit:contain;touch-action:pan-y pinch-zoom}',
    'nav{display:flex;justify-content:space-between;align-items:center;padding:4px}nav button{padding:9px 12px;background:#243f35;color:#fff}',
    '.story header{position:relative;isolation:isolate;overflow:hidden;max-width:1072px;min-height:clamp(330px,48vw,520px);padding:clamp(20px,4vw,48px);margin:24px auto 30px;border-radius:18px;background:#164a3e;color:white;align-items:flex-end}',
    '.story header:after,.story header img{position:absolute;inset:0;z-index:-1;width:100%;height:100%;object-fit:cover}',
    '.story header:after{content:"";background:linear-gradient(180deg,#12272044,transparent 22%,#0a201dd9)}',
    '.story h1{font-size:clamp(30px,5vw,52px);line-height:1.32;margin-bottom:10px;overflow-wrap:anywhere;text-shadow:0 2px 7px #13231e42}',
    '.story header p{font-size:15px;line-height:1.75;color:#fff;max-width:680px;overflow-wrap:anywhere;white-space:pre-line}',
    '.story #summary{font-size:13px;color:#fcebd1;letter-spacing:.11em;margin-top:12px}',
    '.story #play{background:#fffdf1;color:#133d32;font-weight:650;padding:12px 18px}',
    '.story main{grid-template-columns:repeat(auto-fill,minmax(290px,1fr))}.story main img{aspect-ratio:3/2}',
    '.story .ordinal{color:#8b6b39;font-size:12px;font-variant-numeric:tabular-nums;margin-right:6px}',
    '@media(max-width:1120px){.story header{border-radius:0;margin-top:0}}',
    '@media(max-width:640px){.story header{min-height:54vh;min-height:54svh;flex-direction:column;justify-content:flex-end;align-items:flex-start;gap:14px;margin-bottom:15px;padding:25px 18px}.story main{grid-template-columns:minmax(0,1fr);gap:16px}.story main b{font-size:15px}.story header p{font-size:14px}.story #play{padding:9px 14px}}',
    '#info{text-align:center;white-space:pre-line;overflow-wrap:anywhere;padding:8px 15px 20px;max-height:24dvh;overflow:auto}',
    '@media(max-width:560px){main{grid-template-columns:repeat(2,minmax(0,1fr));gap:10px;padding:0 12px 26px}header{padding:21px 14px}h1{font-size:26px}b{font-size:13px}small{font-size:11px}nav button{font-size:13px;padding:9px}}'
  ].join('');
  // This function runs in the exported file and must not refer to the atlas.
  function standaloneGallery() {
    const q=s=>document.querySelector(s);
    const {photos,names,story}=JSON.parse(q('#album-index').textContent);
    const raw=q('#album-bytes').textContent;
    q('#album-bytes').remove();
    const parts=[];
    let start=0, previous='', current=0, timer=0;
    const dialog=q('dialog');
    const node=(tag,text)=>{
      const x=document.createElement(tag);
      if (text) x.textContent=text;
      return x;
    };
    const src=i=>'data:image/jpeg;base64,'+raw.slice(...parts[i]);
    const load=img=>{img.src=src(Number(img.dataset.index));};
    const observer='IntersectionObserver' in window ? new IntersectionObserver(entries=>{
      for (const {target,isIntersecting} of entries) {
        if (isIntersecting) load(target);
        else target.removeAttribute('src');
      }
    },{rootMargin:'360px'}) : null;
    q('#summary').textContent=photos.length+' 张照片 · '+new Set(photos.map(p=>p.spot)).size+' 处景区';
    if (story) {
      document.body.classList.add('story');
      q('h1').textContent=document.title=story.title;
      if (story.note) q('#summary').before(node('p',story.note));
    }
    if (photos.length===1) {
      q('#play').textContent='查看照片';
      for (const selector of ['#prev','#next','#auto']) q(selector).hidden=true;
    }
    photos.forEach((photo,i)=>{
      const stop=start+4*Math.ceil(photo.size/3);
      parts.push([start,stop]);start=stop;
      const day=photo.date || photo.localDay;
      if (!story) {
        const month=day.slice(0,4)+' 年 '+Number(day.slice(5,7))+' 月';
        if (previous!==month) q('main').append(node('h2',month));
        previous=month;
      } else if (!i) {
        const cover=node('img');
        cover.alt='';cover.src=src(0);
        q('header').prepend(cover);
      }
      const tile=node('button'),img=node('img');
      img.alt=names[photo.spot];
      img.dataset.index=i;
      const place=node('b',names[photo.spot]);
      if (story) {
        const ordinal=node('span',String(i+1).padStart(2,'0'));
        ordinal.className='ordinal';
        place.prepend(ordinal);
      }
      tile.append(img,place);
      if (day) tile.append(node('small',day+(photo.date?'':' 添加')));
      if (photo.caption) tile.append(node('p',photo.caption));
      q('main').append(tile);
      if (observer) observer.observe(img); else load(img);
      tile.onclick=()=>show(i);
    });
    function show(i) {
      current=(i+photos.length)%photos.length;
      const photo=photos[current];
      q('#large').src=src(current);
      q('#large').alt=names[photo.spot];
      q('#number').textContent=(current+1)+' / '+photos.length;
      q('#info').textContent=names[photo.spot]+(photo.date?' · '+photo.date:photo.localDay?' · '+photo.localDay+' 添加':'')+(photo.caption?'\n'+photo.caption:'');
      if (!dialog.open) dialog.showModal();
    }
    function pause() { clearInterval(timer);timer=0;q('#auto').textContent='播放'; }
    function toggle() {
      if (photos.length<2) return;
      if (timer) return pause();
      timer=setInterval(()=>{ if (document.hidden) pause(); else show(current+1); },4000);
      q('#auto').textContent='暂停';
    }
    const step=n=>{pause(); show(current+n);};
    q('#play').onclick=()=>{show(0);if (photos.length>1) toggle();};
    q('#auto').onclick=toggle;
    q('#prev').onclick=()=>step(-1);
    q('#next').onclick=()=>step(1);
    q('#close').onclick=()=>dialog.close();
    dialog.onclose=pause;
    dialog.onkeydown=e=>{
      if (e.key==='ArrowRight' || e.key==='ArrowLeft') {e.preventDefault();step(e.key==='ArrowRight'?1:-1);}
    };
    let x;
    q('#large').onpointerdown=e=>x=e.isPrimary?e.clientX:null;
    q('#large').onpointerup=e=>{if (x!=null && Math.abs(e.clientX-x)>48) step(e.clientX<x?1:-1);x=null;};
  }

  const footer = closeScript+'<style>'+style+'</style></head><body><header><div><h1>旅行相册</h1><p id="summary"></p></div>'+
    '<button id="play">幻灯播放</button></header><main></main><dialog aria-label="照片"><nav><button id="close">关闭</button>'+
    '<button id="prev">上一张</button><span id="number"></span><button id="next">下一张</button><button id="auto">播放</button>'+
    '</nav><img alt="" id="large"><p id="info"></p></dialog><script>('+standaloneGallery.toString()+')()'+closeScript+'</body></html>'+end;

  // A keepsake is for viewing, with an explicit allowlist of public fields.
  // It carries no device ID, record timestamps, digest or favourite/cover flags.
  function storyData(rows,name,options) {
    const spots=[...new Set(rows.map(row=>row.spot))];
    const ids=new Map(spots.map((spot,index)=>[spot,index]));
    const story={title:options.title.trim().slice(0,40) || '旅行影集',note:options.note.trim().slice(0,200)};
    const photos=rows.map(row=>({
      spot:ids.get(row.spot),size:row.size,
      ...(options.dates && row.date ? {date:row.date} : {}),
      ...(options.captions && row.caption ? {caption:row.caption} : {})
    }));
    return {story,photos,names:spots.map(spot=>name(spot))};
  }

  async function build(store,rows,name,signal,progress=()=>{},story=null) {
    if (!rows.length) throw Error('还没有可导出的照片。');
    const doc=story ? storyData(rows,name,story) : {
      format:model.format,version:model.version,
      photos:rows.map(row=>({...model.clean(row),localDay:model.day(row)})),
      names:Object.fromEntries(rows.map(row=>[row.spot,name(row.spot)]))
    };
    const meta=JSON.stringify(doc).replace(/</g,'\\u003c');
    const size=byteCount(meta);
    if (size>maxHeader) throw Error('相册太大，请按景区或年份分批导出。');
    const parts=[(story?storySignature:signature)+String(size).padStart(width,'0')+header+meta+body];
    for (const [i,row] of rows.entries()) {
      media.checkCancel(signal);
      const full=await store.image(row.id);
      if (full.size!==row.size || await media.idFor(full)!==row.id) throw Error('照片未通过校验，已停止导出。');
      parts.push(new Blob([await media.base64(full)]));
      progress(i+1,rows.length);
    }
    media.checkCancel(signal);
    return new Blob([...parts,footer],{type:'text/html;charset=utf-8'});
  }
  function invalid() { throw Error('请选择完整的山河图志相册 HTML。现有照片未修改。'); }
  async function inspect(file) {
    const headSize=byteCount(signature)+width+byteCount(header);
    const head=await file.slice(0,headSize).text();
    if (head.startsWith(storySignature)) throw Error('这是供观看的旅行影集。要恢复照片，请选择通过「相册备份」导出的相册 HTML。');
    if (!head.startsWith(signature) || !head.endsWith(header) || await file.slice(-end.length).text()!==end) invalid();
    const size=Number(head.slice(signature.length,signature.length+width));
    if (!Number.isInteger(size) || size<1 || size>maxHeader) invalid();
    const jsonEnd=headSize+size;
    const begin=jsonEnd+byteCount(body);
    if (await file.slice(jsonEnd,begin).text()!==body) invalid();
    let index;
    try { index=model.parse(JSON.parse(await file.slice(headSize,jsonEnd).text())); }
    catch { invalid(); }
    if (!index.size) invalid();
    const parts=[];
    let pos=begin;
    for (const row of index.values()) {
      if (row.deleted) invalid();
      const stop=pos+Math.ceil(row.size/3)*4;
      parts.push({row,from:pos,to:stop});
      pos=stop;
    }
    if (pos>=file.size || await file.slice(pos,pos+closeScript.length).text()!==closeScript) invalid();
    return parts;
  }
  async function read(file,parts,signal,progress=()=>{}) {
    const items=[];
    for (const [n,{row,from,to}] of parts.entries()) {
      media.checkCancel(signal);
      const text=await file.slice(from,to).text();
      try { items.push(await media.restore(row,media.from64(text))); }
      catch { invalid(); }
      progress(n+1,parts.length);
    }
    media.checkCancel(signal);
    return items;
  }
  return {build,inspect,read};
})();
if (typeof module!=='undefined' && module.exports) module.exports=AlbumArchive;
