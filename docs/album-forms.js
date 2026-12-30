'use strict';

const AlbumForms = (() => {
  const fileLimit = 24;
  function localDay() {
    const now = new Date();
    return new Date(now.getTime()-now.getTimezoneOffset()*60000).toISOString().slice(0,10);
  }
  function scopeGuard(root) {
    const timer = new AbortController();
    const close = () => { timer.abort(); observer.disconnect(); };
    const observer = new MutationObserver(()=>{ if (!root.isConnected || !$('#modal').open) close(); });
    observer.observe($('#modal'),{attributes:true,attributeFilter:['open'],childList:true,subtree:true});
    return timer.signal;
  }
  function picker(panel,initial,onSelect) {
    let chosen=initial;
    const defaultList = catalog.filter(s=>marks[s.id]?.visited || tripIds.includes(s.id));
    const suggestions = [...new Set([...defaultList,...catalog.slice(0,5)])];
    function draw() {
      if (chosen) {
        panel.innerHTML='<div class="photo-chosen">'+ic('pin')+'<span><strong>'+esc(chosen.displayName)+'</strong>'+
          '<small>'+esc(locationText(chosen))+'</small></span><button type="button" class="linkbtn">更换景区</button></div>';
        panel.querySelector('button').onclick = () => {
          const before = chosen;
          chosen=null;draw();onSelect(null);
          const restore = document.createElement('button');
          restore.type='button'; restore.className='linkbtn';restore.textContent='保留原景区';
          restore.onclick=()=>{chosen=before;draw();onSelect(chosen);};
          panel.append(restore);
          panel.querySelector('input').focus();
        };
        return;
      }
      panel.innerHTML = '<label class="search-wrap">'+ic('search')+
        '<input id="photo-spot-search" type="search" autocomplete="off" placeholder="先选择景区，搜索名称或城市" aria-label="选择照片所属景区"></label>'+
        '<div id="photo-spot-list"></div>';
      const list = $('#photo-spot-list'), input = $('#photo-spot-search');
      function results() {
        const terms=AtlasExplore.words(input.value);
        const spots = terms.length ? catalog.filter(s=>AtlasExplore.matches(s,terms)).sort((a,b)=>AtlasExplore.rank(a,terms)-AtlasExplore.rank(b,terms)) : suggestions;
        list.innerHTML=spots.slice(0,30).map(spot=>'<button type="button" data-choose-spot="'+esc(spot.id)+'">'+
          '<span>'+esc(spot.displayName)+'</span><small>'+esc(spot.city)+' · '+spot.level+'A</small>'+ic('chev')+'</button>').join('') ||
          '<p class="smallnote">没找到这个景区，请试试其他名称。</p>';
        list.scrollTop=0;
      }
      input.oninput=results;
      input.onkeydown=e=>{
        if (e.key==='Enter' && !e.isComposing) { e.preventDefault(); list.querySelector('button')?.click(); }
      };
      list.onclick=e=>{
        const btn=e.target.closest('[data-choose-spot]');
        if (!btn) return;
        chosen=byId.get(btn.dataset.chooseSpot);
        draw();onSelect(chosen);
      };
      results();
    }
    draw();
  }
  function dateField(value,attr='') {
    return '<input type="date" aria-label="拍摄日期" max="'+localDay()+'" value="'+esc(value)+'" '+attr+'>';
  }

  function add(api,initial) {
    const store=api.store, pending=new Map();
    let place=initial, busy=false;
    openModal('添加照片',
      '<form id="photo-add"><div id="photo-place"></div>'+
      '<div id="photo-drop"><input type="file" id="photo-files" accept="image/*,.heic,.heif,.avif" multiple hidden>'+
      '<button type="button" id="photo-choose">'+ic('upload')+'<strong>选择照片</strong>'+
      '<small>一次可选 '+fileLimit+' 张，也可以拖放到这里</small></button></div>'+
      '<p class="smallnote photo-hint">在本机保存压缩副本，最长边 2048 像素。尝试读取 JPEG 拍摄日期，不保留文件名和 GPS。请另存原图。</p>'+
      '<p id="photo-prepare" class="album-status" role="status"></p><progress id="photo-progress" aria-label="处理照片" hidden></progress>'+
      '<div id="photo-batch-date" hidden><label>统一日期'+dateField('','id="batch-day"')+'</label>'+
      '<button type="button" class="linkbtn" id="batch-apply">应用到全部</button></div>'+
      '<div id="photo-drafts"></div><label class="also-visited" hidden><input type="checkbox" id="photo-visited">同时将这个景区标记为「去过」</label>'+
      '<div class="modal-actions album-form-actions"><button class="secondary" type="button" data-action="modal-close">取消</button>'+
      '<button type="submit" id="photo-save" class="primary" disabled>保存照片</button></div></form>');
    const form=$('#photo-add'), signal=scopeGuard(form);
    const queue=$('#photo-drafts'),status=$('#photo-prepare'), progress=$('#photo-progress');
    const files=$('#photo-files'), choose=$('#photo-choose'), drop=$('#photo-drop'), save=$('#photo-save');
    const day=$('#batch-day'), batch=$('#photo-batch-date'), visited=$('#photo-visited');
    function count() {
      save.disabled=busy || !place || !pending.size;
      save.textContent=pending.size?'保存 '+pending.size+' 张照片':'保存照片';
      choose.disabled=busy || pending.size>=fileLimit;
      choose.querySelector('strong').textContent=pending.size?'继续选择':'选择照片';
      choose.querySelector('small').textContent=pending.size?'还可选 '+(fileLimit-pending.size)+' 张':'一次可选 '+fileLimit+' 张，也可以拖放到这里';
      visited.parentElement.hidden=!place || !!marks[place.id]?.visited;
      batch.hidden=pending.size<2;
    }
    picker($('#photo-place'),place,spot=>{place=spot;visited.checked=false;count();});
    function append(item) {
      const div=document.createElement('div');
      div.className='photo-draft';
      const url=URL.createObjectURL(item.thumb);
      const date=item.date<=localDay()?item.date:'';
      div.innerHTML='<img alt="照片预览" src="'+url+'"><div><label class="draft-date">'+dateField(date)+
        '<button type="button" class="iconbutton" aria-label="移除这张照片">'+ic('close')+'</button></label>'+
        '<input type="text" autocomplete="off" maxlength="'+AlbumData.captionLimit+'" aria-label="照片说明" placeholder="给这张照片写句话（选填）"></div>';
      const draft={item,url,day:div.querySelector('[type=date]'),caption:div.querySelector('[type=text]')};
      pending.set(item.id,draft);
      div.querySelector('button').onclick=()=>{
        URL.revokeObjectURL(url);pending.delete(item.id);div.remove();count();
        if (!busy) status.textContent=pending.size?'待保存 '+pending.size+' 张。':'';
      };
      queue.append(div);
    }
    async function process(list) {
      if (!list.length || busy) return;
      if (list.length+pending.size>fileLimit) {
        status.textContent='本次最多保存 '+fileLimit+' 张，请分批选择。';
        return;
      }
      busy=true;count();progress.hidden=false;progress.max=list.length;progress.value=0;
      let skipped=0,invalid=0,added=0,reason='';
      for (const [i,file] of list.entries()) {
        if (signal.aborted) return;
        status.textContent='正在处理 '+(i+1)+' / '+list.length;
        try {
          const item=await AlbumMedia.prepare(file,signal);
          if (signal.aborted) return;
          const exists=store.index.get(item.id);
          if ((exists && !exists.deleted) || pending.has(item.id)) skipped++;
          else { append(item); added++; }
        } catch(e) { invalid++; reason=api.errorText(e); }
        progress.value=i+1;
      }
      if (signal.aborted) return;
      progress.hidden=true;
      busy=false;count();
      status.textContent=[added?'已选 '+added+' 张':'',skipped?'跳过 '+skipped+' 张重复照片':'',
        invalid?invalid+' 张未能添加。'+reason:'',pending.size && !place?'请先选择所属景区。':''].filter(Boolean).join(' · ');
    }
    signal.addEventListener('abort',()=>{for (const draft of pending.values()) URL.revokeObjectURL(draft.url);});
    choose.onclick=()=>files.click();
    files.onchange=()=>{const list=Array.from(files.files); files.value='';process(list);};
    drop.ondragover=e=>{e.preventDefault(); drop.classList.add('over');};
    drop.ondragleave=()=>drop.classList.remove('over');
    drop.ondrop=e=>{e.preventDefault();drop.classList.remove('over');process(Array.from(e.dataTransfer.files));};
    $('#batch-apply').onclick=()=>{
      if (!day.value || !day.reportValidity()) { day.focus(); return; }
      for (const draft of pending.values()) draft.day.value=day.value;
      status.textContent='已统一为 '+day.value+'，可单独调整。';
    };
    form.onsubmit=async e=>{
      e.preventDefault();
      if (!pending.size || !place || busy) return;
      busy=true;count();
      const chosen=place, mark=!visited.parentElement.hidden && visited.checked;
      const seen=Date.now();
      const items=[...pending.values()].map(({item,day,caption},index)=>{
        const {id,width,height,size,full,thumb}=item;
        const row={id,width,height,size,spot:chosen.id,added:seen-index,cover:0,liked:false,
          caption:caption.value.trim(),date:day.value,writer:store.writer,changed:seen};
        return {row,full,thumb};
      });
      status.textContent='正在保存到本机…';
      try {
        const added=await store.add(items);
        let message=added.length?'已保存 '+added.length+' 张照片':'这些照片已在本机相册中';
        if (added.length && mark) {
          try { await recordStore.edit(chosen.id,'visited',true);cloudSync.schedule(900,true); }
          catch { message+='，到访标记未保存'; }
        }
        if (signal.aborted) return;
        $('#modal').close();
        if (view.page==='foot' && view.footTab==='album' && added.length &&
            !api.visibleRows().some(p=>added.includes(p.id))) api.goAlbum();
        toast(message);
      } catch (e) { status.textContent=api.errorText(e);busy=false;count(); }
    };
    count();
  }
  function edit(api,row) {
    let place=byId.get(row.spot);
    openModal('编辑照片','<form id="photo-edit"><div id="photo-place"></div>'+
      '<label class="form-field">拍摄日期（选填）'+dateField(row.date,'id="edit-photo-date"')+'</label>'+
      '<label class="form-field">照片说明<textarea id="edit-photo-caption" rows="4" maxlength="'+AlbumData.captionLimit+'"></textarea></label>'+
      '<p class="smallnote">更换景区不会修改原有足迹。</p><p class="album-status" id="edit-photo-status" role="status"></p>'+
      '<div class="modal-actions"><button class="secondary" type="button" data-action="modal-close">取消</button>'+
      '<button class="primary" id="edit-photo-save" type="submit">保存修改</button></div></form>');
    const form=$('#photo-edit'), save=$('#edit-photo-save'), date=$('#edit-photo-date'), caption=$('#edit-photo-caption'), status=$('#edit-photo-status');
    save.disabled=!place;
    picker($('#photo-place'),place,s=>{place=s;save.disabled=!s;});
    caption.value=row.caption;
    form.onsubmit=async event=>{
      event.preventDefault();
      if (!place) return;
      save.disabled=true;
      try {
        await api.store.edit(row,{spot:place.id,date:date.value,caption:caption.value.trim(),cover:row.spot===place.id?row.cover:0});
        if (form.isConnected) $('#modal').close();
      } catch(e){status.textContent=api.errorText(e);save.disabled=false;}
    };
  }

  function backup(api) {
    const linked=cloudSync?.api;
    const store=api.store;
    const all=store.rows;
    const current=view.page==='foot' && view.footTab==='album' ? api.visibleRows() : all;
    const filtered=current.length<all.length;
    const total=api.bytes(all.reduce((n,p)=>n+p.size,0));
    const github=linked ? '<p class="modal-copy">'+esc(linked.owner+'/'+linked.repo)+'</p>'+
      '<p class="smallnote">先对比本机与私有仓库的完整相册。确认后才传输照片，不受当前筛选影响。</p>'+
      '<button id="album-check" class="secondary" type="button">检查同步内容</button>' :
      '<p class="smallnote">如需跨设备同步，先在「备份与同步」连接自己的 GitHub 私有仓库，再回到这里手动同步照片。</p>'+
      '<button class="linkbtn" data-action="data">连接私有仓库'+ic('chev')+'</button>';
    openModal('相册备份与同步','<div id="album-backup">'+
      '<p class="modal-copy">本机共 '+all.length+' 张照片 · '+total+'</p>'+
      '<h3 class="info-title">'+ic('album')+'单文件相册</h3><p class="smallnote">相册 HTML 可离线打开，也可导入另一台设备。含压缩照片、景区、日期、说明和收藏，拿到文件的人都能查看。清理浏览器数据前请先备份。</p>'+
      (filtered?'<label class="album-range">导出范围<select id="album-export-range"><option value="current">当前筛选 · '+current.length+
        ' 张</option><option value="all">全部照片 · '+all.length+' 张</option></select></label>':'')+
      '<div class="data-actions"><button id="album-export" class="primary"'+(all.length?'':' disabled')+'>'+ic('save')+'导出相册 HTML</button>'+
      '<button id="album-import" class="secondary">'+ic('upload')+'导入相册 HTML</button>'+
      '<input type="file" hidden accept=".html,text/html" id="album-import-file"></div>'+
      '<p class="smallnote">导入只补充本机缺少的照片，保留已有照片的说明和设置。足迹与行程请另行<button type="button" class="linkbtn" data-action="data">备份 JSON</button>。</p>'+
      '<hr class="spacerline"><h3 class="info-title">'+ic('cloud')+'私有仓库同步</h3>'+github+
      '<div id="album-feedback"><p id="album-progress-text" class="album-status" role="status"></p>'+
      '<progress id="album-progress" aria-label="相册处理进度" hidden></progress><div id="album-next"></div></div></div>');
    const root=$('#album-backup'), signal=scopeGuard(root);
    const status=$('#album-progress-text'), progress=$('#album-progress'), next=$('#album-next');
    const range=$('#album-export-range'), input=$('#album-import-file'), importBtn=$('#album-import');
    const exp=$('#album-export'), check=$('#album-check');
    const checkRange=()=>{exp.disabled=range?.value==='current' ? !current.length : !all.length;};
    checkRange();
    let url='',locked=false;
    const say=(message,completed=0,count=0)=>{
      progress.hidden=!count;
      if (count) {progress.max=count;progress.value=completed;}
      status.textContent=message+(count?' · '+completed+' / '+count:'');
    };
    const show=()=>{ if (root.isConnected) $('#album-feedback').scrollIntoView({block:'nearest'}); };
    const clean=()=>{ if (url) URL.revokeObjectURL(url);url=''; };
    signal.addEventListener('abort',()=>{ if (url) setTimeout(clean,30000); });
    const run=async job=>{
      if (locked || signal.aborted) return;
      locked=true;
      next.innerHTML='';clean();
      for (const button of [exp,importBtn,range,check]) if (button) button.disabled=true;
      try { await job(); }
      catch (e) {
        if (!signal.aborted) {say(api.errorText(e));next.innerHTML='';}
      } finally {
        locked=false;
        for (const button of [exp,importBtn,range,check]) if (button) button.disabled=false;
        checkRange();
        if (!signal.aborted) show();
      }
    };
    function summary(title,html,label,job) {
      say(title);
      next.innerHTML=html+'<div class="modal-actions"><button data-action="modal-close" class="secondary">取消</button>'+
        '<button id="album-confirm" class="primary">'+label+'</button></div>';
      $('#album-confirm').onclick=()=>run(job);
    }
    function finish(message) {
      if (signal.aborted || !root.isConnected) return;
      $('#modal').close();
      if (view.page==='foot' && view.footTab==='album') api.goAlbum();
      toast(message);
    }
    if (range) range.onchange=()=>{next.innerHTML='';clean();say('');checkRange();};
    exp.onclick=()=>run(async()=>{
      const subset=range?.value==='current'?current:all;
      say('正在打包相册…');show();
      const blob=await AlbumArchive.build(store,subset,api.name,signal,(i,n)=>say('正在打包相册',i,n));
      if (signal.aborted) return;
      url=URL.createObjectURL(blob);
      say('已准备好 '+subset.length+' 张照片 · '+api.bytes(blob.size));
      const link=document.createElement('a');
      link.id='album-save-html';link.href=url;link.download='山河图志·旅行相册-'+localDay()+'.html';
      link.className='primary';link.textContent='保存相册 HTML';next.append(link);link.focus();
    });
    importBtn.onclick=()=>input.click();
    input.onchange=()=>{
      const file=input.files[0];input.value='';
      if (!file) return;
      run(async()=>{
        say('正在检查相册…');show();
        const parts=await AlbumArchive.inspect(file);
        if (signal.aborted) return;
        const missing=parts.filter(p=>!store.index.has(p.row.id)||store.index.get(p.row.id).deleted);
        if (!missing.length) return say('这 '+parts.length+' 张照片均已在本机相册中。');
        summary('将导入 '+missing.length+' 张，跳过 '+(parts.length-missing.length)+' 张重复照片。','',
          '确认导入',async()=>{
            const items=await AlbumArchive.read(file,missing,signal,(i,n)=>say('正在校验照片',i,n));
            if (signal.aborted) return;
            const added=await store.add(items,true);
            finish('已导入 '+added.length+' 张照片');
          });
      });
    };
    if (check) check.onclick=()=>run(async()=>{
      say('正在检查私有仓库，请稍候…');show();
      await api.loadCloud();
      if (signal.aborted) return;
      const session=new AlbumCloud.Session(linked,store,signal,()=>cloudSync.api===linked);
      const plan=await session.inspect();
      if (signal.aborted) return;
      if (!plan.pull && !plan.push) return say('两端相册已一致，无需同步。');
      const count=list=>list.length+' 张'+(list.length?' · '+api.bytes(list.reduce((total,id)=>total+plan.merged.get(id).size,0)):'');
      const line=(label,value)=>'<div><dt>'+label+'</dt><dd>'+value+'</dd></div>';
      const changes='<dl class="album-plan">'+line('上传至私有仓库',count(plan.upload))+line('下载至本机',count(plan.download))+
        line('更新照片信息','本机 '+plan.editLocal+' 张，仓库 '+plan.editRemote+' 张')+
        line('从当前相册移除','本机 '+plan.removeLocal.length+' 张，仓库 '+plan.removeRemote.length+' 张')+'</dl>'+
        '<p class="smallnote">同一张照片采用较新的修改。照片和说明会保存在私有仓库，删除后的历史版本仍可能可见。</p>';
      summary('确认同步全部相册到 '+linked.owner+'/'+linked.repo+'？',changes,'确认同步',async()=>{
        say('正在同步…');
        await session.confirm((label,done,count)=>say(label,done,count));
        finish('相册已同步 · 共 '+store.rows.length+' 张');
      });
    });
  }
  function story(api) {
    const all=api.store.rows, initial=api.visibleRows(), specific=initial.length<all.length;
    const picked=[];
    let limit=36, url='', busy=false;
    openModal('制作旅行影集','<div id="story-maker">'+
      '<section id="story-select"><p class="smallnote">依次点选照片。第一张将用作封面，下一步可以调整顺序。</p>'+
      '<div class="story-filters"><label class="search-wrap">'+ic('search')+
      '<input type="search" id="story-query" placeholder="搜索景区、日期或说明" aria-label="搜索影集照片"></label>'+
      (specific?'<select aria-label="挑选范围" id="story-scope"><option value="current">当前筛选</option><option value="all">所有照片</option></select>':'')+'</div>'+
      '<div id="story-options"></div><div class="story-nav">'+
      '<span id="story-total" role="status"></span><button class="linkbtn" id="story-clear">清空选择</button>'+
      '<button id="story-next" class="primary">下一步'+ic('chev')+'</button></div></section>'+
      '<section id="story-editor" hidden><label class="form-field">影集标题<input id="story-title" type="text" autocomplete="off" maxlength="40" placeholder="旅行影集"></label>'+
      '<label class="form-field">扉页寄语（选填）<textarea id="story-note" maxlength="200" rows="2" placeholder="把这段旅程送给……"></textarea></label>'+
      '<div id="story-order"></div><div class="story-meta">'+
      '<label><input type="checkbox" id="story-dates">附拍摄日期</label><label><input type="checkbox" id="story-captions">附照片说明</label></div>'+
      '<p class="smallnote">影集含所选照片和景区名，收到文件的人都能看。若要换设备恢复照片，请用「相册备份」。</p>'+
      '<p role="status" id="story-progress" class="album-status"></p><div class="story-nav">'+
      '<button id="story-back" class="linkbtn">'+ic('back')+'重新选片</button>'+
      '<button id="story-build" class="primary">生成影集</button>'+
      '<a class="primary" id="story-save" hidden>保存影集 HTML</a></div></section></div>');
    const root=$('#story-maker'), signal=scopeGuard(root), query=$('#story-query'), scope=$('#story-scope');
    const select=$('#story-select'), editor=$('#story-editor'), options=$('#story-options'), order=$('#story-order');
    const next=$('#story-next'), clear=$('#story-clear'), title=$('#story-title'), note=$('#story-note');
    const back=$('#story-back'), build=$('#story-build'), save=$('#story-save'), status=$('#story-progress');
    const dates=$('#story-dates'), captions=$('#story-captions');
    signal.addEventListener('abort',()=>{ if (url) setTimeout(()=>URL.revokeObjectURL(url),30000); });
    function resetLink() {
      if (url) URL.revokeObjectURL(url);
      url=''; save.hidden=true; save.removeAttribute('href');
      build.hidden=false;status.textContent='';
    }
    function mark() {
      const positions=new Map(picked.map((p,i)=>[p.id,i+1]));
      for (const item of options.querySelectorAll('[data-story-photo]')) {
        const position=positions.get(item.dataset.storyPhoto);
        item.setAttribute('aria-pressed',Boolean(position));
        item.querySelector('b').textContent=position || '';
      }
      $('#story-total').textContent='已选 '+picked.length+' 张';
      next.disabled=clear.disabled=!picked.length;
    }
    const lookup=new Map(all.map(p=>[p.id,p]));
    function grid(keep=false) {
      const terms=AtlasExplore.words(query.value);
      const list=scope?.value==='all'?all:initial;
      const matches=list.filter(p=>{
        const text=(byId.get(p.spot)?.searchable||'')+' '+p.caption.normalize('NFKC').toLowerCase()+' '+AlbumData.day(p);
        return terms.every(term=>text.includes(term));
      });
      const scroll=keep?options.scrollTop:0;
      options.innerHTML=matches.slice(0,limit).map(p=>
        '<button data-story-photo="'+p.id+'" aria-label="'+esc(api.name(p.spot)+' '+api.displayDate(p)+' '+p.caption)+'">'+
        api.thumb(p)+'<b></b><span>'+esc(api.name(p.spot))+'</span></button>').join('') ||
        '<p class="smallnote">没有匹配的照片。</p>';
      if (matches.length>limit) options.insertAdjacentHTML('beforeend','<button id="story-more" class="linkbtn">加载更多照片</button>');
      mark();api.mountThumbs(options);options.scrollTop=scroll;
    }
    function reorder(focus) {
      const scroll=order.scrollTop;
      order.innerHTML=picked.map((p,i)=>'<div class="story-item">'+api.thumb(p)+
        '<span><strong>'+esc(api.name(p.spot))+'</strong><small>'+ (i?'第 '+(i+1)+' 张':'封面')+' · '+esc(api.displayDate(p))+'</small></span>'+
        '<button class="iconbutton" data-story-index="'+i+'" data-step="-1" aria-label="上移第 '+(i+1)+' 张"'+(!i?' disabled':'')+'>'+ic('up')+'</button>'+
        '<button class="iconbutton" data-story-index="'+i+'" data-step="1" aria-label="下移第 '+(i+1)+' 张"'+(i===picked.length-1?' disabled':'')+'>'+ic('down')+'</button></div>').join('');
      api.mountThumbs(order);order.scrollTop=scroll;
      if (focus!==undefined) order.children[focus]?.querySelector('button:not(:disabled)')?.focus();
    }
    options.onclick=e=>{
      if (e.target.closest('#story-more')) {limit+=36;grid(true);return;}
      const btn=e.target.closest('[data-story-photo]');
      if (!btn) return;
      const p=lookup.get(btn.dataset.storyPhoto), i=picked.indexOf(p);
      if (i===-1) picked.push(p); else picked.splice(i,1);
      mark();
    };
    query.oninput=()=>{limit=36;grid();};
    if (scope) scope.onchange=query.oninput;
    clear.onclick=()=>{picked.length=0;mark();};
    next.onclick=()=>{
      if (!picked.length) return;
      select.hidden=true; editor.hidden=false; resetLink();
      if (!title.value) title.value=new Set(picked.map(p=>p.spot)).size===1?api.name(picked[0].spot).slice(0,40):'旅行影集';
      reorder();$('#modal').scrollTop=0;
    };
    back.onclick=()=>{resetLink();select.hidden=false;editor.hidden=true;mark();$('#modal').scrollTop=0;};
    order.onclick=e=>{
      const btn=e.target.closest('[data-story-index]');
      if (!btn || busy) return;
      const i=Number(btn.dataset.storyIndex),j=i+Number(btn.dataset.step);
      if (!picked[j]) return;
      [picked[i],picked[j]]=[picked[j],picked[i]];
      resetLink();reorder(j);
    };
    editor.oninput=resetLink;
    build.onclick=async()=>{
      if (busy || !picked.length) return;
      const changes={title:title.value,note:note.value,dates:dates.checked,captions:captions.checked};
      busy=true;
      editor.inert=true;
      status.textContent='正在生成影集…';
      try {
        const file=await AlbumArchive.build(api.store,picked,api.name,signal,(i,n)=>{
          status.textContent='正在生成影集 · '+i+' / '+n;
        },changes);
        if (signal.aborted) return;
        url=URL.createObjectURL(file);
        save.href=url;
        const label=(title.value.trim()||'旅行影集').replace(/[\\/:*?"<>|\x00-\x1f]/g,'-');
        save.download='山河图志·旅行影集-'+label+'.html';
        status.textContent='影集已生成 · '+picked.length+' 张 · '+api.bytes(file.size)+'。保存后即可离线打开。';
        build.hidden=true;save.hidden=false;
      } catch(e){status.textContent=api.errorText(e);}
      finally {busy=false;editor.inert=false;}
      if (!signal.aborted) {
        status.scrollIntoView({block:'nearest'});
        if (url) save.focus();
      }
    };
    grid();
  }

  return {add,edit,backup,story};
})();
