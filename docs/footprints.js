const footState = {search:'', province:'', limit:48};
const footLabels = {visited:'去过', want:'想去', six:'个人 6A', journal:'手记'};

function footMatch(spot, tab) {
  const mark = marks[spot.id];
  return tab === 'six' ? AtlasSix.includes(mark) : Boolean(mark?.[tab]);
}

function switchFootTab(tab) {
  view.footTab = tab;
  Object.assign(footState,{search:'',province:'',limit:48});
  $('#foot-page').scrollTop = 0;
  if (tab === 'album') PhotoAlbum.reset();
  renderFoot();
}

function renderFoot() {
  const panel = $('#foot-page');
  const active = document.activeElement;
  const restoreInput = active?.id === 'foot-search';
  const cursor = restoreInput ? active.selectionStart : 0;
  const visited = catalog.filter(spot => footMatch(spot,'visited'));
  const provinces = new Set(visited.map(s=>s.provinceCode));
  const counts = {};
  for (const tab of Object.keys(footLabels)) counts[tab] = catalog.filter(s=>footMatch(s,tab)).length;
  const stats = [[visited.length,'去过的景区'],[provinces.size,'到访省区'],[counts.want,'想去的景区'],[counts.six,'个人 6A']];
  const places = regions.filter(p => catalog.some(s => s.provinceCode === p.code && footMatch(s,view.footTab)));
  const statsHtml = stats.map(([count,label]) => '<span><b>' + fmt(count) + '</b>' + label + '</span>').join('');
  const tabs = Object.entries(footLabels).map(([key,name]) =>
    '<button data-foot="' + key + '" class="' + (view.footTab===key?'active':'') + '" aria-pressed="' +
    (view.footTab===key) + '">' + name + ' <span>' + fmt(counts[key]) + '</span></button>').join('');
  const allTabs = '<div class="foot-tabs with-album">' + tabs + PhotoAlbum.tab() + '</div>';
  if (view.footTab==='album') return PhotoAlbum.render(panel,allTabs);
  const filterBar = '<div class="foot-filter"><label class="search-wrap">' + ic('search') +
    '<input type="search" id="foot-search" placeholder="搜索景区、城市或手记" aria-label="搜索我的足迹"></label>' +
    '<select id="foot-province" aria-label="按省份查看足迹"><option value="">全部省份</option>' +
    places.map(p => '<option value="' + p.code + '">' + esc(p.short || p.name) + '</option>').join('') +
    '</select><button class="secondary" data-action="foot-map">' + ic('map') + '在地图看</button></div>';
  panel.innerHTML =
    '<div class="foot-hero"><div><h1>我的足迹</h1><button data-action="foot-provinces">查看各省进度 ' + ic('chev') +
    '</button></div><div class="foot-stats">' + statsHtml + '</div></div>' +
    '<div class="foot-tools"><button class="primary" data-action="foot-batch">' + ic('plus') + '批量标记</button>' +
    '<button class="six-import-button" data-action="six-rate">' + ic('star') + '手动评 6A</button>' +
    '<button class="secondary" data-action="data">' + ic('layers') + '备份与同步</button>' +
    '<span class="smallnote" data-sync-message>' + esc(cloudSync?.message || '仅保存在此设备') + '</span></div>' +
    allTabs +
    (counts[view.footTab] ? filterBar : '') + '<div id="foot-rows"></div>';
  $('.foot-hero').style.backgroundImage = 'linear-gradient(95deg,rgba(17,58,46,.96),rgba(25,66,51,.76)),url("' + asset('assets/lijiver.jpg') + '")';
  if ($('#foot-search')) {
    const input = $('#foot-search');
    input.value = footState.search;
    if (restoreInput) {
      input.focus({preventScroll:true});
      input.setSelectionRange(cursor,cursor);
    }
    input.oninput = () => {
      footState.search = input.value;
      footState.limit = 48;
      renderFootRows();
    };
    if (!places.some(p=>p.code===footState.province)) footState.province = '';
    $('#foot-province').value = footState.province;
    $('#foot-province').onchange = event => {
      footState.province = event.target.value;
      footState.limit = 48;
      renderFootRows();
    };
  }
  renderFootRows();
}

