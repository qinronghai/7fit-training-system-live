(function(){
  'use strict';

  // Body tests: record a weigh-in and tape measurements, see how one measure changed, remove a wrong entry.
  const esc=value=>String(value??'').replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
  const MAIN=['weightKg','bodyFatPct','skeletalMuscleKg','waistCm','hipCm','thighCm','upperArmCm'];
  const MORE=['chestCm','restingHr'];
  let dialog=null,state=null;

  const metrics=()=>window.V14MemberHome.METRICS;
  const meta=key=>metrics().find(([name])=>name===key)||[key,key,''];
  const num=value=>Number.isFinite(Number(value))?String(Math.round(Number(value)*10)/10):'';
  const shortDate=value=>`${Number(String(value).slice(5,7))}.${Number(String(value).slice(8,10))}`;
  const latestOf=key=>state.rows.find(row=>row[key]!==undefined&&row[key]!==null);

  function field(key){
    const [,label,unit]=meta(key),last=latestOf(key);
    return `<label class="body-field"><span>${label}${unit?` <small>${esc(unit)}</small>`:''}</span><input name="${key}" type="number" inputmode="decimal" step="0.1" min="0" placeholder="${last?`上次 ${num(last[key])}`:''}"></label>`;
  }

  function chartMarkup(){
    const key=state.metric,[,label,unit]=meta(key);
    const points=state.rows.filter(row=>row[key]!==undefined&&row[key]!==null).slice(0,8).reverse();
    if(!points.length)return `<p class="body-muted">还没有${label}的记录</p>`;
    const values=points.map(row=>Number(row[key])),min=Math.min(...values),max=Math.max(...values),span=max-min||1;
    const change=values.length>1?Math.round((values[values.length-1]-values[0])*10)/10:null;
    const bars=points.map((row,index)=>{
      const height=Math.round(48+72*(Number(row[key])-min)/span),last=index===points.length-1;
      return `<li${last?' class="last"':''}><span>${num(row[key])}</span><i style="height:${height}px"></i><small>${shortDate(row.measuredOn)}</small></li>`;
    }).join('');
    return `<p class="body-figure"><b>${num(values[values.length-1])}</b> ${esc(unit)}${change!==null?`<span>${points.length} 次共 ${change>0?'+':change<0?'−':'±'}${num(Math.abs(change))} ${esc(unit)}</span>`:''}</p>
      <ol class="body-bars" aria-label="${esc(label)}变化">${bars}</ol>`;
  }

  function tableMarkup(){
    if(!state.rows.length)return '<p class="body-muted">还没有体测记录</p>';
    return `<ul class="body-history">${state.rows.map(row=>{
      const values=metrics().filter(([key])=>row[key]!==undefined&&row[key]!==null).map(([key,label,unit])=>`<span>${label} <b>${num(row[key])}</b>${unit==='%'?'%':''}</span>`).join('');
      return `<li><div><b class="body-date">${esc(row.measuredOn.replaceAll('-','.'))}</b><button type="button" class="body-delete" data-body-delete="${esc(row.id)}" aria-label="删除 ${esc(row.measuredOn)} 的体测">删除</button></div><p>${values}</p>${row.note?`<p class="body-note">${esc(row.note)}</p>`:''}</li>`;
    }).join('')}</ul>`;
  }

  function render(){
    const chips=metrics().filter(([key])=>state.rows.some(row=>row[key]!==undefined&&row[key]!==null))
      .map(([key,label])=>`<button type="button" data-body-metric="${key}" aria-pressed="${key===state.metric}">${label}</button>`).join('');
    const facts=window.V14MemberHome.factsLine(state.member);
    dialog.innerHTML=`<div class="body-sheet">
      <header class="body-head"><div><h2 id="body-dialog-title">体测记录</h2><p>${esc(state.member.displayName)}${facts?` · ${esc(facts)}`:''}</p></div><button type="button" data-body-close>关闭</button></header>
      <form class="body-card" data-body-form>
        <div class="body-card-head"><h3>记一次体测</h3><label class="body-date-field">日期<input name="measuredOn" type="date" value="${esc(state.today)}" max="${esc(state.today)}" required></label></div>
        <p class="body-muted">只填量了的，空着的不记</p>
        <div class="body-grid">${MAIN.map(field).join('')}</div>
        <details class="body-more"><summary>更多项目：胸围、静息心率、备注</summary><div class="body-grid">${MORE.map(field).join('')}<label class="body-field wide"><span>备注</span><input name="note" maxlength="500"></label></div></details>
        <p class="body-error" data-body-error role="alert" hidden></p>
        <button type="submit" class="body-save" data-body-save>保存体测</button>
      </form>
      ${state.rows.length?`<section class="body-card"><h3>变化</h3><div class="body-chips" role="group" aria-label="选择项目">${chips}</div>${chartMarkup()}</section>`:''}
      <section class="body-card"><h3>历次体测</h3>${tableMarkup()}</section>
    </div>`;
  }

  async function save(form){
    const error=form.querySelector('[data-body-error]'),button=form.querySelector('[data-body-save]');
    const body={memberId:state.member.id,measuredOn:form.elements.measuredOn.value};
    let filled=0;
    for(const key of [...MAIN,...MORE]){
      const raw=form.elements[key]?.value.trim();
      if(!raw)continue;
      const value=Number(raw);
      if(!Number.isFinite(value)){error.textContent='请输入数字。';error.hidden=false;return;}
      body[key]=key==='restingHr'?Math.round(value):value;filled+=1;
    }
    const note=form.elements.note?.value.trim();
    if(note)body.note=note;
    if(!filled){error.textContent='至少填一项。';error.hidden=false;return;}
    button.disabled=true;error.hidden=true;
    try{
      const saved=await window.V14MemberAPI.saveBodyMeasurement(body);
      state.rows=[saved,...state.rows].sort((a,b)=>b.measuredOn.localeCompare(a.measuredOn)||String(b.createdAt).localeCompare(String(a.createdAt)));
      if(!latestOf(state.metric))state.metric=MAIN.find(key=>latestOf(key))||state.metric;
      state.changed=true;render();
    }catch(failure){
      error.textContent=failure?.status===400?'有数值超出合理范围，请检查。':'保存失败，请检查网络后重试。';
      error.hidden=false;button.disabled=false;
    }
  }

  async function remove(id,button){
    if(!window.confirm('删除这次体测记录？删除后不能恢复。'))return;
    button.disabled=true;
    try{
      await window.V14MemberAPI.deleteBodyMeasurement(id);
      state.rows=state.rows.filter(row=>row.id!==id);state.changed=true;render();
    }catch(_){button.disabled=false;}
  }

  function ensureDialog(){
    if(dialog)return dialog;
    dialog=document.createElement('dialog');
    dialog.className='body-dialog';
    dialog.dataset.memberBodyDialog='';
    dialog.setAttribute('aria-labelledby','body-dialog-title');
    document.body.appendChild(dialog);
    dialog.addEventListener('click',event=>{
      const target=event.target.closest('button');
      if(event.target===dialog||target?.matches('[data-body-close]')){dialog.close();return;}
      if(target?.matches('[data-body-metric]')){state.metric=target.dataset.bodyMetric;render();return;}
      if(target?.matches('[data-body-delete]'))void remove(target.dataset.bodyDelete,target);
    });
    dialog.addEventListener('submit',event=>{event.preventDefault();void save(event.target.closest('[data-body-form]'));});
    dialog.addEventListener('close',()=>{const changed=state?.changed,done=state?.onChanged;state=null;if(changed)void done?.();});
    return dialog;
  }

  function open({member,measurements=[],focusForm=false,onChanged}={}){
    const root=ensureDialog(),rows=measurements.slice();
    state={member,rows,onChanged,changed:false,focusForm,today:window.V14MemberSnapshots?.localDate?.()||new Date().toISOString().slice(0,10),
      metric:MAIN.find(key=>rows.some(row=>row[key]!==undefined&&row[key]!==null))||'weightKg'};
    render();
    if(!root.open){root.autofocus=true;root.showModal();}
    if(focusForm)root.querySelector('[data-body-form] input[name="weightKg"]')?.focus();
  }

  window.V14MemberBodyUI={open};
})();
