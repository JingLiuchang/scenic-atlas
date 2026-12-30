'use strict';

const AlbumMedia = (() => {
  const model = typeof module!=='undefined' && module.exports ? require('./album-store').AlbumData : AlbumData;
  const maxInput = 48*1024*1024;
  const thumbEdge = 520;
  function checkCancel(signal) {
    if (signal?.aborted) throw new DOMException('已取消','AbortError');
  }
  function failure(message) { throw Error(message); }

  // Read only DateTimeOriginal (or DateTimeDigitized). GPS, device identifiers and
  // the original name are never copied into a record or into an exported photo.
  function exifDay(bytes) {
    try {
      if (bytes.length<16 || bytes[0]!==0xff || bytes[1]!==0xd8) return '';
      for (let i=2;i+10<bytes.length;) {
        if (bytes[i]!==0xff || bytes[i+1]===0xda || bytes[i+1]===0xd9) break;
        const length = (bytes[i+2]<<8) + bytes[i+3];
        if (length<2 || i+length+2>bytes.length) break;
        const start = i+10;
        if (bytes[i+1]!==0xe1 || String.fromCharCode(...bytes.subarray(i+4,i+10))!=='Exif\0\0') {
          i += length+2;
          continue;
        }
        const tiff = new DataView(bytes.buffer,bytes.byteOffset+start,length-8);
        const little = tiff.getUint16(0)===0x4949;
        if (!little && tiff.getUint16(0)!==0x4d4d) return '';
        const u16 = n=>tiff.getUint16(n,little);
        const u32 = n=>tiff.getUint32(n,little);
        if (u16(2)!==42) return '';
        function entry(ifd,tag) {
          const n = Math.min(1024,u16(ifd));
          for (let j=0; j<n; j++) {
            const offset = ifd+2+j*12;
            if (u16(offset)===tag) return offset;
          }
          return 0;
        }
        const exif = entry(u32(4),0x8769);
        if (!exif || u16(exif+2)!==4 || u32(exif+4)!==1) return '';
        const sub = u32(exif+8);
        const date = entry(sub,0x9003) || entry(sub,0x9004);
        if (!date || u16(date+2)!==2 || u32(date+4)<10) return '';
        const at = u32(date+8);
        if (at+10>tiff.byteLength) return '';
        const day = String.fromCharCode(...bytes.subarray(start+at,start+at+10)).replace(/:/g,'-');
        return model.dateOK(day) && day>='1800-01-01' ? day : '';
      }
    } catch { /* Missing or damaged metadata does not prevent image decoding. */ }
    return '';
  }

  async function idFor(blob) {
    if (!globalThis.crypto?.subtle) failure('请使用 HTTPS 网站或支持本地文件的新版浏览器打开相册。');
    const sum = await crypto.subtle.digest('SHA-256',await blob.arrayBuffer());
    return Array.from(new Uint8Array(sum),b=>b.toString(16).padStart(2,'0')).join('');
  }
  function base64(blob) {
    return new Promise((resolve,reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result.split(',')[1]);
      reader.onerror = () => reject(Error('无法读取照片。'));
      reader.readAsDataURL(blob);
    });
  }
  function from64(raw) {
    if (typeof raw!=='string') failure('照片内容无效。');
    const bin = atob(raw);
    const bytes = new Uint8Array(bin.length);
    for (let i=0;i<bin.length;i++) bytes[i] = bin.charCodeAt(i);
    return bytes;
  }

  // Large phone images should fail before decoding where dimensions are in
  // the header. The post-decode pixel check covers other formats too.
  const pixelLimit=80000000;
  function checkPixels(width,height) {
    if (width*height>pixelLimit) failure('照片像素过大，请先缩小到 8000 万像素以内。');
  }
  function preflight(bytes) {
    if (bytes.length<24) return;
    const view = new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
    const type=view.getUint32(0);
    if (type===0x89504e47) return checkPixels(view.getUint32(16),view.getUint32(20));
    if (type===0x47494638) return checkPixels(view.getUint16(6,true),view.getUint16(8,true));
    if (view.getUint16(0)!==0xffd8) return;
    for (let i=2;i+9<bytes.length && bytes[i]===0xff;) {
      const marker=bytes[i+1], length=view.getUint16(i+2);
      if (length<2 || marker===0xda || marker===0xd9) break;
      if (marker>=0xc0 && marker<=0xcf && ![0xc4,0xc8,0xcc].includes(marker)) {
        return checkPixels(view.getUint16(i+5),view.getUint16(i+7));
      }
      i+=length+2;
    }
  }

  // Some platform encoders insert their own metadata. Remove comments, EXIF
  // and application tags even from generated copies; retain colour profiles.
  const discardTag=marker=>marker===0xfe || (marker>=0xe1 && marker<=0xef && marker!==0xe2 && marker!==0xee);
  async function cleanJPEG(blob) {
    const bytes=new Uint8Array(await blob.arrayBuffer());
    let start=0;
    const parts=[];
    for (let i=2;i+4<bytes.length && bytes[i]===0xff;) {
      const marker=bytes[i+1], length=(bytes[i+2]<<8)+bytes[i+3];
      if (marker===0xda || marker===0xd9 || length<2 || i+length+2>bytes.length) break;
      if (discardTag(marker)) {
        parts.push(bytes.subarray(start,i));
        start=i+length+2;
      }
      i+=length+2;
    }
    return start ? new Blob([...parts,bytes.subarray(start)],{type:'image/jpeg'}) : blob;
  }

  async function decode(blob) {
    const img = new Image();
    const url = URL.createObjectURL(blob);
    try {
      img.src = url;
      await img.decode();
      if (!img.naturalWidth || !img.naturalHeight) failure();
      return img;
    } catch {
      failure('图片不可读或格式不支持，请尝试 JPEG、PNG 或 WebP。');
    } finally { URL.revokeObjectURL(url); }
  }
  function dimensions(w,h,edge) {
    const scale = Math.min(1,edge/Math.max(w,h));
    return [Math.max(1,Math.round(w*scale)),Math.max(1,Math.round(h*scale))];
  }
  function render(img,width,height) {
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d',{alpha:false});
    if (!ctx) failure('设备内存不足，请减少照片数量后重试。');
    ctx.fillStyle = '#fff';
    ctx.fillRect(0,0,width,height);
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(img,0,0,width,height);
    return canvas;
  }
  const jpeg = (canvas,quality)=>new Promise((resolve,reject)=>{
    canvas.toBlob(blob=>blob?.size && blob.type==='image/jpeg' ?
      resolve(cleanJPEG(blob)) : reject(Error('设备无法生成照片，请尝试较小的图片。')),'image/jpeg',quality);
  });
  async function thumbnail(img) {
    const canvas = render(img,...dimensions(img.naturalWidth||img.width,img.naturalHeight||img.height,thumbEdge));
    try { return await jpeg(canvas,.76); }
    finally { canvas.width=canvas.height=1; }
  }
  async function prepare(file,signal) {
    if (!file.size || file.size>maxInput) failure('请选择非空且不超过 48 MB 的照片。');
    const head = new Uint8Array(await file.slice(0,256*1024).arrayBuffer());
    const magic = String.fromCharCode(...head.subarray(0,12));
    if (!(magic.startsWith('\xff\xd8') || magic.startsWith('\x89PNG\r\n\x1a\n') ||
        magic.startsWith('GIF8') || magic.slice(4,8)==='ftyp' ||
        (magic.startsWith('RIFF') && magic.slice(8,12)==='WEBP'))) {
      failure('仅支持浏览器可读取的照片，请尝试 JPEG、PNG 或 WebP。');
    }
    checkCancel(signal);
    preflight(head);
    const img = await decode(file);
    try {
      const w=img.naturalWidth, h=img.naturalHeight;
      checkPixels(w,h);
      for (const [edge,quality] of [[model.maxEdge,.87],[model.maxEdge,.78],[1680,.76],[1280,.72],[1024,.66]]) {
        checkCancel(signal);
        const [width,height] = dimensions(w,h,edge);
        const canvas = render(img,width,height);
        try {
          const full = await jpeg(canvas,quality);
          checkCancel(signal);
          if (full.size>model.maxBytes) continue;
          const thumb = await thumbnail(canvas);
          const id = await idFor(full);
          return {full,thumb,id,width,height,size:full.size,date:exifDay(head)};
        } finally { canvas.width=canvas.height=1; }
      }
      failure('压缩后的照片仍过大，请换一张。');
    } finally { img.removeAttribute('src'); }
  }

  // Portable albums and private vaults contain only the JPEGs produced by this app.
  // Check the header and dimensions before letting the browser decode an import.
  function viewingCopy(bytes,row) {
    if (bytes.length!==row.size || bytes[0]!==0xff || bytes[1]!==0xd8 ||
        bytes.at(-2)!==0xff || bytes.at(-1)!==0xd9) return false;
    let sizeOK=false;
    for (let i=2;i+4<bytes.length;) {
      if (bytes[i]!==0xff) return false;
      const marker = bytes[i+1];
      const length = (bytes[i+2]<<8)+bytes[i+3];
      if (length<2 || i+length+2>bytes.length) return false;
      if (marker===0xda) return sizeOK;
      if (discardTag(marker)) return false;
      if (marker===0xc0 || marker===0xc1 || marker===0xc2) {
        if (length<8 || sizeOK) return false;
        sizeOK = ((bytes[i+5]<<8)+bytes[i+6]===row.height) && ((bytes[i+7]<<8)+bytes[i+8]===row.width);
        if (!sizeOK) return false;
      }
      i += length+2;
    }
    return false;
  }
  async function restore(row,bytes) {
    if (!viewingCopy(bytes,row)) failure('照片格式或尺寸有误，请检查相册备份。');
    const full = new Blob([bytes],{type:'image/jpeg'});
    if (await idFor(full)!==row.id) failure('照片校验失败，请检查相册备份。');
    const img = await decode(full);
    try {
      if (img.naturalWidth!==row.width || img.naturalHeight!==row.height) failure('照片尺寸与相册记录不符。');
      return {row,full,thumb:await thumbnail(img)};
    } finally { img.removeAttribute('src'); }
  }
  return {prepare,restore,exifDay,preflight,cleanJPEG,viewingCopy,idFor,checkCancel,base64,from64,dimensions};
})();
if (typeof module!=='undefined' && module.exports) module.exports=AlbumMedia;
