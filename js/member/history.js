(function(){
  'use strict';

  // Training records and progress for one member: pattern coverage over eight weeks, load progress, and all classes by month.
  const esc=value=>String(value??'').replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
  const LOWER=['squat','hinge','hip_extension','single_leg_squat','single_leg_hinge'];
  const UPPER=['horizontal_pull','vertical_pull','horizontal_push','vertical_push'];
  const FILTERS=[['ALL','全部'],['COMPLETED','已完成'],['PLANNED','待上课'],['CANCELLED','已取消']];
  let dialog=null,state=null;

  const modeName=key=>window.V14_DATA?.composer?.lowerModes?.[key]?.name||window.V14_DATA?.composer?.upperModes?.[key]?.name||key;
  const today=()=>window.V14MemberSnapshots?.localDate?.()||new Date().toISOString().slice(0,10);
  const shortDate=value=>window.V14MemberQueue?.isPlaceholder?.(value)?'未定':`${Number(String(value).slice(5,7))}.${Number(String(value).slice(8,10))}`;

  function coverage(){
    const since=new Date(`${today()}T00:00:00Z`);since.setUTCDate(since.getUTCDate()-55);
    const from=since.toISOString().slice(0,10),counts={};
    for(const session of state.sessions){
      if(session.status!=='COMPLETED'||session.sessionDate<from)continue;
      const {lower,upper}=window.V14MemberPlanner.patternsOf(session);
      if(lower)counts[lower]=(counts[lower]||0)+1;
      if(upper)counts[upper]=(counts[upper]||0)+1;
    }
    const row=(key,bucket)=>{
      const n=counts[key]||0;
      return `<li data-vb-bucket="${bucket}"><span class="history-mode">${esc(modeName(key))}</span><span class="history-dots" aria-hidden="true">${'<i></i>'.repeat(Math.min(n,8))}</span><b${n?'':' class="due"'}>${n?`${n} 次`:'该练了'}</b></li>`;
    };
    return `<section class="history-card lead"><div class="history-head"><h3>动作模式覆盖</h3><span>最近 8 周</span></div>
      <ul class="history-cover">${LOWER.map(key=>row(key,'lower')).join('')}</ul>
      <ul class="history-cover upper">${UPPER.map(key=>row(key,'upper')).join('')}</ul></section>`;
  }

  function progress(){
    const rows=state.context?.actionProgress||[];
    if(!rows.length)return `<section class="history-card"><h3>动作进步</h3><p class="history-muted">记录过两次以上重量的动作会出现在这里</p></section>`;
    const active=rows.find(row=>row.actionId===state.action)||rows[0];
    const loads=active.points.map(point=>Number(point.loadKg)),min=Math.min(...loads),max=Math.max(...loads),span=max-min||1;
    const change=Math.round((loads[loads.length-1]-loads[0])*10)/10;
    const bars=active.points.map((point,index)=>`<li${index===loads.length-1?' class="last"':''}><span>${loads[index]}</span><i style="height:${Math.round(48+64*(loads[index]-min)/span)}px"></i><small>${shortDate(point.sessionDate)}</small></li>`).join('');
    return `<section class="history-card"><h3>动作进步</h3>
      <div class="history-chips" role="group" aria-label="选择动作">${rows.map(row=>`<button type="button" data-history-action="${esc(row.actionId)}" aria-pressed="${row===active}">${esc(row.actionNameSnapshot)}</button>`).join('')}</div>
      <p class="history-figure"><b>${loads[loads.length-1]}</b> kg<span>最重一组 · ${loads.length} 次${change?` ${change>0?'+':'−'}${Math.abs(change)} kg`:''}</span></p>
      <ol class="history-bars" aria-label="${esc(active.actionNameSnapshot)}最重一组变化">${bars}</ol></section>`;
  }

  function records(){
    const visible=state.sessions.filter(session=>state.filter==='ALL'||session.status===state.filter);
    const months=new Map();
    for(const session of visible){
      const key=window.V14MemberQueue?.isPlaceholder?.(session.sessionDate)?'queue':String(session.sessionDate).slice(0,7);
      if(!months.has(key))months.set(key,[]);
      months.get(key).push(session);
    }
    const status={COMPLETED:'已完成',PLANNED:'待上课',CANCELLED:'已取消'};
    const groups=[...months].map(([month,rows])=>`<p class="history-month">${month==='queue'?`待上课 · ${rows.length} 节`:`${Number(month.slice(5,7))} 月 · ${rows.filter(row=>row.status==='COMPLETED').length} 节`}</p>${rows.map(session=>`<button type="button" class="history-row${session.status==='CANCELLED'?' muted':''}" data-history-open="${esc(session.id)}"><b>${shortDate(session.sessionDate)}</b><span>${esc(String(session.sessionTitle||session.templateKey||'训练课程').split('｜').pop())}</span><em>${status[session.status]||''}</em></button>`).join('')}`).join('');
    return `<section class="history-card"><div class="history-chips" role="group" aria-label="筛选">${FILTERS.map(([id,label])=>`<button type="button" data-history-filter="${id}" aria-pressed="${state.filter===id}">${label}</button>`).join('')}</div>
      ${groups||'<p class="history-muted">没有符合的记录</p>'}${state.hasMore?'<p class="history-muted">只显示最近 100 节</p>':''}</section>`;
  }

  function render(){
    const completed=state.sessions.filter(session=>session.status==='COMPLETED');
    const first=completed[completed.length-1];
    dialog.innerHTML=`<div class="history-sheet"><header class="history-top"><div><h2 id="history-title">训练记录与进步</h2><p>${esc(state.member.displayName)} · ${state.context?.stats?.totalCompletedSessions??completed.length} 节${first?` · 从 ${shortDate(first.sessionDate)} 开始`:''}</p></div><button type="button" data-history-close>关闭</button></header>
      ${coverage()}${progress()}${records()}</div>`;
  }

  function ensureDialog(){
    if(dialog)return dialog;
    dialog=document.createElement('dialog');
    dialog.className='history-dialog';
    dialog.dataset.memberHistoryDialog='';
    dialog.setAttribute('aria-labelledby','history-title');
    document.body.appendChild(dialog);
    dialog.addEventListener('click',event=>{
      const target=event.target.closest('button');
      if(!state||!target)return;
      if(target.matches('[data-history-close]')){dialog.close();return;}
      if(target.matches('[data-history-action]')){state.action=target.dataset.historyAction;render();return;}
      if(target.matches('[data-history-filter]')){state.filter=target.dataset.historyFilter;render();return;}
      if(target.matches('[data-history-open]')){const id=target.dataset.historyOpen,onChanged=state.onChanged;dialog.close();window.V14MemberSessionUI.open(id,null,onChanged);}
    });
    dialog.addEventListener('close',()=>{state=null;});
    return dialog;
  }

  async function open({member,context,onChanged}={}){
    const root=ensureDialog();
    state={member,context,onChanged,sessions:[],filter:'ALL',action:null,hasMore:false};
    root.innerHTML='<p class="history-loading vb-loading"><span class="vb-spinner" aria-hidden="true"></span>正在读取训练记录…</p>';
    if(!root.open){root.autofocus=true;root.showModal();}
    try{
      const sessions=await window.V14MemberAPI.listSessions(member.id,{limit:100});
      if(!state)return;
      state.sessions=sessions;state.hasMore=sessions.length===100;render();root.scrollTop=0;
      // The panel itself takes focus on open (autofocus); no ring on 关闭.
    }catch(_){
      if(state)root.innerHTML='<div class="history-loading"><p>训练记录暂时无法读取，请检查网络。</p><button type="button" data-history-close>关闭</button></div>';
    }
  }

  window.V14MemberHistory={open};
})();
