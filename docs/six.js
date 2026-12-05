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
    const candidate = s => [s.id, s.displayName || s.name, s.province, s.city, s.feature?.type || s.type].join(' | ');
    const seeds = catalog.filter(s => marks[s.id]?.visited && marks[s.id]?.sixSeed);
    const suggestions = catalog.filter(s => marks[s.id]?.sixAI && !marks[s.id]?.sixSeed);
    const five = catalog.filter(s => s.level === 5);
    return [
      '请为我的旅行地图推荐可以列为「个人 6A」的景区。「个人 6A」代表我特别珍视的景区，官方等级保持原样。',
      '根据我亲自去过且特别喜欢的样本推断旅行偏好，综合自然风景、文化与历史价值、独特性和知名度，按照与我的偏好契合的程度排序。若我没有填写样本，请依据这些维度给出少量通用候选。',
      '只能从下方完整的 5A 名录选择。跳过两个已有清单中的景区，保留原始 ID，可以返回空数组。只输出一个 JSON 对象，格式如下：',
      '{"format":"shanhe-6a","version":1,"ids":[]}',
      '把选中的景区 ID 以字符串填入 ids。不要添加解释、理由或其他字段。',
      '我去过且特别喜欢的景区（ID | 景区 | 省 | 市 | 类型）',
      ...seeds.map(candidate), ...(seeds.length ? [] : ['（还没有样本）']),
      '已收录的 AI 推荐（仅用于去重）',
      ...suggestions.map(candidate), ...(suggestions.length ? [] : ['（无）']),
      '本版完整 5A 名录，共 '+five.length+' 处（ID | 景区 | 省 | 市 | 类型）',
      ...five.map(candidate)
    ].join('\n');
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
    for (const [index,id] of result.ids.entries()) {
      if (typeof id!=='string' || !byId.has(id)) {
        const label=typeof id==='string'?'「'+id.slice(0,80)+'」':'';
        throw new Error('第 '+(index+1)+' 项'+label+'无法匹配景区 ID。请让 AI 使用提示词名录中的原始 ID。');
      }
      if (byId.get(id).level!==5) throw new Error('第 '+(index+1)+' 项「'+id+'」的官方等级不是 5A，请移除后重试。');
      ids.add(id);
    }
    return [...ids];
  }
  return {includes, seedChanges, prompt, parse};
})();
if(typeof module!=='undefined' && module.exports) module.exports=AtlasSix;