function footResults() {
  const terms = AtlasExplore.words(footState.search);
  function modified(spot) {
    const rec = recordStore.state.spots[spot.id];
    if (view.footTab === 'six') return Math.max(rec.sixAI?.t || 0, rec.sixSeed?.t || 0);
    return rec[view.footTab]?.t || 0;
  }
  return catalog.filter(spot => {
    if (!footMatch(spot,view.footTab) || (footState.province && spot.provinceCode !== footState.province)) return false;
    const note = marks[spot.id].journal?.note.toLowerCase() || '';
    return terms.every(term => spot.searchable.includes(term) || note.includes(term));
  }).sort((a,b) => modified(b) - modified(a));
}

function renderFootRows() {
  const rows = footResults();
  const panel = $('#foot-rows');
  const mapButton = $('[data-action="foot-map"]');
  if (mapButton) mapButton.disabled = !rows.length;
  if (!rows.length) {
    const filtered = !!$('#foot-search');
    const empty = {
      visited:['还没有到访记录','去过的景区可以一次补录，也可以在详情里逐个标记。'],
      want:['想去清单是空的','看到心动的景区，打开详情点「想去」。'],
      six:['还没有个人 6A','选出你亲自去过、特别喜欢的景区。'],
      journal:['还没有旅行手记','在景区详情点「写手记」，记下到访日期、旅途感受或出行计划。']
    };
    const [title,hint] = filtered ? ['没有匹配的记录','试试其他关键词或省份。'] : empty[view.footTab];
    const button = filtered ? '<button class="secondary" data-foot="' + view.footTab + '">清除筛选</button>' :
      view.footTab === 'six' ? '<button class="secondary" data-action="six-rate">手动评 6A</button>' :
      '<button class="secondary" data-view="explore">探索地图</button>';
    panel.innerHTML = '<div class="footempty">' + ic(filtered?'search':({journal:'pencil',want:'bookmark',visited:'foot',six:'star'})[view.footTab]) +
      '<h2>' + title + '</h2><p>' + hint + '</p>' + button + '</div>';
    return;
  }
  panel.innerHTML = '<div class="footgrid">' + rows.slice(0,footState.limit).map(spot => {
    const entry = marks[spot.id].journal;
    const card = row(spot,'footcard');
    const photos = PhotoAlbum.badge(spot);
    if (!entry) return photos ? '<div class="journal-card">' + card + photos + '</div>' : card;
    return '<div class="journal-card">' + card + photos + '<button class="journal-preview" data-journal="' + esc(spot.id) + '">' +
      (entry.date?'<time>' + esc(entry.date) + ' 到访</time>':'') +
      (entry.note?'<span>' + esc(entry.note) + '</span>':'') + '</button></div>';
  }).join('') + '</div>' + (rows.length > footState.limit ?
    '<button class="morebtn" data-action="foot-more">加载更多（还有 ' + fmt(rows.length-footState.limit) + ' 处）</button>' : '');
  for (const button of panel.querySelectorAll('[data-journal]')) {
    button.onclick = () => journalDialog(byId.get(button.dataset.journal));
  }
}

function showFootMap() {
  const rows = footResults();
  if (!rows.length) return;
  const status = view.footTab === 'six' ? '' : view.footTab;
  const level = view.footTab === 'six' ? '6' : '';
  const ids = footState.search.trim() ? new Set(rows.map(s=>s.id)) : null;
  setPage('explore',false);
  Object.assign(view,defaultFilters,{level,status,footIds:ids});
  scope(footState.province);
}

