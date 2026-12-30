const AtlasExplore = (() => {
  const themes = ['博物馆','古镇','园林','寺庙','古城','历史建筑','文物古迹','山岳','湖泊','瀑布','峡谷','森林','洞穴','湿地','温泉','草原','海滨','田园','赏花','主题游乐'];
  // Map nearby terms already in the catalog to the labels shown in the filter.
  const related = {
    '山岳': /山岳|登山|山地游览|山峰|峰林|山脊|雪山|群山|高山|山(?:风景名胜区|风景区|景区|国家公园|$)/,
    '文物古迹': /重点文物|考古|遗址|古迹|长城|石窟|古塔|宫殿|宫廷文物/,
    '博物馆': /博物院/,
    '洞穴': /溶洞|岩洞|石灰岩洞/,
    '森林': /林地风光|彩林/,
    '海滨': /海岸风光|沙滩|海滩/,
    '赏花': /花卉观赏|油菜花|赏樱|樱花|莲花观赏|花海/
  };
  const normalize = value => value.normalize('NFKC').trim().toLowerCase();
  const words = value => normalize(value).split(/[\s,，、·]+/).filter(Boolean);

  function prepare(spot, province, city) {
    const names = [spot.displayName, spot.name, spot.officialName, ...(spot.feature?.match || [])].filter(Boolean);
    const features = [...(spot.highlights || []), ...(spot.feature?.tags || [])];
    const place = [spot.province, province, spot.city, city].filter(Boolean);
    const labels = normalize([...names, ...features].join(' '));
    spot.nameIndex = normalize(names.join(' '));
    spot.searchable = normalize([labels, ...place, spot.feature?.type || spot.type, spot.id, spot.id.replaceAll('-', '')].join(' '));
    spot.themes = themes.filter(theme => labels.includes(theme) ||
      (related[theme] && [...names,...features].some(value => related[theme].test(value))));
    spot.searchable += ' ' + spot.themes.join(' ');
    spot.hours = visitHours(spot.visitTime);
  }

  // Compare the upper end of the suggested visit, without transit time.
  function visitHours(value) {
    if (!value) return null;
    if (value === '半天' || value === '一个晚上') return 4;
    if (value.includes('一天')) return 8;
    const numbers = value.match(/\d+(?:\.\d+)?/g);
    if (!numbers) return null;
    return Math.max(...numbers.map(Number)) * (value.includes('天') ? 8 : 1);
  }

  function matches(spot, terms) {
    return terms.every(term => spot.searchable.includes(term));
  }

  function rank(spot, terms) {
    if (!terms.length) return 0;
    const last = terms[terms.length-1];
    if (spot.name === last || spot.displayName === last || spot.id === last) return 0;
    if (spot.name.startsWith(last) || spot.displayName.startsWith(last)) return 1;
    return spot.nameIndex.includes(last) ? 2 : 3;
  }

  function filter(catalog, state, marks, distances) {
    const terms = words(state.search);
    const rows = catalog.filter(spot => {
      const mark = marks[spot.id];
      if (state.footIds && !state.footIds.has(spot.id)) return false;
      if (state.province && spot.provinceCode !== state.province) return false;
      if (state.city && spot.cityCode !== state.city) return false;
      if (state.level === '6' ? !(mark?.sixSeed || mark?.sixAI) : state.level && spot.level !== Number(state.level)) return false;
      if (state.type && (spot.feature?.type || spot.type) !== state.type) return false;
      if (state.status === 'unvisited' ? mark?.visited : state.status && !mark?.[state.status]) return false;
      if (state.radius && !(distances.get(spot.id) <= state.radius)) return false;
      if (state.duration && (spot.hours === null || (state.duration === 'long' ? spot.hours <= 8 : spot.hours > Number(state.duration)))) return false;
      if (state.themes?.length && !state.themes.some(theme => spot.themes.includes(theme))) return false;
      return matches(spot, terms);
    });
    if (state.order === 'distance' && distances.size) {
      rows.sort((a,b) => distances.get(a.id) - distances.get(b.id));
    } else if (terms.length) {
      rows.sort((a,b) => rank(a,terms) - rank(b,terms));
    }
    return rows;
  }

  function distance(a, b) {
    const radians = Math.PI / 180;
    const dy = (b.lat - a.lat) * radians;
    const dx = (b.lng - a.lng) * radians;
    const square = Math.sin(dy/2)**2 + Math.cos(a.lat*radians)*Math.cos(b.lat*radians)*Math.sin(dx/2)**2;
    return 6371 * 2 * Math.asin(Math.min(1, Math.sqrt(square)));
  }

  function distanceLabel(km) {
    if (km < 1) return Math.round(km * 1000) + ' 米';
    return (km < 10 ? km.toFixed(1) : Math.round(km).toLocaleString('zh-CN')) + ' 公里';
  }

  function nearest(catalog, spot, limit) {
    return catalog.filter(item => item !== spot)
      .map(item => ({spot:item, km:distance(spot.destination || spot, item.destination || item)}))
      .sort((a,b) => a.km - b.km)
      .slice(0,limit);
  }
  return {themes, words, prepare, visitHours, matches, rank, filter, distance, distanceLabel, nearest};
})();
if (typeof module !== 'undefined' && module.exports) module.exports = AtlasExplore;
