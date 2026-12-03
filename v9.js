(() => {
  'use strict';

  const V9_VERSION = '9.9.1';
  const KEYS = {
    results: 'soutu-pro-v9-results',
    watch: 'soutu-pro-v9-watch',
    cases: 'soutu-pro-v9-cases',
    evidence: 'soutu-pro-v9-evidence',
    weights: 'soutu-pro-v9-weights',
    view: 'soutu-pro-v9-view'
  };
  const DEFAULT_WEIGHTS = { visual: 0.5, structure: 0.3, text: 0.2 };
  const MAX_RESULTS = 180;
  const MAX_AI_RESULTS = 16;

  const read = (k, fallback) => { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : fallback; } catch { return fallback; } };
  const write = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch { return false; } };
  const escapeHtml = (v='') => String(v).replace(/[&<>'"]/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;',"'":'&#39;','"':'&quot;'}[c]));
  const uid = () => crypto.randomUUID?.() || `${Date.now()}-${Math.random().toString(16).slice(2)}`;
  const bridge = () => window.SOUTU_BRIDGE || null;

  const state = {
    results: read(KEYS.results, []).filter(r=>r.engine!=='demo').map(r=>r.scores?.sourceEvidence!=null&&!Number.isFinite(r.scores?.visual)&&!Number.isFinite(r.scores?.structure)?{...r,scores:{sourceEvidence:r.scores.sourceEvidence}}:r),
    watch: read(KEYS.watch, []),
    cases: read(KEYS.cases, []),
    evidence: read(KEYS.evidence, []),
    weights: {...DEFAULT_WEIGHTS, ...read(KEYS.weights, {})},
    selected: new Set(),
    filter: '',
    domain: 'all',
    mode: read(KEYS.view, 'results'),
    sort: 'score',
    hideDuplicates: false,
    sourceFeatures: null,
    featureCache: new Map(),
    aiModel: null,
    exif: null,
    translation: '',
    importedAt: 0,
  };

  function normalizeWeights(w) {
    const safe = { visual: Math.max(.05, Number(w.visual)||0), structure: Math.max(.05, Number(w.structure)||0), text: Math.max(.05, Number(w.text)||0) };
    const sum = safe.visual + safe.structure + safe.text;
    return { visual: safe.visual/sum, structure: safe.structure/sum, text: safe.text/sum };
  }
  state.weights = normalizeWeights(state.weights);

  function compactResult(r){
    const image=String(r.image||r.thumbnail||'');
    return {...r,
      title:String(r.title||'').slice(0,320),
      snippet:String(r.snippet||'').slice(0,700),
      image:/^https?:/i.test(image)?image:'',
      thumbnail:/^https?:/i.test(String(r.thumbnail||''))?r.thumbnail:'',
      product:r.product&&typeof r.product==='object'?Object.fromEntries(Object.entries(r.product).map(([k,v])=>[k,typeof v==='string'?v.slice(0,500):v])):{}
    };
  }
  function persist() {
    let results=state.results.slice(0, MAX_RESULTS).map(compactResult);
    if(!write(KEYS.results,results)){
      results=results.slice(0,80);
      state.results=results;
      write(KEYS.results,results);
      bridge()?.toast?.('本机存储接近上限','已自动压缩研究结果，原始网页链接仍保留。','error');
    }
    if(!write(KEYS.watch,state.watch.slice(0,100)))write(KEYS.watch,state.watch.slice(0,40));
    if(!write(KEYS.cases,state.cases)||!write(KEYS.evidence,state.evidence))bridge()?.toast?.('证据保存失败','本机存储空间不足；请先导出备份，审核历史不会自动裁剪。','error');
    write(KEYS.weights,state.weights);
    write(KEYS.view,state.mode);
  }

  function root() { return document.querySelector('#v9Root'); }
  function icon(name) { return `<svg aria-hidden="true"><use href="#i-${name}"></use></svg>`; }
  function domainOf(url='') { try { return new URL(url).hostname.replace(/^www\./,''); } catch { return ''; } }
  function canonicalUrl(raw='') {
    try {
      const u = new URL(raw);
      ['utm_source','utm_medium','utm_campaign','utm_term','utm_content','gclid','fbclid','ref','tag'].forEach(k=>u.searchParams.delete(k));
      u.hash='';
      return `${u.origin}${u.pathname}${u.search}`.replace(/\/$/,'');
    } catch { return raw; }
  }
  function tokenSet(text='') {
    return new Set(String(text).toLowerCase().replace(/[^a-z0-9\u4e00-\u9fff]+/g,' ').split(/\s+/).filter(x=>x.length>1));
  }
  function jaccard(a,b) {
    const A=tokenSet(a),B=tokenSet(b); if(!A.size||!B.size)return 0;
    let inter=0; A.forEach(x=>{if(B.has(x))inter++});
    return inter/(A.size+B.size-inter);
  }
  function hamming(a='',b='') { if(!a||!b||a.length!==b.length)return 1; let d=0; for(let i=0;i<a.length;i++)if(a[i]!==b[i])d++; return d/a.length; }
  function cosine(a=[],b=[]) { if(!a.length||a.length!==b.length)return 0; let dot=0,aa=0,bb=0; for(let i=0;i<a.length;i++){dot+=a[i]*b[i];aa+=a[i]*a[i];bb+=b[i]*b[i]} return aa&&bb?dot/(Math.sqrt(aa)*Math.sqrt(bb)):0; }
  function clamp01(n){return Math.max(0,Math.min(1,n||0));}
  function scorePct(n){return Math.round(clamp01(n)*100);}
  function fmtDate(ts){try{return new Date(ts).toLocaleString()}catch{return '—'}}

  function proxyUrl(url) { return `/api/image-proxy?url=${encodeURIComponent(url)}`; }
  function remoteImageUrl(result) { return result.image || result.thumbnail || result.product?.image || ''; }

  function renderShell() {
    const el=root(); if(!el)return;
    el.innerHTML=`
      <section class="v9-hero">
        <div><span class="section-kicker">V9 INVESTIGATION HUB</span><h1>图片调查与商品溯源</h1><p>上传图片查找来源，采集真实商品页与供应商线索，在这里比较、留证、追踪并保存调查项目。</p></div>
        <div class="v9-hero-actions">
          <label class="secondary-btn v9-import">${icon('upload')}导入采集 JSON<input id="v9Import" type="file" accept="application/json,.json" hidden></label>
          <button class="secondary-btn" id="v9SaveCase">${icon('save')}保存调查项目</button>
          <button class="secondary-btn" id="v9ExportJson">${icon('download')}JSON</button>
          <button class="secondary-btn" id="v9ExportXlsx">${icon('grid')}Excel</button>
          <button class="primary-btn" id="v9Print">${icon('download')}报告 / PDF</button>
        </div>
      </section>
      <section class="v9-source-card" id="v9Source"></section>
      <section class="investigation-workflow" id="v9Workflow"></section>
      <section class="v9-stats" id="v9Stats"></section>
      <section class="v9-toolbar">
        <div class="v9-tabs" role="tablist">
          <button data-v9-mode="results">结果</button><button data-v9-mode="domains">域名聚类</button><button data-v9-mode="timeline">来源时间线</button><button data-v9-mode="watch">价格 / 生命周期</button><button data-v9-mode="graph">品牌关系图</button><button data-v9-mode="evidence">证据</button><button data-v9-mode="cases">调查项目</button>
        </div>
        <div class="v9-controls">
          <input id="v9Filter" placeholder="筛标题、域名、SKU…" autocomplete="off">
          <select id="v9Domain"><option value="all">全部域名</option></select>
          <select id="v9Sort"><option value="score">综合相似度</option><option value="visual">视觉相似度</option><option value="structure">结构相似度</option><option value="resolution">高清原图优先</option><option value="price">价格</option><option value="recent">最近采集</option></select>
          <button class="secondary-btn compact" id="v9AiRank">${icon('sparkles')}AI 重排</button>
          <button class="secondary-btn compact" id="v9Dedupe">${icon('grid')}智能去重</button>
          <button class="secondary-btn compact" id="v9Compare">${icon('origin')}比较选中</button>
        </div>
        <div class="v9-selection-bar" id="v9SelectionBar" hidden>
          <div class="v9-selection-summary"><button class="secondary-btn compact" id="v9SelectVisible">全选筛选结果</button><button class="secondary-btn compact" id="v9ClearSelection">取消选择</button><span id="v9SelectionCount" role="status" aria-live="polite"></span></div>
          <div class="v9-selection-actions"><button class="secondary-btn compact" id="v9SaveSelectedEvidence">批量留证</button><button class="secondary-btn compact" id="v9WatchSelected">批量追踪</button><button class="secondary-btn compact" id="v9ExportCsv">导出筛选 CSV</button></div>
        </div>
      </section>
      <section id="v9Body"></section>
      <section class="v9-bottom-grid">
        <article class="v9-panel"><div class="v9-panel-head"><div><span class="section-kicker">INDUSTRIAL MODE</span><h2>工业产品 / CAD 找同款</h2></div></div><p>结构优先比较轮廓、门窗、百叶、加强筋与五金节点；适合工具房、雨棚、温室、花圃和线描图。</p><div class="v9-action-row"><button class="secondary-btn" id="v9Industrial">结构优先</button><button class="secondary-btn" id="v9Edge">生成线稿增强</button><button class="secondary-btn" id="v9Slices">生成搜索切片</button></div><div id="v9Weights" class="v9-weight-row"></div></article>
        <article class="v9-panel"><div class="v9-panel-head"><div><span class="section-kicker">OCR / METADATA</span><h2>文字、品牌与 EXIF</h2></div></div><div id="v9Metadata"></div><div class="v9-translate"><select id="v9TranslateLang"><option value="zh-CN">翻译为中文</option><option value="en">Translate to English</option><option value="es">Español</option><option value="pt">Português</option></select><button class="secondary-btn compact" id="v9Translate">翻译 OCR</button></div><div id="v9Translation" class="v9-translation"></div></article>
      </section>
      <div class="modal-backdrop hidden" id="v9CompareModal"><div class="modal modal-wide v9-compare-modal"><div class="modal-head"><h2>图片与商品对比</h2><button class="icon-btn" id="v9CompareClose" aria-label="关闭">${icon('x')}</button></div><div id="v9CompareBody"></div></div></div>
      <section id="v9PrintReport" class="v9-print-report" aria-hidden="true"></section>
    `;
  }

  function stats() {
    const domains = new Set(state.results.map(r=>r.domain||domainOf(r.url)).filter(Boolean));
    const products=state.results.filter(r=>Object.values(r.product||{}).some(value=>value!==''&&value!=null)).length;
    const prices=state.results.filter(r=>r.price||r.product?.price).length;
    return [
      ['采集结果',state.results.length,'list'],['独立域名',domains.size,'grid'],['商品结构',products,'shopping'],['带价格',prices,'star'],['追踪中',state.watch.length,'clock'],['证据',state.evidence.length,'save']
    ];
  }
  function renderStats(){const el=document.querySelector('#v9Stats');if(!el)return;el.innerHTML=stats().map(([t,n,i])=>`<article>${icon(i)}<div><b>${n}</b><span>${t}</span></div></article>`).join('');}

  function getAnalysis(){return bridge()?.analysis?.()||{};}
  function activeSource(){return bridge()?.source?.()||null;}
  function sourceQuery(){return window.SOUTU_INVESTIGATION?.query?.()||bridge()?.primaryQuery?.()||'';}

  async function renderSource() {
    const el=document.querySelector('#v9Source'); if(!el)return;
    const src=activeSource(),analysis=getAnalysis();
    if(!src){el.innerHTML=`<div class="v9-empty-inline">${icon('image')}<div><b>当前没有源图片</b><p>在下方上传或拖入图片，也可直接采集商品页和图片来源链接。</p></div></div>`;return;}
    const brands=brandCandidates(analysis.ocr||'');
    el.innerHTML=`<div class="v9-source-thumb">${src.activeUrl?`<img src="${escapeHtml(src.activeUrl)}" alt="源图片">`:icon('image')}</div><div class="v9-source-main"><span class="section-kicker">SOURCE IMAGE</span><h2>${escapeHtml(src.name||'当前图片')}</h2><p>${escapeHtml(sourceQuery()||'尚未生成主搜索词')}</p><div class="v9-chip-row">${brands.map(x=>`<span>品牌候选 · ${escapeHtml(x)}</span>`).join('')}${(analysis.barcodes||[]).map(x=>`<span>编码 · ${escapeHtml(x)}</span>`).join('')}</div></div><div class="v9-source-actions"><button class="secondary-btn compact" id="v9RefreshSource">刷新源特征</button><button class="secondary-btn compact" id="v9AnalyzeSource">智能分析</button></div>`;
    if(!state.exif) try{const metadata=await parseExif(await bridge()?.blob?.());if(activeSource()?.activeUrl===src.activeUrl){state.exif=metadata;renderMetadata()}}catch{}
  }

  function brandCandidates(text=''){
    const lines=String(text).split(/\n+/).map(x=>x.trim()).filter(Boolean); const out=[];
    for(const line of lines){const clean=line.replace(/[^A-Za-z0-9&+\- .]/g,' ').replace(/\s+/g,' ').trim();if(clean.length<2||clean.length>32)continue;if(/^\d/.test(clean))continue;const upper=(clean.match(/[A-Z]/g)||[]).length;const letters=(clean.match(/[A-Za-z]/g)||[]).length;if(letters>=2&&(upper/letters>.45||clean.split(' ').length<=2))out.push(clean)}
    return [...new Set(out)].slice(0,5);
  }

  function productText(r){const p=r.product||{};return [r.title,r.snippet,p.name,p.brand,p.sku,p.mpn,p.gtin,p.model].filter(Boolean).join(' ')}
  function displayPrice(r){const value=String(r.price||r.product?.price||'').trim(),currency=String(r.product?.currency||'').trim();return value&&currency&&!value.toUpperCase().includes(currency.toUpperCase())?`${value} ${currency}`:value;}
  function resultPriceNumber(r){const raw=r.price||r.product?.price||'';const m=String(raw).replace(/,/g,'').match(/-?\d+(?:\.\d+)?/);return m?Number(m[0]):0;}
  function resultDate(r){const raw=r.date||r.published||r.capturedAt;const t=raw?Date.parse(raw)||Number(raw):0;return Number.isFinite(t)?t:0;}
  function dedupeBasic(items){const seen=new Map(),out=[];for(const r of items){const k=`${canonicalUrl(r.url)}|${String(r.title||'').toLowerCase().replace(/\s+/g,' ').slice(0,120)}`;if(seen.has(k)){const first=seen.get(k);if(!first.visualEvidence&&r.visualEvidence)first.visualEvidence=r.visualEvidence;continue}seen.set(k,r);out.push(r)}return out;}
  function filteredResults(){
    let list=state.results.slice();const q=state.filter.toLowerCase().trim();
    if(q)list=list.filter(r=>productText(r).toLowerCase().includes(q)||(r.domain||'').toLowerCase().includes(q));
    if(state.domain!=='all')list=list.filter(r=>(r.domain||domainOf(r.url))===state.domain);
    if(state.hideDuplicates)list=list.filter(r=>!r.duplicateOf);
    const key=state.sort;
    list.sort((a,b)=>{
      if(key==='visual')return (b.scores?.visual||0)-(a.scores?.visual||0);
      if(key==='structure')return (b.scores?.structure||0)-(a.scores?.structure||0);
      if(key==='resolution')return ((b.width||0)*(b.height||0))-((a.width||0)*(a.height||0));
      if(key==='price')return resultPriceNumber(a)-resultPriceNumber(b);
      if(key==='recent')return resultDate(b)-resultDate(a);
      return (b.scores?.overall||0)-(a.scores?.overall||0);
    });
    return list;
  }

  function renderDomainOptions(){const sel=document.querySelector('#v9Domain');if(!sel)return;const counts={};state.results.forEach(r=>{const d=r.domain||domainOf(r.url)||'unknown';counts[d]=(counts[d]||0)+1});const current=state.domain;sel.innerHTML='<option value="all">全部域名</option>'+Object.entries(counts).sort((a,b)=>b[1]-a[1]).map(([d,n])=>`<option value="${escapeHtml(d)}">${escapeHtml(d)} (${n})</option>`).join('');sel.value=counts[current]?current:'all';state.domain=sel.value;}

  function selectedResults(){return state.results.filter(r=>state.selected.has(r.id));}
  function renderSelection(){
    const valid=new Set(state.results.map(r=>r.id));state.selected.forEach(id=>{if(!valid.has(id))state.selected.delete(id)});
    const bar=document.querySelector('#v9SelectionBar');if(!bar)return;
    bar.hidden=state.mode!=='results'||!state.results.length;
    const visible=filteredResults(),selected=selectedResults(),hidden=selected.length-visible.filter(r=>state.selected.has(r.id)).length;
    document.querySelector('#v9SelectionCount').textContent=`已选 ${selected.length} 条${hidden?`（${hidden} 条被筛选隐藏）`:''}${selected.length>4?' · 图片对比最多 4 条':''}`;
    document.querySelector('#v9SelectVisible').disabled=!visible.length;
    document.querySelector('#v9ClearSelection').disabled=!selected.length;
    for(const id of ['v9SaveSelectedEvidence','v9WatchSelected'])document.querySelector('#'+id).disabled=!selected.length;
    const csv=document.querySelector('#v9ExportCsv');csv.disabled=!selected.length&&!visible.length;csv.textContent=selected.length?'导出所选 CSV':'导出筛选 CSV';
    const compare=document.querySelector('#v9Compare');compare.disabled=!selected.length||selected.length>4;compare.title=selected.length>4?'请保留 1–4 条结果进行对比':'比较所选的 1–4 条结果';
  }

  function resultCard(r){
    const img=remoteImageUrl(r),selected=state.selected.has(r.id),label=r.manualLabel||'',p=r.product||{};
    return `<article class="v9-result-card ${selected?'selected':''} ${r.duplicateOf?'duplicate':''}" data-result-id="${r.id}">
      <label class="v9-select"><input type="checkbox" aria-label="选择 ${escapeHtml(r.title||'结果')}" data-result-select="${r.id}" ${selected?'checked':''}><span>${icon('check')}</span></label>
      <div class="v9-result-image">${img?`<img src="${escapeHtml(proxyUrl(img))}" alt="" loading="lazy" referrerpolicy="no-referrer">`:icon('image')}<span class="v9-source-badge">${escapeHtml(r.engine||r.source||'采集')}</span>${r.width&&r.height?`<em>${r.width}×${r.height}${r.quality?.sharpness?` · 清晰 ${Math.round(r.quality.sharpness*100)}`:''}</em>`:''}</div>
      <div class="v9-result-body"><div class="v9-result-title"><b>${escapeHtml(r.title||p.name||'未命名结果')}</b><small>${escapeHtml(r.domain||domainOf(r.url)||'')}</small></div>
      <div class="v9-score-row"><span title="尚未计算时显示横线">${Number.isFinite(r.scores?.overall)?scorePct(r.scores.overall):'—'}<small>综合</small></span><span>${Number.isFinite(r.scores?.visual)?scorePct(r.scores.visual):'—'}<small>视觉</small></span><span>${Number.isFinite(r.scores?.structure)?scorePct(r.scores.structure):'—'}<small>结构</small></span></div>
      <p>${escapeHtml((r.snippet||[p.brand,p.sku,p.model].filter(Boolean).join(' · ')||'暂无摘要').slice(0,160))}</p>
      <div class="v9-result-meta">${(r.price||p.price)?`<strong>${escapeHtml(displayPrice(r))}</strong>`:''}${p.brand?`<span>${escapeHtml(p.brand)}</span>`:''}${p.sku?`<span>SKU ${escapeHtml(p.sku)}</span>`:''}${r.observedPrice?`<span class="warn">文本价格 ${escapeHtml(r.observedPrice)} · 待核对</span>`:''}${r.duplicateOf?'<span class="warn">疑似重复</span>':''}</div>
      ${r.visualEvidence?`<p class="v9-visual-evidence">检索证据：${escapeHtml(r.visualEvidence.matchType==='exact'?'精确候选':'视觉候选')} · ${escapeHtml(r.visualEvidence.providers.join(' / ')||'服务未知')} · ${escapeHtml(({equal:'导入记录：解码像素一致',different:'解码像素不同',dimensions:'尺寸不同',unavailable:'无法核验'})[r.visualEvidence.pixelEvidence?.status]||'未核验像素')}${r.visualEvidence.archiveEvidence?' · 存档日期 '+escapeHtml(r.visualEvidence.archiveEvidence.date):''}</p>`:''}<div class="v9-labels"><button data-label="same" class="${label==='same'?'active':''}">完全同款</button><button data-label="similar" class="${label==='similar'?'active':''}">类似</button><button data-label="irrelevant" class="${label==='irrelevant'?'active':''}">不相关</button></div>
      <div class="v9-result-actions"><a href="${escapeHtml(r.url||'#')}" target="_blank" rel="noopener noreferrer">来源 ${icon('arrow-up-right')}</a><button data-action="compare">对比</button><button data-action="watch">追踪</button><button data-action="evidence">留证</button><button data-action="supplier">找供应商</button><button data-action="batch">加入批量</button><button data-action="remove">移除</button></div></div></article>`;
  }

  function renderResults(){const body=document.querySelector('#v9Body');if(!body)return;const list=filteredResults();if(!list.length){body.innerHTML=state.results.length?'<div class="v9-empty-inline"><p>没有匹配当前筛选条件的结果。</p><button class="secondary-btn" data-v9-reset-filter>清除筛选</button></div>':emptyCollector();return}body.innerHTML=`<div class="v9-result-grid">${list.map(resultCard).join('')}</div>`;}
  function emptyCollector(){return `<div class="v9-empty"><div>${icon('scan')}</div><h2>还没有真实调查结果</h2><p>在上方查询公开图片，或粘贴商品页、供应商页和图片来源链接进行采集。结果加入后即可对比、留证和保存项目。</p><details><summary>已有采集数据？</summary><p>可使用顶部“导入采集 JSON”；Chrome / Edge 扩展也支持采集搜索结果页。</p><a class="secondary-btn" href="https://github.com/guodongbuding66-spec/soutu-pro/tree/main/extension" target="_blank" rel="noopener noreferrer">查看扩展安装说明</a></details></div>`;}

  function renderDomains(){const body=document.querySelector('#v9Body');if(!body)return;const groups={};state.results.forEach(r=>{const d=r.domain||domainOf(r.url)||'unknown';(groups[d]??=[]).push(r)});body.innerHTML=`<div class="v9-domain-grid">${Object.entries(groups).sort((a,b)=>b[1].length-a[1].length).map(([d,items])=>`<article><div><b>${escapeHtml(d)}</b><span>${items.length} 条</span></div><p>${escapeHtml(items.slice(0,3).map(x=>x.title).filter(Boolean).join(' · ').slice(0,150))}</p><button data-domain-focus="${escapeHtml(d)}">只看这个域名</button></article>`).join('')||emptyCollector()}</div>`;}
  function renderTimeline(){const body=document.querySelector('#v9Body');if(!body)return;const list=state.results.slice().sort((a,b)=>resultDate(a)-resultDate(b));body.innerHTML=`<div class="v9-timeline">${list.map(r=>`<article><time>${r.date||r.published?'页面日期':'采集时间'}<br>${resultDate(r)?fmtDate(resultDate(r)):'日期未知'}</time><span></span><div><b>${escapeHtml(r.title||'结果')}</b><small>${escapeHtml(r.domain||domainOf(r.url))}</small><a href="${escapeHtml(r.url||'#')}" target="_blank" rel="noopener noreferrer">打开来源</a></div></article>`).join('')||emptyCollector()}</div>`;}
  function renderWatch(){const body=document.querySelector('#v9Body');if(!body)return;body.innerHTML=`<div class="v9-watch-head"><p>本机追踪价格、页面状态与最近变化。刷新时由 Vercel Function 读取公开页面；遇到反爬站点会明确标记失败。</p><button class="primary-btn" id="v9RefreshWatch">${icon('clock')}刷新全部</button></div><div class="v9-watch-list">${state.watch.map(w=>`<article data-watch-id="${w.id}"><div><b>${escapeHtml(w.title||w.url)}</b><small>${escapeHtml(domainOf(w.url))}</small></div><div class="v9-watch-status"><strong>${escapeHtml(w.lastPrice||'价格未知')}</strong><span>${escapeHtml(w.status||'待刷新')}</span><small>${w.lastChecked?fmtDate(w.lastChecked):'尚未检查'}</small></div><a href="${escapeHtml(w.url)}" target="_blank" rel="noopener noreferrer">打开</a><button data-watch-refresh="${w.id}">刷新</button><button data-watch-remove="${w.id}">移除</button></article>`).join('')||'<div class="v9-empty-inline">暂无追踪商品。</div>'}</div>`;}
  function renderGraph(){const body=document.querySelector('#v9Body');if(!body)return;const brand=brandCandidates(getAnalysis().ocr||'')[0]||'当前产品';const domains=[...new Set(state.results.map(r=>r.domain||domainOf(r.url)).filter(Boolean))].slice(0,12);const suppliers=[...new Set(state.results.filter(r=>/alibaba|made-in-china|globalsources/i.test(r.domain||domainOf(r.url))).map(r=>r.domain||domainOf(r.url)))].slice(0,6);body.innerHTML=relationshipSvg(brand,domains,suppliers);}
  function relationshipSvg(brand,domains,suppliers){const nodes=[{id:'brand',label:brand,type:'brand'},...domains.map((d,i)=>({id:`d${i}`,label:d,type:suppliers.includes(d)?'supplier':'domain'}))];const W=1000,H=520,cx=500,cy=250,R=190;nodes.forEach((n,i)=>{if(i===0){n.x=cx;n.y=cy}else{const a=(i-1)/(nodes.length-1||1)*Math.PI*2;n.x=cx+Math.cos(a)*R;n.y=cy+Math.sin(a)*R}});return `<div class="v9-graph-wrap"><svg viewBox="0 0 ${W} ${H}" role="img" aria-label="品牌与来源关系图">${nodes.slice(1).map(n=>`<line x1="${cx}" y1="${cy}" x2="${n.x}" y2="${n.y}"/>`).join('')}${nodes.map(n=>`<g class="${n.type}"><circle cx="${n.x}" cy="${n.y}" r="${n.type==='brand'?54:36}"/><text x="${n.x}" y="${n.y+4}" text-anchor="middle">${escapeHtml(n.label.slice(0,18))}</text></g>`).join('')}</svg><p>中心为当前品牌/产品候选，外围为已采集来源；B2B 来源会按供应商节点标识。</p></div>`;}

  function renderCases(){const body=document.querySelector('#v9Body');if(!body)return;body.innerHTML=`<div class="v9-case-grid">${state.cases.map(c=>`<article data-case-id="${c.id}"><div><span class="section-kicker">CASE</span><h3>${escapeHtml(c.name)}</h3><p>${escapeHtml(c.query||'无主搜索词')}</p><small>${fmtDate(c.createdAt)} · ${(c.results||[]).length} 结果 · ${(c.evidence||[]).length} 证据</small></div><div class="v9-action-row"><button data-case-open="${c.id}">打开项目</button><button data-case-export="${c.id}">导出</button><button data-case-delete="${c.id}">删除</button></div></article>`).join('')||'<div class="v9-empty-inline">暂无调查项目。点击页面顶部“保存调查项目”即可创建。</div>'}</div>`;}
  function renderEvidence(){const body=document.querySelector('#v9Body');if(!body)return;body.innerHTML=`<div class="v9-evidence-head"><p>证据记录包含采集时间、来源 URL、标题、价格、规格和人工判断；浏览器扩展的“保存证据快照”还会同时下载当前页面截图。</p><button class="secondary-btn" id="v9EvidenceExport">导出证据 JSON</button></div><div class="v9-evidence-list">${state.evidence.map(e=>`<article><time>${fmtDate(e.capturedAt)}</time><div><b>${escapeHtml(e.title||'证据')}</b><small>${escapeHtml(e.domain||domainOf(e.url))}</small><p>${escapeHtml((e.note||e.price||'').slice(0,160))}</p></div><a href="${escapeHtml(e.url||'#')}" target="_blank" rel="noopener noreferrer">来源</a><button data-evidence-remove="${e.id}">删除</button></article>`).join('')||'<div class="v9-empty-inline">暂无证据记录。</div>'}</div>`;}

  function renderBody(){
    document.querySelectorAll('[data-v9-mode]').forEach(b=>b.classList.toggle('active',b.dataset.v9Mode===state.mode));
    if(state.mode==='domains')renderDomains();else if(state.mode==='timeline')renderTimeline();else if(state.mode==='watch')renderWatch();else if(state.mode==='graph')renderGraph();else if(state.mode==='evidence')renderEvidence();else if(state.mode==='cases')renderCases();else renderResults();
    renderSelection();
  }
  function renderWeights(){const el=document.querySelector('#v9Weights');if(!el)return;el.innerHTML=`<span>视觉 ${Math.round(state.weights.visual*100)}%</span><span>结构 ${Math.round(state.weights.structure*100)}%</span><span>文字 ${Math.round(state.weights.text*100)}%</span>`;}
  function renderMetadata(){const el=document.querySelector('#v9Metadata');if(!el)return;const a=getAnalysis(),ex=state.exif||{},brands=brandCandidates(a.ocr||'');el.innerHTML=`<dl class="v9-meta-list"><div><dt>品牌候选</dt><dd>${brands.map(escapeHtml).join(' · ')||'—'}</dd></div><div><dt>型号 / 条码</dt><dd>${(a.barcodes||[]).map(escapeHtml).join(' · ')||extractModel(a.ocr||'')||'—'}</dd></div><div><dt>相机</dt><dd>${escapeHtml([ex.Make,ex.Model].filter(Boolean).join(' ')||'—')}</dd></div><div><dt>拍摄时间</dt><dd>${escapeHtml(ex.DateTimeOriginal||ex.DateTime||'—')}</dd></div><div><dt>软件</dt><dd>${escapeHtml(ex.Software||'—')}</dd></div>${Number.isFinite(ex.latitude)?`<div><dt>GPS</dt><dd>${ex.latitude.toFixed(5)}, ${ex.longitude.toFixed(5)}</dd></div>`:''}</dl>`;}
  function render(){renderStats();renderSource();renderDomainOptions();renderWeights();renderMetadata();renderBody();}

  function extractModel(text=''){const m=String(text).match(/\b(?:model|型号|type|sku|item)\s*[:#-]?\s*([A-Z0-9][A-Z0-9._\/-]{2,24})/i);return m?m[1]:'';}

  async function imageFeatures(url) {
    if(!url)return null;if(state.featureCache.has(url))return state.featureCache.get(url);
    const p=(async()=>{
      const img=new Image();img.crossOrigin='anonymous';img.referrerPolicy='no-referrer';img.src=url.startsWith('data:')||url.startsWith('blob:')?url:proxyUrl(url);await img.decode();
      const c=document.createElement('canvas'),w=64,h=Math.max(24,Math.round(64*(img.naturalHeight/img.naturalWidth)));c.width=w;c.height=Math.min(96,h);const ctx=c.getContext('2d',{willReadFrequently:true});ctx.drawImage(img,0,0,c.width,c.height);const d=ctx.getImageData(0,0,c.width,c.height).data;
      const hist=new Array(64).fill(0);let mean=0,edgeBits='';
      const gray=new Float32Array(c.width*c.height);for(let i=0,j=0;i<d.length;i+=4,j++){const g=.299*d[i]+.587*d[i+1]+.114*d[i+2];gray[j]=g;mean+=g;const ri=Math.min(3,d[i]>>6),gi=Math.min(3,d[i+1]>>6),bi=Math.min(3,d[i+2]>>6);hist[ri*16+gi*4+bi]++}mean/=gray.length;
      const dhC=document.createElement('canvas');dhC.width=9;dhC.height=8;dhC.getContext('2d').drawImage(img,0,0,9,8);const dd=dhC.getContext('2d').getImageData(0,0,9,8).data;let dh='';for(let y=0;y<8;y++)for(let x=0;x<8;x++){const a=(y*9+x)*4,b=(y*9+x+1)*4;const ga=.299*dd[a]+.587*dd[a+1]+.114*dd[a+2],gb=.299*dd[b]+.587*dd[b+1]+.114*dd[b+2];dh+=ga>gb?'1':'0'}
      const edgeC=document.createElement('canvas');edgeC.width=9;edgeC.height=8;const ectx=edgeC.getContext('2d');ectx.drawImage(img,0,0,9,8);const ed=ectx.getImageData(0,0,9,8).data,eg=[];for(let i=0;i<72;i++)eg.push(.299*ed[i*4]+.587*ed[i*4+1]+.114*ed[i*4+2]);for(let y=0;y<8;y++)for(let x=0;x<8;x++){const i=y*9+x;edgeBits+=Math.abs(eg[i+1]-eg[i])>18?'1':'0'}
      const sum=hist.reduce((a,b)=>a+b,0)||1;let edgeCount=0;for(const bit of edgeBits)if(bit==='1')edgeCount++;return{dhash:dh,edgehash:edgeBits,hist:hist.map(x=>x/sum),width:img.naturalWidth,height:img.naturalHeight,sharpness:edgeCount/Math.max(1,edgeBits.length)};
    })();state.featureCache.set(url,p);try{return await p}catch{state.featureCache.delete(url);return null}
  }
  async function sourceFeatures(){if(state.sourceFeatures)return state.sourceFeatures;const url=bridge()?.activeUrl?.();if(!url)return null;const features=await imageFeatures(url);if(bridge()?.activeUrl?.()===url)state.sourceFeatures=features;return features;}

  async function computeFeaturesForResult(r, withAI=false) {
    const imgUrl=remoteImageUrl(r); if(!imgUrl)return r;const sourceUrl=bridge()?.activeUrl?.();
    // Result fingerprints must not depend on source-image decoding. Dedupe compares
    // result-to-result and should continue to work even when the source image cannot
    // be decoded or is temporarily unavailable.
    const [src,feat]=await Promise.all([sourceFeatures().catch(()=>null),imageFeatures(imgUrl)]);
    if(sourceUrl!==bridge()?.activeUrl?.())throw new Error('源图片已更换，请重新计算相似度。');
    if(!feat)return r;
    r.width=feat.width;
    r.height=feat.height;
    r.quality={megapixels:(feat.width*feat.height)/1e6,sharpness:feat.sharpness};
    r.features={dhash:feat.dhash,edgehash:feat.edgehash,hist:feat.hist};

    const text=jaccard(sourceQuery()||getAnalysis().ocr||'', productText(r));
    if(!src)throw new Error('源图片无法读取，请重新上传本地原图后比较。');

    const visual=(1-hamming(src.dhash,feat.dhash))*.62+cosine(src.hist,feat.hist)*.38;
    const structure=1-hamming(src.edgehash,feat.edgehash);
    let ai=0;
    if(withAI){try{ai=await aiSimilarity(bridge()?.activeUrl?.(),imgUrl)}catch{ai=0}}
    if(sourceUrl!==bridge()?.activeUrl?.())throw new Error('源图片已更换，请重新计算相似度。');
    const visualFinal=ai?visual*.35+ai*.65:visual;
    r.scores={visual:clamp01(visualFinal),structure:clamp01(structure),text:clamp01(text)};
    r.scores.overall=clamp01(r.scores.visual*state.weights.visual+r.scores.structure*state.weights.structure+r.scores.text*state.weights.text);
    return r;
  }

  function v9Timeout(promise,ms,label='operation'){return Promise.race([Promise.resolve(promise),new Promise((_,reject)=>setTimeout(()=>reject(new Error(`${label} timed out after ${Math.round(ms/1000)}s`)),ms))])}
  async function loadScript(src,globalName,timeoutMs=15000){
    if(globalName&&window[globalName])return;
    const existing=[...document.scripts].find(s=>s.dataset.v9lib===globalName);
    if(existing?.dataset.failed==='1')existing.remove();
    await new Promise((resolve,reject)=>{
      let done=false;
      const s=(existing&&!existing.dataset.failed)?existing:document.createElement('script');
      const finish=(ok,error)=>{if(done)return;done=true;clearTimeout(timer);if(!ok){s.dataset.failed='1';s.remove();reject(error||new Error(`${globalName||'script'} load failed`))}else resolve()};
      if(!s.src){s.src=src;s.async=true;s.dataset.v9lib=globalName||src;document.head.appendChild(s)}
      s.addEventListener('load',()=>finish(true),{once:true});
      s.addEventListener('error',()=>finish(false,new Error(`${globalName||'script'} network load failed`)),{once:true});
      const timer=setTimeout(()=>finish(false,new Error(`${globalName||'script'} load timed out after ${Math.round(timeoutMs/1000)}s`)),timeoutMs);
      if(globalName&&window[globalName])finish(true)
    })
  }
  async function ensureAiModel(){if(state.aiModel)return state.aiModel;await loadScript('https://cdn.jsdelivr.net/npm/@tensorflow/tfjs@4.22.0/dist/tf.min.js','tf');await loadScript('https://cdn.jsdelivr.net/npm/@tensorflow-models/mobilenet@2.1.1/dist/mobilenet.min.js','mobilenet');state.aiModel=await v9Timeout(window.mobilenet.load({version:2,alpha:.75}),20000,'MobileNet model');return state.aiModel;}
  async function embedding(url){const model=await ensureAiModel();const img=new Image();img.crossOrigin='anonymous';img.referrerPolicy='no-referrer';img.src=url.startsWith('data:')||url.startsWith('blob:')?url:proxyUrl(url);await v9Timeout(img.decode(),12000,'image decode');const t=model.infer(img,true);const arr=Array.from(await v9Timeout(t.data(),12000,'embedding'));t.dispose?.();return arr;}
  async function aiSimilarity(a,b){const [x,y]=await Promise.all([embedding(a),embedding(b)]);return clamp01((cosine(x,y)+1)/2);}

  async function aiRank(){
    const b=document.querySelector('#v9AiRank');if(!b)return;if(!activeSource())return bridge()?.toast?.('请先上传源图片','相似度比较需要源图片与候选图片。','error');if(!state.results.some(remoteImageUrl))return bridge()?.toast?.('候选结果没有图片','采集带图片的来源网页，或手工填写图片直链。','error');
    b.disabled=true;b.textContent='AI 分析中…';
    try{
      const list=state.results.slice(0,MAX_AI_RESULTS);
      for(let i=0;i<list.length;i++){await computeFeaturesForResult(list[i],true);b.textContent=`AI ${i+1}/${list.length}`;renderStats()}
      state.sort='score';document.querySelector('#v9Sort').value='score';persist();render();
      bridge()?.toast?.('AI 重排完成',`已分析前 ${list.length} 个结果。`,'ok');
    }catch(e){bridge()?.toast?.('AI 重排未完成',e.message||'模型或图片加载失败。','error')}
    finally{b.disabled=false;b.innerHTML=`${icon('sparkles')}AI 重排`}
  }
  async function smartDedupe(){
    if(!state.results.length)return;
    const b=document.querySelector('#v9Dedupe');if(!b)return;b.disabled=true;b.textContent='计算指纹…';
    try{
      const list=state.results.slice(0,50);
      for(let i=0;i<list.length;i++){
        const current=list[i];
        current.duplicateOf='';
        const currentUrl=canonicalUrl(current.url||'');
        const imgUrl=remoteImageUrl(current);
        if(imgUrl){
          const feat=await imageFeatures(imgUrl);
          if(feat){
            current.width=feat.width;current.height=feat.height;
            current.quality={megapixels:(feat.width*feat.height)/1e6,sharpness:feat.sharpness};
            current.features={dhash:feat.dhash,edgehash:feat.edgehash,hist:feat.hist};
          }
        }
        for(let j=0;j<i;j++){
          const prev=list[j];
          const sameCanonical=currentUrl&&currentUrl===canonicalUrl(prev.url||'');
          const sameFingerprint=prev.features&&current.features
            && hamming(prev.features.dhash,current.features.dhash)<=.06
            && hamming(prev.features.edgehash,current.features.edgehash)<=.12;
          if(sameCanonical||sameFingerprint){current.duplicateOf=prev.id;break}
        }
      }
      state.hideDuplicates=true;persist();render();bridge()?.toast?.('智能去重完成','同链接与相似图片指纹已合并显示。','ok');
    }catch(e){bridge()?.toast?.('智能去重未完成',e.message||'部分远程图片无法读取。','error')}
    finally{b.disabled=false;b.innerHTML=state.hideDuplicates?`${icon('grid')}显示重复项`:`${icon('grid')}智能去重`}
  }

  function updateLearning(r,label){r.manualLabel=label;if(!['visual','structure','text'].some(key=>Number.isFinite(r.scores?.[key])))return;const target=label==='same'?1:label==='similar'?.55:0;const lr=.08;const features={visual:r.scores.visual||0,structure:r.scores.structure||0,text:r.scores.text||0};Object.keys(state.weights).forEach(k=>{const f=features[k];state.weights[k]=Math.max(.05,state.weights[k]+lr*(target-.45)*(f-.5))});state.weights=normalizeWeights(state.weights);state.results.forEach(x=>{if(['visual','structure','text'].some(key=>Number.isFinite(x.scores?.[key])))x.scores.overall=clamp01((x.scores.visual||0)*state.weights.visual+(x.scores.structure||0)*state.weights.structure+(x.scores.text||0)*state.weights.text)});persist();renderWeights();}

  async function addToBatch(r){const img=remoteImageUrl(r);if(!img)return bridge()?.toast?.('没有可加入的图片','该结果没有缩略图 URL。','error');try{const resp=await fetch(proxyUrl(img));if(!resp.ok)throw new Error('image fetch failed');const blob=await resp.blob();const file=new File([blob],`${(r.title||'result').replace(/[^\w\u4e00-\u9fff-]+/g,'-').slice(0,40)}.${blob.type.includes('png')?'png':'jpg'}`,{type:blob.type||'image/jpeg'});await bridge()?.addBatch?.([file]);bridge()?.setView?.('batch');}catch(e){bridge()?.toast?.('加入批量失败',e.message||'远程图片无法读取。','error')}}
  function storedList(key,fallback){try{const raw=localStorage.getItem(key),value=raw===null?fallback:JSON.parse(raw);return Array.isArray(value)?value:null}catch{return null}}
  function saveEvidenceItems(items,note=''){
    if(!items.length)return;
    const existing=storedList(KEYS.evidence,state.evidence);if(!existing)return bridge()?.toast?.('证据保存失败','已有记录无法读取，请检查本机数据后重试。','error');
    const next=existing.slice();let added=0;
    for(const r of items){
      if(next.some(e=>canonicalUrl(e.url)===canonicalUrl(r.url)&&e.title===r.title))continue;
      next.unshift({id:uid(),capturedAt:Date.now(),sourceCapturedAt:r.capturedAt,title:r.title,url:r.url,image:remoteImageUrl(r),query:r.query??sourceQuery(),captureState:r.captureState,domain:r.domain||domainOf(r.url),price:r.price||r.product?.price||'',observedPrice:r.observedPrice||'',priceSource:r.priceSource||'',product:r.product||{},engine:r.engine||r.source||'',note,manualLabel:r.manualLabel||''});added++;
    }
    if(added&&!write(KEYS.evidence,next))return bridge()?.toast?.('证据保存失败','本机存储空间不足，请先导出备份；本次没有新增证据。','error');
    state.evidence=next;renderStats();if(state.mode==='evidence')renderEvidence();
    bridge()?.toast?.(added?'证据已保存':'已保存这些证据',`新增 ${added} 条 · 跳过 ${items.length-added} 条重复记录。`,'ok');
  }
  function addEvidence(r,note=''){return saveEvidenceItems([r],note)}
  function saveWatchItems(items){
    if(!items.length)return;
    const existing=storedList(KEYS.watch,state.watch);if(!existing)return bridge()?.toast?.('追踪保存失败','已有记录无法读取，请检查本机数据后重试。','error');
    const next=existing.slice();let added=0,duplicate=0,limited=0;
    for(const r of items){
      if(!/^https?:/i.test(r.url||''))continue;
      if(next.some(w=>canonicalUrl(w.url)===canonicalUrl(r.url))){duplicate++;continue}
      if(next.length>=100){limited++;continue}
      next.unshift({id:uid(),url:r.url,title:r.title,firstSeen:Date.now(),lastChecked:0,lastPrice:r.price||r.product?.price||'',status:'待刷新',history:[]});added++;
    }
    if(added&&!write(KEYS.watch,next))return bridge()?.toast?.('追踪保存失败','本机存储空间不足，本次没有新增追踪。','error');
    state.watch=next;renderStats();
    bridge()?.toast?.(added?'已加入追踪':'未新增追踪',`新增 ${added} 条 · 已在追踪 ${duplicate} 条${limited?` · 达到 100 条上限，${limited} 条未加入`:''}。`,limited?'error':'ok');
  }
  function addWatch(r){return saveWatchItems([r])}
  async function refreshWatchItem(w){w.status='刷新中';renderWatch();try{const resp=await fetch(`/api/url-status?url=${encodeURIComponent(w.url)}`);const data=await resp.json();w.lastChecked=Date.now();w.status=data.alive?'在线':'不可访问';if(data.title)w.title=data.title;if(data.price&&data.priceSource!=='page-text'){w.lastPrice=data.price;w.history.push({at:w.lastChecked,price:data.price});w.history=w.history.slice(-30)}if(data.priceSource==='page-text')w.status='在线 · 文本价格待核对';w.product=data.product||w.product||{};}catch{w.lastChecked=Date.now();w.status='检查失败'}persist();renderWatch();}
  async function refreshAllWatch(){for(const w of state.watch)await refreshWatchItem(w)}

  function compareSelected(extraId=''){const list=extraId?state.results.filter(r=>r.id===extraId):selectedResults();if(list.length>4)return bridge()?.toast?.('对比最多 4 条','请减少选择数量后再比较。','error');if(!list.length)return bridge()?.toast?.('请选择结果','勾选 1–4 个结果后比较。','error');const modal=document.querySelector('#v9CompareModal'),body=document.querySelector('#v9CompareBody');modal.classList.remove('hidden');const src=bridge()?.source?.();const rows=['brand','sku','model','mpn','gtin','price','currency'];body.innerHTML=`<div class="v9-compare-grid"><div class="v9-compare-source"><h3>源图片</h3>${src?.activeUrl?`<img src="${escapeHtml(src.activeUrl)}" alt="源图">`:''}<p>${escapeHtml(sourceQuery()||'')}</p></div>${list.map(r=>`<article><h3>${escapeHtml(r.title||'结果')}</h3>${remoteImageUrl(r)?`<img src="${escapeHtml(proxyUrl(remoteImageUrl(r)))}" alt="">`:''}<a href="${escapeHtml(r.url)}" target="_blank" rel="noopener noreferrer">${escapeHtml(r.domain||domainOf(r.url))}</a></article>`).join('')}</div><div class="v9-spec-table"><table><thead><tr><th>字段</th>${list.map(r=>`<th>${escapeHtml((r.title||'结果').slice(0,26))}</th>`).join('')}</tr></thead><tbody>${rows.map(k=>`<tr><td>${k.toUpperCase()}</td>${list.map(r=>`<td>${escapeHtml(String(r.product?.[k]??(k==='price'?r.price:'')??'—'))}</td>`).join('')}</tr>`).join('')}</tbody></table></div>${list.length===1&&src?.activeUrl&&remoteImageUrl(list[0])?overlayCompare(src.activeUrl,proxyUrl(remoteImageUrl(list[0]))):''}`;bindOverlay();}
  function overlayCompare(a,b){return `<div class="v9-overlay-compare"><h3>透明叠加 / 滑块对比</h3><div class="v9-overlay-stage"><img src="${escapeHtml(a)}" alt="源图"><div class="v9-overlay-top" id="v9OverlayTop"><img src="${escapeHtml(b)}" alt="结果"></div></div><input id="v9OverlayRange" type="range" min="0" max="100" value="50"></div>`;}
  function bindOverlay(){const r=document.querySelector('#v9OverlayRange'),top=document.querySelector('#v9OverlayTop');if(r&&top)r.oninput=()=>top.style.clipPath=`inset(0 ${100-r.value}% 0 0)`;}

  async function supplierSearch(r){const q=[r.product?.brand,r.product?.model,r.product?.sku,r.title].filter(Boolean).join(' ').slice(0,160);const modal=document.querySelector('#v9CompareModal'),body=document.querySelector('#v9CompareBody');modal.classList.remove('hidden');const links=[['Alibaba',`https://www.alibaba.com/trade/search?SearchText=${encodeURIComponent(q)}`],['Made-in-China',`https://www.made-in-china.com/products-search/hot-china-products/${encodeURIComponent(q.replace(/\s+/g,'_'))}.html`],['Global Sources',`https://www.globalsources.com/search?query=${encodeURIComponent(q)}`]];body.innerHTML=`<div class="v9-supplier-panel"><h3>供应商反查 · ${escapeHtml(q)}</h3><div class="v9-supplier-links">${links.map(([n,u])=>`<a href="${u}" target="_blank" rel="noopener noreferrer">${n} ${icon('arrow-up-right')}</a>`).join('')}</div><div id="v9SupplierApi" class="v9-provider-note">正在检查站内供应商聚合…</div></div>`;try{const res=await fetch(`/api/supplier-search?q=${encodeURIComponent(q)}`),data=await res.json();const el=document.querySelector('#v9SupplierApi');if(res.ok&&data.enabled&&data.items?.length){const imported=data.items.map((x,i)=>normalizeResult({title:x.title,url:x.link,domain:domainOf(x.link),snippet:x.snippet,source:x.source}, {source:'supplier-api',capturedAt:Date.now()}, i));state.results=dedupeBasic([...imported,...state.results]).slice(0,MAX_RESULTS);persist();el.innerHTML=`<b>已聚合 ${imported.length} 条供应商线索</b><p>结果已加入研究工作台。</p>`;renderStats()}else el.innerHTML='<b>供应商聚合 API 未启用</b><p>仍可使用上方三个 B2B 平台直达入口。</p>'}catch{document.querySelector('#v9SupplierApi').innerHTML='<b>供应商聚合暂不可用</b><p>仍可使用上方直达入口。</p>'}}
  async function saveCase(){
    const src=bridge()?.source?.(),name=prompt('调查项目名称',sourceQuery()||src?.name||'图片调查')||'';
    if(!name)return;
    let thumb='';if(src?.activeUrl)try{thumb=await bridge()?.makeThumb?.(src.activeUrl)||''}catch{}
    const cs={id:uid(),name,createdAt:Date.now(),source:{name:src?.name||'',thumb},query:sourceQuery(),results:state.results.slice(0,50).map(compactResult),evidence:JSON.parse(JSON.stringify(state.evidence)),weights:state.weights};
    cs.verificationSummary=window.SOUTU_EVIDENCE_VERIFICATION?.summary(cs.evidence.filter(e=>e.lineage))||undefined;
    cs.verificationAuditSummary=window.SOUTU_VERIFICATION_AUDIT?.summary(cs.evidence.filter(e=>e.lineage))||undefined;
    state.cases.unshift(cs);
    if(!write(KEYS.cases,state.cases)){
      cs.results=cs.results.slice(0,20);cs.source.thumb='';
      if(!write(KEYS.cases,state.cases)){state.cases=state.cases.filter(c=>c.id!==cs.id);return bridge()?.toast?.('项目保存失败','浏览器本机存储空间不足，请先导出或删除旧项目。','error')}
    }
    persist();if(state.mode==='cases')renderCases();bridge()?.toast?.('调查项目已保存',`${cs.results.length} 条结果 · ${cs.evidence.length} 条证据`,'ok')
  }

  function download(name,blob){const a=document.createElement('a');a.href=URL.createObjectURL(blob);a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(a.href),1000)}
  function exportJson(){download(`soutu-pro-v9-${Date.now()}.json`,new Blob([JSON.stringify({version:V9_VERSION,exportedAt:new Date().toISOString(),query:sourceQuery(),results:state.results,evidence:state.evidence,watch:state.watch},null,2)],{type:'application/json'}))}
  function exportCsv(){
    const selected=selectedResults(),items=selected.length?selected:filteredResults();if(!items.length)return;
    const headers=['标题','来源链接','域名','图片链接','页面价格','待核对文本价格','币种','品牌','型号','SKU','综合相似度 (%)','视觉相似度 (%)','结构相似度 (%)','人工判断','搜索词','记录方式','采集时间'];
    const labels={same:'完全同款',similar:'类似',irrelevant:'不相关'},types={api:'API 查询',page:'网页采集',manual:'手工记录',import:'导入'};
    const cell=value=>{let text=String(value??'');if(/^\s*[=+\-@]/.test(text))text="'"+text;return '"'+text.replace(/"/g,'""')+'"'};
    const rows=items.map(r=>[r.title,r.url,r.domain||domainOf(r.url),remoteImageUrl(r),displayPrice(r),r.observedPrice||'',r.product?.currency||'',r.product?.brand||'',r.product?.model||'',r.product?.sku||'',...['overall','visual','structure'].map(key=>Number.isFinite(r.scores?.[key])?scorePct(r.scores[key]):''),labels[r.manualLabel]||'',r.query??'',types[r.captureState]||r.captureState||'',fmtDate(r.capturedAt)]);
    download(`soutu-investigation-${selected.length?'selected':'filtered'}-${Date.now()}.csv`,new Blob(['\ufeff'+[headers,...rows].map(row=>row.map(cell).join(',')).join('\r\n')],{type:'text/csv;charset=utf-8'}));
    bridge()?.toast?.('CSV 已导出',`${items.length} 条${selected.length?'所选':'筛选'}结果，未计算相似度留空。`,'ok');
  }
  async function exportXlsx(){try{await loadScript('https://cdn.sheetjs.com/xlsx-0.20.3/package/dist/xlsx.full.min.js','XLSX');const rows=state.results.map(r=>({title:r.title,url:r.url,domain:r.domain||domainOf(r.url),price:r.price||r.product?.price||'',brand:r.product?.brand||'',sku:r.product?.sku||'',model:r.product?.model||'',similarity:Number.isFinite(r.scores?.overall)?scorePct(r.scores.overall):'',visual:Number.isFinite(r.scores?.visual)?scorePct(r.scores.visual):'',structure:Number.isFinite(r.scores?.structure)?scorePct(r.scores.structure):'',label:r.manualLabel||''}));const wb=XLSX.utils.book_new();XLSX.utils.book_append_sheet(wb,XLSX.utils.json_to_sheet(rows),'Results');XLSX.utils.book_append_sheet(wb,XLSX.utils.json_to_sheet(state.evidence),'Evidence');XLSX.writeFile(wb,`soutu-pro-v9-${Date.now()}.xlsx`)}catch(e){bridge()?.toast?.('Excel 导出失败',e.message||'SheetJS 未加载。','error')}}
  function printReport(){
    const box=document.querySelector('#v9PrintReport');if(!box)return;
    const items=filteredResults().slice(0,40);
    box.innerHTML=`<h1>搜图 Pro · 图片调查报告</h1><p>生成时间：${new Date().toLocaleString()}<br>搜索词：${escapeHtml(sourceQuery())}<br>结果：${items.length} 条 · 证据：${state.evidence.length} 条</p><table><thead><tr><th>图片</th><th>标题 / 来源</th><th>价格</th><th>相似度</th><th>判断</th></tr></thead><tbody>${items.map(r=>`<tr><td>${remoteImageUrl(r)?`<img src="${escapeHtml(proxyUrl(remoteImageUrl(r)))}" alt="">`:''}</td><td><b>${escapeHtml(r.title||'')}</b><br><small>${escapeHtml(r.domain||domainOf(r.url))}</small><br>${escapeHtml(r.url||'')}</td><td>${escapeHtml(r.price||r.product?.price||'')}</td><td>${Number.isFinite(r.scores?.overall)?scorePct(r.scores.overall)+'%':'未计算'}</td><td>${escapeHtml(r.manualLabel||'')}</td></tr>`).join('')}</tbody></table>`;
    requestAnimationFrame(()=>window.print());
  }


  async function translateOcr(){const text=getAnalysis().ocr||'';if(!text)return bridge()?.toast?.('没有 OCR 文字','先在搜图页运行智能分析。','error');const tl=document.querySelector('#v9TranslateLang').value;const out=document.querySelector('#v9Translation');out.textContent='翻译中…';try{const url=`https://translate.googleapis.com/translate_a/single?client=gtx&sl=auto&tl=${encodeURIComponent(tl)}&dt=t&q=${encodeURIComponent(text.slice(0,4500))}`;const r=await fetch(url);if(!r.ok)throw new Error();const data=await r.json();state.translation=(data?.[0]||[]).map(x=>x?.[0]||'').join('');out.textContent=state.translation||'没有返回翻译结果'}catch{out.innerHTML=`公共翻译接口不可用。<a href="https://translate.google.com/?sl=auto&tl=${encodeURIComponent(tl)}&text=${encodeURIComponent(text.slice(0,1800))}" target="_blank" rel="noopener noreferrer">在 Google Translate 打开</a>`}}

  async function parseExif(blob){if(!blob||!/jpe?g/i.test(blob.type))return{};const buf=await blob.arrayBuffer(),v=new DataView(buf);if(v.getUint16(0)!==0xFFD8)return{};let off=2;while(off<buf.byteLength){if(v.getUint8(off)!==0xFF)break;const marker=v.getUint8(off+1),len=v.getUint16(off+2);if(marker===0xE1){const sig=String.fromCharCode(...new Uint8Array(buf,off+4,6));if(sig.startsWith('Exif'))return parseTiff(v,off+10)}off+=2+len}return{};}
  function parseTiff(v,start){const le=v.getUint16(start)===0x4949;const u16=o=>v.getUint16(o,le),u32=o=>v.getUint32(o,le);const base=start,first=base+u32(base+4),out={};const readAscii=(ptr,count)=>{let s='';for(let i=0;i<count-1&&ptr+i<v.byteLength;i++){const c=v.getUint8(ptr+i);if(!c)break;s+=String.fromCharCode(c)}return s};const parseIfd=(pos)=>{const n=u16(pos);for(let i=0;i<n;i++){const e=pos+2+i*12,tag=u16(e),type=u16(e+2),count=u32(e+4),size=(type===3?2:type===4?4:type===5?8:1)*count,ptr=size<=4?e+8:base+u32(e+8);if(type===2){const s=readAscii(ptr,count);if(tag===0x010F)out.Make=s;if(tag===0x0110)out.Model=s;if(tag===0x0131)out.Software=s;if(tag===0x0132)out.DateTime=s;if(tag===0x9003)out.DateTimeOriginal=s}if(tag===0x8769)parseIfd(base+u32(e+8));if(tag===0x8825)parseGps(base+u32(e+8));}};const rat=ptr=>u32(ptr)/Math.max(1,u32(ptr+4));const parseGps=(pos)=>{const n=u16(pos),g={};for(let i=0;i<n;i++){const e=pos+2+i*12,tag=u16(e),count=u32(e+4),ptr=base+u32(e+8);if(tag===1)g.latRef=String.fromCharCode(v.getUint8(e+8));if(tag===3)g.lonRef=String.fromCharCode(v.getUint8(e+8));if(tag===2&&count===3)g.lat=[rat(ptr),rat(ptr+8),rat(ptr+16)];if(tag===4&&count===3)g.lon=[rat(ptr),rat(ptr+8),rat(ptr+16)]}const d=x=>x?x[0]+x[1]/60+x[2]/3600:null;if(g.lat){out.latitude=d(g.lat)*(g.latRef==='S'?-1:1)}if(g.lon){out.longitude=d(g.lon)*(g.lonRef==='W'?-1:1)}};try{parseIfd(first)}catch{}return out;}

  function importPayload(payload,options={}){
    if(!payload)return 0;const rows=payload.results||payload.images;
    if(!Array.isArray(rows))return 0;
    const results=rows.filter(r=>r&&typeof r==='object').map((r,i)=>normalizeResult(r,payload,i)).filter(r=>r.url);
    if(!results.length)return 0;
    if(options.mergeByUrl){for(const result of results){const index=state.results.findIndex(r=>canonicalUrl(r.url)===canonicalUrl(result.url));if(index>=0){const old=state.results[index];state.results[index]={...old,...result,id:old.id,manualLabel:old.manualLabel,visualEvidence:result.visualEvidence||old.visualEvidence||null,product:{...old.product,...result.product}}}else state.results.unshift(result)}}
    else state.results=dedupeBasic([...results,...state.results]);
    state.results=state.results.slice(0,MAX_RESULTS);state.importedAt=Date.now();state.mode='results';state.filter='';state.domain='all';state.hideDuplicates=false;
    if(document.querySelector('#v9Filter'))document.querySelector('#v9Filter').value='';
    persist();render();if(options.focus!==false)bridge()?.setView?.('research');
    if(options.notify!==false)bridge()?.toast?.('采集结果已导入',`${results.length} 条 · ${payload.source||payload.kind||'网页采集'}`,'ok');
    return results.length;
  }
  window.SOUTU_V9_IMPORT=(payload,options)=>importPayload(payload,options);
  window.SOUTU_V9_FINGERPRINT=url=>imageFeatures(url);
  window.SOUTU_V9_EMBEDDING=url=>embedding(url);
  function importPendingUniversal(){try{const raw=localStorage.getItem('soutu-pro-v9-pending-import');if(!raw)return;localStorage.removeItem('soutu-pro-v9-pending-import');importPayload(JSON.parse(raw))}catch(e){console.warn('pending universal import invalid',e)}}

  function normalizeVisualEvidence(value){
    if(!value||typeof value!=='object')return null;
    const url=x=>{try{const u=new URL(String(x||''));return /^https?:$/.test(u.protocol)&&!u.username&&!u.password&&u.href.length<=4096?u.href:''}catch{return ''}};
    const label=x=>['Scrape.do','SerpApi'].includes(x)?x:'';
    const num=x=>Number.isSafeInteger(x)&&x>0&&x<=100000?x:null;
    const str=(x,n=80)=>typeof x==='string'?x.slice(0,n):'';
    const kind=x=>x==='exact'?'exact':'visual';
    const hash=x=>typeof x==='string'&&/^[a-f0-9]{64}$/i.test(x)?x.toLowerCase():'';
    const pixel=x=>x&&typeof x==='object'?{width:num(x.width),height:num(x.height),sha256:hash(x.sha256)}:null;
    const p=value.pixelEvidence,a=value.archiveEvidence,l=value.localSimilarity;
    const checked=p&&['equal','different','dimensions','unavailable'].includes(p.status)?{status:p.status,method:'decoded-rgba-sha256',reference:pixel(p.reference),candidate:pixel(p.candidate),fullImage:url(p.fullImage),checkedAt:str(p.checkedAt),reason:str(p.reason)}:null;
    // Imported records cannot assert equality unless both fingerprints and dimensions support it.
    if(checked?.status==='equal'&&(!checked.reference?.sha256||checked.reference.sha256!==checked.candidate?.sha256||!checked.reference.width||!checked.reference.height||checked.reference.width!==checked.candidate?.width||checked.reference.height!==checked.candidate?.height))checked.status='unavailable';
    return {matchType:kind(value.matchType),providers:[...new Set((Array.isArray(value.providers)?value.providers:[]).map(label).filter(Boolean))],providerEvidence:(Array.isArray(value.providerEvidence)?value.providerEvidence:[]).slice(0,4).filter(x=>x&&label(x.provider)).map(x=>({provider:label(x.provider),matchType:kind(x.matchType),position:num(x.position),reportedWidth:num(x.reportedWidth),reportedHeight:num(x.reportedHeight),fullImage:url(x.fullImage),thumbnail:url(x.thumbnail),reportedDate:str(x.reportedDate)})),pixelEvidence:checked,archiveEvidence:a&&/^\d{14}$/.test(a.timestamp||'')?{timestamp:a.timestamp,date:str(a.date),url:url(a.url),source:'Internet Archive CDX'}:null,localSimilarity:l&&typeof l.score==='number'&&Number.isFinite(l.score)&&l.score>=-1&&l.score<=1?{method:'MobileNet feature cosine',score:l.score}:null,platforms:(Array.isArray(value.platforms)?value.platforms:[]).filter(x=>typeof x==='string'&&/^[a-z0-9-]{1,40}$/.test(x)).slice(0,5),scopeMethod:['global-image','exact-post-filter','image-plus-domain-refinement'].includes(value.scopeMethod)?value.scopeMethod:''};
  }
  function normalizeResult(r,payload,i){const url=r.url||r.href||r.link||payload.pageUrl||r.image||r.thumbnail||'',rawImg=r.image||r.thumbnail||r.src||'',img=/^https?:/i.test(rawImg)?rawImg:'';return{id:r.id||uid(),title:r.title||r.alt||r.product?.name||`结果 ${i+1}`,url:/^https?:/i.test(url)?url:'',image:img,thumbnail:/^https?:/i.test(r.thumbnail||'')?r.thumbnail:img,domain:r.domain||domainOf(url),price:r.price||r.product?.price||'',snippet:r.snippet||r.text||'',engine:r.engine||payload.source||payload.engine||'',source:r.source||payload.pageTitle||'',date:r.date||r.publishedAt||r.published||'',query:r.query||payload.query||'',captureState:r.captureState||'import',visualEvidence:normalizeVisualEvidence(r.visualEvidence),observedPrice:r.observedPrice||'',priceSource:r.priceSource||'',capturedAt:r.capturedAt||payload.capturedAt||Date.now(),product:r.product||{},scores:r.scores||{},manualLabel:r.manualLabel||'',width:r.width||0,height:r.height||0};}
  function decodeCollectorHash(){const h=location.hash||'';if(!h.startsWith('#collector='))return;try{let raw=h.slice(11).replace(/-/g,'+').replace(/_/g,'/');raw+='='.repeat((4-raw.length%4)%4);const bin=atob(raw),bytes=Uint8Array.from(bin,ch=>ch.charCodeAt(0)),json=new TextDecoder().decode(bytes);importPayload(JSON.parse(json));history.replaceState(null,'',location.pathname+location.search)}catch(e){console.warn('collector payload invalid',e)}}

  async function generateSlices(){const a=getAnalysis(),objects=a.objects||[];if(objects.length){await bridge()?.addDetectedObjects?.();return}const src=bridge()?.source?.();if(!src?.activeUrl)return bridge()?.toast?.('没有源图片','先上传图片。','error');try{const img=new Image();img.crossOrigin='anonymous';img.src=/^https?:/i.test(src.activeUrl)?proxyUrl(src.activeUrl):src.activeUrl;await img.decode();const specs=[[0,0,.5,.5],[.5,0,.5,.5],[0,.5,.5,.5],[.5,.5,.5,.5],[.2,.2,.6,.6]],files=[];for(let i=0;i<specs.length;i++){const [x,y,w,h]=specs[i],c=document.createElement('canvas');c.width=Math.round(img.naturalWidth*w);c.height=Math.round(img.naturalHeight*h);c.getContext('2d').drawImage(img,img.naturalWidth*x,img.naturalHeight*y,img.naturalWidth*w,img.naturalHeight*h,0,0,c.width,c.height);const blob=await new Promise(res=>c.toBlob(res,'image/png'));files.push(new File([blob],`slice-${i+1}.png`,{type:'image/png'}))}await bridge()?.addBatch?.(files);bridge()?.setView?.('batch');}catch{bridge()?.toast?.('生成切片失败','请尝试本地文件。','error')}}

  function bind(){
    const r=root();if(!r)return;
    r.addEventListener('error',e=>{const image=e.target;if(!image.matches?.('.v9-result-image>img'))return;image.hidden=true;const note=document.createElement('span');note.className='v9-image-unavailable';note.textContent='来源图片读取受限，可打开来源查看';image.parentElement.append(note)},true);
    r.addEventListener('click',async e=>{
      const mode=e.target.closest('[data-v9-mode]');if(mode){state.mode=mode.dataset.v9Mode;persist();renderBody();return}
      if(e.target.closest('[data-v9-reset-filter]')){state.filter='';state.domain='all';state.hideDuplicates=false;document.querySelector('#v9Filter').value='';render();return}
      if(e.target.closest('#v9AiRank'))return aiRank();
      if(e.target.closest('#v9Dedupe')){state.hideDuplicates?(()=>{state.hideDuplicates=false;persist();render();})():smartDedupe();return}
      if(e.target.closest('#v9Compare'))return compareSelected();
      if(e.target.closest('#v9SaveCase'))return saveCase();
      if(e.target.closest('#v9ExportJson'))return exportJson();
      if(e.target.closest('#v9ExportCsv'))return exportCsv();
      if(e.target.closest('#v9SelectVisible')){filteredResults().forEach(result=>state.selected.add(result.id));renderBody();return}
      if(e.target.closest('#v9ClearSelection')){state.selected.clear();renderBody();return}
      if(e.target.closest('#v9SaveSelectedEvidence'))return saveEvidenceItems(selectedResults());
      if(e.target.closest('#v9WatchSelected'))return saveWatchItems(selectedResults());
      if(e.target.closest('#v9ExportXlsx'))return exportXlsx();
      if(e.target.closest('#v9Print'))return printReport();
      if(e.target.closest('#v9Industrial')){state.weights=normalizeWeights({visual:.18,structure:.67,text:.15});bridge()?.choosePreset?.('industrial');persist();renderWeights();bridge()?.toast?.('工业结构模式已启用','结构特征权重已提升。','ok');return}
      if(e.target.closest('#v9Edge')){bridge()?.process?.('edge');return}
      if(e.target.closest('#v9Slices'))return generateSlices();
      if(e.target.closest('#v9Translate'))return translateOcr();
      if(e.target.closest('#v9RefreshSource')){state.sourceFeatures=null;state.featureCache.clear();state.exif=null;renderSource();return}
      if(e.target.closest('#v9AnalyzeSource')){await bridge()?.analyze?.();renderSource();renderMetadata();return}
      if(e.target.closest('#v9RefreshWatch'))return refreshAllWatch();
      if(e.target.closest('#v9EvidenceExport'))return download('soutu-pro-evidence.json',new Blob([JSON.stringify(state.evidence,null,2)],{type:'application/json'}));
      const domain=e.target.closest('[data-domain-focus]');if(domain){state.domain=domain.dataset.domainFocus;state.mode='results';renderDomainOptions();renderBody();return}
      const card=e.target.closest('[data-result-id]');if(card){const result=state.results.find(x=>x.id===card.dataset.resultId);if(!result)return;const label=e.target.closest('[data-label]');if(label){updateLearning(result,label.dataset.label);persist();render();return}const act=e.target.closest('[data-action]');if(act){if(act.dataset.action==='compare')compareSelected(result.id);if(act.dataset.action==='watch')addWatch(result);if(act.dataset.action==='evidence')addEvidence(result);if(act.dataset.action==='supplier')supplierSearch(result);if(act.dataset.action==='batch')addToBatch(result);if(act.dataset.action==='remove'){state.results=state.results.filter(r=>r.id!==result.id);state.selected.delete(result.id);persist();render()}return}}
      const wr=e.target.closest('[data-watch-refresh]');if(wr){const w=state.watch.find(x=>x.id===wr.dataset.watchRefresh);if(w)refreshWatchItem(w);return}
      const wd=e.target.closest('[data-watch-remove]');if(wd){state.watch=state.watch.filter(x=>x.id!==wd.dataset.watchRemove);persist();renderWatch();renderStats();return}
      const er=e.target.closest('[data-evidence-remove]');if(er){state.evidence=state.evidence.filter(x=>x.id!==er.dataset.evidenceRemove);persist();renderEvidence();renderStats();return}
      const nav=e.target.closest('[data-nav]');if(nav){bridge()?.setView?.(nav.dataset.nav);return}
      const co=e.target.closest('[data-case-open]');if(co){refreshEvidence();const cs=state.cases.find(x=>x.id===co.dataset.caseOpen);if(cs){let restored;try{const copies=[...state.evidence,...state.cases.flatMap(c=>c.evidence||[])];restored=(cs.evidence||[]).map(e=>e.lineage?window.SOUTU_VERIFICATION_AUDIT?.canonical(e,copies)||e:e)}catch{return bridge()?.toast?.('审核记录冲突','项目未打开，请导出备份并核对审计记录。','error')}state.results=(cs.results||[]).filter(r=>r.engine!=='demo');state.selected.clear();state.filter='';state.domain='all';state.hideDuplicates=false;document.querySelector('#v9Filter').value='';state.evidence=JSON.parse(JSON.stringify(restored));cs.evidence=JSON.parse(JSON.stringify(restored));state.weights=normalizeWeights(cs.weights||DEFAULT_WEIGHTS);persist();state.mode='results';render();await window.SOUTU_INVESTIGATION?.restore?.(cs);bridge()?.toast?.('调查项目已打开',cs.name,'ok')}return}
      const ce=e.target.closest('[data-case-export]');if(ce){const cs=state.cases.find(x=>x.id===ce.dataset.caseExport);if(cs)download(`soutu-case-${Date.now()}.json`,new Blob([JSON.stringify(cs,null,2)],{type:'application/json'}));return}
      const cd=e.target.closest('[data-case-delete]');if(cd){state.cases=state.cases.filter(x=>x.id!==cd.dataset.caseDelete);persist();renderCases();return}
    });
    r.addEventListener('change',e=>{if(e.target.matches('[data-result-select]')){e.target.checked?state.selected.add(e.target.dataset.resultSelect):state.selected.delete(e.target.dataset.resultSelect);e.target.closest('.v9-result-card')?.classList.toggle('selected',e.target.checked);renderSelection()}});
    document.querySelector('#v9Filter').oninput=e=>{state.filter=e.target.value;renderBody()};
    document.querySelector('#v9Domain').onchange=e=>{state.domain=e.target.value;renderBody()};
    document.querySelector('#v9Sort').onchange=e=>{state.sort=e.target.value;renderBody()};
    document.querySelector('#v9Import').onchange=async e=>{const f=e.target.files?.[0];if(!f)return;try{if(!importPayload(JSON.parse(await f.text())))throw new Error('未找到有效来源链接')}catch{bridge()?.toast?.('导入失败','JSON 格式不正确。','error')}e.target.value=''};
    document.querySelector('#v9CompareClose').onclick=()=>document.querySelector('#v9CompareModal').classList.add('hidden');
    document.querySelector('#v9CompareModal').addEventListener('mousedown',e=>{if(e.target.id==='v9CompareModal')e.currentTarget.classList.add('hidden')});
  }

  function refreshEvidence(){state.evidence=read(KEYS.evidence,[]);state.cases=read(KEYS.cases,[]);renderStats();renderBody()}
  window.SOUTU_V9={refreshEvidence};
  window.addEventListener('soutu:investigation-ready',()=>renderSource());
  window.addEventListener('storage',e=>{if(e.key===KEYS.evidence||e.key===KEYS.cases)refreshEvidence()});

  function init(){if(!root())return;renderShell();const compareModal=document.querySelector('#v9CompareModal');if(compareModal)document.body.append(compareModal);bind();decodeCollectorHash();importPendingUniversal();render();window.addEventListener('soutu:source-changed',()=>{state.sourceFeatures=null;state.exif=null;state.results.forEach(result=>result.scores={});write(KEYS.results,state.results.slice(0,MAX_RESULTS).map(compactResult));renderSource();renderMetadata();renderBody()});window.addEventListener('soutu:analysis-changed',()=>{renderSource();renderMetadata()});}
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',init);else init();
})();