function provinceProgress() {
  const stats = new Map();
  for (const spot of catalog) {
    if (!stats.has(spot.provinceCode)) stats.set(spot.provinceCode,{name:spot.province, total:0, visited:0, five:0, seenFive:0});
    const area = stats.get(spot.provinceCode);
    const seen = !!marks[spot.id]?.visited;
    area.total++;
    if (seen) area.visited++;
    if (spot.level === 5) {
      area.five++;
      if (seen) area.seenFive++;
    }
  }
  const sorted = Array.from(stats).sort(([,a],[,b]) => b.visited/b.total - a.visited/a.total || b.visited-a.visited || a.name.localeCompare(b.name,'zh-CN'));
  openModal('各省足迹','<p class="modal-copy">按本版名录计算。点省份可查看当地还没去过的景区。</p>' +
    '<div class="progress-grid">' + sorted.map(([code,area]) =>
      '<button class="area-progress" data-area="' + code + '"><span><strong>' + esc(area.name) + '</strong>' +
      '<small>5A ' + area.seenFive + '/' + area.five + '</small></span><progress max="' + area.total + '" value="' +
      area.visited + '"></progress><span>' + area.visited + ' / ' + area.total + ic('chev') + '</span></button>').join('') + '</div>');
  $('.progress-grid').onclick = event => {
    const button = event.target.closest('[data-area]');
    if (!button) return;
    $('#modal').close();
    setPage('explore',false);
    Object.assign(view,defaultFilters,{status:'unvisited'});
    scope(button.dataset.area);
  };
}

function journalDialog(spot) {
  const entry = marks[spot.id]?.journal;
  const now = new Date();
  const today = new Date(now.getTime()-now.getTimezoneOffset()*60000).toISOString().slice(0,10);
  openModal(entry?'编辑手记':'写手记','<p class="modal-copy">' + esc(spot.displayName) + ' · ' + esc(spot.city) + '</p>' +
    '<form id="journal-form"><label class="form-field">到访日期（可选）<input type="date" id="visit-date" max="' + today + '"></label>' +
    '<label class="form-field">旅行手记<textarea id="journal-note" rows="5" maxlength="' + AtlasRecords.noteLimit +
    '" placeholder="记下旅途感受，或下次想去的地方"></textarea></label><p class="smallnote">填入到访日期会同时标记「去过」。只写手记也可以。</p>' +
    '<p class="smallnote" id="journal-status" role="status"></p><div class="modal-actions">' +
    (entry ? '<button type="button" class="linkbtn remove-journal" id="journal-clear">删除手记</button>' : '') +
    '<button type="button" class="secondary" data-action="modal-close">取消</button><button class="primary" type="submit">保存手记</button></div></form>');
  const date = $('#visit-date'), note = $('#journal-note'), form = $('#journal-form'), status = $('#journal-status');
  note.value = entry?.note || '';
  date.value = entry?.date || '';
  async function save(value) {
    const changes = [{id:spot.id,field:'journal',value}];
    if (value?.date) changes.push({id:spot.id,field:'visited',value:true});
    try {
      const changed = await recordStore.editMany(changes);
      if (changed) cloudSync.schedule(900,true);
      if (!form.isConnected) return;
      $('#modal').close();
      toast(recordStore.issue || (value?'手记已保存':'已删除手记'));
    } catch { status.textContent = '保存失败，请重试。'; }
  }
  form.onsubmit = event => {
    event.preventDefault();
    const text = note.value.trim();
    if (!date.value && !text) {
      status.textContent = '请填入到访日期或写下手记。';
      return;
    }
    save({date:date.value, note:text});
  };
  if (entry) $('#journal-clear').onclick = () => {
    if (confirm('删除此处的手记和到访日期？原有的「去过」标记会保留。')) save(null);
  };
}

