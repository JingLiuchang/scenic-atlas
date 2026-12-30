// The online app and the offline packer use the same published paths and version.
const dataURL = path => path + (path.startsWith('data/') ? '?v=9' : '?v=10');
const mapLayers = ['provinces','cities','islands'];
const backgroundLayers = ['neighbors','rivers','lakes'];
const layerPath = layer => 'data/' + layer + '.geojson';
const startupPaths = ['data/catalog.json','data/features.json','data/seats.json','data/arrivals.json',...mapLayers.map(layerPath)];
const baseDataPaths = [...startupPaths,...backgroundLayers.map(layerPath)];

// The national index includes city bounds. Detailed outlines and spot descriptions
// share a province file, fetched once when a traveler opens the area.
const AtlasRegions = (() => {
  const pending = new Map();
  const ready = new Set();
  const failures = new Set();

  function load(code) {
    if (!code || ready.has(code) || pending.has(code)) return;
    failures.delete(code);
    const job = loadJson('data/regions/' + code + '.json')
      .then(pack => {
        const outlines = cities.filter(city => city.parent === code).map(city => {
          const geometry = pack.boundaries[city.code];
          if (!geometry) throw Error('Missing city boundary ' + city.code);
          return [city, map.prepare({geometry, properties: city}).path];
        });
        const spots = catalog.filter(spot => spot.provinceCode === code && !spot.source);
        if (!spots.every(spot => pack.details[spot.id]?.source)) throw Error('Incomplete area ' + code);
        for (const [city, path] of outlines) city.path = path;
        for (const spot of spots) Object.assign(spot, pack.details[spot.id]);
        ready.add(code);
      })
      .catch(() => failures.add(code))
      .finally(() => {
        pending.delete(code);
        if (view.province === code) map.redraw();
        const selected = byId.get(view.selected);
        if (selected?.provinceCode === code && !selected.feature && view.page === 'explore') {
          renderDetail({keepScroll:true});
        }
      });
    pending.set(code, job);
  }

  function status(spot) {
    if (spot.source) return '';
    if (failures.has(spot.provinceCode)) {
      return '<p class="smallnote" role="status">详细资料暂时无法载入。 <button class="linkbtn" data-action="retry-region">重试</button></p>';
    }
    return '<p class="smallnote" role="status">正在载入景区资料…</p>';
  }
  return {load, status};
})();
