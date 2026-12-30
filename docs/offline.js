'use strict';

// Assemble the public site from pristine same-origin files. Never serialize the live
// DOM or browser storage, which may contain departure coordinates or personal notes.
function offlinePaths(spots, featured) {
  const paths = new Set([...baseDataPaths,'assets/terrain.webp']);
  for (const spot of spots) paths.add('data/regions/' + spot.provinceCode + '.json');
  for (const item of featured) {
    if (!item.photo) continue;
    paths.add('assets/' + item.photo);
    paths.add('assets/' + item.photo.replace('.jpg','.thumb.webp'));
    for (const picture of item.gallery || []) paths.add('assets/' + picture.photo);
  }
  return [...paths];
}

async function packFile(response, compress) {
  const blob = compress
    ? await new Response(response.body.pipeThrough(new CompressionStream('gzip'))).blob()
    : await response.blob();
  return new Promise((resolve,reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result.split(',')[1]);
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
}

async function buildOfflinePage(signal, progress) {
  async function get(path) {
    const response = await fetch(path,{signal,mode:'same-origin',redirect:'error'});
    if (!response.ok) throw Error('下载失败 ' + path);
    return response;
  }
  // An update during download must not mix a newer HTML template with older data.
  const template = await (await get(dataURL('index.html'))).text();
  if (!template.includes('src="' + dataURL('app.js') + '"')) {
    throw Error('version');
  }
  const scriptTag = /<script src="([a-z0-9-]+\.js)\?v=\d+"><\/script>/g;
  const scripts = [...template.matchAll(scriptTag)].map(match => match[1]).filter(file => file !== 'offline.js');
  const styleTag = /<link rel="stylesheet" href="([a-z0-9-]+\.css)\?v=\d+">/g;
  const styles = [...template.matchAll(styleTag)].map(match=>match[1]);
  const queue = [...styles,'standalone.js',...scripts,...offlinePaths(catalog,features)];
  const total = queue.length;
  const files = {};
  const sources = {};
  let done = 0;
  async function fetchNext() {
    while (queue.length && !signal.aborted) {
      const path = queue.shift();
      const data = path.startsWith('data/');
      const photo = path.startsWith('assets/');
      const response = await get(photo ? path : dataURL(path));
      if (photo || data) files[path] = await packFile(response,data);
      else sources[path] = await response.text();
      progress(++done,total);
    }
  }
  await Promise.all(Array.from({length:5},fetchNext));
  if (signal.aborted) return;
  const inline = name => '<script>' + sources[name].replace(/<\/script/gi,'<\\/script') + '</script>';
  const payload = '<script type="application/json" id="atlas-files">' + JSON.stringify(files) + '</script>';
  let first = true;
  const html = template
    .replace(styleTag,(_,file) => '<style>' + sources[file] + '</style>')
    .replace(scriptTag,(_,file) => {
      if (file === 'offline.js') return '';
      const prefix = first ? payload + inline('standalone.js') : '';
      first = false;
      return prefix + inline(file);
    });
  if (first || html.includes('<script src=') || html.includes('<link rel="stylesheet"')) throw Error('version');
  return new Blob([html],{type:'text/html;charset=utf-8'});
}

async function offlineDownload() {
  if (!window.CompressionStream || !window.DecompressionStream) {
    openModal('下载离线地图','<p class="modal-copy">当前浏览器不支持打包，请在新版 Safari、Chrome 或 Edge 中打开地图后下载。</p>');
    return;
  }
  openModal('下载离线地图',
    '<p class="modal-copy">将全国名录、省市地图、景区资料和随附照片打包为一个 HTML 文件。在线图源、路线查询和同步仍需联网。</p>' +
    '<progress id="pack-progress" aria-label="打包进度"></progress><p class="modal-copy" role="status" id="pack-status">准备下载…</p>' +
    '<p class="smallnote">文件不含你的个人记录。换设备时，请另行导出 JSON 备份。</p>' +
    '<div class="modal-actions"><button class="secondary" id="pack-cancel" data-action="modal-close">取消</button>' +
    '<button class="primary" data-action="offline" hidden>重试</button>' +
    '<a id="save-html" class="primary" download="山河图志·全国景区地图.html" hidden>保存 HTML</a></div>');
  const progress = $('#pack-progress');
  const status = $('#pack-status');
  const cancel = $('#pack-cancel');
  const save = $('#save-html');
  const controller = new AbortController();
  $('#modal').addEventListener('close',() => {
    controller.abort();
    if (save.href) setTimeout(() => URL.revokeObjectURL(save.href),30000);
  },{once:true});
  try {
    const blob = await buildOfflinePage(controller.signal,(done,total) => {
      progress.max = total;
      progress.value = done;
      status.textContent = '正在打包 ' + done + ' / ' + total;
    });
    if (controller.signal.aborted || !save.isConnected) return;
    save.href = URL.createObjectURL(blob);
    save.hidden = false;
    cancel.textContent = '关闭';
    status.textContent = '已准备好，约 ' + (blob.size/1000000).toFixed(1) + ' MB。下载后请用浏览器打开。';
    save.focus();
  } catch (error) {
    if (controller.signal.aborted || !save.isConnected) return;
    controller.abort();
    progress.hidden = true;
    cancel.textContent = '关闭';
    status.textContent = error.message === 'version' ? '地图版本已更新，请刷新页面后重新下载。' : '部分文件未能载入，请检查网络后重试。';
    $('#modal [data-action=offline]').hidden = error.message === 'version';
  }
}
