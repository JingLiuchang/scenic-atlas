const AtlasTrip = (() => {
  const geo = typeof module !== 'undefined' && module.exports ? require('./explore') : AtlasExplore;

  function length(stops, origin, roundTrip = false) {
    let previous = origin;
    let km = 0;
    for (const stop of stops) {
      if (previous) km += geo.distance(previous,stop);
      previous = stop;
    }
    if (roundTrip && stops.length) km += geo.distance(previous,origin || stops[0]);
    return km;
  }

  // Without a home point, keep the first stop fixed. A round trip ends at its start.
  // A subset and its last stop uniquely define a subproblem (at most 12 stops).
  function optimize(stops, origin, roundTrip = false) {
    const n = stops.length;
    if (n < 2 || n > 12) return stops.slice();
    const all = (1 << n) - 1;
    const distances = stops.map(a => stops.map(b => geo.distance(a,b)));
    const costs = new Float64Array((all + 1) * n).fill(Infinity);
    const previous = new Int8Array(costs.length).fill(-1);
    for (let i=0; i<n; i++) {
      if (origin || i === 0) costs[(1 << i)*n + i] = origin ? geo.distance(origin,stops[i]) : 0;
    }
    for (let mask=1; mask<all; mask++) {
      for (let end=0; end<n; end++) {
        const cost = costs[mask*n + end];
        if (!Number.isFinite(cost)) continue;
        for (let next=0; next<n; next++) {
          if (mask & (1 << next)) continue;
          const index = (mask | (1 << next))*n + next;
          const candidate = cost + distances[end][next];
          if (candidate < costs[index]) {
            costs[index] = candidate;
            previous[index] = end;
          }
        }
      }
    }
    const total = end => costs[all*n + end] + (roundTrip ? geo.distance(stops[end],origin || stops[0]) : 0);
    let best = 0;
    for (let i=1; i<n; i++) {
      if (total(i) < total(best)) best = i;
    }
    if (length(stops,origin,roundTrip) - total(best) < 0.001) return stops.slice();
    const ordered = [];
    let mask = all;
    while (mask) {
      ordered.unshift(stops[best]);
      const prior = previous[mask*n + best];
      mask ^= 1 << best;
      best = prior;
    }
    return ordered;
  }

  function linkFor(location, key, ids) {
    if (!['https:', 'http:'].includes(location.protocol)) return '';
    const url = new URL(location.pathname,location.origin);
    url.hash = new URLSearchParams({[key]:ids.join(',')}).toString();
    return url.href;
  }

  function share(stops, location) {
    const rows = stops.map((s,i) => (i+1) + '. ' + s.displayName + '（' + s.city + (s.visitTime?' · 建议 '+s.visitTime:'') + '）');
    const link = linkFor(location,'trip',stops.map(s=>s.id));
    return ['山河图志 · ' + stops.length + ' 站行程',...rows,link].filter(Boolean).join('\n');
  }
  return {length, optimize, linkFor, share};
})();
if (typeof module !== 'undefined' && module.exports) module.exports = AtlasTrip;
