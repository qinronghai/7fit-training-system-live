(function(){
  'use strict';

  // A searchable sheet for swapping an action mid-class: search, 推荐 (same pattern, similar tier),
  // 全部 (filter by body part and function) and 最近用过. A different pattern is allowed after a reminder.
  const esc=value=>String(value??'').replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
  const RECENT_KEY='7fit_recent_swaps_v1';
  const TIER_RANK={T1:1,T2:2,T3:3,T4:4};
  let dialog=null,state=null;

  const catalog=()=>window.V14_DATA?.actions||{};
  const T=()=>window.V14ActionTags;
  function recent(){try{return JSON.parse(localStorage.getItem(RECENT_KEY)||'[]').filter(id=>catalog()[id]);}catch(_){return [];}}
  function remember(id){try{localStorage.setItem(RECENT_KEY,JSON.stringify([id,...recent().filter(value=>value!==id)].slice(0,12)));}catch(_){}}

  function recommended(){
    const planned=state.planned,tier=TIER_RANK[planned.tier]||2;
    return (state.candidates||[]).slice().sort((a,b)=>Math.abs((TIER_RANK[a.tier]||tier)-tier)-Math.abs((TIER_RANK[b.tier]||tier)-tier)||a.name.localeCompare(b.name,'zh-CN'));
  }

  function list(){
    const query=state.query.trim();
    if(state.tab==='recent')return recent().map(id=>catalog()[id]).filter(action=>T().matches(action,{query}));
    if(state.tab==='all')return Object.values(catalog()).filter(action=>action.id!==state.planned.id&&T().matches(action,{part:state.part,role:state.role,query})).sort((a,b)=>a.name.localeCompare(b.name,'zh-CN'));
    const picks=recommended().filter(action=>T().matches(action,{query}));
    if(!query)return picks;
    // Typing a name searches every action: recommended matches first, then the rest.
    const seen=new Set(picks.map(action=>action.id));
    return picks.concat(Object.values(catalog()).filter(action=>action.id!==state.planned.id&&!seen.has(action.id)&&T().matches(action,{query})).sort((a,b)=>a.name.localeCompare(b.name,'zh-CN')));
  }

  function row(action){
    const tags=T().tagsFor(action.id),other=action.pattern&&state.planned.pattern&&action.pattern!==state.planned.pattern;
    return `<li><button type="button" data-picker-pick="${esc(action.id)}"><span class="picker-name">${esc(action.name)}${action.id===state.current?' <em>当前</em>':''}</span>
      <span class="picker-meta">${esc([action.equipment,action.tier].filter(Boolean).join(' · '))}</span>
      <span class="picker-tags">${tags.parts.map(part=>`<i>${esc(part)}</i>`).join('')}${tags.roles.map(role=>`<i class="role">${esc(role)}</i>`).join('')}${other?`<i class="other">${esc(action.pattern)}</i>`:''}</span></button></li>`;
  }

  function render(){
    const rows=list(),shown=rows.slice(0,80);
    const filters=state.tab==='all'?`<div class="picker-filters"><div class="picker-chips" role="group" aria-label="部位">${['',...T().PARTS].map(part=>`<button type="button" data-picker-part="${part}" aria-pressed="${state.part===part}">${part||'全部部位'}</button>`).join('')}</div>
      <div class="picker-chips" role="group" aria-label="功能">${['',...T().ROLES].map(role=>`<button type="button" data-picker-role="${role}" aria-pressed="${state.role===role}">${role||'全部功能'}</button>`).join('')}</div></div>`:'';
    const confirm=state.confirm?(()=>{const action=catalog()[state.confirm];return `<div class="picker-confirm" role="alertdialog" aria-label="动作模式不同"><p><b>${esc(action.name)}</b> 是「${esc(action.pattern)}」，计划的是「${esc(state.planned.pattern)}」。模式不同，确定要换吗？</p><div><button type="button" data-picker-cancel>再看看</button><button type="button" class="primary" data-picker-confirm>仍然换</button></div></div>`;})():'';
    dialog.innerHTML=`<div class="picker-sheet">
      <header class="picker-head"><div><h2 id="picker-title">换动作</h2><p>计划：${esc(state.planned.name)}${state.planned.pattern?` · ${esc(state.planned.pattern)}`:''}</p></div><button type="button" data-picker-close>取消</button></header>
      <label class="picker-search"><span class="sr-only">搜索动作</span><input type="search" data-picker-query value="${esc(state.query)}" placeholder="搜动作名、器材、部位" autocomplete="off"></label>
      <div class="picker-tabs" role="tablist">${[['recommend','推荐'],['all','全部动作'],['recent','最近用过']].map(([id,label])=>`<button type="button" role="tab" data-picker-tab="${id}" aria-selected="${state.tab===id}">${label}</button>`).join('')}</div>
      ${filters}${confirm}
      ${state.current&&state.current!==state.planned.id?'<button type="button" class="picker-restore" data-picker-restore>恢复为计划动作</button>':''}
      <ul class="picker-list">${shown.map(row).join('')||`<li class="picker-empty">${state.tab==='recent'?'还没有换过动作':'没有符合的动作'}</li>`}</ul>
      ${rows.length>shown.length?`<p class="picker-more">还有 ${rows.length-shown.length} 个，搜索或筛选缩小范围</p>`:''}
    </div>`;
  }

  function pick(id){
    remember(id);
    const done=state.onPick;dialog.close();done?.(id);
  }

  function ensureDialog(){
    if(dialog)return dialog;
    dialog=document.createElement('dialog');
    dialog.className='picker-dialog';
    dialog.dataset.actionPicker='';
    dialog.setAttribute('aria-labelledby','picker-title');
    document.body.appendChild(dialog);
    dialog.addEventListener('click',event=>{
      const target=event.target.closest('button');
      if(!state)return;
      if(event.target===dialog||target?.matches('[data-picker-close]')){dialog.close();return;}
      if(!target)return;
      if(target.matches('[data-picker-tab]')){state.tab=target.dataset.pickerTab;state.confirm=null;render();return;}
      if(target.matches('[data-picker-part]')){state.part=target.dataset.pickerPart;render();return;}
      if(target.matches('[data-picker-role]')){state.role=target.dataset.pickerRole;render();return;}
      if(target.matches('[data-picker-cancel]')){state.confirm=null;render();return;}
      if(target.matches('[data-picker-confirm]'))return pick(state.confirm);
      if(target.matches('[data-picker-restore]'))return pick(state.planned.id);
      if(target.matches('[data-picker-pick]')){
        const action=catalog()[target.dataset.pickerPick];
        if(action.pattern&&state.planned.pattern&&action.pattern!==state.planned.pattern){state.confirm=action.id;render();dialog.querySelector('.picker-confirm')?.scrollIntoView({block:'nearest'});return;}
        pick(action.id);
      }
    });
    dialog.addEventListener('input',event=>{
      if(!event.target.matches('[data-picker-query]'))return;
      state.query=event.target.value;
      const position=event.target.selectionStart;render();
      const input=dialog.querySelector('[data-picker-query]');input.focus();input.setSelectionRange(position,position);
    });
    dialog.addEventListener('close',()=>{state=null;});
    return dialog;
  }

  function open({planned,current,candidates,onPick}={}){
    const root=ensureDialog();
    state={planned,current,candidates,onPick,tab:'recommend',query:'',part:'',role:'',confirm:null};
    render();
    if(!root.open){root.autofocus=true;root.showModal();}
    // The panel itself takes focus on open (autofocus); no ring on 取消.
  }

  window.V14ActionPicker={open};
})();
