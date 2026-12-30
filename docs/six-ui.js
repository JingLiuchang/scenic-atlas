function showSixWelcome() {
  const key=recordStore.scope+':six-welcome-v1';
  try {
    if(localStorage.getItem(key))return;
    localStorage.setItem(key,'shown');
  } catch {}
  if (Object.values(marks).some(AtlasSix.includes)) return;
  const intro = $('#detail .detail-intro');
  if (!intro) return;
  intro.insertAdjacentHTML('afterend',
    '<div class="welcome-banner"><button id="start-rating">' + ic('star') + '选出你心里的 6A' + ic('chev') + '</button>' +
    '<button id="skip-rating">暂时跳过</button></div>');
  $('#start-rating').onclick = () => {
    $('.welcome-banner').remove();
    sixSeedDialog('welcome');
  };
  $('#skip-rating').onclick = () => $('.welcome-banner').remove();
}

function sixSeedDialog(origin='import') {
  const first=origin==='welcome';
  const fromFootprints=origin==='footprints';
  const original=new Set(catalog.filter(s=>marks[s.id]?.sixSeed).map(s=>s.id));
  const selected=new Set(original);
  const ranked=[...catalog].sort((a,b)=>Number(original.has(b.id))-Number(original.has(a.id)) ||
    Number(Boolean(marks[b.id]?.visited))-Number(Boolean(marks[a.id]?.visited)));
  let limit=30;
  openModal(first?'哪些景区是你心里的 6A？':'编辑我去过的 6A',
    '<p class="modal-copy">选出你亲自去过、特别喜欢的景区。保存后会同时标记为「去过」和「个人 6A」，作为 AI 推荐的偏好样本。</p>'+
    '<label class="form-field">搜索景区或城市<input id="six-search" type="search" placeholder="如 九寨沟、黄山、张家界"></label>'+
    '<div id="six-options" class="six-options" role="group" aria-label="去过且特别喜欢的景区"></div>'+
    '<p id="six-count" class="smallnote" role="status"></p><div class="modal-actions"><button class="secondary" id="six-later">'+
    (first?'暂时跳过':'取消')+'</button><button class="primary" id="six-save">'+(fromFootprints?'保存评分':'保存并查看提示词')+'</button></div>');
  const list=$('#six-options'), search=$('#six-search'), status=$('#six-count');
  const count=()=>{status.textContent='已选 '+selected.size+' 处'};
  function render() {
    const terms = AtlasExplore.words(search.value);
    const matches = terms.length ? ranked.filter(s => AtlasExplore.matches(s,terms)) : ranked;
    list.innerHTML=matches.slice(0,limit).map(s=>
      '<label class="six-option"><input type="checkbox" value="'+esc(s.id)+'" '+(selected.has(s.id)?'checked':'')+
      '><span><strong>'+esc(s.displayName)+'</strong><small>'+esc(s.province+' · '+s.city)+' · '+s.level+'A'+
      (marks[s.id]?.visited?' · 已去过':'')+'</small></span></label>').join('')+
      (!matches.length?'<p class="smallnote">未找到匹配景区，请换个名称或城市。</p>':'')+
      (matches.length>limit?'<button class="linkbtn" id="six-more">显示更多景区</button>':'');
    const more=$('#six-more');
    if(more)more.onclick=()=>{limit+=50;render()};
    count();
  }
  list.onchange=e=>{
    const option=e.target;
    if(option.type!=='checkbox')return;
    if(option.checked)selected.add(option.value);else selected.delete(option.value);
    count();
  };
  search.oninput=()=>{limit=30;list.scrollTop=0;render()};
  $('#six-later').onclick=()=>origin==='import'?sixImportDialog():$('#modal').close();
  $('#six-save').onclick=async event=>{
    const button=event.currentTarget;button.disabled=true;
    try {
      const changed=await recordStore.editMany(AtlasSix.seedChanges(original,selected));
      if(changed)cloudSync.schedule(900,true);
      if(!button.isConnected || !$('#modal').open)return;
      if(fromFootprints){
        $('#modal').close();
        switchFootTab('six');
        $('#foot-page [data-action="six-rate"]').focus({preventScroll:true});
        toast('个人 6A 评分已保存');
      }else sixImportDialog();
    }catch{status.textContent='未能保存，请重试。';button.disabled=false}
  };
  render();
}

