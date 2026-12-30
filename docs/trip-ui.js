let tripIds = [];
let tripUndo = null;
let startAtHome = true;
let returnToOrigin = false;

function itineraryStops() {
  return tripIds.map(id => byId.get(id)).filter(Boolean);
}

function tripOrigin() {
  return home && startAtHome ? mapPoint(home) : null;
}

async function saveTrip(transform, message, allowUndo = true) {
  let before;
  const changed = await recordStore.editMany([{
    field:'trip',
    update(current = []) {
      before = current.slice();
      const ids = transform(before.slice());
      if (ids.length > AtlasRecords.tripLimit) throw Error('行程最多可添加 ' + AtlasRecords.tripLimit + ' 站。');
      return ids;
    }
  }]);
  if (changed) {
    tripUndo = allowUndo ? {before,after:tripIds.slice()} : null;
    cloudSync.schedule(900,true);
    if (view.page === 'trip') renderTrip(false);
  }
  if (message) toast(recordStore.issue || message);
  return changed;
}

function tripButton(spot) {
  const inTrip = tripIds.includes(spot.id);
  return '<button class="secondary trip-toggle' + (inTrip ? ' saved' : '') + '" data-action="trip-toggle" aria-pressed="' + inTrip + '">' +
    ic(inTrip?'check':'plus') + (inTrip?'已在行程':'加入行程') + '</button>';
}

async function toggleTrip(spot) {
  if (!spot) return;
  const remove = tripIds.includes(spot.id);
  if (!remove && tripIds.length >= AtlasRecords.tripLimit) {
    toast('行程已有 ' + AtlasRecords.tripLimit + ' 站，请先移除一站。');
    return;
  }
  try {
    await saveTrip(ids => remove ? ids.filter(id => id !== spot.id) : [...new Set([...ids,spot.id])],
      remove ? '已从行程移除' : '已加入「我的行程」');
  } catch { toast('未能修改行程，请检查后重试。'); }
}

