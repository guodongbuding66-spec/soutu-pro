(() => {
  'use strict';
  const $=id=>document.getElementById(id);
  const bridge=()=>window.SOUTU_BRIDGE;
  const esc=value=>String(value||'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const icon=name=>`<svg aria-hidden="true"><use href="#i-${name}"/></svg>`;
  let configured=false,checking=true,request=0,controller=null,imageItems=[],serviceError=false,serviceRequest=0,visualSelected=new Set(),serviceProviders=[],resultProvider='';
  const retry=$('imageServiceRetry'),cancel=$('imageSearchCancel'),providerSelect=$('visualProvider'),targetSelect=$('platformVisualTarget'),targetRun=$('platformVisualRun');
  let platformMode='visual',resultScope='all',multiMode=false,resultKind='visual',resultAttempts=[],resultPartial=false;const matchSelect=$('visualMatchType');const multiTargets=new Set();
  function busy(value){cancel.hidden=!value;matchSelect.disabled=value;syncStrategy();updateAdvice();targetSelect.disabled=value;$('platformMultiToggle').disabled=value;$('platformMultiClear').disabled=value;syncTarget(value);providerSelect.disabled=value||checking;$('imageAggregateBtn').disabled=value||checking||!configured||!bridge()?.source?.();$('imageResults').setAttribute('aria-busy',String(value))}
  function syncStrategy(){$('visualStrategyHint').textContent=(matchSelect.value==='exact'?'精确候选由引擎提供，并非像素级证明；平台范围仅在返回后过滤。':'视觉相似：可结合目标平台域名检索。')+(providerSelect.value==='both'?' 双服务融合最多申请两次调用（同为 Google Lens）。':' 自动选择仅在额度不足时切换备用服务。');}
  function getAdvice(){
    const goal=bridge()?.searchGoal?.()||'product',analysis=bridge()?.analysis?.()||{};
    const text=[analysis.ocr||'',...(Array.isArray(analysis.labels)?analysis.labels.filter(x=>x.score>=.35).map(x=>x.label):[])].join(' ');
    if(goal==='source'||goal==='hd')return {kind:'exact',title:goal==='hd'?'高清版本：优先精确图片候选':'原图溯源：优先精确图片候选',reason:'先查相同图片的公开来源，再按尺寸与网页存档核查；若无结果可改用视觉相似。'};
    if(goal==='anime'||/anime|manga|cartoon|漫画|动漫|插画/i.test(text))return {kind:'visual',title:'动漫与插画：视觉匹配＋专用引擎',reason:'先查视觉候选；使用已有 SauceNAO、ascii2d 等专用入口补查。'};
    if(goal==='industrial')return {kind:'visual',title:'工业产品：主体或结构局部搜图',reason:'保留源图，必要时裁剪五金、轮廓或结构细节；视觉相似不代表同一型号。'};
    return {kind:'visual',title:'商品与场景：视觉相似优先',reason:'先查相似候选，随后用 OCR、品牌型号、像素核验或精确搜索补充证据。'};
  }
  function updateAdvice(){const advice=getAdvice();$('searchAdviceTitle').textContent=advice.title;$('searchAdviceReason').textContent=advice.reason+' 采用建议不会立即搜索。';$('applySearchAdvice').disabled=!!controller||!bridge()?.source?.();}
  $('applySearchAdvice').onclick=()=>{if(controller||!bridge()?.source?.())return;matchSelect.value=getAdvice().kind;providerSelect.value='auto';syncStrategy();updateAdvice()};
  window.addEventListener('soutu:goal-changed',updateAdvice);
  matchSelect.onchange=providerSelect.onchange=syncStrategy;
  cancel.addEventListener('click',()=>{request++;controller?.abort();controller=null;busy(false);empty('已取消视觉检索','可以重新检索；已发出的上游调用仍可能计入额度。',true)});
  retry.addEventListener('click',()=>checkService().finally(()=>syncTarget()));
  const tabs=[$('imageSearchTab'),$('keywordSearchTab')];
  function showTab(index,focus=false){
    tabs.forEach((tab,i)=>{tab.setAttribute('aria-selected',String(i===index));tab.tabIndex=i===index?0:-1;$(tab.getAttribute('aria-controls')).hidden=i!==index});
    if(focus)tabs[index].focus();
    if(index===1){const input=$('keywordQuery');if(!input.value)input.value=bridge()?.primaryQuery?.()||'';if(!focus)input.focus()}
  }
  tabs.forEach((tab,i)=>{
    tab.addEventListener('click',()=>showTab(i));
    tab.addEventListener('keydown',event=>{
      if(!['ArrowLeft','ArrowRight','Home','End'].includes(event.key))return;
      event.preventDefault();showTab(event.key==='Home'?0:event.key==='End'?1:1-i,true);
    });
  });
  const catalog=()=>bridge()?.platformCatalog?.()||[];
  function platformOptions(){return catalog().map(p=>`<option value="${esc(p.id)}">${esc(p.name)}</option>`).join('')}
  function featuredHostMatch(link,id){try{const host=new URL(link).hostname.toLowerCase();return catalog().find(p=>p.id===id)?.domains.some(d=>host===d||host.endsWith('.'+d))||false}catch{return false}}
  function syncFeaturedLinks(){const q=$('keywordQuery').value.trim();for(const link of document.querySelectorAll('[data-platform-link]')){const href=bridge()?.featuredPlatformSearch?.(link.dataset.platformLink,q,link.dataset.video==='true');if(href){link.href=href;link.removeAttribute('aria-disabled')}else{link.removeAttribute('href');link.setAttribute('aria-disabled','true');link.tabIndex=0}}}
  const directory=$('allSocialPlatforms'),dirList=$('platformDirectoryList'),dirFilter=$('platformDirectoryFilter'),dirGroup=$('platformDirectoryGroup');
  function renderDirectory(){const all=catalog(),q=dirFilter.value.trim().toLowerCase(),group=dirGroup.value;const shown=all.filter(p=>(group==='all'||p.group===group)&&(!q||[p.name,p.id,p.group,...p.domains].some(s=>s.toLowerCase().includes(q))));dirList.innerHTML=shown.map(p=>'<button type="button" class="platform-directory-item" data-directory-platform="'+esc(p.id)+'" aria-pressed="'+String(platformMode==='visual'&&(multiMode?multiTargets.has(p.id):p.id===targetSelect.value))+'"><b>'+esc(p.name)+'</b><small>'+esc(p.group)+' · '+(platformMode==='visual'?'公开来源定向搜图':esc(p.method)+(p.api?' · 可用时站内聚合':''))+'</small></button>').join('');$('platformDirectoryStatus').textContent='显示 '+shown.length+' / '+all.length+' 个平台';$('platformDirectoryCount').textContent=all.length?'· '+all.length+' 个平台':''}
  function initDirectory(){const all=catalog();targetSelect.innerHTML='<option value="all">全部来源</option>'+platformOptions();$('platformDirectoryCount').textContent='· '+all.length+' 个平台';dirGroup.innerHTML='<option value="all">全部分类</option>'+[...new Set(all.map(p=>p.group))].map(g=>'<option value="'+esc(g)+'">'+esc(g)+'</option>').join('');if(directory.open)renderDirectory()}
  function chooseDirectoryPlatform(id){if(platformMode==='visual'){if(controller)return;targetSelect.value=id;if(multiMode){if(multiTargets.has(id))multiTargets.delete(id);else if(multiTargets.size>=5){bridge()?.toast?.('最多选择 5 个平台','请取消一个平台后再添加。','error');return}else multiTargets.add(id)}syncTarget();return}showTab(1);document.querySelector('.keyword-options').open=true;$('universalModes').querySelector('[data-universal-mode="all"]').click();$('universalPlatform').value=id;$('universalPlatform').dispatchEvent(new Event('change'));syncFeaturedLinks();$('keywordQuery').focus()}
  directory.addEventListener('toggle',()=>{if(directory.open)renderDirectory()});dirFilter.addEventListener('input',renderDirectory);dirGroup.addEventListener('change',renderDirectory);dirList.addEventListener('click',e=>{const button=e.target.closest('[data-directory-platform]');if(button)chooseDirectoryPlatform(button.dataset.directoryPlatform)});
  function syncTarget(isBusy=!!controller){
    const all=catalog(),p=all.find(x=>x.id===targetSelect.value),ids=multiMode?[...multiTargets]:p?[p.id]:[],chips=$('platformMultiSelection');
    targetRun.disabled=isBusy||checking||!configured||!bridge()?.source?.()||!ids.length||platformMode!=='visual';
    targetRun.textContent=multiMode?'联合搜图（'+ids.length+'）':'定向搜图';
    chips.hidden=platformMode!=='visual'||!multiMode;chips.replaceChildren();
    if(multiMode)for(const id of ids){const chip=document.createElement('button');chip.type='button';chip.className='platform-scope-chip';chip.textContent=(all.find(x=>x.id===id)?.name||id)+' ×';chip.disabled=isBusy;chip.setAttribute('aria-label','移除 '+(all.find(x=>x.id===id)?.name||id));chip.onclick=()=>{multiTargets.delete(id);syncTarget()};chips.append(chip)}
    $('platformMultiClear').hidden=platformMode!=='visual'||!multiMode;$('platformMultiToggle').hidden=platformMode!=='visual';$('platformMultiToggle').setAttribute('aria-pressed',String(multiMode));
    for(const b of document.querySelectorAll('[data-featured-platform],[data-directory-platform]'))b.setAttribute('aria-pressed',String(platformMode==='visual'&&ids.includes(b.dataset.featuredPlatform||b.dataset.directoryPlatform)));
    $('platformVisualHint').textContent=platformMode==='keyword'?'选择平台后进入关键词搜索；不上传图片。':multiMode?'已选 '+ids.length+' / 5 个平台。合并域名条件发起一次视觉检索；各平台不保证均有结果。':p?(bridge()?.source?.()?'目标：'+p.name+' · 使用当前图片和域名条件。':'目标：'+p.name+' · 请先上传图片。'):'选择平台并上传图片，再执行定向搜图。';
  }
  function setPlatformMode(mode){platformMode=mode;$('platformVisualMode').setAttribute('aria-pressed',String(mode==='visual'));$('platformKeywordMode').setAttribute('aria-pressed',String(mode==='keyword'));targetSelect.hidden=mode==='keyword';targetRun.hidden=mode==='keyword';syncTarget();if(directory.open)renderDirectory()}
  $('platformVisualMode').onclick=()=>setPlatformMode('visual');$('platformKeywordMode').onclick=()=>setPlatformMode('keyword');
  $('platformMultiToggle').onclick=()=>{if(controller)return;multiMode=!multiMode;if(multiMode&&targetSelect.value!=='all'&&!multiTargets.size)multiTargets.add(targetSelect.value);syncTarget()};
  $('platformMultiClear').onclick=()=>{multiTargets.clear();syncTarget()};
  targetSelect.onchange=()=>{if(multiMode&&targetSelect.value!=='all'){if(multiTargets.size>=5&&!multiTargets.has(targetSelect.value))bridge()?.toast?.('最多选择 5 个平台','','error');else multiTargets.add(targetSelect.value)}syncTarget()};
  targetRun.onclick=()=>runVisual(multiMode?[...multiTargets].sort():targetSelect.value);
  initDirectory();syncTarget();$('browseAllPlatforms').onclick=()=>{showTab(0);setPlatformMode('keyword');directory.open=true;renderDirectory();directory.scrollIntoView({block:'nearest'});dirFilter.focus()};
  $('keywordQuery').addEventListener('input',syncFeaturedLinks);
  document.querySelectorAll('[data-featured-platform]').forEach(btn=>btn.addEventListener('click',()=>chooseDirectoryPlatform(btn.dataset.featuredPlatform)));
  document.querySelectorAll('[data-platform-link]').forEach(link=>{link.addEventListener('click',event=>{if(!link.hasAttribute('href')){event.preventDefault();$('keywordQuery').focus();bridge()?.toast?.('请输入关键词','直接打开平台搜索无需上传图片。','error')}})});
  window.addEventListener('soutu:analysis-changed',()=>queueMicrotask(syncFeaturedLinks));
  $('keywordSearchTab').addEventListener('click',syncFeaturedLinks);
  syncFeaturedLinks();
  $('keywordSearchForm').addEventListener('submit',event=>{event.preventDefault();if(!$('keywordQuery').value.trim()){bridge()?.toast?.('请输入关键词','输入明确的名称、品牌、型号或描述。','error');$('keywordQuery').focus();return}bridge()?.setQuery?.($('keywordQuery').value);$('universalSearchBtn').click()});
  $('engineExpandBtn').addEventListener('click',()=>{
    const expanded=$('engineGroups').classList.toggle('show-all');
    $('engineExpandBtn').setAttribute('aria-expanded',String(expanded));
    $('engineExpandBtn').textContent=expanded?'只看已选引擎':'查看全部引擎';
  });
  $('analyzeBtn').addEventListener('click',()=>{$('analysisDetails').open=true});
  const note=document.createElement('p');note.className='search-note';note.textContent='搜索引擎在新标签页打开。本地图片会创建短时链接；不支持直连的引擎需上传或粘贴图片。';
  const engineHeading=document.querySelector('.engine-heading'),searchBar=document.querySelector('.search-bar');
  searchBar.after(note);
  engineHeading.querySelector('.section-actions').prepend($('engineExpandBtn'));
  const advanced=document.createElement('details');advanced.className='result-advanced-actions';
  advanced.innerHTML='<summary>更多分析与导出'+icon('plus')+'</summary><div class="advanced-action-list"></div>';
  for(const id of ['universalClusterBtn','universalVisualClusterBtn','universalProvenanceBtn','universalIdentityGroupBtn','universalTimelineBtn','universalExportJsonBtn'])advanced.lastElementChild.append($(id));
  document.querySelector('#universalResearchbar>.query-actions').append(advanced);
  document.querySelector('.keyword-lab-head').append($('expandKeywordsBtn'));
  document.querySelector('.platform-disclosure>summary').after($('batchOpenSourcesBtn'));

  // Retry a failed thumbnail through the existing restricted public-image proxy,
  // then retain an explicit state and the working source link. Never leave blank cards.
  function imageError(event){
    const img=event.target;
    if(!(img instanceof HTMLImageElement)||!img.matches('[data-search-image],.universal-media img'))return;
    if(!img.dataset.retried){
      img.dataset.retried='true';
      const raw=img.getAttribute('src');
      if(/^https?:\/\//i.test(raw||'')){img.src=`/api/image-proxy?url=${encodeURIComponent(raw)}`;return}
    }
    img.hidden=true;
    const parent=img.parentElement;
    if(!parent.querySelector('.image-load-failed')){
      const fallback=document.createElement('span');fallback.className='image-load-failed';fallback.innerHTML=icon('image')+'<span>缩略图暂不可用</span><span>打开来源查看图片 ↗</span>';parent.append(fallback);
    }
  }
  document.addEventListener('error',imageError,true);

  function empty(title,description,action=false){
    $('imageResults').innerHTML=`<div class="search-empty">${icon('origin')}<h3>${esc(title)}</h3><p>${esc(description)}</p>${action?'<button class="secondary-btn" id="openImageEngines">打开所选引擎</button>':''}</div>`;
    $('openImageEngines')?.addEventListener('click',()=>$('runSearch').click());
  }
  function syncSource(){
    request++;controller?.abort();controller=null;imageItems=[];visualSelected.clear();resultProvider='';resultAttempts=[];resultPartial=false;busy(false);
    const source=bridge()?.source?.();
    $('sourceRailState').textContent=source?'已载入':'未载入';
    providerSelect.disabled=checking;for(const [id,label] of [['scrapedo','Scrape.do'],['serpapi','SerpApi']])providerSelect.querySelector('option[value="'+id+'"]').disabled=!serviceProviders.includes(label);providerSelect.querySelector('option[value="both"]').disabled=serviceProviders.length!==2;if(providerSelect.selectedOptions[0]?.disabled)providerSelect.value='auto';syncStrategy();
    $('imageAggregateBtn').disabled=checking||!source||!configured;
    retry.hidden=configured||checking;retry.disabled=checking;
    $('imageAggregateBtn').innerHTML=icon('search')+(checking?'正在检测服务…':configured?'检索图片':serviceError?'服务检测失败':'站内检索未连接');
    $('imageResultsHint').textContent=configured?('Google Lens 图片匹配'+(serviceProviders.length?' · '+serviceProviders.join(' / '):'')+'；未计算本地相似度。'):'第三方搜图可直接使用；管理员可配置 Scrape.do（100 次/月）或 SerpApi（250 次/月）免费套餐。';
    if(!source)empty('等待一张图片','拖入或粘贴图片，选择想找的内容，即可开始。');
    else if(configured)empty('图片已就绪','点击「检索图片」查看匹配，或打开上方搜索引擎。');
    else empty('先用搜索引擎查找这张图','打开上方推荐引擎，查看真实的图片匹配结果。站内视觉检索需要连接服务后启用。',true);
  }
  async function checkService(){
    const id=++serviceRequest;checking=true;serviceError=false;syncSource();
    try{const res=await fetch('/api/image-search',{cache:'no-store',signal:AbortSignal.timeout(8000)});const data=await res.json();if(id!==serviceRequest)return;configured=res.ok&&data.enabled===true;serviceProviders=Array.isArray(data.providers)?data.providers.filter(x=>['Scrape.do','SerpApi'].includes(x)):[];serviceError=!res.ok}catch{if(id!==serviceRequest)return;configured=false;serviceError=true}
    if(id===serviceRequest){checking=false;syncSource()}
  }
  function safeVisualUrl(value){try{const u=new URL(value);return /^https?:$/.test(u.protocol)&&!u.username&&!u.password?u.href:''}catch{return ''}}
  const visualCache=new Map();
  function renderMatches(items){
    visualSelected.clear();
    const scopeIds=Array.isArray(resultScope)?resultScope:resultScope==='all'?[]:[resultScope],scopeName=scopeIds.map(id=>catalog().find(p=>p.id===id)?.name||id).join(' / ');if(!items.length){empty(scopeName?'未找到 '+scopeName+' 的视觉候选':'没有找到图片匹配',scopeName?'视觉引擎没有返回该平台的公开匹配来源。这不代表平台没有这张图；可改用全部来源搜索或关键词辅助搜索。':'可以裁剪主体、换一个引擎继续搜索；当前没有可展示的匹配结果。',true);return}
    $('imageResults').innerHTML=`<p class="query-result-note">${items.length} 条${resultKind==='exact'?'精确图片候选':'视觉检索候选'}${scopeName?' · 定向：'+esc(scopeName):' · 全部来源'} · 相似图片不代表已确认原作者或同款</p><div class="visual-toolbar"><input id="visualFilter" type="search" aria-label="筛选视觉结果" placeholder="筛选标题、网站、来源"><label class="visual-sort-label">平台<select id="visualPlatformFilter"><option value="all">全部来源</option>${platformOptions()}</select></label><label class="visual-sort-label">排序<select id="visualSort"><option value="rank">搜索顺序</option><option value="agreement">双服务共同命中优先</option><option value="pixel">像素一致证据优先</option><option value="resolution">已知分辨率优先</option><option value="source">来源 A–Z</option><option value="date">来源日期（已知优先）</option><option value="semantic">本地 AI 特征相似度</option></select></label><div class="visual-layout-switch" role="group" aria-label="结果布局"><button type="button" data-visual-layout="grid" aria-pressed="true">网格</button><button type="button" data-visual-layout="masonry" aria-pressed="false">瀑布流</button><button type="button" data-visual-layout="list" aria-pressed="false">列表</button><button type="button" data-visual-layout="compare" aria-pressed="false">对比</button></div><button class="secondary-btn compact" id="visualPixelCheck" type="button">本地像素核验</button><button class="secondary-btn compact" id="visualPixelStop" type="button" hidden>停止核验</button><button class="secondary-btn compact" id="visualAiRank" type="button">本地 AI 重排</button><button class="secondary-btn compact" id="visualAiStop" type="button" hidden>停止分析</button><button class="secondary-btn compact" id="visualSelectAll" type="button">选择可见结果</button><button class="secondary-btn compact" id="visualClearSelection" type="button">取消选择</button><button class="secondary-btn compact" id="visualExport" type="button">导出 JSON</button><button class="secondary-btn compact" id="visualExportCsv" type="button">导出 CSV</button><button class="secondary-btn compact" id="visualExportReport" type="button">调查报告</button><button class="secondary-btn compact" id="saveImageMatches" type="button">送入调查中心</button><small id="visualSummary" role="status"></small></div><div class="image-result-grid" id="visualGrid"></div>`;
    if(resultAttempts.length){const status=document.createElement('p');status.className='visual-strategy-hint';status.textContent=(resultPartial?'部分服务失败，保留成功结果。 ':'')+resultAttempts.map(x=>x.provider+'：'+({ok:x.count+' 条','budget-exhausted':'本站预算耗尽','provider-quota':'上游额度限制','quota-store-unavailable':'额度账本异常','provider-error':'服务错误','invalid-response':'格式异常'}[x.status]||'未知')).join(' · ');$('imageResults').querySelector('.query-result-note').after(status)}
    if(scopeIds.length){const counts=document.createElement('div');counts.className='visual-platform-counts';for(const id of scopeIds){const name=catalog().find(p=>p.id===id)?.name||id,count=items.filter(x=>featuredHostMatch(x.link,id)).length,button=document.createElement('button');button.type='button';button.className='secondary-btn compact';button.textContent=name+' · '+count+' 条';button.onclick=()=>{$('visualPlatformFilter').value=id;$('visualPlatformFilter').dispatchEvent(new Event('change'))};counts.append(button)}$('imageResults').querySelector('.query-result-note').after(counts)}
    const filter=$('visualFilter'),grid=$('visualGrid'),sort=$('visualSort'),platformFilter=$('visualPlatformFilter');let layout='grid',rankJob=null,pixelJob=null;const semanticScores=new Map(),archiveEvidence=new Map(),pixelEvidence=new Map();
    const host=x=>{try{return new URL(x.link).hostname}catch{return ''}};
    const visible=()=>{const q=filter.value.trim().toLocaleLowerCase(),list=items.filter(x=>(platformFilter.value==='all'||featuredHostMatch(x.link,platformFilter.value))&&(!q||[x.title,x.source,host(x)].some(v=>String(v||'').toLocaleLowerCase().includes(q))));if(sort.value==='pixel')list.sort((a,b)=>Number(pixelEvidence.get(b.link)?.status==='equal')-Number(pixelEvidence.get(a.link)?.status==='equal'));if(sort.value==='agreement')list.sort((a,b)=>(b.providers?.length||1)-(a.providers?.length||1));if(sort.value==='resolution')list.sort((a,b)=>(Number(b.width)||0)*(Number(b.height)||0)-(Number(a.width)||0)*(Number(a.height)||0));if(sort.value==='source')list.sort((a,b)=>host(a).localeCompare(host(b)));if(sort.value==='semantic')list.sort((a,b)=>(semanticScores.get(b.link)??-2)-(semanticScores.get(a.link)??-2));if(sort.value==='date')list.sort((a,b)=>{const da=Date.parse(a.providerDate||''),db=Date.parse(b.providerDate||'');return (Number.isFinite(da)?da:Infinity)-(Number.isFinite(db)?db:Infinity)});return list};
    const chosen=()=>visualSelected.size?items.filter(x=>visualSelected.has(x.link)):visible();
    function update(){
      const list=visible(),hidden=[...visualSelected].filter(k=>!list.some(x=>x.link===k)).length;
      $('visualSummary').textContent=`显示 ${list.length} / ${items.length} 条 · 已选 ${visualSelected.size} 条${hidden?`（筛选外 ${hidden} 条）`:''} · 未勾选时导出或送入可见结果`;
      $('visualSelectAll').disabled=!list.length;
      $('visualClearSelection').disabled=!visualSelected.size;
      $('visualExport').disabled=$('visualExportCsv').disabled=$('visualExportReport').disabled=$('saveImageMatches').disabled=!chosen().length||!!rankJob||!!pixelJob;
      grid.dataset.layout=layout;const shown=layout==='compare'?list.filter(x=>visualSelected.has(x.link)).slice(0,4):list;
      paint(shown,true);
    }
    const rowHeight=228,overscan=3;let virtualRows=[],lastWindow='',scrollRaf=0;
    const card=x=>`<article class="image-result-card ${visualSelected.has(x.link)?'visual-selected':''}"><a href="${esc(x.link)}" target="_blank" rel="noopener noreferrer">${x.thumbnail?`<img data-search-image src="${esc(x.thumbnail)}" alt="${esc(x.title)}" loading="lazy" referrerpolicy="no-referrer">`:`<span class="image-load-failed">${icon('image')}没有缩略图，打开来源查看</span>`}</a><div class="image-result-body"><div class="image-match-type">Google Lens · ${x.matchType==='exact'?'精确候选（待核实）':'视觉候选'}${x.providers?.length? ' · '+esc(x.providers.join(' / '))+(x.providers.length>1?' · 共同命中':''):resultProvider?' · '+esc(resultProvider):''}${semanticScores.has(x.link)?' · AI 特征 '+semanticScores.get(x.link).toFixed(3):''}</div><h3>${esc(x.title||'图片来源')}</h3><span>${esc(x.source||host(x))}${x.width&&x.height?' · '+esc(x.width)+' × '+esc(x.height):' · 尺寸未知'}</span><br><a href="${esc(x.link)}" target="_blank" rel="noopener noreferrer">打开来源 ${icon('arrow-up-right')}</a>${x.image?` <a href="${esc(x.image)}" target="_blank" rel="noopener noreferrer">查看原尺寸候选图</a>`:''}${pixelEvidence.has(x.link)?`<div class="pixel-evidence" data-pixel-status="${esc(pixelEvidence.get(x.link).status)}">${esc(({equal:'解码像素完全一致',different:'解码像素不同（可能经过编辑）',unavailable:'无法读取完整候选图',dimensions:'原始尺寸不同，未证明像素一致'})[pixelEvidence.get(x.link).status]||'未验证')}</div>`:''}<div class="visual-provenance"><span>${x.providerDate?'来源日期（待核实）：'+esc(x.providerDate):'首次收录时间未知'}</span><a href="${esc('https://web.archive.org/web/*/'+x.link)}" target="_blank" rel="noopener noreferrer">查网页存档</a><button type="button" class="secondary-btn compact" data-archive-check="${esc(x.link)}">查最早存档</button><span class="archive-result" role="status"></span></div><label class="visual-select"><input type="checkbox" data-visual-key="${esc(x.link)}" ${visualSelected.has(x.link)?'checked':''}>选择该结果</label></div></article>`;
    function paint(rows,force=false){
      const virtual=layout==='list'&&rows.length>=30;
      if(virtual){
        virtualRows=rows;grid.dataset.virtualized='true';grid.tabIndex=0;grid.setAttribute('aria-label','虚拟滚动搜索结果列表');
        const viewport=grid.clientHeight||540,start=Math.max(0,Math.floor(grid.scrollTop/rowHeight)-overscan),end=Math.min(rows.length,start+Math.ceil(viewport/rowHeight)+2*overscan+1),key=start+':'+end;
        if(!force&&key===lastWindow)return;lastWindow=key;
        const active=document.activeElement?.dataset?.visualKey;
        grid.innerHTML='<div class="visual-window-space" style="height:'+rows.length*rowHeight+'px"><div class="visual-window-slice" style="top:'+start*rowHeight+'px">'+rows.slice(start,end).map(card).join('')+'</div></div>';
        if(active){const target=[...grid.querySelectorAll('[data-visual-key]')].find(el=>el.dataset.visualKey===active);target?.focus({preventScroll:true})}
      }else{
        delete grid.dataset.virtualized;grid.removeAttribute('tabindex');grid.removeAttribute('aria-label');lastWindow='';virtualRows=[];
        grid.innerHTML=rows.map(card).join('')||'<p class="visual-empty-filter">'+(layout==='compare'?'请先在网格或列表中勾选要对比的候选。':'没有符合当前筛选条件的结果。')+'</p>';
      }
      grid.querySelectorAll('[data-archive-check]').forEach(btn=>{const evidence=archiveEvidence.get(btn.dataset.archiveCheck);if(!evidence)return;const result=btn.parentElement.querySelector('.archive-result'),link=document.createElement('a');link.href='https://web.archive.org/web/'+evidence.timestamp+'/'+btn.dataset.archiveCheck;link.target='_blank';link.rel='noopener noreferrer';link.textContent='最早返回存档：'+evidence.date.slice(0,10);result.append(link,document.createTextNode('（不是首次收录日期）'))});
      if(layout==='compare'&&rows.length){const reference=document.createElement('article');reference.className='image-result-card visual-reference';const img=document.createElement('img');img.alt='当前搜索源图';img.src=bridge()?.activeUrl?.()||'';reference.append(img);const label=document.createElement('div');label.className='image-result-body';label.textContent='当前源图 · 与所选候选并排对比（最多 4 张）';reference.append(label);grid.prepend(reference)}
    }
    grid.addEventListener('scroll',()=>{if(grid.dataset.virtualized!=='true'||scrollRaf)return;scrollRaf=requestAnimationFrame(()=>{scrollRaf=0;if(grid.isConnected&&grid.dataset.virtualized==='true')paint(virtualRows)})},{passive:true});
    const resetScroll=()=>{grid.scrollTop=0;update()};filter.addEventListener('input',resetScroll);sort.addEventListener('change',resetScroll);platformFilter.addEventListener('change',resetScroll);
    // Compare full-resolution decoded RGBA in the same browser; never treat a thumbnail as an original.
    async function loadPixelEvidence(url,signal){
      const target=/^https?:\/\//i.test(url)?'/api/image-proxy?url='+encodeURIComponent(url):url;
      const response=await fetch(target,{signal:AbortSignal.any([signal,AbortSignal.timeout(12000)])});
      if(!response.ok)throw Error('Image unavailable');
      const reader=response.body.getReader(),parts=[];let bytes=0;
      try{while(true){const {done,value}=await reader.read();if(done)break;bytes+=value.byteLength;if(bytes>20*1024*1024)throw Error('Image too large');parts.push(value)}}finally{await reader.cancel().catch(()=>{})}
      if(signal.aborted)throw Error('Cancelled');
      const blob=new Blob(parts,{type:response.headers.get('content-type')?.split(';')[0]||'application/octet-stream'});
      const bitmap=await createImageBitmap(blob);
      try{
        if(signal.aborted||bitmap.width*bitmap.height>12000000)throw Error('Image too large or cancelled');
        const canvas=document.createElement('canvas');canvas.width=bitmap.width;canvas.height=bitmap.height;
        const ctx=canvas.getContext('2d',{willReadFrequently:true});ctx.drawImage(bitmap,0,0);
        const data=ctx.getImageData(0,0,bitmap.width,bitmap.height).data;
        const hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',data)),b=>b.toString(16).padStart(2,'0')).join('');
        canvas.width=canvas.height=0;return {width:bitmap.width,height:bitmap.height,sha256:hash};
      }finally{bitmap.close()}
    }
    $('visualPixelStop').onclick=()=>pixelJob?.abort();
    $('visualPixelCheck').onclick=async()=>{
      if(pixelJob)return;const source=bridge()?.activeUrl?.(),generation=request;
      const list=chosen().slice(0,8);if(!source||!list.length)return;
      const job=new AbortController();pixelJob=job;const btn=$('visualPixelCheck'),stop=$('visualPixelStop');btn.disabled=true;stop.hidden=false;
      const valid=()=>!job.signal.aborted&&generation===request&&source===bridge()?.activeUrl?.()&&grid.isConnected;
      try{
        btn.textContent='核验源图…';const reference=await loadPixelEvidence(source,job.signal);
        for(const [i,x] of list.entries()){
          if(!valid())break;btn.textContent='像素 '+(i+1)+' / '+list.length;
          if(!x.image){pixelEvidence.set(x.link,{status:'unavailable',method:'decoded-rgba-sha256',reason:'no-full-image'});continue}
          try{const candidate=await loadPixelEvidence(x.image,job.signal);if(!valid())break;const sameSize=candidate.width===reference.width&&candidate.height===reference.height;pixelEvidence.set(x.link,{status:!sameSize?'dimensions':candidate.sha256===reference.sha256?'equal':'different',method:'decoded-rgba-sha256',reference,candidate,fullImage:x.image,checkedAt:new Date().toISOString()})}
          catch{if(valid())pixelEvidence.set(x.link,{status:'unavailable',method:'decoded-rgba-sha256',reason:'read-or-size-limit'})}
        }
        if(generation===request&&grid.isConnected){sort.value='pixel';resetScroll();bridge()?.toast?.(job.signal.aborted?'核验已停止':'像素核验完成','仅说明同尺寸解码 RGBA 是否一致，不证明原作者、授权或首次发布时间。','ok')}
      }catch{if(grid.isConnected&&!job.signal.aborted)bridge()?.toast?.('无法核验源图','请使用可读取且不超过 1200 万像素的图片。','error')}
      finally{pixelJob=null;btn.disabled=false;btn.textContent='本地像素核验';stop.hidden=true;if(grid.isConnected)update()}
    };
    $('visualAiStop').onclick=()=>rankJob?.abort();
    $('visualAiRank').onclick=async()=>{if(rankJob)return;const embed=window.SOUTU_V9_EMBEDDING,source=bridge()?.activeUrl?.(),generation=request;if(typeof embed!=='function'||!source)return bridge()?.toast?.('本地模型尚未就绪','请先载入源图。','error');const list=chosen().filter(x=>x.image||x.thumbnail).slice(0,12);if(!list.length)return bridge()?.toast?.('没有可分析的图片','','error');const job=new AbortController();rankJob=job;const rankBtn=$('visualAiRank'),stopBtn=$('visualAiStop');rankBtn.disabled=true;stopBtn.hidden=false;let count=0;try{rankBtn.textContent='加载本地模型…';const src=await embed(source);const norm=x=>Math.sqrt(x.reduce((n,v)=>n+v*v,0));const sn=norm(src);if(!sn)throw Error('源图特征为空');for(const x of list){if(job.signal.aborted||generation!==request||source!==bridge()?.activeUrl?.())break;rankBtn.textContent='AI '+(count+1)+' / '+list.length;try{const vec=await embed(x.image||x.thumbnail);if(job.signal.aborted||generation!==request||source!==bridge()?.activeUrl?.())break;if(vec.length!==src.length)continue;const vn=norm(vec),score=vn?src.reduce((n,v,i)=>n+v*vec[i],0)/(sn*vn):NaN;if(Number.isFinite(score)){semanticScores.set(x.link,Math.max(-1,Math.min(1,score)));count++}}catch{}}if(generation===request&&source===bridge()?.activeUrl?.()&&grid.isConnected){sort.value='semantic';resetScroll();bridge()?.toast?.(job.signal.aborted?'分析已停止':'本地 AI 重排完成',count+' 条取得 MobileNet 特征余弦相似度；不是同款概率或身份结论。','ok')}}catch(e){if(grid.isConnected)bridge()?.toast?.('本地 AI 分析失败',e.message||'模型加载失败','error')}finally{rankJob=null;rankBtn.disabled=false;rankBtn.textContent='本地 AI 重排';stopBtn.hidden=true;if(grid.isConnected)update()}};
    document.querySelectorAll('[data-visual-layout]').forEach(button=>button.addEventListener('click',()=>{layout=button.dataset.visualLayout;document.querySelectorAll('[data-visual-layout]').forEach(b=>b.setAttribute('aria-pressed',String(b===button)));resetScroll()}));
    $('visualSelectAll').addEventListener('click',()=>{visible().forEach(x=>visualSelected.add(x.link));update()});
    $('visualClearSelection').addEventListener('click',()=>{visualSelected.clear();update()});
    grid.addEventListener('click',async event=>{const btn=event.target.closest('[data-archive-check]');if(!btn||btn.disabled)return;const result=btn.parentElement.querySelector('.archive-result');btn.disabled=true;result.textContent='查询中…';try{const r=await fetch('/api/archive-date?url='+encodeURIComponent(btn.dataset.archiveCheck),{signal:AbortSignal.timeout(10000)}),data=await r.json();if(!r.ok)throw Error(data.error||'查询失败');result.replaceChildren();if(data.capture){archiveEvidence.set(btn.dataset.archiveCheck,data.capture);const link=document.createElement('a');link.href='https://web.archive.org/web/'+data.capture.timestamp+'/'+btn.dataset.archiveCheck;link.target='_blank';link.rel='noopener noreferrer';link.textContent='最早返回存档：'+data.capture.date.slice(0,10);result.append(link,document.createTextNode('（不是首次收录日期）'))}else result.textContent='未找到成功存档，不代表网页不存在。'}catch(e){result.textContent=e.message}finally{btn.disabled=false}});
    grid.addEventListener('change',event=>{const input=event.target.closest('[data-visual-key]');if(!input)return;input.checked?visualSelected.add(input.dataset.visualKey):visualSelected.delete(input.dataset.visualKey);update()});
    // Snapshot actual result context; no source-image bytes, signed upload URLs or API secrets.
    function evidenceRows(){return chosen().map(x=>({...x,...(semanticScores.has(x.link)?{localSimilarity:{method:'MobileNet feature cosine',score:semanticScores.get(x.link)}}:{}),...(archiveEvidence.has(x.link)?{archiveEvidence:archiveEvidence.get(x.link)}:{}),...(pixelEvidence.has(x.link)?{pixelEvidence:pixelEvidence.get(x.link)}:{})}))}
    function evidencePayload(){return {kind:'visual-search-candidates',provider:'Google Lens',apiProvider:resultProvider||null,platforms:scopeIds,matchType:resultKind,attempts:resultAttempts,partial:resultPartial,scopeMethod:scopeIds.length?(resultKind==='exact'?'exact-post-filter':'image-plus-domain-refinement'):'global-image',capturedAt:new Date().toISOString(),results:evidenceRows()}}
    function downloadReport(name,body,type){const url=URL.createObjectURL(new Blob([body],{type})),a=document.createElement('a');a.href=url;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000)}
    const evidenceLabel=r=>({equal:'解码像素一致',different:'解码像素不同',dimensions:'尺寸不同',unavailable:'无法验证'})[r.pixelEvidence?.status]||'未核验';
    $('visualExport').addEventListener('click',()=>downloadReport('soutu-visual-candidates.json',JSON.stringify(evidencePayload(),null,2),'application/json'));
    $('visualExportCsv').onclick=()=>{const p=evidencePayload(),rows=[['标题','来源链接','平台域名','检索类型','服务','完整候选图','宽','高','像素核验','来源日期（待核实）','网页存档日期（非首发）','存档链接','采集时间'],...p.results.map(r=>[r.title,r.link,host(r),r.matchType||p.matchType,(r.providers||[]).join(' / ')||p.apiProvider,r.image||'',r.width||'',r.height||'',evidenceLabel(r),r.providerDate||'',r.archiveEvidence?.date||'',safeVisualUrl(r.archiveEvidence?.url),r.observedAt||''])];const cell=v=>{let s=String(v??'');if(/^\s*[=+\-@]|^[\t\r\n]/.test(s))s="'"+s;return '"'+s.replace(/"/g,'""')+'"'};downloadReport('soutu-visual-evidence.csv','\ufeff'+rows.map(r=>r.map(cell).join(',')).join('\r\n'),'text/csv;charset=utf-8')};
    $('visualExportReport').onclick=()=>{const p=evidencePayload(),link=(url,label)=>safeVisualUrl(url)?'<a href="'+esc(safeVisualUrl(url))+'" target="_blank" rel="noopener noreferrer">'+esc(label||url)+'</a>':'—',rows=p.results.map((r,i)=>'<tr><td>'+(i+1)+'</td><td><b>'+esc(r.title)+'</b><br>'+link(r.link,r.link)+'</td><td>'+esc((r.providers||[]).join(' / ')||p.apiProvider||'未知')+'<br>'+esc(r.matchType||p.matchType)+'</td><td>'+esc(r.width&&r.height?r.width+' × '+r.height:'未知')+'<br>'+link(r.image,'完整候选图')+'</td><td>'+esc(evidenceLabel(r))+'<br>'+esc(r.pixelEvidence?.candidate?.sha256||'')+'</td><td>'+esc(r.providerDate||'未知')+'<br>'+link(r.archiveEvidence?.url,r.archiveEvidence?.date||'')+'</td></tr>').join('');
      const doc='<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>搜图 Pro · 视觉调查报告</title><style>*{box-sizing:border-box}body{font:14px/1.6 system-ui,sans-serif;color:#192337;margin:32px auto;max-width:1100px;padding:0 20px}h1{font-size:25px;border-bottom:2px solid #24354e;padding-bottom:12px}p{color:#49566b}table{border-collapse:collapse;width:100%;table-layout:fixed}th,td{border:1px solid #ccd3dd;text-align:left;padding:9px;vertical-align:top;overflow-wrap:anywhere}th{background:#eaf0f6}th:first-child{width:5%}th:nth-child(2){width:29%}td{font-size:12px}a{color:#174da0}footer{margin-top:20px;font-size:12px}@media print{body{margin:0;padding:0;font-size:10pt}thead{display:table-header-group}tr{break-inside:avoid}a{color:#111}h1{font-size:18pt}} </style></head><body><h1>搜图 Pro · 视觉调查报告</h1><p>导出时间：'+esc(p.capturedAt)+' ｜ 候选：'+p.results.length+' 条 ｜ 范围：'+esc(scopeName||'全部来源')+' ｜ 匹配：'+esc(p.matchType)+' ｜ '+esc(p.apiProvider||'未知服务')+(p.partial?' ｜ 部分服务失败':'')+'</p><p>检索记录：'+esc(p.attempts.map(x=>x.provider+': '+x.status+' ('+x.count+')').join('；')||'未提供')+'</p><table><thead><tr><th>#</th><th>标题与来源</th><th>服务与模式</th><th>尺寸与图片</th><th>像素证据 / SHA-256</th><th>日期线索 / 存档</th></tr></thead><tbody>'+rows+'</tbody></table><footer>证据限制：搜索候选与共同命中不证明同款、原作者或授权；网页存档不等于首次收录。像素一致仅指本次解码结果。此报告不嵌入远程图片或源图，打开时不会自动请求远程资源。可使用浏览器打印为 PDF。</footer></body></html>';
      downloadReport('soutu-visual-investigation.html',doc,'text/html;charset=utf-8')};
    $('saveImageMatches').addEventListener('click',()=>{
      const p=evidencePayload();
      window.SOUTU_V9_IMPORT?.({source:'Google Lens image search'+(p.apiProvider?' / '+p.apiProvider:''),capturedAt:Date.now(),results:p.results.map(x=>({title:x.title,url:x.link,image:x.image||x.thumbnail,thumbnail:x.thumbnail,source:x.source,engine:'Google Lens',width:x.width||0,height:x.height||0,captureState:x.matchType==='exact'?'exact-search-candidate':'visual-search',date:x.providerDate||'',capturedAt:Number.isFinite(Date.parse(x.observedAt||''))?Date.parse(x.observedAt):Date.now(),scores:{},visualEvidence:{matchType:x.matchType||p.matchType,providers:x.providers||[],providerEvidence:x.providerEvidence||[],pixelEvidence:x.pixelEvidence||null,archiveEvidence:x.archiveEvidence||null,localSimilarity:x.localSimilarity||null,platforms:p.platforms,scopeMethod:p.scopeMethod}}))});
      bridge()?.setView?.('research');
    });
    update();
  }
  $('imageAggregateBtn').addEventListener('click',()=>runVisual('all'));
  async function runVisual(scope='all'){
    if(!configured||!bridge()?.source?.()||controller)return;
    const ids=Array.isArray(scope)?[...new Set(scope)].sort():scope==='all'?[]:[scope];if(Array.isArray(scope)&&(!ids.length||ids.length>5))return;
    const source=bridge().activeUrl(),preferred=providerSelect.value,kind=matchSelect.value,key=JSON.stringify([preferred,kind,ids]),cached=visualCache.get(key),reuse=!$('privacyMode').checked&&cached?.source===source&&Date.now()-cached.at<300000;
    if(!reuse&&preferred==='both'&&!confirm('双服务均基于 Google Lens；本次最多申请 2 次视觉调用（各服务计费规则不同），继续？'))return;
    resultScope=scope;resultKind=kind;resultAttempts=[];resultPartial=false;
    const token=++request;
    if(reuse){resultProvider=cached.provider;resultAttempts=cached.attempts||[];resultPartial=!!cached.partial;imageItems=cached.items;renderMatches(imageItems);bridge()?.toast?.('已复用本次会话检索结果','五分钟内相同图片不重复调用 API。','ok');return}
    controller?.abort();controller=new AbortController();
    busy(true);
    const activeController=controller;
    const timer=setTimeout(()=>activeController.abort('timeout'),kind==='exact'?75000:60000);
    $('imageResults').innerHTML='<div class="loading-block"><span class="spinner"></span>正在使用图片进行视觉检索…</div>';
    try{
      const imageUrl=await Promise.race([bridge().publicImageUrl(),new Promise((_,reject)=>activeController.signal.addEventListener('abort',()=>reject(new Error('图片准备已取消或超时')),{once:true}))]);
      if(token!==request||source!==bridge().activeUrl())return;
      if(!imageUrl)throw new Error('暂时无法生成图片链接，请打开搜索引擎上传或粘贴图片。');
      const res=await fetch('/api/image-search',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({imageUrl,provider:preferred,matchType:kind,...(Array.isArray(scope)?{platforms:ids}:{platform:scope})}),signal:activeController.signal});
      const data=await res.json();
      if(token!==request||source!==bridge().activeUrl())return;
      if(!res.ok||!data.enabled)throw new Error(data.message||'视觉检索暂不可用，请稍后重试。');
      resultProvider=['Scrape.do','SerpApi','Scrape.do + SerpApi'].includes(data.apiProvider)?data.apiProvider:'';resultAttempts=Array.isArray(data.attempts)?data.attempts:[];resultPartial=!!data.partial;
      const seen=new Set();imageItems=(Array.isArray(data.items)?data.items:[]).filter(x=>{try{const url=new URL(x.link);if(!/^https?:$/.test(url.protocol)||url.username||url.password||seen.has(url.href)||(ids.length&&!ids.some(id=>featuredHostMatch(url.href,id))))return false;seen.add(url.href);return true}catch{return false}}).map(x=>({...x,thumbnail:safeVisualUrl(x.thumbnail),image:safeVisualUrl(x.image),matchType:x.matchType==='exact'?'exact':'visual',providers:Array.isArray(x.providers)?[...new Set(x.providers.filter(p=>['Scrape.do','SerpApi'].includes(p)))]:[]}));if(!$('privacyMode').checked&&!resultPartial){if(visualCache.size>=8)visualCache.delete(visualCache.keys().next().value);visualCache.set(key,{source,at:Date.now(),provider:resultProvider,attempts:resultAttempts,partial:resultPartial,items:imageItems})}renderMatches(imageItems);
    }catch(error){if(token===request)empty('本次视觉检索未完成',activeController.signal.aborted?'检索超时，请重试或切换搜索引擎。':error.message,true)}
    finally{clearTimeout(timer);if(token===request){controller=null;busy(false)}}
  }
  let crossAbort=null;
  $('crossCancel').onclick=()=>crossAbort?.abort();
  $('crossSearch').onclick=async()=>{
    if(crossAbort)return;
    const urls=[...new Set($('crossUrls').value.split(/\s+/).filter(Boolean))];
    const status=$('crossStatus'),results=$('crossResults');
    if(!configured){status.textContent='站内视觉服务尚未启用';return}
    if(urls.length<2||urls.length>3){status.textContent='请提供 2–3 个不同的公开图片网址';return}
    try{for(const raw of urls){const u=new URL(raw);if(!/^https?:$/.test(u.protocol)||u.username||u.password||u.href.length>4096)throw Error()}}catch{status.textContent='图片地址无效';return}
    if(!confirm('本次最多消耗 '+urls.length+' 次视觉检索额度，继续？'))return;
    crossAbort=new AbortController();const signal=crossAbort.signal,merged=new Map();let complete=0,failed=0;
    $('crossSearch').disabled=true;$('crossCancel').disabled=false;results.replaceChildren();
    function paint(){const rows=[...merged.values()].sort((a,b)=>b.hits.size-a.hits.size);results.innerHTML=rows.map(x=>'<article class="cross-row"><span>'+x.hits.size+' / '+urls.length+' 张命中</span><a target="_blank" rel="noopener noreferrer" href="'+esc(x.link)+'">'+esc(x.title)+'</a><small>'+esc(x.source||'')+'</small></article>').join('')||'<p>尚无有效候选。</p>'}
    try{for(const [i,imageUrl] of urls.entries()){if(signal.aborted)break;status.textContent='正在检索第 '+(i+1)+' / '+urls.length+' 张';try{const r=await fetch('/api/image-search',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({imageUrl}),signal:AbortSignal.any([signal,AbortSignal.timeout(30000)])}),data=await r.json();if(!r.ok||!data.enabled){failed++;if(r.status===429)break;continue}complete++;for(const x of Array.isArray(data.items)?data.items:[]){let u;try{u=new URL(x.link);if(!/^https?:$/.test(u.protocol)||u.username||u.password)continue;u.hash=''}catch{continue}const k=u.href;if(!merged.has(k))merged.set(k,{link:k,title:x.title||k,source:x.source,hits:new Set()});merged.get(k).hits.add(i)}paint()}catch{if(signal.aborted)break;failed++}}}finally{status.textContent=(signal.aborted?'已停止':'已结束')+' · 成功 '+complete+' 张 · 失败 '+failed+' 张 · 合并 '+merged.size+' 条候选';paint();crossAbort=null;$('crossSearch').disabled=false;$('crossCancel').disabled=true}
  };
  $('privacyMode').addEventListener('change',()=>{if($('privacyMode').checked)visualCache.clear()});
  window.addEventListener('soutu:source-changed',()=>{visualCache.clear();syncSource();syncTarget()});
  window.addEventListener('soutu:analysis-changed',()=>{updateAdvice();const input=$('keywordQuery');if(document.activeElement!==input)input.value=bridge()?.primaryQuery?.()||''});
  $('quotaRefresh').onclick=async()=>{const button=$('quotaRefresh'),root=$('quotaRows');if(button.disabled)return;button.disabled=true;root.textContent='正在读取额度账本…';try{const r=await fetch('/api/search-quota',{cache:'no-store',signal:AbortSignal.timeout(10000)}),d=await r.json();if(!r.ok||!Array.isArray(d.rows))throw Error(d.error||'额度暂不可用');root.replaceChildren();for(const row of d.rows){const label={scrapedo:'Scrape.do 视觉',serpapi:'SerpApi 共享搜索',upload:'临时上传'}[row.provider];if(!label||!Number.isSafeInteger(row.used)||!Number.isSafeInteger(row.limit)||row.limit<1||row.used<0)continue;const item=document.createElement('div');item.className='quota-row';const line=document.createElement('div');line.textContent=label+' · 已申请 '+row.used+' / '+row.limit+' · 剩余本站预算 '+Math.max(0,row.limit-row.used);const meter=document.createElement('progress');meter.max=row.limit;meter.value=Math.min(row.limit,row.used);meter.setAttribute('aria-label',label+' 已申请数量');item.append(line,meter);root.append(item)}const note=document.createElement('small');note.textContent='账本月份：'+String(d.period||'')+'；包括失败或取消的已申请请求。';root.append(note)}catch(e){root.textContent=e.message||'额度查询失败'}finally{button.disabled=false}};
  syncSource();checkService().finally(()=>syncTarget());
})();
