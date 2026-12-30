// Only embedded in the downloadable HTML. Decode province packs and photos on demand.
window.ATLAS_LOCAL = (() => {
  const element = document.getElementById('atlas-files');
  const files = JSON.parse(element.textContent);
  element.remove();
  const images = new Map();

  function decode(path) {
    if (Uint8Array.fromBase64) return Uint8Array.fromBase64(files[path]);
    const text = atob(files[path]);
    const bytes = new Uint8Array(text.length);
    for (let i=0; i<text.length; i++) bytes[i] = text.charCodeAt(i);
    return bytes;
  }
  function asset(path) {
    if (!images.has(path)) {
      const type = path.endsWith('.webp') ? 'image/webp' : 'image/jpeg';
      images.set(path,URL.createObjectURL(new Blob([decode(path)],{type})));
    }
    return images.get(path);
  }
  async function read(path) {
    const stream = new Blob([decode(path)]).stream().pipeThrough(new DecompressionStream('gzip'));
    return new Response(stream).json();
  }
  return {asset,read};
})();