function renderTrip(fit = true) {
  const panel = $('#trip-page');
  const scroll = panel.scrollTop;
  const stops = itineraryStops();
  const origin = tripOrigin();
  const hasUnknown = stops.length !== tripIds.length;
  const points = stops.map(s => ({...s.destination,spot:s}));
  const hasLeg = points.length > (origin ? 0 : 1);
  const roundTrip = returnToOrigin && hasLeg;
  const km = AtlasTrip.length(points,origin,roundTrip);
  const canUndo = tripUndo && tripUndo.after.join(',') === tripIds.join(',');
  let previous = origin ? home : null;
  let previousPoint = origin;
  function legTo(spot, destination) {
    if (!previous) return '';
    return '<div class="leg"><span>直线 ' + AtlasExplore.distanceLabel(AtlasExplore.distance(previousPoint,destination)) + '</span>' +
      link(ic('car')+'驾车',navLink(spot,'car',previous)) + link(ic('train')+'公交',navLink(spot,'bus',previous)) + '</div>';
  }
  let knownIndex = 0;
  const cards = tripIds.map((id,index) => {
    const spot = byId.get(id);
    const name = spot?.displayName || '本版未收录的景区';
    const controls = '<div class="stop-controls">' +
      [['up','上移',index === 0],['down','下移',index === tripIds.length-1],['trash','移除',false]].map(([key,label,disabled]) =>
        '<button class="iconbutton" data-move="' + key + '" data-stop="' + esc(id) + '" aria-label="' + label + esc(name) + '" title="' + label + '"' +
        (disabled ? ' disabled' : '') + '>' + ic(key) + '</button>').join('') + '</div>';
    if (!spot) return '<li class="trip-stop"><span class="stop-main">' + name + ' · ' + esc(id) + '</span>' + controls + '</li>';
    const leg = legTo(spot,spot.destination);
    previous = spot;
    previousPoint = spot.destination;
    knownIndex++;
    return '<li>' + leg + '<div class="trip-stop"><button class="stop-main" data-id="' + esc(id) + '">' +
      '<span class="stop-number">' + knownIndex + '</span><span><strong>' + esc(name) + '</strong><small>' +
      esc(spot.province === spot.city ? spot.city : spot.province + ' · ' + spot.city) +
      (spot.visitTime ? ' · ' + esc(spot.visitTime) : '') + '</small></span></button>' + controls + '</div></li>';
  }).join('');
  const end = origin ? home : stops[0];
  const finalLeg = roundTrip ? '<li>' + legTo(end,origin || end.destination) +
    '<div class="trip-return">' + ic('reset') + '返回' + esc(end.displayName || end.name) + '</div></li>' : '';
  panel.innerHTML = '<div class="trip-heading"><div><h1>我的行程</h1><p>' +
    (stops.length ? stops.length + ' 站' + (hasLeg ? ' · 直线合计 ' + AtlasExplore.distanceLabel(km) : '') : '从想去清单或地图选出第一站') +
    '</p></div><button class="primary" data-action="trip-add"' + (tripIds.length >= AtlasRecords.tripLimit ? ' disabled' : '') + '>' + ic('plus') + '添加景区</button></div>' +
    '<div class="trip-settings">' +
    (home ? '<label class="trip-home"><input type="checkbox" id="trip-home" ' + (startAtHome?'checked':'') + '>从' + esc(home.name) + '出发</label>' :
     '<button class="linkbtn trip-home" data-action="home">' + ic('house') + '设置定居点作为起点</button>') +
    (hasLeg ? '<label class="trip-home"><input type="checkbox" id="trip-return"' +
      (roundTrip ? ' checked' : '') + '>返回起点</label>' : '') + '</div>' +
    (tripIds.length ? '<div class="trip-actions">' +
      (stops.length >= (origin?2:3) && !hasUnknown ? '<button class="secondary" data-action="trip-optimize">' + ic('swap') + '优化顺序</button>' : '') +
      (stops.length ? '<button class="secondary" data-action="trip-copy" title="只复制景区和顺序，不包含定居点或手记">' + ic('copy') + '复制行程</button>' : '') +
      (canUndo ? '<button class="linkbtn" data-action="trip-undo">' + ic('reset') + '撤销</button>' : '') +
      '</div><ol class="trip-list">' + cards + finalLeg + '</ol>' +
      '<p class="smallnote trip-explain">按景区入口或参考点计算直线距离。' +
      (origin ? '优化时从定居点出发。' : '优化时固定第一站。') +
      '点驾车或公交，在高德查看实际路线。复制行程只包含景区和顺序。</p>' +
      '<button class="linkbtn trip-clear" data-action="trip-clear">' + ic('trash') + '清空行程</button>' :
      '<div class="trip-empty">' + ic('route') + '<h2>想去哪里走走？</h2><p>打开景区详情，点「加入行程」。最多可排 ' + AtlasRecords.tripLimit + ' 站。</p>' +
      '<button class="secondary" data-view="explore">去地图挑选</button>' +
      (canUndo?'<button class="linkbtn" data-action="trip-undo">撤销移除</button>':'') + '</div>');
  panel.scrollTop = scroll;
  if ($('#trip-home')) $('#trip-home').onchange = event => {
    startAtHome = event.target.checked;
    renderTrip();
  };
  if ($('#trip-return')) $('#trip-return').onchange = event => {
    returnToOrigin = event.target.checked;
    renderTrip();
  };
  map.setRoute(points,origin,fit,roundTrip);
}

function moveStop(button) {
  const id = button.dataset.stop;
  const action = button.dataset.move;
  saveTrip(ids => {
    const index = ids.indexOf(id);
    if (index === -1) return ids;
    if (action === 'trash') return ids.filter(value => value !== id);
    const next = index + (action === 'up' ? -1 : 1);
    if (next >= 0 && next < ids.length) [ids[index],ids[next]] = [ids[next],ids[index]];
    return ids;
  },action === 'trash' ? '已从行程移除' : '').then(() => {
    const moved = document.querySelector('[data-stop="' + id + '"][data-move="' + action + '"]');
    moved?.closest('.trip-stop')?.scrollIntoView({block:'nearest'});
    moved?.focus({preventScroll:true});
  }).catch(() => toast('行程修改失败，请重试。'));
}