function sixImportDialog() {
  const seeds=catalog.filter(s=>marks[s.id]?.sixSeed).length;
  const total=catalog.filter(s=>AtlasSix.includes(marks[s.id])).length;
  openModal('导入个人 6A',
    '<h3 class="info-title">向 AI 获取推荐</h3><p class="modal-copy">提示词包含你的 '+seeds+' 处亲选样本、已有推荐、JSON 示例和本版地图的完整 5A 名录。复制后粘贴给你常用的 AI。</p>'+
    '<div class="data-actions"><button class="primary" id="six-copy">复制 AI 提示词</button><button class="secondary" id="six-edit">编辑亲选样本</button></div>'+
    '<details class="six-prompt"><summary>查看完整提示词</summary><textarea id="six-prompt" readonly rows="5" aria-label="完整 AI 提示词"></textarea></details>'+
    '<hr class="spacerline"><label class="form-field">粘贴 AI 返回的 JSON<textarea id="six-input" rows="4" spellcheck="false" placeholder=\'{"format":"shanhe-6a","version":1,"ids":[]}\'></textarea></label>'+
    '<p class="smallnote">通过校验后自动加入个人 6A，保留每处景区原有的到访和想去状态。</p>'+
    '<p id="six-feedback" role="status" aria-live="polite"></p><div class="modal-actions"><button class="secondary" id="six-show">查看个人 6A（'+total+'）</button></div>');
  const text=$('#six-prompt'),input=$('#six-input'),feedback=$('#six-feedback');
  text.value=AtlasSix.prompt(catalog,marks);
  $('#six-edit').onclick=()=>sixSeedDialog();
  $('#six-copy').onclick=async event=>{
    const button=event.currentTarget;
    try {
      await navigator.clipboard.writeText(text.value);button.textContent='已复制提示词';
    }catch{
      text.closest('details').open=true;text.focus();text.select();
      let copied=false;
      try{copied=document.execCommand('copy')}catch{}
      button.textContent=copied?'已复制提示词':'已选中，可手动复制';
    }
  };
  $('#six-show').onclick=()=>{
    $('#modal').close();setPage('explore',false);
    Object.assign(view,defaultFilters,{level:'6'});scope();
    if(innerWidth<=860)drawer(true);
  };
  input.oninput=async()=>{
    feedback.classList.remove('six-error');
    if(!input.value.trim()){feedback.textContent='';return}
    try{
      const ids=AtlasSix.parse(input.value,byId);
      const additions=ids.filter(id=>!AtlasSix.includes(marks[id]));
      input.readOnly=true;
      const changes=additions.map(id=>({id,field:'sixAI',value:true}));
      let added=0;
      if(changes.length)added=await recordStore.editMany(changes);
      if(added)cloudSync.schedule(900,true);
      if(!input.isConnected)return;
      feedback.textContent=ids.length?'已校验 '+ids.length+' 处，新增 '+added+' 处个人 6A。':'已校验，推荐列表为空。';
      $('#six-show').textContent='查看个人 6A（'+catalog.filter(s=>AtlasSix.includes(marks[s.id])).length+'）';
      text.value=AtlasSix.prompt(catalog,marks);
      $('#six-copy').textContent='复制 AI 提示词';
    }catch(error){
      feedback.classList.add('six-error');feedback.textContent='未导入。'+error.message;
    }finally{input.readOnly=false}
  };
}

async function toggleSix(s) {
  if(!s)return;
  const remove=AtlasSix.includes(marks[s.id]);
  const fields=remove?['sixSeed','sixAI']:['visited','sixSeed'];
  try{
    await recordStore.editMany(fields.map(field=>({id:s.id,field,value:!remove})));
    cloudSync.schedule(900,true);
    toast(remove?'已移出个人 6A':'已加入亲选 6A，同时标记为去过');
  }catch{toast('未能保存，请重试。')}
}