function spotPicker(initialMode) {
  const planning = initialMode === 'trip';
  const selected = new Set();
  let limit = 40;
  let mode = initialMode;
  let source = planning && catalog.some(s=>marks[s.id]?.want && !tripIds.includes(s.id)) ? 'want' : '';
  const tabs = planning ? [['','全部'],['want','想去'],['six','个人 6A']] : [['visited','去过'],['want','想去']];
  openModal(planning ? '添加景区到行程' : '批量标记',
    '<div class="picker-tabs">' + tabs.map(([key,label])=>'<button data-pick-tab="' + key + '">' + label + '</button>').join('') +
    '</div><label class="search-wrap picker-search">' + ic('search') + '<input id="pick-query" type="search" placeholder="搜索景区、城市或特色" aria-label="筛选待选景区"></label>' +
    '<div class="six-options" id="pick-list"></div><p class="smallnote" id="pick-count" role="status"></p>' +
    '<div class="modal-actions"><button class="secondary" data-action="modal-close">取消</button><button class="primary" id="pick-save"></button></div>');
  const input = $('#pick-query'), list = $('#pick-list'), status = $('#pick-count'), save = $('#pick-save');
  const marked = id => planning ? tripIds.includes(id) : !!marks[id]?.[mode];
  function count() {
    const remaining = AtlasRecords.tripLimit - tripIds.length - selected.size;
    status.textContent = '已选 ' + selected.size + ' 处' + (planning ? ' · 还可添加 ' + remaining + ' 站' : ' · 只新增标记');
    save.textContent = planning ? '加入行程' : '标记' + footLabels[mode];
    save.disabled = !selected.size;
  }
  function render() {
    const terms = AtlasExplore.words(input.value);
    const rows = catalog.filter(spot => (!source || footMatch(spot,source)) && AtlasExplore.matches(spot,terms));
    if (terms.length) rows.sort((a,b)=>AtlasExplore.rank(a,terms)-AtlasExplore.rank(b,terms));
    list.innerHTML = rows.slice(0,limit).map(spot => {
      const set = marked(spot.id);
      return '<label class="six-option"><input type="checkbox" value="' + esc(spot.id) + '" ' +
        (set || selected.has(spot.id) ? 'checked ' : '') + (set ? 'disabled' : '') +
        '><span><strong>' + esc(spot.displayName) + '</strong><small>' + esc(spot.province + ' · ' + spot.city) +
        ' · ' + spot.level + 'A' + (set ? (planning ? ' · 已在行程' : ' · 已标记') : '') + '</small></span></label>';
    }).join('') + (rows.length > limit ? '<button id="pick-more" class="morebtn">显示更多景区</button>' : '') +
      (!rows.length ? '<p class="smallnote">没有找到景区，请换个关键词或筛选范围。</p>' : '');
    if ($('#pick-more')) $('#pick-more').onclick = () => {limit+=50;render();};
    for (const button of document.querySelectorAll('[data-pick-tab]')) {
      button.setAttribute('aria-pressed',button.dataset.pickTab === (planning ? source : mode));
    }
    count();
  }
  function restart() { list.scrollTop=0; limit=40; render(); }
  input.oninput = restart;
  $('.picker-tabs').onclick = event => {
    const button = event.target.closest('[data-pick-tab]');
    if (!button) return;
    if (planning) source = button.dataset.pickTab;
    else {
      mode = button.dataset.pickTab;
      for (const id of selected) if (marked(id)) selected.delete(id);
    }
    restart();
  };
  list.onchange = event => {
    const box = event.target;
    if (box.type !== 'checkbox') return;
    if (planning && box.checked && tripIds.length + selected.size >= AtlasRecords.tripLimit) {
      box.checked = false;
      status.textContent = '行程最多 ' + AtlasRecords.tripLimit + ' 站，请先取消一项。';
      return;
    }
    if (box.checked) selected.add(box.value);
    else selected.delete(box.value);
    count();
  };
  save.onclick = async () => {
    save.disabled = true;
    try {
      if (planning) {
        await saveTrip(ids=>[...new Set([...ids,...selected])]);
      } else {
        const changes = [...selected].map(id=>({id,field:mode,value:true}));
        if (await recordStore.editMany(changes)) cloudSync.schedule(900,true);
        switchFootTab(mode);
      }
      if (!save.isConnected) return;
      $('#modal').close();
      toast(recordStore.issue || (planning ? '已加入行程' : '已更新足迹'));
    } catch { status.textContent = '操作未完成，请核对已选数量后重试。'; save.disabled=false; }
  };
  render();
}
