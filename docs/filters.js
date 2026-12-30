const defaultFilters = {level:'', type:'', status:'', search:'', order:'', radius:0, duration:'', themes:[], footIds:null, albumMap:false};
const durations = {'2':'2 小时内', '4':'半天内', '8':'一天内', long:'多日'};
let distances = new Map();
let distanceOrigin = null;

function refreshDistances() {
  const signature = home ? [home.lng,home.lat,home.crs].join(',') : '';
  if (signature === distanceOrigin) return;
  distanceOrigin = signature;
  distances = new Map();
  if (!home) {
    view.order = '';
    view.radius = 0;
    return;
  }
  const origin = mapPoint(home);
  for (const spot of catalog) distances.set(spot.id, AtlasExplore.distance(origin, spot.destination));
}

function filterLabels(state) {
  const parts = [];
  if (state.radius) parts.push(state.radius + ' 公里内');
  if (state.duration) parts.push(durations[state.duration]);
  return parts.concat(state.themes);
}

function drawFilters() {
  for (const group of document.querySelectorAll('#sidebar .chips')) {
    for (const button of group.querySelectorAll('button')) {
      const on = button.dataset.val === view[group.dataset.filter];
      button.classList.toggle('on',on);
      button.setAttribute('aria-pressed',on);
    }
  }
  if ($('#search').value !== view.search) $('#search').value = view.search;
  $('#result-order').value = view.order;
  const parts = filterLabels(view);
  const summary = parts.join(' · ');
  $('#advanced-label').textContent = summary || '距离、游览时长、主题';
  $('.extra-filters').classList.toggle('active',!!summary);
  $('.extra-filters').title = summary;
  const count = parts.length + [view.search.trim(),view.level,view.type,view.status].filter(Boolean).length;
  $('#side-open span').textContent = count ? '筛选 ' + count : '搜索筛选';
  $('#see-map').textContent = '在地图查看 ' + fmt(filtered.length) + ' 处';
  const scoped = view.footIds || view.status === 'journal' || (view.province && (view.search.trim() || view.city));
  const tip = $('#scope-tip');
  tip.hidden = !scoped;
  if (scoped) {
    tip.innerHTML = view.footIds || view.status === 'journal' ?
      '<span>来自我的足迹</span><button data-action="clear-filters">清除筛选</button>' :
      '<span>' + esc($('#region-label').textContent) + '</span><button data-action="national-results">查看全国结果</button>';
  }
  $('#album-return').hidden = !view.albumMap;
  $('.map-area').classList.toggle('album-map',view.albumMap);
  if (view.albumMap) tip.innerHTML = '<span>照片地图</span><button data-album="return">返回相册</button>';
  const mobile = $('#filter-summary');
  mobile.hidden = !count || !!view.selected || view.albumMap;
  if (!mobile.hidden) {
    mobile.innerHTML = '<button data-action="show-results">' + fmt(filtered.length) + ' 处景区 ' + ic('chev') + '</button>' +
      '<button data-action="clear-filters" aria-label="清除筛选">' + ic('close') + '</button>';
  }
}

function drawer(open, focus = false) {
  document.body.classList.toggle('drawer-open',open);
  $('#side-open').setAttribute('aria-expanded',open);
  hideRegion();
  if (open && focus) $('#search').focus({preventScroll:true});
  if (!open && $('#sidebar').contains(document.activeElement)) {
    document.activeElement.blur();
    $('#side-open').focus({preventScroll:true});
  }
}

function changeFilters(changes) {
  Object.assign(view,changes,{limit:40,selected:null,tab:'overview'});
  clearSelectionHistory();
  update({fit:true});
}