async function tripAction(action) {
  try {
    if (action === 'trip-add') return spotPicker('trip');
    if (action === 'trip-toggle') return toggleTrip(byId.get(view.selected));
    if (action === 'trip-copy') return copyText(AtlasTrip.share(itineraryStops(),location),'已复制行程');
    if (action === 'trip-clear') {
      const pending = tripIds.slice();
      openModal('清空这份行程？','<p class="modal-copy">将移除行程中的 ' + pending.length +
        ' 站。足迹、想去、手记和个人 6A 都会保留。</p><p class="smallnote" id="clear-status" role="status"></p>' +
        '<div class="modal-actions"><button class="secondary" data-action="modal-close">取消</button>' +
        '<button class="primary" id="confirm-trip-clear">清空行程</button></div>');
      const confirm = $('#confirm-trip-clear');
      confirm.onclick = async () => {
        confirm.disabled = true;
        try {
          await saveTrip(ids => {
            if (ids.join(',') !== pending.join(',')) throw Error('行程已变更，请关闭窗口核对后再试。');
            return [];
          },'已清空行程，可撤销');
          if (confirm.isConnected) $('#modal').close();
        } catch (error) {
          if (confirm.isConnected) $('#clear-status').textContent = error.message;
        }
      };
      return;
    }
    if (action === 'trip-undo') {
      const undo = tripUndo;
      if (undo) await saveTrip(ids => {
        if (ids.join(',') !== undo.after.join(',')) throw Error('行程已变更，请核对新顺序。');
        return undo.before;
      },'已撤销',false);
      return;
    }
    if (action === 'trip-optimize') {
      const stops = itineraryStops().map(s => ({...s.destination,id:s.id}));
      const origin = tripOrigin();
      const ordered = AtlasTrip.optimize(stops,origin,returnToOrigin);
      const saved = AtlasTrip.length(stops,origin,returnToOrigin) - AtlasTrip.length(ordered,origin,returnToOrigin);
      if (saved < 0.001) return toast('当前顺序的直线距离已经最短');
      await saveTrip(ids => {
        if (ids.join(',') !== stops.map(s=>s.id).join(',')) throw Error('行程已变更，请重新优化。');
        return ordered.map(s=>s.id);
      },'直线距离减少约 ' + AtlasExplore.distanceLabel(saved));
    }
  } catch (error) { toast(error.message || '未能保存行程，请重试。'); }
}

function sharedTrip(ids) {
  const rows = ids.map(id => byId.get(id));
  if (!ids.length || ids.length > AtlasRecords.tripLimit || !rows.every(Boolean) || new Set(ids).size !== ids.length) {
    toast('行程链接无效，或包含本版未收录的景区。');
    return;
  }
  const added = ids.filter(id => !tripIds.includes(id));
  const full = tripIds.length + added.length > AtlasRecords.tripLimit;
  openModal('收到一份行程',
    '<ol class="shared-stops">' + rows.map(s => '<li>' + esc(s.displayName) + '<small>' + esc(s.city) + '</small></li>').join('') +
    '</ol><p class="smallnote">' + (full ? '加入后将超过 ' + AtlasRecords.tripLimit + ' 站，请先整理自己的行程。' :
      added.length ? '将按顺序添加 ' + added.length + ' 个新景区到现有行程末尾。' : '这些景区都已在你的行程中。') + '</p>' +
    '<div class="modal-actions"><button class="secondary" data-action="modal-close">关闭</button>' +
    '<button id="trip-import" class="primary">' + (full || !added.length ? '查看我的行程' : '加入我的行程') + '</button></div>');
  $('#trip-import').onclick = async () => {
    try {
      if (!full && added.length) await saveTrip(current => [...new Set([...current,...ids])]);
      $('#modal').close();
      setPage('trip');
    } catch { toast('加入失败，请检查行程站数。'); }
  };
}
