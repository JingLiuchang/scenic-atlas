/* A revision belongs to one flag or to the home location. False and null are
   retained so that offline devices cannot resurrect a removal. */
const AtlasRecords = (() => {
  const format = 'shanhe-atlas-records';
  const originalFlags = ['visited', 'want'];
  const ratingFlags = [...originalFlags, 'sixSeed', 'sixAI'];
  const flags = [...ratingFlags, 'journal'];
  const tripLimit = 12;
  const noteLimit = 400;
  const empty = () => ({format, version: 3, spots: Object.create(null), home: null});
  const object = x => x !== null && typeof x === 'object' && !Array.isArray(x);
  const validId = id => /^[a-z0-9][a-z0-9._-]{0,159}$/i.test(id) && !['constructor','prototype','__proto__'].includes(id);
  function fail() { throw new Error('记录格式或版本不兼容，原有数据已保留。'); }
  function parseHome(h) {
    if (h === null) return null;
    if (!object(h) || typeof h.name !== 'string' || !h.name.trim() || h.name.length > 180 ||
        !Number.isFinite(h.lng) || Math.abs(h.lng)>180 || !Number.isFinite(h.lat) ||
        Math.abs(h.lat)>90 || !['GCJ-02','WGS84'].includes(h.crs)) fail();
    return {name:h.name.trim(),lng:h.lng,lat:h.lat,crs:h.crs};
  }
  function parseTrip(ids) {
    if (!Array.isArray(ids) || ids.length > tripLimit || new Set(ids).size !== ids.length ||
        !ids.every(id => typeof id === 'string' && validId(id))) fail();
    return ids.slice();
  }
  function parseJournal(entry) {
    if (entry === null) return null;
    if (!object(entry) || typeof entry.note !== 'string' || entry.note.length > noteLimit ||
        typeof entry.date !== 'string') fail();
    if (entry.date) {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(entry.date)) fail();
      const date = new Date(entry.date + 'T00:00:00Z');
      if (!Number.isFinite(date.getTime()) || date.toISOString().slice(0,10) !== entry.date) fail();
    }
    return {note:entry.note, date:entry.date};
  }
  function cell(c, field) {
    if (!object(c) || !Number.isSafeInteger(c.t) || c.t<1 || c.t>8640000000000000 ||
        typeof c.by !== 'string' || !/^[a-z0-9-]{1,64}$/i.test(c.by)) fail();
    let value = c.value;
    if (field === 'home') value = parseHome(value);
    else if (field === 'trip') value = parseTrip(value);
    else if (field === 'journal') value = parseJournal(value);
    else if (typeof value !== 'boolean') fail();
    return {value, t:c.t, by:c.by};
  }
  function parse(doc) {
    if (!object(doc) || doc.format!==format || ![1,2,3].includes(doc.version) || !object(doc.spots) ||
        Object.keys(doc.spots).length>30000) fail();
    const out=empty();
    if (doc.home!==null) out.home=cell(doc.home,'home');
    if (doc.trip !== undefined) {
      if (doc.version < 3) fail();
      out.trip = cell(doc.trip,'trip');
    }
    for (const [id, rec] of Object.entries(doc.spots)) {
      const allowed = doc.version === 1 ? originalFlags : doc.version === 2 ? ratingFlags : flags;
      if (!validId(id) || !object(rec) || Object.keys(rec).some(k=>!allowed.includes(k))) fail();
      const row={};
      for(const k of flags) if(Object.hasOwn(rec,k)) row[k]=cell(rec[k],k);
      if (Object.keys(row).length) out.spots[id]=row;
    }
    return out;
  }
  function newer(a,b) {
    if(!a || !b) return a||b||null;
    if(a.t!==b.t) return a.t>b.t?a:b;
    if(a.by!==b.by) return a.by>b.by?a:b;
    // Also converge deterministically if an edited backup reuses a revision.
    return JSON.stringify(a.value)>=JSON.stringify(b.value)?a:b;
  }
  function merge(...docs) {
    const out=empty();
    for (const doc of docs) {
      out.home=newer(out.home,doc.home);
      if (doc.trip) out.trip = newer(out.trip,doc.trip);
      for(const [id,rec] of Object.entries(doc.spots)) {
        const row=out.spots[id]||(out.spots[id]={});
        for(const k of flags) if(rec[k]) row[k]=newer(row[k],rec[k]);
      }
    }
    return out;
  }
  function encode(doc) {
    const spots=Object.create(null);
    for(const id of Object.keys(doc.spots).sort()){
      spots[id]={}; for(const f of flags) if(doc.spots[id][f]) spots[id][f]=doc.spots[id][f];
    }
    let version = 1;
    if (Object.values(spots).some(row=>row.sixSeed||row.sixAI)) version = 2;
    if (doc.trip || Object.values(spots).some(row=>row.journal)) version = 3;
    return JSON.stringify({format,version,spots,home:doc.home,trip:doc.trip});
  }
  function legacy(marks,home) {
    const out=empty();
    if(object(marks)) for(const [id,rec] of Object.entries(marks)) {
      if(!validId(id)||!object(rec)) continue;
      const row={};
      for(const k of originalFlags) if(rec[k]===true) row[k]={value:true,t:1,by:'legacy'};
      if(Object.keys(row).length) out.spots[id]=row;
    }
    if(home) out.home={value:parseHome(home),t:1,by:'legacy'};
    return out;
  }
  function display(doc){
    const marks=Object.create(null);
    for (const [id,rec] of Object.entries(doc.spots)) {
      const seed=rec.sixSeed?.value && rec.visited?.value;
      if(rec.visited?.value||rec.want?.value||rec.sixAI?.value||rec.journal?.value){
        marks[id]={visited:!!rec.visited?.value,want:!!rec.want?.value};
        if (rec.journal?.value) marks[id].journal = {...rec.journal.value};
        if(seed)marks[id].sixSeed=true;
        if(rec.sixAI?.value)marks[id].sixAI=true;
      }
    }
    return {marks,home:doc.home?.value||null,trip:doc.trip?.value.slice()||[]};
  }
  return {empty,parse,parseHome,parseTrip,parseJournal,merge,encode,legacy,display,validId,flags,tripLimit,noteLimit};
})();
if(typeof module!=='undefined' && module.exports) module.exports=AtlasRecords;