function advancedFilters(initial = view) {
  const draft = {radius:initial.radius, duration:initial.duration, themes:[...initial.themes]};
  const choices = (group, options) => '<div class="choice-list" data-choice="' + group + '">' +
    options.map(([value,label]) => '<button type="button" data-value="' + esc(value) + '">' + esc(label) + '</button>').join('') + '</div>';
  openModal('更多筛选',
    '<div id="filter-options">' +
      '<fieldset><legend>距定居点的直线距离</legend>' +
      (home ? '<p class="origin-line">' + ic('house') + esc(home.name) + '</p>' +
      choices('radius',[[0,'不限'],[30,'30 公里'],[100,'100 公里'],[200,'200 公里'],[500,'500 公里']]) :
      '<button class="linkbtn" id="choose-origin">' + ic('house') + '设置定居点，按距离筛选' + ic('chev') + '</button>') + '</fieldset>' +
      '<fieldset><legend>建议游览时长</legend>' + choices('duration',[['','不限'],...Object.entries(durations)]) +
      '<p class="smallnote">按建议时长的上限筛选，不含往返路程。</p></fieldset>' +
      '<fieldset><legend>景区主题 <small>可多选，满足任一项即可</small></legend>' +
      choices('themes',AtlasExplore.themes.map(theme=>[theme,theme])) + '</fieldset>' +
    '</div><div class="modal-actions filter-actions"><button id="extra-reset" class="secondary">清空本页</button>' +
    '<button id="extra-apply" class="primary"></button></div>');
  const panel = $('#filter-options');
  const apply = $('#extra-apply');
  function preview() {
    for (const button of panel.querySelectorAll('[data-value]')) {
      const key = button.parentElement.dataset.choice;
      const value = button.dataset.value;
      const selected = key === 'themes' ? draft.themes.includes(value) : String(draft[key]) === value;
      button.setAttribute('aria-pressed', selected);
    }
    const count = AtlasExplore.filter(catalog, {...view,...draft}, marks, distances).length;
    apply.textContent = '查看 ' + fmt(count) + ' 处景区';
  }
  panel.onclick = event => {
    const button = event.target.closest('[data-value]');
    if (!button) return;
    const key = button.parentElement.dataset.choice;
    const value = button.dataset.value;
    if (key === 'themes') {
      draft.themes = draft.themes.includes(value) ? draft.themes.filter(v=>v!==value) : [...draft.themes,value];
    } else draft[key] = key === 'radius' ? Number(value) : value;
    preview();
  };
  if ($('#choose-origin')) $('#choose-origin').onclick = () => homeDialog(() => advancedFilters(draft));
  $('#extra-reset').onclick = () => {
    Object.assign(draft,{radius:0,duration:'',themes:[]});
    preview();
  };
  apply.onclick = () => {
    $('#modal').close();
    if (draft.radius && !view.radius) draft.order = 'distance';
    changeFilters(draft);
  };
  preview();
}

function bindFilters() {
  const filters = $('.filters');
  const toggle = $('#filter-toggle');
  function fold(value) {
    filters.classList.toggle('folded',value);
    toggle.setAttribute('aria-expanded',!value);
    toggle.querySelector('span').textContent = value ? '级别、类型与到访状态' : '筛选条件';
  }
  fold(innerWidth <= 860 && innerHeight <= 690);
  toggle.onclick = () => fold(!filters.classList.contains('folded'));
  $('#search').oninput = e => {
    if (innerWidth <= 860 && e.target.value && innerHeight < 740) fold(true);
    changeFilters({search:e.target.value});
  };
  if (window.visualViewport) {
    const resize = () => {
      const room = visualViewport.height - $('#workspace').getBoundingClientRect().top;
      $('#sidebar').style.setProperty('--visual-room', Math.max(210,room) + 'px');
      if (document.activeElement === $('#search') && room < 490) fold(true);
    };
    visualViewport.addEventListener('resize',resize);
    resize();
  }
  $('#search').onkeydown = e => {
    if (e.key === 'Enter' && !e.isComposing && filtered.length) {
      e.preventDefault();
      selectSpot(filtered[0],true,'results');
    }
  };
  $('#result-order').onchange = e => {
    const order = e.target.value;
    if (order === 'distance' && !home) {
      e.target.value = view.order;
      homeDialog(() => changeFilters({order}));
    } else changeFilters({order});
  };
}
