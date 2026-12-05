const AtlasSix = (() => {
  const format = 'shanhe-6a';
  function includes(mark) { return Boolean(mark?.sixSeed || mark?.sixAI); }

  function seedChanges(original, selected) {
    const changes = [];
    for (const id of selected) {
      if (original.has(id)) continue;
      changes.push({id, field:'visited', value:true}, {id, field:'sixSeed', value:true});
    }
    for (const id of original) {
      if (!selected.has(id)) changes.push({id, field:'sixSeed', value:false});
    }
    return changes;
  }

  function prompt(catalog, marks) {
    const row = (s, name) => [s.id, name, s.province, s.city, s.feature?.type || s.type].join(' | ');
    const personalRow = s => row(s, s.displayName || s.name);
    const seeds = catalog.filter(s => marks[s.id]?.visited && marks[s.id]?.sixSeed);
    const suggestions = catalog.filter(s => marks[s.id]?.sixAI && !marks[s.id]?.sixSeed);
    const fiveStar = catalog.filter(s => s.level === 5);
    return [
      '请为我的旅行地图推荐可以列为「个人 6A」的景区。「个人 6A」代表我特别珍视的景区，官方等级保持原样。',
      '根据我亲自去过且特别喜欢的样本推断旅行偏好，综合自然风景、文化与历史价值、独特性和知名度，按照与我的偏好契合的程度排序。若我没有填写样本，请依据这些维度给出少量通用候选。',
      '请参考文末的 5A 名录选择景区，跳过我亲选的景区和已收录的 AI 推荐。没有合适的推荐时可以返回空数组。只输出一个 JSON 对象，格式如下：',
      '{"format":"shanhe-6a","version":1,"ids":[]}',
      '例如：{"format":"shanhe-6a","version":1,"ids":["mount-tai","苏州园林"]}',
      '示例仅说明格式。请在 ids 中优先填写参考名录第一列的原始 ID，也可以填写能唯一匹配的景区中文名。不要添加解释、理由或其他字段。',
      '我去过且特别喜欢的景区（ID | 景区 | 省 | 市 | 类型）',
      ...seeds.map(personalRow), ...(seeds.length ? [] : ['（还没有样本）']),
      '已收录的 AI 推荐（仅用于去重）',
      ...suggestions.map(personalRow), ...(suggestions.length ? [] : ['（无）']),
      '',
      '本版地图完整 5A 参考名录，共 ' + fiveStar.length + ' 处（ID | 景区名称 | 省 | 市 | 类型）',
      ...fiveStar.map(s => row(s, s.officialName || s.displayName || s.name)),
      '5A 名录结束（共 ' + fiveStar.length + ' 处）'
    ].join('\n');
  }

  function indexNames(byId) {
    const names=new Map();
    for(const spot of byId.values()) {
      for(const name of new Set([spot.name,spot.displayName,spot.officialName].filter(Boolean))) {
        if(!names.has(name)) names.set(name,[]);
        names.get(name).push(spot);
      }
    }
    return names;
  }

  function parse(text, byId) {
    if (text.length > 500_000) throw new Error('内容过长，请只粘贴 AI 返回的 JSON。');
    let source=text.trim();
    const fence=/^```(?:json)?\s*([\s\S]*?)\s*```$/i.exec(source);
    if (fence) source=fence[1];
    let result;
    try { result=JSON.parse(source); }
    catch { throw new Error('JSON 无法解析。请复制完整结果，检查引号、逗号和括号。'); }
    if (!result || result.format!==format || result.version!==1 || !Array.isArray(result.ids) ||
        Object.keys(result).some(k=>!['format','version','ids'].includes(k))) {
      throw new Error('格式应为 {"format":"shanhe-6a","version":1,"ids":[…]}，仅包含这三个字段。');
    }
    const ids=new Set();
    let names;
    for (const [index,entry] of result.ids.entries()) {
      const value=typeof entry==='string'?entry.trim():'';
      const label='第 '+(index+1)+' 项'+(value?'「'+value.slice(0,80)+'」':'');
      if (!value) throw new Error(label+'请填写景区中文名或已有 ID。');
      let spot=byId.get(value);
      if (!spot) {
        names??=indexNames(byId);
        const matches=names.get(value);
        if (!matches) throw new Error(label+'在本版地图中未匹配到。请核对中文名、完整官方名称或已有 ID。');
        const five=matches.filter(candidate=>candidate.level===5);
        if(five.length>1) {
          const choices=five.map(s=>s.province+' · '+s.city+'（'+s.id+'）').join('、');
          throw new Error(label+'有多个同名 5A 景区，请改用对应 ID：'+choices);
        }
        spot=five[0]||matches[0];
      }
      if (spot.level!==5) throw new Error(label+'的官方等级不是 5A，请移除后重试。');
      ids.add(spot.id);
    }
    return [...ids];
  }
  return {includes, seedChanges, prompt, parse};
})();
if(typeof module!=='undefined' && module.exports) module.exports=AtlasSix;
