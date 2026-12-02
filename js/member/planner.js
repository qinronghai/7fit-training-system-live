(function(){
  'use strict';

  // Plan today's class or the next N classes for one member, straight from the member page.
  // Classes are built with the composer's own resolver and session details, then saved as planned sessions.
  const esc=value=>String(value??'').replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
  const LOWER=['squat','hinge','hip_extension','single_leg_squat','single_leg_hinge'];
  const UPPER=['horizontal_pull','vertical_pull','horizontal_push','vertical_push'];
  const GROUPS=[
    {key:'knee',pair:'hip',label:'膝主导',side:'lower',modes:['squat','single_leg_squat'],color:'var(--vb-bucket-lower)'},
    {key:'hip',pair:'knee',label:'髋主导',side:'lower',modes:['hip_extension','single_leg_hinge','hinge'],color:'var(--vb-bucket-prep)'},
    {key:'pull',pair:'push',label:'上肢拉',side:'upper',modes:['horizontal_pull','vertical_pull'],color:'var(--vb-bucket-upper)'},
    {key:'push',pair:'pull',label:'上肢推',side:'upper',modes:['horizontal_push','vertical_push'],color:'var(--vb-bucket-support)'},
  ];
  const PACK_SIZES=[4,8,10,12,15];
  const PACK_MIN=1,PACK_MAX=30;
  // Fat loss favours the big two-leg lifts: within each side, two-leg patterns come round more often than single-leg ones.
  const FATLOSS_MODES={knee:['squat','squat','single_leg_squat'],hip:['hinge','hip_extension','hinge','hip_extension','single_leg_hinge']};
  const modesFor=(group,emphasis)=>emphasis==='fatloss'&&FATLOSS_MODES[group.key]||group.modes;
  let dialog=null,state=null;

  const cfg=()=>window.V14_DATA?.composer||{};
  const modeName=key=>cfg().lowerModes?.[key]?.name||cfg().upperModes?.[key]?.name||key;
  const coreName=key=>cfg().coreDemands?.[key]?.name||key;
  const today=()=>window.V14MemberSnapshots?.localDate?.()||new Date().toISOString().slice(0,10);
  const shiftDate=(date,days)=>{const value=new Date(`${date}T00:00:00Z`);value.setUTCDate(value.getUTCDate()+days);return value.toISOString().slice(0,10);};
  const flags=member=>member?.profileDetails?.healthFlags||[];
  const goals=member=>member?.profileDetails?.goals||String(member?.primaryGoal||'').split(/[、,，]/);

  // Which lower and upper pattern a saved class trained, read from its title ("自由组合｜下肢推 + 水平拉", "F111-06｜下肢推 + 水平推 + 支撑").
  function patternsOf(session){
    const title=String(session?.sessionTitle||'');
    const find=keys=>keys.slice().sort((a,b)=>modeName(b).length-modeName(a).length).find(key=>title.includes(modeName(key)))||null;
    return {lower:find(LOWER),upper:find(UPPER)};
  }

  function recentCounts(sessions,days=28){
    const since=shiftDate(today(),-days+1),counts={};
    for(const session of sessions||[]){
      if(session.status!=='COMPLETED'||!(session.sessionDate>=since))continue;
      const {lower,upper}=patternsOf(session);
      if(lower)counts[lower]=(counts[lower]||0)+1;
      if(upper)counts[upper]=(counts[upper]||0)+1;
    }
    return counts;
  }

  // Health flags and movement limits are shown as reminders; the coach decides what to change.
  function reminders(member){
    const limits=member?.trainingProfile?.movementConstraints||[];
    return [...flags(member),...limits];
  }

  function recommend(member,sessions){
    const completed=(sessions||[]).filter(session=>session.status==='COMPLETED');
    const last=completed[0]?patternsOf(completed[0]):{lower:null,upper:null};
    const counts=recentCounts(completed);
    const pick=(keys,lastKey,preferPull)=>keys.slice().sort((a,b)=>{
      const score=key=>(counts[key]||0)*10+(key===lastKey?100:0)+(preferPull!==undefined&&(key.endsWith('pull')!==preferPull)?5:0)+keys.indexOf(key)*0.1;
      return score(a)-score(b);
    })[0];
    const lowerMode=pick(LOWER,last.lower);
    const upperMode=pick(UPPER,last.upper,last.upper?!String(last.upper).endsWith('pull'):true);
    const level=/^L[1-4]$/.test(member?.trainingLevel||'')?member.trainingLevel:'L1';
    const reasons=[];
    if(completed[0])reasons.push(`上次 ${String(completed[0].sessionDate).slice(5).replace('-','.')} 练了 ${modeName(last.lower)||'—'} + ${modeName(last.upper)||'—'}，今天换一换`);
    else reasons.push('还没有上课记录，从基础组合开始');
    reasons.push(`最近 4 周 ${modeName(lowerMode)} ${counts[lowerMode]||0} 次、${modeName(upperMode)} ${counts[upperMode]||0} 次`);
    return {lowerMode,upperMode,level,coreDemand:window.V14Composer.defaultCoreDemand(level,lowerMode,upperMode),reasons};
  }

  function build({member,level,lowerMode,upperMode,coreDemand}){
    const ctx=window.V14CoachModules.ComposerView.composerContext({query:{level,lower:lowerMode,upper:upperMode,core:coreDemand,memberId:member.id}});
    return {ctx,resolvedSession:ctx.resolvedSession,details:window.V14CoachModules.ComposerView.buildComposerSessionDetails(ctx)};
  }

  async function saveSession({member,plan,sessionDate,title}){
    const {resolvedSession,details}=build({member,...plan});
    const session=title?{...resolvedSession,title,copyContext:{...resolvedSession.copyContext,title}}:resolvedSession;
    const intent=await window.V14MemberSnapshots.prepareIntent(session,{memberId:member.id,sessionDate,sessionDetails:details});
    return window.V14MemberSnapshots.send(intent);
  }

  // ---------- Pack ----------
  function packDefaults(member){
    const list=goals(member).join('、'),counts={knee:5,hip:5,pull:5,push:5},why=[];
    if(/臀腿|减脂塑形|腰腹/.test(list)){counts.knee=4;counts.hip=6;why.push('臀腿 / 塑形 → 髋主导多一点');}
    if(/体态|肩颈|肩背|圆肩/.test(list)){counts.pull=6;counts.push=4;why.push('体态 / 肩背 → 上肢拉多一点');}
    const emphasis=/减脂/.test(list)?'fatloss':null;
    if(emphasis)why.push('减脂 → 大肌群双腿动作多一点');
    return {counts,emphasis,note:why.join('；')||'按均衡分配'};
  }

  function scale(counts,total){
    const out={...counts};
    for(const [a,b] of [['knee','hip'],['pull','push']]){
      const sum=(counts[a]+counts[b])||1;
      out[a]=Math.round(total*counts[a]/sum);out[b]=total-out[a];
    }
    return out;
  }

  function packSequence(member,counts,total,emphasis=null){
    const order=group=>modesFor(group,emphasis);
    const sequence=(a,b)=>{
      const out=[],used={a:0,b:0};let last=null;
      const modes={a:order(GROUPS.find(g=>g.key===a)),b:order(GROUPS.find(g=>g.key===b))};
      for(let i=0;i<total;i+=1){
        const leftA=counts[a]-used.a,leftB=counts[b]-used.b;
        let take=leftA>=leftB?'a':'b';
        if(take===last&&(take==='a'?leftB:leftA)>0)take=take==='a'?'b':'a';
        if((take==='a'?leftA:leftB)<=0)take=take==='a'?'b':'a';
        out.push(modes[take][used[take]%modes[take].length]);used[take]+=1;last=take;
      }
      return out;
    };
    const lower=sequence('knee','hip'),upper=sequence('pull','push');
    return lower.map((lowerMode,index)=>({lowerMode,upperMode:upper[index]}));
  }

  // ---------- Rendering ----------
  function chipRow(name,keys,selected){
    return `<div class="plan-chips" role="group">${keys.map(key=>`<button type="button" data-plan-${name}="${key}" aria-pressed="${key===selected}">${esc(modeName(key))}</button>`).join('')}</div>`;
  }

  function slotRows(resolvedSession){
    const BUCKET={A:['lower','下'],B:['upper','上'],C:['support','撑'],D1:['lower','下'],D2:['upper','上'],CORE:['core','核']};
    return (resolvedSession.main?.content||[]).map(slot=>{
      const [bucket,glyph]=BUCKET[slot.key]||['lower','练'];
      return `<li data-vb-bucket="${bucket}"><span class="vb-bead" aria-hidden="true">${glyph}</span><span class="plan-slot"><b>${esc(slot.name)}</b><small>${esc(slot.key)}${slot.tier?` · ${esc(slot.tier)}`:''}</small></span><span class="vb-pill">${esc(slot.prescription||'')}</span></li>`;
    }).join('');
  }

  function reminderMarkup(){
    const list=reminders(state.member);
    return list.length?`<p class="plan-reminder"><b>注意</b><span>${list.map(esc).join('、')}</span><small>系统不会自动避开，请自己斟酌</small></p>`:'';
  }

  // When the new class is taught: today, next in line, last in line, or on a chosen day.
  const WHEN=[['today','今天'],['tomorrow','明天'],['next','下一节就上'],['last','排在最后'],['date','选日期']];
  function whenMarkup(){
    const options=WHEN.filter(([id])=>state.queue.length||!['next','last'].includes(id));
    const position=state.when==='next'?`排在队列最前，现在的第 1 节往后挪`:state.when==='last'?`排在第 ${state.queue.length+1} 节`:state.when==='date'?'到那天会排在当天最前':state.when==='tomorrow'?'明天上':'今天就上';
    return `<section class="plan-card"><p class="plan-label">什么时候上</p><div class="plan-chips" role="group" aria-label="什么时候上">${options.map(([id,label])=>`<button type="button" data-plan-when="${id}" aria-pressed="${state.when===id}">${label}</button>`).join('')}</div>
      ${state.when==='date'?`<label class="plan-date">日期<input type="date" data-plan-date value="${esc(state.date)}" min="${esc(today())}"></label>`:''}
      <p class="plan-muted">${position}</p></section>`;
  }
  function saveLabel(){return ({today:'存为今天的课',tomorrow:'存为明天的课',next:'存为下一节',last:'排到最后',date:'按日期保存'})[state.when];}
  function whenDate(){
    const Q=window.V14MemberQueue;
    if(state.when==='next')return Q.firstSlot(state.queue);
    if(state.when==='last')return Q.lastSlot(state.queue);
    if(state.when==='date')return state.date;
    if(state.when==='tomorrow')return shiftDate(today(),1);
    return today();
  }

  function renderToday(){
    const p=state.plan;
    let preview='';
    try{
      const {resolvedSession,details}=build({member:state.member,...p});
      state.previewOk=true;
      preview=`<ul class="plan-slots"><li data-vb-bucket="prep"><span class="vb-bead" aria-hidden="true">热</span><span class="plan-slot"><b>泡沫轴 + 动态热身 ${details.warmups.length} 个</b><small>按主项自动配</small></span></li>${slotRows(resolvedSession)}<li data-vb-bucket="recovery"><span class="vb-bead" aria-hidden="true">伸</span><span class="plan-slot"><b>拉伸 ${details.recovery?.length||0} 个 · 课后有氧</b><small>有氧不计入 60 分钟</small></span></li></ul>`;
    }catch(_){state.previewOk=false;preview='<p class="plan-error">这个组合暂时排不出来，换一个试试。</p>';}
    const levels=['L1','L2','L3','L4'].map(level=>`<button type="button" data-plan-level="${level}" aria-pressed="${level===p.level}">${level}</button>`).join('');
    const cores=Object.keys(cfg().coreDemands||{}).map(key=>`<button type="button" data-plan-core="${key}" aria-pressed="${key===p.coreDemand}">${esc(coreName(key))}</button>`).join('');
    const href=`#/coach/f111?memberId=${encodeURIComponent(state.member.id)}&amp;level=${p.level}&amp;lower=${p.lowerMode}&amp;upper=${p.upperMode}&amp;core=${p.coreDemand}`;
    return `<header class="plan-head"><div><h2 id="plan-dialog-title">${state.queue.length?'再排一节':'排一节课'}</h2><p>${esc(state.member.displayName)} · ${p.level}</p></div><button type="button" data-plan-close>取消</button></header>
      <section class="plan-card lead"><p class="vb-label">${state.isRecommended?'按轮换推荐':'已调整'}</p><h3>${esc(modeName(p.lowerMode))} + ${esc(modeName(p.upperMode))}</h3><p class="plan-muted">核心：${esc(coreName(p.coreDemand))} · 约 60 分钟</p>
        <ul class="plan-reasons">${state.reasons.map(reason=>`<li>${esc(reason)}</li>`).join('')}</ul>${reminderMarkup()}</section>
      ${whenMarkup()}
      <section class="plan-card"><p class="plan-label">下肢</p>${chipRow('lower',LOWER,p.lowerMode)}<p class="plan-label">上肢</p>${chipRow('upper',UPPER,p.upperMode)}
        <details class="plan-fold"><summary>等级 ${p.level} · 核心 ${esc(coreName(p.coreDemand))}<em>调整</em></summary><p class="plan-label">等级</p><div class="plan-chips" role="group">${levels}</div><p class="plan-label">核心</p><div class="plan-chips" role="group">${cores}</div></details>
        <button type="button" class="plan-link" data-plan-pack-open>一次排一期（8–15 节）<span aria-hidden="true">›</span></button></section>
      <section class="plan-card">${preview}</section>
      <p class="plan-error" data-plan-error role="alert" hidden></p>
      <footer class="plan-foot"><a href="${href}" data-plan-to-composer>去编课页细调</a><button type="button" class="primary" data-plan-save${state.previewOk?'':' disabled'}>${state.busy?'正在保存…':saveLabel()}</button></footer>`;
  }

  function ring(counts,total){
    const size=150,stroke=18,radius=(size-stroke)/2,center=size/2,circumference=2*Math.PI*radius,slots=total*2,gap=stroke*1.4;
    let offset=0;
    const arcs=GROUPS.filter(g=>counts[g.key]>0).map(g=>{
      const length=Math.max(0,circumference*counts[g.key]/slots-gap);
      const arc=`<circle cx="${center}" cy="${center}" r="${radius}" fill="none" stroke="${g.color}" stroke-width="${stroke}" stroke-linecap="round" stroke-dasharray="${length.toFixed(1)} ${circumference.toFixed(1)}" stroke-dashoffset="${(-offset-gap/2).toFixed(1)}" transform="rotate(-90 ${center} ${center})"/>`;
      offset+=circumference*counts[g.key]/slots;return arc;
    }).join('');
    return `<div class="plan-ring"><svg viewBox="0 0 ${size} ${size}" aria-hidden="true"><circle cx="${center}" cy="${center}" r="${radius}" fill="none" stroke="var(--vb-well)" stroke-width="${stroke}"/>${arcs}</svg><div><b>${Math.round(100*counts.hip/total)}<small>%</small></b><span>臀腿占下肢</span></div></div>`;
  }

  function renderPack(){
    const k=state.pack,total=k.total,counts=k.counts;
    const split=group=>{
      const cycle=modesFor(group,k.emphasis),tally=new Map();
      for(let i=0;i<counts[group.key];i+=1){const mode=cycle[i%cycle.length];tally.set(mode,(tally.get(mode)||0)+1);}
      return [...tally].map(([mode,count])=>`${modeName(mode)} ${count}`).join('、')||'这期不练';
    };
    const presets=[['member','按会员推荐'],['even','均衡'],['fatloss','减脂'],['glute','偏臀腿'],['posture','改善圆肩']].map(([id,label])=>`<button type="button" data-pack-preset="${id}" aria-pressed="${k.preset===id}">${label}</button>`).join('');
    const groups=GROUPS.map(g=>`<li><span class="plan-dot" style="background:${g.color}" aria-hidden="true"></span><span class="plan-group">${g.label}</span><button type="button" data-pack-step="${g.key}" data-pack-delta="-1" aria-label="${g.label}少一节">−</button><b>${counts[g.key]} 节</b><button type="button" data-pack-step="${g.key}" data-pack-delta="1" aria-label="${g.label}多一节">+</button></li>`).join('');
    const plan=packSequence(state.member,counts,total,k.emphasis);
    const groupOf=mode=>GROUPS.find(g=>g.modes.includes(mode));
    const rows=plan.map((item,index)=>`<li><span class="plan-no">${index+1}</span><span class="plan-dot" style="background:${groupOf(item.lowerMode).color}" aria-hidden="true"></span><span class="plan-dot" style="background:${groupOf(item.upperMode).color}" aria-hidden="true"></span><span class="plan-row-title">${esc(modeName(item.lowerMode))} + ${esc(modeName(item.upperMode))}</span>${index===total-1?'<span class="vb-pill strong">复测</span>':`<span class="vb-pill">${esc(state.plan.level)}</span>`}</li>`).join('');
    return `<header class="plan-head"><div><h2 id="plan-dialog-title">排一期课包</h2><p>${esc(state.member.displayName)} · ${esc(state.plan.level)}</p></div><button type="button" data-plan-back>返回</button></header>
      <section class="plan-card lead"><p class="plan-label">接下来排几节</p><div class="plan-size"><button type="button" data-pack-size-step="-1" aria-label="少一节"${total<=PACK_MIN?' disabled':''}>−</button><label><input type="number" inputmode="numeric" min="${PACK_MIN}" max="${PACK_MAX}" value="${total}" data-pack-size-input aria-label="节数"><span>节</span></label><button type="button" data-pack-size-step="1" aria-label="多一节"${total>=PACK_MAX?' disabled':''}>+</button></div>
        <div class="plan-chips" role="group" aria-label="常用节数">${PACK_SIZES.map(size=>`<button type="button" data-pack-size="${size}" aria-pressed="${size===total}">${size} 节</button>`).join('')}</div>${state.queue.length?`<p class="plan-muted">接在已排的 ${state.queue.length} 节后面</p>`:''}<p class="plan-muted">按顺序排好，上完一节就接着下一节；最后一节做复测</p>${reminderMarkup()}</section>
      <section class="plan-card"><div class="plan-card-head"><h3>练什么、练多少</h3><span>每节 1 下肢 + 1 上肢</span></div>
        <div class="plan-chips" role="group" aria-label="比例方案">${presets}</div><p class="plan-muted">${esc(k.preset==='member'?k.memberNote:k.preset==='custom'?'自定义比例':({even:'下肢、上肢各个模式平均分配',fatloss:'大肌群双腿动作多、单腿少，消耗更大；课后有氧建议 30 分钟以上',glute:'髋主导多，臀伸和单腿拉更多',posture:'上肢拉多、推少，帮助打开肩膀'})[k.preset])}</p>
        <div class="plan-mix">${ring(counts,total)}<ul class="plan-groups">${groups}</ul></div>
        <ul class="plan-split">${GROUPS.map(g=>`<li><b>${g.label}</b>：${esc(split(g))}</li>`).join('')}</ul>
        <p class="plan-muted">膝主导 + 髋主导 = ${total} 节，上肢拉 + 上肢推 = ${total} 节；加一边，另一边自动减一节</p></section>
      <section class="plan-card"><ul class="plan-rows">${rows}</ul></section>
      <p class="plan-error" data-plan-error role="alert" hidden></p>
      <footer class="plan-foot"><button type="button" data-plan-back>返回单节</button><button type="button" class="primary" data-pack-save${state.busy?' disabled':''}>${state.busy?esc(state.busy):`存为后面 ${total} 节`}</button></footer>`;
  }

  function render(){
    dialog.querySelector('[data-plan-body]').innerHTML=state.view==='pack'?renderPack():renderToday();
  }

  function showError(message){
    const node=dialog.querySelector('[data-plan-error]');
    if(node){node.textContent=message;node.hidden=false;}
  }

  async function saveToday(){
    if(state.busy)return;
    state.busy=true;render();
    try{
      await saveSession({member:state.member,plan:state.plan,sessionDate:whenDate()});
      const done=state.onSaved;dialog.close();await done?.();
    }catch(error){state.busy=false;render();showError(error?.status===401?'此设备还没有会员访问权限。':'保存失败，请检查网络后重试。');}
  }

  async function savePack(){
    if(state.busy)return;
    const total=state.pack.total,plan=packSequence(state.member,state.pack.counts,total,state.pack.emphasis),dates=window.V14MemberQueue.appendDates(state.queue,total);
    try{
      for(let index=0;index<total;index+=1){
        state.busy=`正在保存 ${index+1}/${total}…`;render();
        const item=plan[index];
        const title=`第 ${index+1}/${total} 节${index===total-1?'（复测）':''}｜${modeName(item.lowerMode)} + ${modeName(item.upperMode)}`;
        await saveSession({member:state.member,plan:{...state.plan,lowerMode:item.lowerMode,upperMode:item.upperMode,coreDemand:window.V14Composer.defaultCoreDemand(state.plan.level,item.lowerMode,item.upperMode)},sessionDate:dates[index],title});
      }
      const done=state.onSaved;dialog.close();await done?.();
    }catch(error){state.busy=false;render();showError('保存到一半失败了，已存的不会重复；请检查网络后再点一次。');}
  }

  function onClick(event){
    if(event.target.closest('[data-plan-to-composer]')){dialog.close();return;}
    const target=event.target.closest('button');
    if(!state)return;
    if(event.target===dialog||target?.matches('[data-plan-close]')){dialog.close();return;}
    if(!target)return;
    const p=state.plan;
    const replan=change=>{Object.assign(p,change);state.isRecommended=false;render();};
    if(target.matches('[data-plan-lower]'))return replan({lowerMode:target.dataset.planLower,coreDemand:window.V14Composer.defaultCoreDemand(p.level,target.dataset.planLower,p.upperMode)});
    if(target.matches('[data-plan-upper]'))return replan({upperMode:target.dataset.planUpper,coreDemand:window.V14Composer.defaultCoreDemand(p.level,p.lowerMode,target.dataset.planUpper)});
    if(target.matches('[data-plan-level]'))return replan({level:target.dataset.planLevel});
    if(target.matches('[data-plan-core]'))return replan({coreDemand:target.dataset.planCore});
    if(target.matches('[data-plan-when]')){state.when=target.dataset.planWhen;if(state.when==='date'&&!state.date)state.date=today();render();return;}
    if(target.matches('[data-plan-save]'))return void saveToday();
    if(target.matches('[data-plan-pack-open]')){state.view='pack';render();dialog.scrollTop=0;return;}
    if(target.matches('[data-plan-back]')){if(!state.busy){state.view='today';render();}return;}
    const k=state.pack;
    if(target.matches('[data-pack-size]'))return setPackSize(Number(target.dataset.packSize));
    if(target.matches('[data-pack-size-step]'))return setPackSize(k.total+Number(target.dataset.packSizeStep));
    if(target.matches('[data-pack-preset]')){
      const id=target.dataset.packPreset;
      const base={member:k.memberCounts,even:{knee:5,hip:5,pull:5,push:5},fatloss:{knee:5,hip:5,pull:5,push:5},glute:{knee:3,hip:7,pull:5,push:5},posture:{knee:5,hip:5,pull:7,push:3}}[id];
      k.preset=id;k.emphasis=id==='fatloss'?'fatloss':id==='member'?k.memberEmphasis:null;k.counts=scale(base,k.total);render();return;
    }
    if(target.matches('[data-pack-step]')){
      const group=GROUPS.find(g=>g.key===target.dataset.packStep),next=k.counts[group.key]+Number(target.dataset.packDelta);
      if(next<0||next>k.total)return;
      k.counts={...k.counts,[group.key]:next,[group.pair]:k.total-next};k.preset='custom';render();return;
    }
    if(target.matches('[data-pack-save]'))void savePack();
  }

  function setPackSize(value){
    const k=state.pack,total=Math.min(PACK_MAX,Math.max(PACK_MIN,Math.round(Number(value))||k.total));
    // Keep the chosen split as a share of the new size.
    k.counts=scale(k.counts,total);k.total=total;render();
  }

  function onChange(event){
    if(!state)return;
    if(event.target.matches('[data-pack-size-input]'))setPackSize(event.target.value);
    if(event.target.matches('[data-plan-date]')){state.date=event.target.value||today();render();}
  }

  function ensureDialog(){
    if(dialog)return dialog;
    dialog=document.createElement('dialog');
    dialog.className='plan-dialog';
    dialog.dataset.memberPlanDialog='';
    dialog.setAttribute('aria-labelledby','plan-dialog-title');
    dialog.innerHTML='<div class="plan-sheet" data-plan-body></div>';
    document.body.appendChild(dialog);
    dialog.addEventListener('click',onClick);
    dialog.addEventListener('change',onChange);
    dialog.addEventListener('close',()=>{state=null;});
    return dialog;
  }

  function open({member,sessions=[],view='today',onSaved}={}){
    const queue=window.V14MemberQueue.order(sessions);
    const root=ensureDialog(),suggestion=recommend(member,sessions),defaults=packDefaults(member);
    state={member,onSaved,view,busy:false,isRecommended:true,reasons:suggestion.reasons,queue,when:queue.length?'last':'today',date:'',
      plan:{level:suggestion.level,lowerMode:suggestion.lowerMode,upperMode:suggestion.upperMode,coreDemand:suggestion.coreDemand},
      pack:{total:10,counts:scale(defaults.counts,10),memberCounts:defaults.counts,memberNote:defaults.note,memberEmphasis:defaults.emphasis,emphasis:defaults.emphasis,preset:'member'}};
    render();
    if(!root.open){root.autofocus=true;root.showModal();}
    root.scrollTop=0;
    // The panel itself takes focus on open (autofocus); no ring on 取消/返回.
  }

  window.V14MemberPlanner={open,recommend,patternsOf,recentCounts,packSequence,packDefaults,scale};
})();
