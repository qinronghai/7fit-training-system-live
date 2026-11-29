(function(){
  'use strict';

  const esc=value=>String(value??'').replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
  const LIMIT=100;
  const SESSION_PAGE_SIZE=30;
  const MEMBER_FILTERS=[['ACTIVE','有效会员'],['ARCHIVED','已归档'],['INACTIVE','已停用']];
  let route=null,routeVersion=0,query='',filter='ACTIVE',listVersion=0,detailVersion=0,listTimer=null,formReturnFocus=null,archiveTarget=null,listRows=[],listHasMore=false,listLoadingMore=false,listMoreError=false,listMoreAuthError=false,currentMember=null,currentContext=null,currentSessions=[],timelineHasMore=false,timelineLoading=false,timelineLoadError=false;
  let listCounts=null,cardObserver=null;

  function dateLabel(value){return typeof value==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(value)?value.replaceAll('-','.'):esc(value||'日期未记录');}
  function statusLabel(status){return ({ACTIVE:'有效会员',INACTIVE:'已停用',PLANNED:'待训练',COMPLETED:'已完成',CANCELLED:'已取消'})[status]||'状态未知';}
  function nextSessionHref(context){const level=/^L[1-4]$/.test(context?.trainingLevel||'')?context.trainingLevel:'L1';return `#/coach/f111?memberId=${encodeURIComponent(context?.memberId||'')}&amp;level=${level}`;}
  function formMarkup(){return `<dialog class="member-form-dialog" data-member-form-dialog aria-labelledby="member-form-title"><form class="member-form-panel" data-member-form><header class="member-form-head"><div><h2 id="member-form-title">新增会员</h2><p>只记录编排和回看训练所需的信息。</p></div><button type="button" data-member-form-cancel>取消</button></header><div class="member-form-fields"><label>会员姓名<input name="displayName" required maxlength="120" autocomplete="name"></label><label>训练等级<select name="trainingLevel"><option value="">未设置</option><option value="L1">L1</option><option value="L2">L2</option><option value="L3">L3</option><option value="L4">L4</option></select></label><label>主要训练目标<input name="primaryGoal" maxlength="240" placeholder="例如：提升下肢力量"></label><label>训练经验<select name="experienceLevel"><option value="">未设置</option><option value="BEGINNER">初级</option><option value="INTERMEDIATE">中级</option><option value="ADVANCED">进阶</option></select></label><label>动作限制<textarea name="movementConstraints" rows="2" placeholder="每行一项，例如：膝关节屈曲受限"></textarea></label><label>常用器械<textarea name="preferredEquipment" rows="2" placeholder="每行一项，例如：哑铃"></textarea></label><label>训练备注<textarea name="profileNotes" rows="2" maxlength="2000"></textarea></label><label>教练备注<textarea name="coachNotes" rows="3" maxlength="4000"></textarea></label><p class="member-form-error" data-member-form-error role="alert" hidden></p></div><footer class="member-form-actions"><button type="button" data-member-form-cancel>取消</button><button class="primary" type="submit" data-member-form-submit>保存资料</button></footer></form></dialog>`;}
  function archiveMarkup(){return `<dialog class="member-archive-dialog" data-member-archive-dialog aria-labelledby="member-archive-title"><section><h2 id="member-archive-title">归档会员</h2><p data-member-archive-copy>归档后，历史训练记录仍会保留。</p><div class="member-archive-actions"><button type="button" data-member-archive-cancel>取消</button><button type="button" class="danger" data-member-archive-confirm>确认归档</button></div></section></dialog>`;}

  function demoLabel(){
    return window.V14MemberAPI?.isDemo?'<span class="member-demo-label">示例数据</span>':'';
  }

  function renderListShell(){
    return `<section class="member-center-page member-directory" data-member-center-page="list" aria-labelledby="page-title">
      <div class="member-directory-total"><span>会员总数</span><strong data-member-count="TOTAL"></strong><span>位</span>${demoLabel()}</div>
      <label class="member-directory-search">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><circle cx="10.5" cy="10.5" r="6.5"/><path d="m15.5 15.5 4 4"/></svg>
        <input type="search" data-member-search aria-label="搜索会员姓名" value="${esc(query)}" placeholder="搜索会员姓名" autocomplete="off">
      </label>
      <div class="member-filter-tabs" role="group" aria-label="会员状态">${MEMBER_FILTERS.map(([value,label])=>`<button type="button" data-member-filter="${value}" aria-pressed="${filter===value}">${label}<span data-member-count="${value}" hidden></span></button>`).join('')}</div>
      <div class="member-results" data-member-results aria-live="polite"><p class="member-state-loading" data-member-loading>正在加载会员…</p></div>
      <div class="member-device-share" data-member-device-share hidden><button type="button" data-member-copy-device>复制本机授权码</button><span data-member-device-share-status role="status">给主屏幕上的 7Fit 用</span></div>
      ${formMarkup()}
    </section>`;
  }

  function memberRow(member){
    const id=esc(member.id);
    return `<a class="member-directory-row" data-member-row="${id}" data-member-open="${id}" href="#/coach/members/${encodeURIComponent(member.id)}">
      <div class="member-card-heading"><strong>${esc(member.displayName)}</strong>${member.trainingLevel?`<span class="member-card-level">${esc(member.trainingLevel)}</span>`:''}</div>
      ${member.primaryGoal?`<p>${esc(member.primaryGoal)}</p>`:''}
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m9 6 6 6-6 6"/></svg>
    </a>`;
  }

  function updateListCounts(counts){
    if(!counts||!MEMBER_FILTERS.every(([status])=>Number.isSafeInteger(counts[status])&&counts[status]>=0))return;
    listCounts=counts;
    const total=MEMBER_FILTERS.reduce((sum,[status])=>sum+counts[status],0);
    for(const node of document.querySelectorAll('[data-member-count]')){
      const key=node.dataset.memberCount;
      node.textContent=key==='TOTAL'?total:counts[key];
      node.hidden=false;
    }
    document.querySelector('.member-directory-total')?.classList.add('is-ready');
  }

  function layoutMemberCards(grid){
    const styles=getComputedStyle(grid);
    const columns=Number(styles.getPropertyValue('--member-columns'));
    const gap=parseFloat(styles.getPropertyValue('--member-card-gap'));
    const offsets=Array(columns).fill(0);
    const cards=Array.from(grid.children);
    const heights=cards.map(card=>card.getBoundingClientRect().height);
    cards.forEach((card,index)=>{
      const column=offsets.indexOf(Math.min(...offsets));
      card.style.setProperty('--member-card-column',column);
      card.style.top=`${offsets[column]}px`;
      offsets[column]+=heights[index]+gap;
    });
    grid.style.height=`${Math.max(...offsets)-gap}px`;
  }

  function updateListResults(target,markup){
    cardObserver?.disconnect();
    cardObserver=null;
    target.innerHTML=markup;
    const grid=target.querySelector('.member-directory-list');
    if(!grid||typeof ResizeObserver!=='function')return;
    grid.classList.add('is-masonry');
    layoutMemberCards(grid);
    cardObserver=new ResizeObserver(()=>layoutMemberCards(grid));
    cardObserver.observe(grid);
    for(const card of grid.children)cardObserver.observe(card,{box:'border-box'});
  }

  function renderListResults(rows,hasMore=listHasMore){
    const visible=rows.filter(member=>filter==='ACTIVE'?member.status==='ACTIVE'&&!member.archivedAt:filter==='ARCHIVED'?!!member.archivedAt:member.status==='INACTIVE'&&!member.archivedAt);
    if(!visible.length){
      const title=query?'没有找到匹配的会员':filter==='ARCHIVED'?'还没有归档会员':filter==='INACTIVE'?'没有停用会员':'还没有会员记录';
      return `<div class="member-state-empty" data-member-empty><p>${title}</p></div>`;
    }
    const moreError=listMoreError?`<p class="member-load-more-error" role="alert">${listMoreAuthError?staffRecoveryMarkup():'更多会员暂时无法读取，请重试。'}</p>`:'';
    const moreButton=hasMore?`<button class="member-load-more" type="button" data-member-load-more-members${listLoadingMore?' disabled':''}>${listLoadingMore?'正在加载…':listMoreError?'重试加载':'加载更多会员'}</button>`:'';
    return `<div class="member-directory-list">${visible.map(memberRow).join('')}</div>${moreError}${moreButton}`;
  }

  function staffRecoveryMarkup(){
    return '<span class="member-auth-recovery" data-member-auth-recovery>此设备还没有会员访问权限。请使用设备授权链接。</span>';
  }

  function deviceAuthMarkup(){
    return `<form class="member-device-auth" data-member-device-auth data-member-error>
      <p role="alert">${staffRecoveryMarkup()}</p>
      <label>粘贴授权链接或授权码<input name="code" required autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false" placeholder="menroll_… 或 mdev_…"></label>
      <p class="member-device-auth-hint">主屏幕上的 7Fit 和浏览器不共用授权：在已授权的浏览器打开会员页，点底部「复制本机授权码」，再粘贴到这里。</p>
      <p class="member-device-auth-error" data-member-device-auth-error role="alert" hidden></p>
      <div class="member-device-auth-actions"><button class="primary" type="submit">授权此设备</button><button type="button" data-member-retry>重试</button></div>
    </form>`;
  }

  async function authorizeDevice(form){
    const button=form.querySelector('button[type="submit"]'),errorNode=form.querySelector('[data-member-device-auth-error]');
    button.disabled=true;errorNode.hidden=true;
    try{
      await window.V14MemberAPI.authorizeDevice(form.elements.code.value);
      listCounts=null;scheduleListLoad(0);
    }catch(error){
      errorNode.textContent=error?.code==='invalid_device_code'?'没有识别到授权码，请粘贴完整内容。':error?.status===401?'这个授权链接已用过或已过期，请换一个。':'暂时无法授权，请检查网络后重试。';
      errorNode.hidden=false;button.disabled=false;
    }
  }

  async function copyDeviceCode(button){
    const status=document.querySelector('[data-member-device-share-status]');
    try{
      await navigator.clipboard.writeText(window.V14MemberAPI.deviceTransferCode());
      if(status)status.textContent='已复制，去主屏幕上的 7Fit 会员页粘贴';
    }catch(_){
      if(status)status.textContent='复制失败，请再点一次';
    }
  }

  function showListError(error){
    const target=document.querySelector('[data-member-results]');
    if(target)target.innerHTML=error?.status===401?deviceAuthMarkup():`<div class="member-state-error" data-member-error role="alert"><p>会员列表暂时无法读取。</p><button type="button" data-member-retry>重试</button></div>`;
  }

  async function loadMemberListPage(version,{append=false}={}){
    try{
      const offset=append?listRows.length:0;
      const {members:rows,counts}=await window.V14MemberAPI.listMemberDirectory({search:query,status:filter,limit:LIMIT,offset,includeCounts:!append&&!listCounts});
      if(version!==listVersion||route?.page!=='member-list')return;
      updateListCounts(counts);
      const pageRows=Array.isArray(rows)?rows:[];
      if(append){
        const known=new Set(listRows.map(member=>member.id));
        listRows.push(...pageRows.filter(member=>!known.has(member.id)));
      }else listRows=pageRows;
      listHasMore=pageRows.length===LIMIT;
      listLoadingMore=false;listMoreError=false;listMoreAuthError=false;
      const result=document.querySelector('[data-member-results]');
      if(result)updateListResults(result,renderListResults(listRows,listHasMore));
      const share=document.querySelector('[data-member-device-share]');
      if(share)share.hidden=!window.V14MemberAPI.deviceTransferCode?.();
    }catch(error){
      if(version!==listVersion||route?.page!=='member-list')return;
      listLoadingMore=false;
      if(append){
        listMoreError=true;listMoreAuthError=error?.status===401;
        const result=document.querySelector('[data-member-results]');
        if(result)updateListResults(result,renderListResults(listRows,listHasMore));
      }else showListError(error);
    }
  }

  function loadMoreMembers(){
    if(listLoadingMore||!listHasMore||route?.page!=='member-list')return;
    listLoadingMore=true;listMoreError=false;listMoreAuthError=false;
    const result=document.querySelector('[data-member-results]');
    if(result)updateListResults(result,renderListResults(listRows,listHasMore));
    void loadMemberListPage(listVersion,{append:true});
  }

  function scheduleListLoad(delay=160){
    const search=document.querySelector('[data-member-search]');
    if(!search)return;
    query=search.value.trim();
    const version=++listVersion;
    clearTimeout(listTimer);
    listRows=[];listHasMore=false;listLoadingMore=false;listMoreError=false;listMoreAuthError=false;
    const target=document.querySelector('[data-member-results]');
    if(target)updateListResults(target,'<p class="member-state-loading" data-member-loading>正在加载会员…</p>');
    listTimer=setTimeout(()=>{void loadMemberListPage(version);},delay);
  }

  function contextMarkup(context){
    const last=context?.lastCompletedSession;
    if(!last)return '';
    const patterns=Array.isArray(context.recentPatterns)?context.recentPatterns:[];
    const actions=Array.isArray(context.recentActions)?context.recentActions:[];
    const muscles=Array.isArray(context.recentPrimaryMuscles)?context.recentPrimaryMuscles:[];
    return `<details class="member-recent-context" data-member-trends aria-labelledby="member-recent-title"><summary id="member-recent-title">最近三次训练趋势</summary><div class="member-context-columns"><section><h3>训练模式</h3>${patterns.length?`<ul>${patterns.map(value=>`<li><span>${esc(value.pattern)}</span><b>${value.countLast3} 次</b></li>`).join('')}</ul>`:'<p>暂无模式记录</p>'}</section><section><h3>主要动作</h3>${actions.length?`<ul>${actions.slice(0,4).map(value=>`<li><span>${esc(value.actionNameSnapshot||value.actionId)}</span><b>${value.countLast3} 次</b></li>`).join('')}</ul>`:'<p>暂无动作记录</p>'}</section><section><h3>主要肌群</h3>${muscles.length?`<ul>${muscles.slice(0,4).map(value=>`<li><span>${esc(value.muscle)}</span><b>${value.countLast3} 次</b></li>`).join('')}</ul>`:'<p>暂无肌群记录</p>'}</section></div></details>`;
  }

  function profileMarkup(member){
    const profile=member.trainingProfile||{};
    const list=value=>Array.isArray(value)&&value.length?value.map(esc).join('、'):'未记录';
    return `<section class="member-profile" data-member-profile aria-labelledby="member-profile-title"><div class="member-section-heading"><div><h2 id="member-profile-title">训练资料</h2></div><button type="button" data-member-edit="${esc(member.id)}">编辑资料</button></div><dl><div><dt>训练等级</dt><dd>${esc(member.trainingLevel||'未设置')}</dd></div><div><dt>训练目标</dt><dd>${esc(member.primaryGoal||'未记录')}</dd></div><div><dt>动作限制</dt><dd>${list(profile.movementConstraints)}</dd></div><div><dt>常用器械</dt><dd>${list(profile.preferredEquipment)}</dd></div>${profile.notes?`<div><dt>训练备注</dt><dd>${esc(profile.notes)}</dd></div>`:''}${member.coachNotes?`<div><dt>教练备注</dt><dd>${esc(member.coachNotes)}</dd></div>`:''}</dl></section>`;
  }

  function timelineMarkup(sessions){
    const rows=Array.isArray(sessions)?sessions:[];
    const canReceiveTraining=canCopySessionToCurrentMember();
    const items=rows.map(session=>{
      const title=session.sessionTitle||session.templateKey||'训练课程';
      const canCopy=canReceiveTraining&&['PLANNED','COMPLETED'].includes(session.status);
      const canDelete=canReceiveTraining&&session.status==='PLANNED';
      return `<li data-timeline-session="${esc(session.id)}"><span class="member-timeline-mark ${String(session.status||'').toLowerCase()}" aria-hidden="true"></span><div class="member-timeline-content"><div class="member-timeline-row"><div><span class="member-session-status ${String(session.status||'').toLowerCase()}" data-session-status="${esc(session.status)}">${statusLabel(session.status)}</span><time datetime="${esc(session.sessionDate)}">${dateLabel(session.sessionDate)}</time><h3>${esc(title)}</h3><p>${esc(session.templateKey||'课程')}${session.levelSnapshot?` · ${esc(session.levelSnapshot)}`:''}</p></div><div class="member-timeline-actions"><button type="button" data-open-session-detail data-session-id="${esc(session.id)}" aria-label="查看 ${esc(title)} 课程详情">查看课程</button>${canCopy?`<button type="button" data-copy-session-to-member data-session-id="${esc(session.id)}" aria-label="将 ${esc(title)} 复制给会员">复制给会员</button>`:''}${canDelete?`<button type="button" class="member-session-delete-action" data-delete-planned-session data-session-id="${esc(session.id)}" aria-label="删除 ${esc(title)} 待训练课程">删除</button>`:''}</div></div>${canCopy?'<span class="member-copy-inline-status" data-member-copy-status role="status" aria-live="polite"></span>':''}</div></li>`;
    }).join('');
    return `<section class="member-timeline" data-member-timeline aria-labelledby="member-timeline-title" aria-busy="${timelineLoading}"><div class="member-section-heading"><div><h2 id="member-timeline-title">训练记录</h2><p>待训练、已完成与已取消的课程都保留在时间线上。</p></div></div><p class="member-copy-inline-status" data-member-copy-feedback role="status" aria-live="polite"></p><p class="member-timeline-feedback" data-member-timeline-feedback role="status" aria-live="polite"></p>${items?`<ol>${items}</ol>`:'<p class="member-state-note">还没有课程记录。</p>'}${timelineLoadError?'<p class="member-load-more-error" role="alert">更早的课程记录暂时无法读取，请重试。</p>':''}${timelineHasMore?`<button class="member-load-more" type="button" data-member-load-more ${timelineLoading?'disabled':''}>${timelineLoading?'正在加载…':'加载更早记录'}</button>`:''}</section>`;
  }

  function todayAction(member,context,sessions,todayPlans){
    if(member.archivedAt||member.status!=='ACTIVE')return '';
    const classButton=(session,label)=>`<button type="button" class="member-next-session" data-class-mode-open data-session-id="${esc(session.id)}">${esc(label)}</button>`;
    const listButton=session=>`<button type="button" class="member-list-record" data-practice-open data-session-id="${esc(session.id)}">列表记录</button>`;
    if(todayPlans.length===1)return `<div class="member-today-actions">${classButton(todayPlans[0],'开始上课')}${listButton(todayPlans[0])}</div>`;
    if(todayPlans.length>1)return `<details class="member-today-choices"><summary class="member-next-session">开始上课</summary>${todayPlans.map(session=>classButton(session,session.sessionTitle||session.templateKey)).join('')}</details>`;
    return `<a class="member-next-session" data-member-next-session href="${nextSessionHref(context)}">${sessions.length||context.lastCompletedSession?'编今天的课':'编第一节课'}</a>`;
  }

  function renderMemberDetail(member,context,sessions,practice,todayPlans){
    const archived=!!member.archivedAt;
    const last=context.lastCompletedSession;
    const lastRecord=last?`<p>${dateLabel(last.sessionDate)} · ${esc(last.sessionTitle||last.templateKey)}</p>
      ${window.V14MemberSessionUI.practiceMarkup(practice,3)}
      <button type="button" class="member-record-link" data-practice-open data-session-id="${esc(last.id)}">查看完整记录</button>`:'<p data-member-recent-empty>暂无已完成训练</p>';
    const manage=archived?`<button type="button" data-member-restore="${esc(member.id)}">恢复会员</button>`:
      `<button type="button" class="member-archive-action" data-member-archive="${esc(member.id)}">归档</button>`;
    return `<section class="member-center-page member-detail-page" data-member-center-page="detail">
      <a class="member-back-link" href="#/coach/members">返回会员管理</a>
      <header class="member-detail-heading"><div><h1>${esc(member.displayName)}</h1><p>${archived?'已归档':statusLabel(member.status)}${member.trainingLevel?' · '+esc(member.trainingLevel):''}</p>${demoLabel()}</div>
        <details class="member-more"><summary>更多操作</summary>${manage}</details></header>
      <section class="member-last-practice" data-member-recent-context><h2>上次实练</h2>${lastRecord}${todayAction(member,context,sessions,todayPlans)}</section>
      ${contextMarkup(context)}${profileMarkup(member)}${timelineMarkup(sessions)}${formMarkup()}${archiveMarkup()}</section>`;
  }

  function renderDetailShell(){
    return `<section class="member-center-page member-detail-page" data-member-center-page="detail"><a class="member-back-link" href="#/coach/members">返回会员管理</a><div class="member-state-loading" data-member-loading>正在读取会员训练记录…</div>${formMarkup()}${archiveMarkup()}</section>`;
  }

  function loadSessions(memberId){
    return window.V14MemberAPI.listSessions(memberId,{limit:SESSION_PAGE_SIZE,offset:0});
  }

  async function todaySessions(memberId,firstPage){
    const today=window.V14MemberSnapshots.localDate();
    const matches=[];
    let page=firstPage,offset=0;
    for(;;){
      matches.push(...page.filter(session=>session.status==='PLANNED'&&session.sessionDate===today));
      if(page.length<SESSION_PAGE_SIZE||page[page.length-1].sessionDate<today)break;
      offset+=page.length;
      page=await window.V14MemberAPI.listSessions(memberId,{limit:SESSION_PAGE_SIZE,offset});
    }
    return matches;
  }

  async function loadDetail(root){
    const version=++detailVersion,memberId=route?.memberId;
    try{
      const [member,context,sessions]=await Promise.all([
        window.V14MemberAPI.getMember(memberId),
        window.V14MemberAPI.getMemberTrainingContext(memberId),
        loadSessions(memberId),
      ]);
      const [practice,todayPlans]=await Promise.all([window.V14MemberSessionUI.lastPractice(context),todaySessions(memberId,sessions)]);
      if(version!==detailVersion||route?.page!=='member-detail'||route.memberId!==memberId)return;
      currentMember=member;currentContext=context;currentSessions=sessions;timelineHasMore=sessions.length===SESSION_PAGE_SIZE;timelineLoading=false;timelineLoadError=false;
      root.innerHTML=renderMemberDetail(member,context,sessions,practice,todayPlans);
      bindDialogClose(root);
    }catch(error){
      if(version!==detailVersion)return;
      const loading=root.querySelector('[data-member-loading],[data-member-detail-error]')||root.querySelector('.member-detail-page');
      if(loading)loading.outerHTML=`<div class="member-state-error" data-member-detail-error role="alert">${error?.status===401?staffRecoveryMarkup():`<p>${error?.status===404?'没有找到这位会员。':'会员训练记录暂时无法读取。'}</p>`}<button type="button" data-member-detail-retry>重试</button></div>`;
    }
  }

  function canCopySessionToCurrentMember(){
    return route?.page==='member-detail'
      &&currentMember?.id===route.memberId
      &&currentMember.status==='ACTIVE'
      &&!currentMember.archivedAt;
  }

  function copySessionToCurrentMember(button){
    if(!canCopySessionToCurrentMember()||!button?.dataset?.sessionId)return;
    const root=document.querySelector('[data-member-center-page="detail"]');
    if(root)void copyTrainingToMember(button,root);
  }

  function setCopyStatus(button,message,kind=''){
    const scope=button.closest('[data-timeline-session], [data-session-detail-content]');
    const status=scope?.querySelector('[data-member-copy-status]');
    if(!status)return;
    status.className=`member-copy-inline-status ${kind}`.trim();
    status.textContent=message||'';
  }

  function setCopyFeedback(root,message,kind=''){
    const status=root?.querySelector('[data-member-copy-feedback]');
    if(!status)return;
    status.className=`member-copy-inline-status ${kind}`.trim();
    status.textContent=message||'';
  }

  function setTimelineFeedback(root,message,kind=''){
    const status=root?.querySelector('[data-member-timeline-feedback]');
    if(!status)return;
    status.className=`member-timeline-feedback ${kind}`.trim();
    status.textContent=message||'';
  }

  async function deletePlannedSession(button,root){
    const sessionId=button?.dataset?.sessionId;
    const session=currentSessions.find(value=>value.id===sessionId);
    if(!session||session.status!=='PLANNED'||!Number.isSafeInteger(session.revision)||session.revision<1)return;
    const title=session.sessionTitle||session.templateKey||'训练课程';
    if(!window.confirm(`确定永久删除“${title}”这条待训练课程吗？课程记录及计划明细都会一并移除。`))return;
    const startedRouteVersion=routeVersion;
    const rowIndex=currentSessions.findIndex(value=>value.id===sessionId);
    const focusSessionId=currentSessions[rowIndex+1]?.id||currentSessions[rowIndex-1]?.id||'';
    button.disabled=true;button.textContent='正在删除…';
    try{
      await window.V14MemberAPI.deletePlannedSession(sessionId,session.revision);
      if(startedRouteVersion!==routeVersion||route?.page!=='member-detail'||route.memberId!==session.memberId)return;
      await loadDetail(root);
      if(startedRouteVersion!==routeVersion||route?.page!=='member-detail'||route.memberId!==session.memberId)return;
      const focusTarget=focusSessionId?root.querySelector(`[data-open-session-detail][data-session-id="${CSS.escape(focusSessionId)}"]`):null;
      const fallback=root.querySelector('[data-member-timeline]');
      if(focusTarget)focusTarget.focus();
      else if(fallback){fallback.setAttribute('tabindex','-1');fallback.focus();}
      setTimelineFeedback(root,'待训练课程已删除。','success');
    }catch(error){
      if(startedRouteVersion!==routeVersion||route?.page!=='member-detail'||route.memberId!==session.memberId)return;
      await loadDetail(root);
      if(startedRouteVersion!==routeVersion||route?.page!=='member-detail'||route.memberId!==session.memberId)return;
      const message=error?.status===401?'教练登录已失效，请重新验证后再删除。'
        :error?.code==='stale_update'?'课程记录已更新，我已刷新时间线，请重新确认。'
          :error?.code==='invalid_status_transition'?'只有待训练课程可以删除，时间线已刷新。'
            :error?.code==='session_not_found'?'课程记录已不存在，时间线已刷新。'
              :error?.code==='network_error'?'没有收到删除结果，请刷新时间线确认课程状态。'
                :'删除失败，请检查网络后重试。';
      setTimelineFeedback(root,message,'error');
    }finally{
      if(button.isConnected){button.disabled=false;button.textContent='删除';}
    }
  }

  function memberCopyPayload(source,resolvedSession,plannedItems){
    const slots=resolvedSession.main.content;
    const byKey=new Map(slots.map(slot=>[slot.key,slot]));
    const details=resolvedSession.memberDetails||{},prepItems=plannedItems.filter(item=>item.phase==='PREP');
    const prepBySlot=new Map(prepItems.map(item=>[String(item.slotKey||'').replace(/^PREP:/,''),item]));
    const savedWarmups=Array.isArray(details.warmups)?details.warmups:Array.isArray(resolvedSession.warmups)?resolvedSession.warmups:[];
    const warmups=savedWarmups.length?savedWarmups.map(warmup=>{
      const item=prepBySlot.get(warmup.slotKey);
      return {...warmup,name:item?.plannedActionSnapshot?.name||warmup.name,prescription:item?.plannedPrescriptionSnapshot?.rawText||warmup.prescription};
    }):prepItems.map(item=>({name:item.plannedActionSnapshot?.name||item.plannedActionId,prescription:item.plannedPrescriptionSnapshot?.rawText||'',sequencePhase:'floor'}));
    const recovery=Array.isArray(details.recovery)&&details.recovery.length?details.recovery
      :Array.isArray(details.recoveryDetails)?details.recoveryDetails.map(item=>`${item.name}${item.prescription?` · ${item.prescription}`:''}`)
        :Array.isArray(resolvedSession.recovery)?resolvedSession.recovery:[];
    const anatomy=resolvedSession.anatomyContext||{};
    return {
      brand:'7Fit',
      recipeId:resolvedSession.familyId||resolvedSession.templateId||source.templateKey,
      recipeName:resolvedSession.title||source.sessionTitle||source.templateKey,
      sessionTitle:source.sessionTitle||resolvedSession.title||source.templateKey,
      level:source.levelSnapshot||resolvedSession.level||'',
      summary:resolvedSession.summary||'',
      slots:plannedItems.filter(item=>item.phase!=='PREP').map(item=>{
        const slot=byKey.get(item.slotKey)||{};
        const action=item.plannedActionSnapshot||{};
        return {
          slot:slot.label||item.slotKey,
          name:action.name||item.plannedActionId,
          actionId:item.plannedActionId,
          pattern:action.pattern,
          primaryMuscles:action.primaryMuscles,
          secondaryMuscles:action.secondaryMuscles,
          tier:slot.tier||'',
          grade:slot.grade||'',
          prescription:item.plannedPrescriptionSnapshot?.rawText||'',
        };
      }),
      muscles:{
        primary:Array.isArray(anatomy.primary)?anatomy.primary:[],
        secondary:Array.isArray(anatomy.secondary)?anatomy.secondary:[],
        stabilizers:Array.isArray(anatomy.stabilizers)?anatomy.stabilizers:[],
      },
      foam:Array.isArray(details.foam)?details.foam:Array.isArray(resolvedSession.foam)?resolvedSession.foam:[],
      warmups,
      recovery,
      postCardio:typeof details.postCardio==='string'?details.postCardio:typeof resolvedSession.postCardio==='string'?resolvedSession.postCardio:'',
      postCardioPlan:details.postCardioPlan||resolvedSession.postCardioPlan||null,
    };
  }

  async function copyTrainingToMember(button,root){
    const sessionId=button.dataset.sessionId,sourceMemberId=route?.memberId;
    const startedRouteVersion=routeVersion,startedDetailVersion=detailVersion;
    if(!sessionId||!sourceMemberId)return;
    const stillOnSourceDetail=()=>startedRouteVersion===routeVersion&&startedDetailVersion===detailVersion&&route?.page==='member-detail'&&route.memberId===sourceMemberId&&button.isConnected;
    const originalButtonText=button.textContent||'复制给会员';
    button.disabled=true;button.textContent='复制中…';setCopyStatus(button,'正在读取计划…');setCopyFeedback(root,'');
    try{
      const result=await window.V14MemberAPI.getSession(sessionId);
      if(!stillOnSourceDetail())return;
      const source=result?.session,resolvedSession=source?.resolvedSessionSnapshot,plannedItems=Array.isArray(result?.items)?result.items.slice().sort((left,right)=>(left.sortOrder??0)-(right.sortOrder??0)):[];
      if(!source||source.memberId!==sourceMemberId)throw new Error('课程记录已变化，请刷新会员详情后重试。');
      if(!['PLANNED','COMPLETED'].includes(source.status))throw new Error('已取消的课程不能复制。');
      if(currentMember?.id!==sourceMemberId||currentMember.status!=='ACTIVE'||currentMember.archivedAt)throw new Error('当前会员已停用或归档，不能接收训练课。');
      if(resolvedSession?.main?.kind!=='SLOT'||!Array.isArray(resolvedSession.main.content))throw new Error('这条课程记录缺少可复制的原计划。');
      const mainItems=plannedItems.filter(item=>item.phase!=='PREP');
      if(mainItems.length!==resolvedSession.main.content.length)throw new Error('这条课程记录缺少可复制的原计划。');
      for(let index=0;index<mainItems.length;index++){
        const item=mainItems[index],slot=resolvedSession.main.content[index];
        if(item.plannedActionId!==slot.actionId||item.slotKey!==(typeof slot.key==='string'?slot.key:null)||!item.plannedActionSnapshot||!item.plannedPrescriptionSnapshot)throw new Error('课程计划快照不完整，请刷新后重试。');
      }
      const copy=window.V14SessionCopy;
      if(typeof copy?.copyText!=='function')throw new Error('课程文字复制功能暂不可用，请刷新页面后重试。');
      const text=typeof copy.formatMember==='function'
        ?copy.formatMember(memberCopyPayload(source,resolvedSession,plannedItems),{memberName:currentMember.displayName})
        :typeof source.memberCopyText==='string'?source.memberCopyText:'';
      if(!text)throw new Error('课程记录缺少会员版文字，请刷新后重试。');
      await copy.copyText(text);
      if(!stillOnSourceDetail())return;
      const message='会员版训练文字已复制，可粘贴发送给会员。';
      setCopyStatus(button,message,'success');
      setCopyFeedback(root,message,'success');
    }catch(error){
      if(button.isConnected){
        const message=error?.status===401?'教练登录已失效，请完成验证后重试。':error?.message||'复制课程计划失败，请重试。';
        setCopyStatus(button,message,'error');setCopyFeedback(root,message,'error');
      }
    }finally{
      if(button.isConnected){button.disabled=false;button.textContent=originalButtonText;}
    }
  }

  async function loadMoreSessions(root){
    if(timelineLoading||!timelineHasMore||route?.page!=='member-detail')return;
    const memberId=route.memberId,version=detailVersion,section=root.querySelector('[data-member-timeline]');
    if(!section)return;
    timelineLoading=true;timelineLoadError=false;
    section.outerHTML=timelineMarkup(currentSessions);
    try{
      const batch=await window.V14MemberAPI.listSessions(memberId,{limit:SESSION_PAGE_SIZE,offset:currentSessions.length});
      if(version!==detailVersion||route?.page!=='member-detail'||route.memberId!==memberId)return;
      currentSessions.push(...batch);timelineHasMore=batch.length===SESSION_PAGE_SIZE;timelineLoading=false;timelineLoadError=false;
      const current=root.querySelector('[data-member-timeline]');
      if(current)current.outerHTML=timelineMarkup(currentSessions);
    }catch(_){
      if(version!==detailVersion||route?.page!=='member-detail'||route.memberId!==memberId)return;
      timelineLoading=false;timelineLoadError=true;
      const current=root.querySelector('[data-member-timeline]');
      if(current)current.outerHTML=timelineMarkup(currentSessions);
    }
  }

  function bindDialogClose(root){
    const formDialog=root.querySelector('[data-member-form-dialog]');
    if(formDialog&&!formDialog.dataset.bound){
      formDialog.dataset.bound='1';
      formDialog.addEventListener('close',()=>{if(formReturnFocus?.isConnected)formReturnFocus.focus();});
      formDialog.addEventListener('click',event=>{if(event.target===formDialog)formDialog.close();});
    }
    const archiveDialog=root.querySelector('[data-member-archive-dialog]');
    if(archiveDialog&&!archiveDialog.dataset.bound){
      archiveDialog.dataset.bound='1';
      archiveDialog.addEventListener('click',event=>{if(event.target===archiveDialog)archiveDialog.close();});
    }
  }

  function openForm(member,trigger,root){
    const dialog=root.querySelector('[data-member-form-dialog]'),form=dialog?.querySelector('[data-member-form]');
    if(!dialog||!form)return;
    formReturnFocus=trigger||document.activeElement;
    form.reset();
    dialog.querySelector('#member-form-title').textContent=member?'编辑训练资料':'新增会员';
    dialog.querySelector('[data-member-form-submit]').textContent=member?'保存修改':'保存资料';
    const profile=member?.trainingProfile||{};
    form.elements.displayName.value=member?.displayName||'';
    form.elements.trainingLevel.value=member?.trainingLevel||'';
    form.elements.primaryGoal.value=member?.primaryGoal||'';
    form.elements.experienceLevel.value=profile.experienceLevel||'';
    form.elements.movementConstraints.value=(profile.movementConstraints||[]).join('\n');
    form.elements.preferredEquipment.value=(profile.preferredEquipment||[]).join('\n');
    form.elements.profileNotes.value=profile.notes||'';
    form.elements.coachNotes.value=member?.coachNotes||'';
    form.dataset.memberId=member?.id||'';
    dialog.querySelector('[data-member-form-error]').hidden=true;
    dialog.showModal();
    form.elements.displayName.focus();
  }

  function splitLines(value){return String(value||'').split(/\r?\n/).map(item=>item.trim()).filter(Boolean);}

  async function saveForm(form,root,rerender){
    const dialog=root.querySelector('[data-member-form-dialog]'),errorNode=dialog.querySelector('[data-member-form-error]'),button=dialog.querySelector('[data-member-form-submit]');
    const startedRouteVersion=routeVersion;
    const movementConstraints=splitLines(form.elements.movementConstraints.value),preferredEquipment=splitLines(form.elements.preferredEquipment.value);
    const invalidList=movementConstraints.length>40||movementConstraints.some(value=>value.length>240)||preferredEquipment.length>80||preferredEquipment.some(value=>value.length>120);
    if(invalidList){errorNode.textContent='动作限制最多 40 项且每项不超过 240 字；常用器械最多 80 项且每项不超过 120 字。';errorNode.hidden=false;return;}
    const payload={
      id:form.dataset.memberId||undefined,
      displayName:form.elements.displayName.value.trim(),
      trainingLevel:form.elements.trainingLevel.value||null,
      primaryGoal:form.elements.primaryGoal.value.trim()||null,
      trainingProfile:{schemaVersion:1,experienceLevel:form.elements.experienceLevel.value||null,movementConstraints,preferredEquipment,notes:form.elements.profileNotes.value.trim()||null},
      coachNotes:form.elements.coachNotes.value.trim()||null,
    };
    button.disabled=true;button.textContent='正在保存…';errorNode.hidden=true;
    try{
      await window.V14MemberAPI.saveMember(payload);
      dialog.close();
      listCounts=null;
      if(startedRouteVersion!==routeVersion)return;
      if(route?.page==='member-detail')rerender();
      if(route?.page==='member-list')scheduleListLoad(0);
    }catch(error){
      if(error?.status===401)errorNode.innerHTML=`${staffRecoveryMarkup()}`;
      else errorNode.textContent=error?.code==='invalid_member'?'会员资料未通过校验，请检查姓名和每项信息的长度。':'保存失败，请检查网络后重试。';
      errorNode.hidden=false;
    }finally{button.disabled=false;button.textContent=form.dataset.memberId?'保存修改':'保存资料';}
  }

  function openArchive(member,root){
    const dialog=root.querySelector('[data-member-archive-dialog]');
    if(!dialog)return;
    archiveTarget=member;
    dialog.querySelector('[data-member-archive-copy]').textContent=`归档 ${member.displayName} 后，她的历史训练记录仍会保留。`;
    dialog.showModal();
  }

  async function archiveMember(root,rerender){
    if(!archiveTarget)return;
    const startedRouteVersion=routeVersion,startedInMemberView=route?.area==='coach'&&['member-list','member-detail'].includes(route.page);
    const dialog=root.querySelector('[data-member-archive-dialog]'),button=dialog.querySelector('[data-member-archive-confirm]');
    button.disabled=true;button.textContent='正在归档…';
    try{
      await window.V14MemberAPI.archiveMember(archiveTarget.id);
      dialog.close();archiveTarget=null;
      if(startedInMemberView&&startedRouteVersion===routeVersion&&route?.area==='coach'&&['member-list','member-detail'].includes(route.page))rerender();
    }catch(error){
      const copy=dialog.querySelector('[data-member-archive-copy]');
      if(error?.status===401)copy.innerHTML=`${staffRecoveryMarkup()}`;
      else copy.textContent='归档失败，历史记录未变更。请检查网络后重试。';
    }
    finally{button.disabled=false;button.textContent='确认归档';}
  }

  async function restoreMember(id,rerender){
    const startedRouteVersion=routeVersion,startedInMemberView=route?.area==='coach'&&['member-list','member-detail'].includes(route.page);
    try{
      await window.V14MemberAPI.restoreMember(id);
      if(startedInMemberView&&startedRouteVersion===routeVersion&&route?.area==='coach'&&['member-list','member-detail'].includes(route.page))rerender();
    }
    catch(error){
      const target=document.querySelector(`[data-member-restore="${CSS.escape(id)}"]`);
      if(target)target.insertAdjacentHTML('afterend',error?.status===401?`<span class="member-inline-error" role="alert">${staffRecoveryMarkup()}</span>`:'<span class="member-inline-error" role="alert">恢复失败，请重试。</span>');
    }
  }

  function handleClick(event,root,rerender){
    const target=event.target.closest('button,a');
    if(!target)return;
    if(target.matches('[data-member-filter]')){
      filter=target.dataset.memberFilter;
      root.querySelectorAll('[data-member-filter]').forEach(button=>button.setAttribute('aria-pressed',String(button===target)));
      scheduleListLoad(0);return;
    }
    if(target.matches('[data-member-create]')){openForm(null,target,root);return;}
    if(target.matches('[data-member-edit]')){if(currentMember?.id===target.dataset.memberEdit)openForm(currentMember,target,root);return;}
    if(target.matches('[data-member-archive]')){if(currentMember?.id===target.dataset.memberArchive)openArchive(currentMember,root);return;}
    if(target.matches('[data-member-archive-cancel]')||target.matches('[data-member-form-cancel]')){target.closest('dialog')?.close();return;}
    if(target.matches('[data-member-archive-confirm]')){void archiveMember(root,rerender);return;}
    if(target.matches('[data-member-restore]')){void restoreMember(target.dataset.memberRestore,rerender);return;}
    if(target.matches('[data-member-retry]')){scheduleListLoad(0);return;}
    if(target.matches('[data-member-copy-device]')){void copyDeviceCode(target);return;}
    if(target.matches('[data-member-load-more-members]')){loadMoreMembers();return;}
    if(target.matches('[data-member-detail-retry]')){void loadDetail(root);return;}
    if(target.matches('[data-member-load-more]')){void loadMoreSessions(root);return;}
    if(target.matches('[data-copy-session-to-member]')){void copyTrainingToMember(target,root);return;}
    if(target.matches('[data-delete-planned-session]')){void deletePlannedSession(target,root);return;}
    if(target.matches('[data-class-mode-open]')){window.V14MemberClassMode?.open?.(target.dataset.sessionId,target,()=>route?.page==='member-detail'?loadDetail(root):undefined);return;}
    if(target.matches('[data-open-session-detail],[data-practice-open]')){window.V14MemberSessionUI?.open?.(target.dataset.sessionId,target,()=>route?.page==='member-detail'?loadDetail(root):undefined);return;}
  }

  function bind(routeValue,root,rerender){
    route=routeValue;
    if(!root.dataset.memberCenterBound){
      root.dataset.memberCenterBound='1';
      document.getElementById('member-directory-create').addEventListener('click',event=>openForm(null,event.currentTarget,root));
      root.addEventListener('click',event=>handleClick(event,root,rerender));
      root.addEventListener('input',event=>{if(event.target.matches('[data-member-search]'))scheduleListLoad();});
      root.addEventListener('submit',event=>{
        const auth=event.target.closest('[data-member-device-auth]');
        if(auth){event.preventDefault();void authorizeDevice(auth);return;}
        const form=event.target.closest('[data-member-form]');
        if(!form)return;
        event.preventDefault();void saveForm(form,root,rerender);
      });
    }
    bindDialogClose(root);
    if(route.page==='member-list')scheduleListLoad(0);
    if(route.page==='member-detail')void loadDetail(root);
  }

  function render(routeValue){
    route=routeValue;
    if(routeValue.page==='member-list'){
      listCounts=null;
      return renderListShell();
    }
    currentMember=null;currentContext=null;currentSessions=[];timelineHasMore=false;timelineLoading=false;timelineLoadError=false;
    return renderDetailShell();
  }

  function routeChanged(nextRoute){
    const next=nextRoute||null;
    const currentRouteKey=route?[route.area,route.page,route.memberId||''].join('|'):'';
    const nextRouteKey=next?[next.area,next.page,next.memberId||''].join('|'):'';
    if(currentRouteKey!==nextRouteKey)routeVersion++;
    const leavingList=route?.page==='member-list'&&nextRoute?.page!=='member-list';
    const leavingDetail=route?.page==='member-detail'
      &&(nextRoute?.page!=='member-detail'||nextRoute.memberId!==route.memberId);
    if(leavingList){
      listVersion++;clearTimeout(listTimer);listTimer=null;
      cardObserver?.disconnect();cardObserver=null;
    }
    if(leavingDetail)detailVersion++;
    route=next;
  }

  const module={render,bind,routeChanged,canCopySessionToCurrentMember,copySessionToCurrentMember};
  window.V14CoachModules=window.V14CoachModules||{};
  window.V14CoachModules.MemberCenter=module;
})();
