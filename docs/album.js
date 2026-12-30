'use strict';

const PhotoAlbum = (() => {
  let store, ready=false, issue='';
  const filters = {mode:'time',query:'',year:'',place:'',limit:48};
  const observers = new WeakMap();
  function reset() { Object.assign(filters,{mode:'time',query:'',year:'',place:'',limit:48}); }
  const rows = () => store?.rows || [];
  const group = id => store?.groups.get(id) || [];
  const spotRows = id => view.albumMap ? (mapSet.get(id) || []) : group(id);
  const name = id => byId.get(id)?.displayName || '未收录的景区';
  const displayDate = photo => AlbumData.day(photo).replaceAll('-','.') + (photo.date?'':' 添加');
  const bytes = n => n<1e6 ? Math.ceil(n/1000)+' KB' : (n/1e6).toFixed(1)+' MB';
  function errorText(error) {
    if (error?.name==='QuotaExceededError') return '浏览器空间不足，未完成保存。请先导出相册，释放空间后再试。';
    return error?.message || '相册操作未完成，请重试。';
  }

  // Load only what each action needs. Dependent tools evaluate after the media
  // helpers, so a failed request can be retried without an uninitialised module.
  const tools = new Map();
  function loadTool(name) {
    if (tools.has(name)) return tools.get(name);
    const stub = $('#album-extras').content.querySelector('[data-tool="'+name+'"] script');
    const task = new Promise((resolve,reject)=>{
      const script = document.createElement('script');
      const done = () => {script.remove();resolve();};
      if (stub.hasAttribute('src')) {
        script.src=stub.src;
        script.onload=done;
        script.onerror=()=>{
          script.remove();
          reject(Error('相册工具未能载入，请检查网络并重试。'));
        };
        document.head.append(script);
      } else {
        script.textContent=stub.textContent;
        document.head.append(script);
        done();
      }
    }).catch(error=>{tools.delete(name);throw error;});
    tools.set(name,task);
    return task;
  }
  async function activate(action) {
    if (action==='edit') return loadTool('forms');
    await Promise.all([loadTool('media'),loadTool('forms')]);
    if (action==='story' || action==='backup') await loadTool('archive');
  }

  async function start() {
    bindViewer();
    store = new AlbumStore(syncScope(),recordStore.writer,changed);
    try { await store.open(); }
    catch { issue = '无法使用本机相册。请用允许网站存储的浏览器打开，避免使用聊天软件的临时预览。'; }
    ready = true;
    if (view.page==='foot') renderFoot();
    else if (view.tab==='album') renderDetail({keepScroll:true});
  }
  function changed() {
    if (view.albumMap) refreshMapSet();
    if (view.page==='foot') renderFoot();
    else if (view.page==='explore' && view.albumMap) update({keepList:true});
    else if (view.page==='explore' && view.selected && (ready || group(view.selected).length)) renderDetail({keepScroll:true});
    if ($('#photo-viewer').open) refreshViewer();
  }

  function thumb(photo,alt='') {
    return '<img data-thumb="' + photo.id + '" alt="' + esc(alt) + '" decoding="async">';
  }
  async function paint(img) {
    try {
      const file = await store.image(img.dataset.thumb,true);
      if (!img.isConnected) return;
      const url = URL.createObjectURL(file);
      img.onload = img.onerror = () => URL.revokeObjectURL(url);
      img.src = url;
    } catch { img.alt = '缩略图不可用'; }
  }
  function mountThumbs(panel) {
    observers.get(panel)?.disconnect();
    const images = panel.querySelectorAll('img[data-thumb]');
    if (!images.length) return;
    if (!('IntersectionObserver' in window)) return images.forEach(paint);
    const observer = new IntersectionObserver(entries=>{
      for (const entry of entries) if (entry.isIntersecting) {
        observer.unobserve(entry.target);
        paint(entry.target);
      }
    },{rootMargin:'260px'});
    observers.set(panel,observer);
    images.forEach(img=>observer.observe(img));
  }

  function tab() {
    const active = view.footTab==='album';
    const count = rows().length;
    return '<button data-foot="album" aria-label="旅行相册，' + count + ' 张照片" aria-pressed="' + active +
      '" class="' + (active?'active':'') + '">' + ic('album') + '相册 <span>' + count + '</span></button>';
  }
  function badge(spot) {
    const count = group(spot.id).length;
    return count ? '<button class="album-badge" data-album="place" data-place="' + esc(spot.id) + '">' +
      ic('album') + count + ' 张照片' + ic('chev') + '</button>' : '';
  }
  function strip(spot) {
    const items = spotRows(spot.id);
    if (!items.length) return '';
    const cover = AlbumData.featured(items);
    return '<button class="album-strip" data-tab="album"><span>' +
      [cover,...items.filter(p=>p!==cover)].slice(0,3).map(p=>thumb(p)).join('') +
      '</span>我的照片 · ' + items.length + ' 张' + ic('chev') + '</button>';
  }
  const addButton = id => '<button class="primary" data-album="add" data-place="' + esc(id) + '">' +
    ic('plus') + '添加照片</button>';
  function card(photo,compact=false) {
    const place = name(photo.spot);
    return '<button class="album-card" data-album="open" data-photo="' + photo.id +
      '" aria-label="查看' + esc(place) + '的照片，' + esc(displayDate(photo)) + '">' +
      '<span class="album-image">' + thumb(photo,photo.caption || place) +
      (photo.liked ? '<span class="album-liked" aria-label="已收藏">' + ic('heart') + '</span>' : '') +
      (compact ? '' : '<span class="album-photo-date">' + displayDate(photo) + '</span>') + '</span>' +
      (compact ? '' : '<strong>' + esc(place) + '</strong><small>' + esc(photo.caption || locationFor(photo)) + '</small>') + '</button>';
  }
  function locationFor(photo) {
    const s = byId.get(photo.spot);
    return !s ? '' : (s.province===s.city?s.city:s.province+' · '+s.city);
  }
  function spotPanel(spot) {
    const photos = spotRows(spot.id);
    if (issue || !ready) return '<p class="smallnote">' + (issue || '正在打开本机相册…') + '</p>';
    if (!photos.length) return '<div class="spot-album-empty">' + ic('album') + '<h3>把这里的回忆留在地图上</h3>' +
      '<p>照片默认只保存在当前浏览器。</p>' + addButton(spot.id) +
      '<button class="linkbtn" data-album="all">打开旅行相册' + ic('chev') + '</button></div>';
    return '<div class="spot-album-head"><button class="linkbtn" data-album="place" data-place="' + esc(spot.id) +
      '">我的照片 · ' + photos.length + ' 张' + ic('chev') + '</button>' + addButton(spot.id) + '</div>' +
      '<div class="spot-album-grid">' + photos.slice(0,9).map(p=>card(p,true)).join('') + '</div>' +
      '<button class="linkbtn" data-album="place" data-place="' + esc(spot.id) + '">查看该景区全部照片' + ic('chev') + '</button>';
  }

  function visibleRows() {
    const terms = AtlasExplore.words(filters.query);
    return rows().filter(p => {
      if (filters.place && p.spot!==filters.place) return false;
      if (filters.mode==='liked' && !p.liked) return false;
      if (filters.year && !AlbumData.day(p).startsWith(filters.year)) return false;
      const text = (byId.get(p.spot)?.searchable || '') + ' ' + p.caption.normalize('NFKC').toLowerCase() + ' ' + AlbumData.day(p);
      return terms.every(term=>text.includes(term));
    });
  }
  function render(panel,tabs) {
    const all = rows();
    const scroll = panel.scrollTop;
    const focused = document.activeElement?.id==='album-search';
    const cursor = focused ? $('#album-search').selectionStart : 0;
    const places = new Set(all.map(p=>p.spot));
    const provinces = new Set([...places].map(id=>byId.get(id)?.provinceCode).filter(Boolean));
    const years = [...new Set(all.map(p=>AlbumData.day(p).slice(0,4)))];
    if (!years.includes(filters.year)) filters.year = '';
    if (!places.has(filters.place)) filters.place = '';
    const summary = all.length ? all.length+' 张照片 · '+places.size+' 处景区 · '+provinces.size+' 个省区' : '用照片记住走过的山河';
    const heading = '<div class="album-heading"><div><h1>旅行相册</h1><p>' + summary + '</p></div>' +
      (all.length ? '<div class="album-head-actions">' + addButton(filters.place) +
      '<button class="secondary" data-album="backup">' + ic('layers') + '相册备份</button></div>' : '') + '</div>';
    panel.innerHTML = heading + tabs + '<section id="album-content" aria-label="我的旅行照片"></section>';
    const main = $('#album-content');
    if (!ready || issue) {
      main.innerHTML = '<p class="smallnote" role="status">' + (issue || '正在读取本机相册…') + '</p>';
      return;
    }
    if (!all.length) {
      main.innerHTML = '<div class="album-empty"><div class="photo-postcards" aria-hidden="true">' +
        '<img alt="" src="' + asset('assets/huangshan.jpg') + '"><img alt="" src="' + asset('assets/jiuzhaigou.jpg') + '"></div>' +
        '<h2>第一张照片，拍在哪里？</h2><p>选一个景区，添加旅途照片。<br>可以写下那天的故事，也能在地图上重温。</p>' +
        '<div class="album-empty-actions">' + addButton('') +
        '<button class="secondary" data-album="backup">导入或同步相册</button></div>' +
        '<p class="smallnote">' + ic('lock') + ' 默认仅存在这台设备的当前浏览器</p></div>';
      return;
    }
    const modes = [['time','时间'],['places','景区'],['liked','收藏']];
    main.innerHTML = '<div class="album-controls"><div class="album-modes">' +
      modes.map(([key,title])=>'<button data-album="mode" data-mode="'+key+'" aria-pressed="'+
        (filters.mode===key)+'">'+(key==='liked'?ic('heart'):'')+title+'</button>').join('') + '</div>' +
      '<label class="search-wrap">' + ic('search') + '<input type="search" id="album-search" aria-label="搜索相册" placeholder="景区、城市、日期或照片说明"></label>' +
      '<select id="album-year" aria-label="按年份筛选照片"><option value="">全部年份</option>' +
      years.map(y=>'<option value="'+y+'">'+y+' 年</option>').join('') + '</select>' +
      '<button class="secondary" data-album="map">' + ic('map') + '照片地图</button></div>' +
      '<div id="album-results"></div><p class="album-private">' + ic('lock') + ' 本机相册 · ' +
      bytes(all.reduce((sum,p)=>sum+p.size,0)) + ' · ' + '<button class="linkbtn" data-album="backup">导出或手动同步</button></p>'+
      '<p class="album-reminder">清理浏览器数据前请先备份相册，原片请另行保留。</p>';
    const query = $('#album-search');
    query.value = filters.query;
    query.oninput = () => { filters.query=query.value; filters.limit=48; renderResults(); };
    $('#album-year').value = filters.year;
    $('#album-year').onchange = e => { filters.year=e.target.value; filters.limit=48; renderResults(); };
    renderResults();
    panel.scrollTop = scroll;
    if (focused) {
      query.focus({preventScroll:true});
      query.setSelectionRange(cursor,cursor);
    }
  }
  function renderResults() {
    const panel = $('#album-results');
    const result = visibleRows();
    const known = result.filter(r=>byId.has(r.spot)).length;
    $('[data-album="map"]').disabled = !known;
    const selected = filters.place;
    let html = '<div class="album-subhead">' +
      (selected ? '<button class="album-crumb" data-album="back-place">' + ic('back') + esc(name(selected)) + '</button>' : '') +
      '<span aria-live="polite">' + result.length + ' 张照片</span>' +
      (result.length ? '<button class="linkbtn" data-album="story">' + ic('album') + '做影集</button>' : '') +
      (result.length ? '<button class="linkbtn" data-album="play">' + ic('play') + '幻灯播放</button>' : '') +
      (selected && byId.has(selected) ? '<button class="linkbtn" data-id="' + esc(selected) + '">景区详情' + ic('chev') + '</button>' : '') + '</div>';
    if (!result.length) {
      html += '<div class="album-no-matches">' + ic(filters.mode==='liked'?'heart':'search') +
        '<p>' + (filters.mode==='liked'?'还没有符合条件的收藏。打开照片，点爱心即可收藏。':'没有匹配的照片，试试其他年份或关键词。') +
        '</p><button class="secondary" data-album="reset">查看全部照片</button></div>';
    } else {
      const byPlace = filters.mode==='places' && !selected;
      const groups = new Map();
      for (const photo of (byPlace ? result : result.slice(0,filters.limit))) {
        const key = byPlace ? photo.spot : AlbumData.day(photo).slice(0,7);
        if (!groups.has(key)) groups.set(key,[]);
        groups.get(key).push(photo);
      }
      if (byPlace) {
        html += '<div class="album-places">';
        for (const [id,list] of [...groups].slice(0,filters.limit)) {
          const cover = AlbumData.featured(list);
          html += '<button class="album-place" data-album="place" data-place="'+esc(id)+'">' + thumb(cover) +
            '<span><strong>'+esc(name(id))+'</strong><small>'+esc(locationFor(cover))+' · '+list.length+' 张</small></span></button>';
        }
        html += '</div>';
      } else {
        for (const [month,list] of groups) {
          html += '<h2 class="album-month">'+month.slice(0,4)+' 年 '+Number(month.slice(5))+' 月</h2>' +
            '<div class="album-grid">' + list.map(p=>card(p)).join('') + '</div>';
        }
      }
      if ((byPlace ? groups.size : result.length)>filters.limit) html += '<button class="morebtn" data-album="more">加载更多</button>';
    }
    panel.innerHTML = html;
    mountThumbs(panel);
  }

  function goAlbum(place='',keep=false) {
    if (!keep) reset();
    filters.place = place;
    view.footTab='album';
    setPage('foot');
    $('#foot-page').scrollTop=0;
  }

  let mapSet = new Map(), priorMap = null, priorCamera = null;
  function restorePosition(render) {
    if (priorMap && !render) return;
    if (render && priorCamera && !view.albumMap && !map.routePoints) {
      Object.assign(map,priorCamera);
      map.redraw();
    }
    priorCamera=null;
  }
  function leaveMap() {
    if (view.albumMap) Object.assign(view,priorMap || {...defaultFilters,province:'',city:'',selected:null});
    priorMap=null;mapSet.clear();pinCache.clear();
    $('#album-return').hidden=true;
    $('.map-area').classList.remove('album-map');
  }
  function mapThumb(spot) {
    const photos = mapSet.get(spot.id);
    return photos?.length ? '<span class="result-img">'+thumb(AlbumData.featured(photos))+'</span>' : '';
  }
  const pinCache = new Map();
  function refreshMapSet() {
    mapSet = new Map();
    for (const row of visibleRows()) {
      if (!byId.has(row.spot)) continue;
      if (!mapSet.has(row.spot)) mapSet.set(row.spot,[]);
      mapSet.get(row.spot).push(row);
    }
    view.footIds = new Set(mapSet.keys());
  }
  function showMap() {
    if (!map.routePoints && !map.autoFit) priorCamera={cx:map.cx,cy:map.cy,zoom:map.zoom,autoFit:false};
    priorMap=Object.fromEntries([...Object.keys(defaultFilters),'province','city','selected','tab','limit','near'].map(key=>[key,view[key]]));
    setPage('explore',false);
    Object.assign(view,defaultFilters,{albumMap:true});
    refreshMapSet();
    scope();
  }
  function pinImage(id) {
    if (pinCache.has(id)) return pinCache.get(id);
    pinCache.set(id,null);
    store.image(id,true).then(async blob=>{
      const img = new Image();
      const url = URL.createObjectURL(blob);
      try {
        img.src = url;
        await img.decode();
        if (!pinCache.has(id)) return;
        const crop = document.createElement('canvas');
        crop.width = crop.height = 92;
        const w=img.naturalWidth, h=img.naturalHeight, size=Math.min(w,h);
        crop.getContext('2d').drawImage(img,(w-size)/2,(h-size)/2,size,size,0,0,92,92);
        pinCache.set(id,crop);
        if (view.albumMap) map.redraw();
      } finally { URL.revokeObjectURL(url); }
    }).catch(()=>{});
    return null;
  }
  function drawPin(scene,cluster) {
    const {x,y,rows:spots} = cluster;
    const groups = spots.map(s=>mapSet.get(s.id)).filter(list=>list?.length);
    if (!groups.length) return false;
    const cover = AlbumData.featured(groups.map(AlbumData.featured));
    const total = groups.reduce((sum,list)=>sum+list.length,0);
    const img = pinImage(cover.id);
    const g = scene.g;
    g.save();
    g.translate(x,y);
    g.shadowColor='#173b2f48';
    g.shadowBlur=6;
    g.shadowOffsetY=2;
    g.fillStyle='#fffefa';
    g.beginPath();
    g.roundRect(-22,-23,44,44,9);
    g.fill();
    g.shadowColor='transparent';
    g.beginPath();
    g.moveTo(-6,20); g.lineTo(0,26); g.lineTo(6,20); g.fill();
    g.save();
    g.beginPath();
    g.roundRect(-19,-20,38,38,6);
    g.clip();
    if (img) g.drawImage(img,-19,-20,38,38);
    else {
      g.fillStyle='#48765e'; g.fillRect(-19,-20,38,38);
      scene.text('相册',0,0,11,'#fff',550,null);
    }
    g.restore();
    const value = total>999?'999+':String(total);
    const width = Math.max(18,value.length*7+8);
    g.fillStyle='#174c3c'; g.strokeStyle='#fffdf6'; g.lineWidth=1.5;
    g.beginPath(); g.roundRect(26-width,-28,width,18,9); g.fill(); g.stroke();
    scene.text(value,26-width/2,-19,11,'#fff',650,null);
    g.restore();
    const one = spots.length===1 ? spots[0] : null;
    scene.targets.push({x,y,r:25,one,rows:spots,photo:true,rect:[x-23,y-27,x+26,y+24],
      label:(one?one.displayName:spots.length+' 处景区')+' · '+total+' 张照片'});
    return true;
  }

  let sequence=[], current='', photoURL='', loadNumber=0, timer=0;
  const viewer = () => $('#photo-viewer');
  function releaseImage() {
    if (photoURL) URL.revokeObjectURL(photoURL);
    photoURL='';
  }
  function stop() {
    clearInterval(timer);
    timer=0;
    const control = $('#viewer-play');
    if (control) {
      control.innerHTML=ic('play');
      control.setAttribute('aria-label','幻灯播放');
    }
  }
  function play() {
    if (sequence.length<2) return;
    stop();
    $('#viewer-play').innerHTML=ic('pause');
    $('#viewer-play').setAttribute('aria-label','暂停播放');
    timer=setInterval(()=>{
      if (document.hidden || !viewer().open || $('#modal').open) return stop();
      turn(1);
    },4000);
  }
  function bindViewer() {
    const panel=viewer();
    panel.onclose=()=>{
      stop(); current=''; sequence=[]; loadNumber++;
      panel.innerHTML='';
      releaseImage();
    };
    panel.onkeydown=event=>{
      if ($('#modal').open) return;
      if (event.key==='ArrowLeft' || event.key==='ArrowRight') {
        event.preventDefault(); stop(); turn(event.key==='ArrowLeft'?-1:1);
      }
    };
    let point;
    panel.addEventListener('pointerdown',event=>{
      if (!event.target.closest('.viewer-stage') || event.target.closest('button') || panel.classList.contains('zoomed')) return;
      if (!event.isPrimary) { point=null; return; }
      point=[event.clientX,event.clientY];
    });
    panel.addEventListener('pointercancel',()=>point=null);
    panel.addEventListener('pointerup',event=>{
      if (!point) return;
      const dx=event.clientX-point[0],dy=event.clientY-point[1];
      point=null;
      if (Math.abs(dx)>45 && Math.abs(dx)>Math.abs(dy)*1.3) { stop(); turn(dx<0?1:-1); }
    });
    panel.ondblclick=event=>{ if (event.target.id==='viewer-photo') zoom(); };
    document.addEventListener('visibilitychange',()=>{ if (document.hidden) stop(); });
  }
  function zoom() {
    const panel=viewer();
    stop();
    const on = panel.classList.toggle('zoomed');
    $('#viewer-zoom').setAttribute('aria-label',on?'缩小照片':'放大照片');
    $('#viewer-zoom').innerHTML=ic(on?'minus':'plus');
    const stage = $('.viewer-stage');
    stage.scrollTop = (stage.scrollHeight-stage.clientHeight)/2;
    stage.scrollLeft = (stage.scrollWidth-stage.clientWidth)/2;
  }
  function openViewer(id,autoplay=false) {
    const row = store.index.get(id);
    if (!row || row.deleted) return;
    const list = view.page==='foot' && view.footTab==='album' ? visibleRows() : spotRows(row.spot);
    sequence = list.map(p=>p.id);
    if (!sequence.includes(id)) sequence = [id];
    current=id;
    const control=(action,icon,label,id='',hide=false)=>'<button class="viewer-btn" data-album="'+action+
      '" aria-label="'+label+'" title="'+label+'"'+(id?' id="'+id+'"':'')+(hide?' hidden':'')+'>'+ic(icon)+'</button>';
    const panel=viewer();
    panel.classList.remove('zoomed');
    panel.innerHTML='<div class="viewer-top">'+control('close','close','关闭照片')+
      '<span id="viewer-count" aria-live="polite"></span>'+control('slideshow','play','幻灯播放','viewer-play',sequence.length<2)+
      control('zoom','plus','放大照片','viewer-zoom')+control('download','save','下载查看副本')+'</div>'+
      '<div class="viewer-stage"><img id="viewer-photo" alt=""><p id="viewer-error" role="status"></p></div>'+
      '<div class="viewer-arrows">'+control('prev','back','上一张','',sequence.length<2)+
      control('next','chev','下一张','',sequence.length<2)+'</div>'+
      '<div class="viewer-info"><div><strong id="viewer-place"></strong><span id="viewer-date"></span></div>'+
      '<p id="viewer-caption"></p><div class="viewer-actions">'+
      '<button data-album="like">'+ic('heart')+'收藏</button><button data-album="cover">'+ic('album')+'设为封面</button>'+
      '<button data-album="edit">'+ic('pencil')+'编辑</button><button data-album="delete">'+ic('trash')+'删除</button></div></div>';
    if (!panel.open) panel.showModal();
    displayCurrent();
    if (autoplay) play();
  }
  function refreshViewer() {
    const index = sequence.indexOf(current);
    sequence = sequence.filter(id=>store.index.has(id) && !store.index.get(id).deleted);
    if (!sequence.length) return viewer().close();
    if (!sequence.includes(current)) {
      current=sequence[Math.min(index,sequence.length-1)];
      displayCurrent();
      return;
    }
    const row = store.index.get(current);
    if (sequence.length<2) stop();
    viewer().querySelectorAll('.viewer-arrows button,#viewer-play').forEach(btn=>btn.hidden=sequence.length<2);
    $('#viewer-count').textContent=(sequence.indexOf(current)+1)+' / '+sequence.length;
    $('#viewer-place').textContent=name(row.spot);
    $('#viewer-date').textContent=displayDate(row);
    $('#viewer-caption').textContent=row.caption;
    $('#viewer-photo').alt = row.caption || name(row.spot);
    const liked = $('#photo-viewer [data-album=like]');
    liked.setAttribute('aria-pressed',row.liked);
    liked.innerHTML=ic('heart')+(row.liked?'已收藏':'收藏');
    const isCover = AlbumData.featured(group(row.spot))?.id===row.id;
    const cover = $('#photo-viewer [data-album=cover]');
    cover.setAttribute('aria-pressed',isCover);
    cover.innerHTML=ic('album')+(isCover?'景区封面':'设为封面');
    cover.disabled=isCover;
  }
  async function displayCurrent() {
    const token=++loadNumber;
    const panel=viewer();
    if (panel.classList.contains('zoomed')) zoom();
    refreshViewer();
    const img=$('#viewer-photo'), status=$('#viewer-error');
    img.removeAttribute('src');
    status.textContent='';
    releaseImage();
    try {
      const file=await store.image(current);
      if (token!==loadNumber || !panel.open) return;
      photoURL=URL.createObjectURL(file);
      img.src=photoURL;
      await img.decode();
    } catch { if (token===loadNumber) status.textContent='照片未能载入，请从相册备份恢复。'; }
  }
  function turn(delta) {
    if (sequence.length<2) return;
    current=sequence[(sequence.indexOf(current)+delta+sequence.length)%sequence.length];
    displayCurrent();
  }
  function confirmDelete(row) {
    openModal('删除这张照片？','<p class="modal-copy">将从本机相册移除这张照片。设备原图和景区足迹都会保留。</p>'+
      '<p class="smallnote">若已同步，下次手动同步会移除私有仓库中的当前副本，提交历史可能仍保留旧照片。</p>'+
      '<p class="smallnote" id="photo-delete-status" role="status"></p><div class="modal-actions">'+
      '<button class="secondary" data-action="modal-close">取消</button><button class="primary album-danger" id="delete-photo-confirm">确认删除</button></div>');
    const button=$('#delete-photo-confirm'), status=$('#photo-delete-status');
    button.onclick=async()=>{
      button.disabled=true;
      try { await store.edit(row,{deleted:true}); if (button.isConnected) $('#modal').close(); }
      catch(e) { status.textContent=errorText(e);button.disabled=false; }
    };
  }

  async function handle(button) {
    const action=button.dataset.album;
    const id=button.dataset.place || '';
    const row=current && store?.index.get(current);
    if (action!=='slideshow' && viewer().open) stop();
    try {
      switch (action) {
        case 'all': case 'reset': return goAlbum();
        case 'place': return goAlbum(id,view.page==='foot' && view.footTab==='album');
        case 'back-place': return goAlbum('',true);
        case 'map': return showMap();
        case 'return': return goAlbum(filters.place,true);
        case 'mode':
          filters.mode=button.dataset.mode;
          if (filters.mode==='places') filters.place='';
          filters.limit=48;
          return renderFoot();
        case 'more': filters.limit+=48; return renderResults();
        case 'open': return openViewer(button.dataset.photo);
        case 'play': return openViewer(visibleRows()[0]?.id,true);
        case 'prev': return turn(-1);
        case 'next': return turn(1);
        case 'slideshow': return timer ? stop() : play();
        case 'zoom': return zoom();
        case 'close': return viewer().close();
        case 'like': if (row) await store.edit(row,{liked:!row.liked}); return;
        case 'cover':
          if (row) {
            const cover = Math.max(Date.now(),(AlbumData.featured(group(row.spot))?.cover || 0)+1);
            await store.edit(row,{cover});
          }
          return;
        case 'delete': if (row) confirmDelete(row); return;
        case 'download': {
          if (!row || !photoURL) return;
          const a=document.createElement('a');
          a.href=photoURL;
          a.download=name(row.spot)+'-'+AlbumData.day(row)+'-'+row.id.slice(0,6)+'.jpg';
          a.click();
          return;
        }
      }
      if (issue || !ready) throw Error(issue || '相册正在载入，请稍候。');
      if (action==='add' || action==='edit' || action==='backup' || action==='story') {
        button.disabled=true;
        try { await activate(action); }
        finally { button.disabled=false; }
        if (!button.isConnected || button.closest('dialog:not([open])')) return;
        const api={store,bytes,visibleRows,errorText,name,reset,goAlbum,thumb,mountThumbs,displayDate,
          loadCloud:()=>loadTool('cloud')};
        if (action==='story') return AlbumForms.story(api);
        if (action==='add') return AlbumForms.add(api,byId.get(id));
        if (action==='edit' && row) return AlbumForms.edit(api,row);
        if (action==='backup') return AlbumForms.backup(api);
      }
    } catch (error) {
      if (viewer().open) $('#viewer-error').textContent=errorText(error);
      else if ($('#modal').open) openModal('相册暂不可用','<p class="modal-copy">'+esc(errorText(error))+'</p>');
      else toast(errorText(error));
    }
  }
  return {start,tab,strip,spotPanel,mountThumbs,badge,reset,render,handle,drawPin,leaveMap,mapThumb,restorePosition};
})();
