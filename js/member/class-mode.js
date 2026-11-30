(function(){
  'use strict';

  // Class mode: one action per screen, sets prefilled from the plan, tap ✓ per set,
  // weight on ± buttons, a 60 s rest timer, and a draft kept on the phone until the class is completed.
  const esc=value=>String(value??'').replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
  const REST_SECONDS=60;
  const DRAFT_PREFIX='7fit_class_draft_v1_';
  const BUCKET_LABEL={lower:'下肢',upper:'上肢',support:'支撑',core:'核心',prep:'热身'};
  const BUCKET_GLYPH={lower:'下',upper:'上',support:'撑',core:'核',prep:'热'};
  let dialog=null,state=null,restTimer=null,onChanged=null,busy=false,openVersion=0;

  const H=()=>window.V14MemberSessionUI.helpers;
  const catalog=()=>window.V14_DATA?.actions||{};

  // Weight step by equipment: barbell 2.5, dumbbell 2, kettlebell 4, medicine ball 1, machines and cables 5.
  // Bodyweight, bands, mats and the like carry no weight row.
  function weightStep(equipment){
    const text=String(equipment||'');
    if(/杠铃|史密斯|地雷杆/.test(text))return 2.5;
    if(/哑铃/.test(text))return 2;
    if(/壶铃/.test(text))return 4;
    if(/药球/.test(text))return 1;
    if(/机|器械|龙门|飞鸟|雪橇|绳索/.test(text))return 5;
    return 0;
  }

  // Which exercises get a weight row in class. Loaded equipment always does (cardio machines excepted, they are timed);
  // strength work on a bench, a box or bodyweight also does, since a dumbbell or plate is often added. Empty means bodyweight.
  const CARDIO=/^(跑步机|楼梯机|划船机|滑雪机)$/;
  const UNLOADED=/泡沫轴|拉伸床|弹力带|战绳|炮筒|跑道|墙面/;
  const STRENGTH_PHASES=new Set(['PRIMARY','ACCESSORY']);
  function loadStep(item,action){
    const equipment=String(action?.equipment||'').trim();
    if(CARDIO.test(equipment)||/^双杠支撑保持/.test(action?.name||''))return 0;
    const step=weightStep(equipment);
    if(step)return step;
    if(UNLOADED.test(equipment))return 0;
    const category=catalog()[action?.id]?.category;
    return STRENGTH_PHASES.has(item?.phase)||category==='主训练'?2:0;
  }
  const bodyweightLoad=action=>!weightStep(action?.equipment);

  function upper(text,pattern){
    const match=String(text||'').match(pattern);
    if(!match)return null;
    return Number(match[2]||match[1]);
  }

  function itemAction(item,entry){
    const id=entry?.replacementId||item.performedActionId||item.plannedActionId;
    const replacement=entry?.replacementId?catalog()[entry.replacementId]:null;
    const snapshot=replacement?H().actionSnapshot(replacement):(item.performedActionSnapshot||item.plannedActionSnapshot||{});
    return {id,name:snapshot.name||H().plannedName(item),equipment:snapshot.equipment||catalog()[id]?.equipment||''};
  }

  function plannedDose(item){
    const raw=item.plannedPrescriptionSnapshot?.rawText||'';
    const snapshot=item.plannedPrescriptionSnapshot||{};
    const sets=Number.isInteger(snapshot.sets)&&snapshot.sets>0?snapshot.sets:upper(raw,/(\d+)(?:\s*[–-]\s*(\d+))?\s*组/)||3;
    const reps=Number.isInteger(snapshot.reps)?snapshot.reps:upper(raw,/[×x]\s*(\d+)(?:\s*[–-]\s*(\d+))?/)||upper(String(snapshot.reps||''),/(\d+)(?:\s*[–-]\s*(\d+))?/)||10;
    return {sets:Math.min(sets,10),reps,unit:H().doseUnit(raw),raw};
  }

  function historyFor(actionId){
    return (state.context?.actionHistory||[]).find(record=>record.actionId===actionId)||null;
  }

  function freshEntry(item){
    if(item.phase==='PREP')return {done:false};
    const dose=plannedDose(item),last=historyFor(itemAction(item).id);
    // No recorded load yet: leave it empty so the coach fills set 1, instead of starting from 0.
    const load=last&&Number(last.loadKg)>0?Number(last.loadKg):null;
    return {sets:Array.from({length:dose.sets},()=>({reps:dose.reps,load,done:false}))};
  }

  function draftKey(){return DRAFT_PREFIX+state.session.id;}
  function saveDraft(){
    try{localStorage.setItem(draftKey(),JSON.stringify({revision:state.session.revision,index:state.index,entries:state.entries}));}catch(_){}
  }
  function readDraft(session){
    try{
      const draft=JSON.parse(localStorage.getItem(DRAFT_PREFIX+session.id)||'null');
      return draft&&draft.revision===session.revision&&draft.entries?draft:null;
    }catch(_){return null;}
  }
  function clearDraft(){try{localStorage.removeItem(draftKey());}catch(_){}}

  function ensureDialog(){
    if(dialog)return dialog;
    dialog=document.createElement('dialog');
    dialog.className='class-mode';
    dialog.dataset.classMode='';
    dialog.setAttribute('aria-labelledby','class-mode-title');
    dialog.innerHTML='<div class="class-mode-body" data-class-body></div>';
    document.body.appendChild(dialog);
    dialog.addEventListener('click',handleClick);
    dialog.addEventListener('change',handleChange);
    dialog.addEventListener('touchstart',onTouchStart,{passive:true});
    dialog.addEventListener('touchend',onTouchEnd,{passive:true});
    dialog.addEventListener('close',()=>{stopRest();if(state)saveDraft();});
    return dialog;
  }

  function beads(){
    return state.items.map((item,index)=>{
      const bucket=H().bucketFor(item)||'prep',entry=state.entries[item.id];
      const done=item.phase==='PREP'?entry.done:entry.sets.some(set=>set.done);
      return `<li><button type="button" class="class-mode-bead${done?' done':''}${index===state.index?' current':''}" data-vb-bucket="${bucket}" data-class-jump="${index}" aria-label="第 ${index+1} 个动作${done?'，已记录':''}"></button></li>`;
    }).join('');
  }

  // The "填" hint goes on the first set that is not ticked yet (set 1 at the start, later ones after a swap).
  function firstOpenSet(){
    const sets=state?.entries?.[state.items[state.index]?.id]?.sets||[];
    const open=sets.findIndex(set=>!set.done);
    return open<0?0:open;
  }

  function stepper(kind,index,value,label,unit,hint){
    const empty=value===null||value===undefined||value==='';
    return `<div class="class-mode-stepper${empty&&!hint?' empty':''}${empty&&hint?' bodyweight':''}" role="group" aria-label="第 ${index+1} 组${label}">
      <button type="button" data-class-step="${kind}" data-class-set="${index}" data-class-delta="-1" aria-label="${label}减少">−</button>
      <input type="number" inputmode="decimal" min="0" step="any" value="${empty?'':esc(value)}" placeholder="${hint??(index===firstOpenSet()?'填':'')}" data-class-input="${kind}" data-class-set="${index}" aria-label="第 ${index+1} 组${label}"><span>${esc(unit)}</span>
      <button type="button" data-class-step="${kind}" data-class-set="${index}" data-class-delta="1" aria-label="${label}增加">+</button>
    </div>`;
  }

  function cardMarkup(){
    const item=state.items[state.index],entry=state.entries[item.id];
    const bucket=H().bucketFor(item)||'prep',action=itemAction(item,entry),dose=plannedDose(item);
    const head=`<div class="class-mode-kicker" data-vb-bucket="${bucket}"><span class="vb-bead" aria-hidden="true">${BUCKET_GLYPH[bucket]||'练'}</span><span class="vb-label">${BUCKET_LABEL[bucket]||'训练'} · ${state.index+1} / ${state.items.length}</span></div>
      <h2 class="class-mode-action">${esc(action.name)}</h2>
      ${dose.raw?`<p class="class-mode-plan"><span class="vb-pill">计划 ${esc(dose.raw)}</span></p>`:''}`;
    const limits=state.limits.length?`<p class="class-mode-limits"><b>注意</b>${state.limits.map(esc).join('、')}</p>`:'';
    if(item.phase==='PREP'){
      return `${head}${limits}<button type="button" class="class-mode-prep-done${entry.done?' done':''}" data-class-prep-done aria-pressed="${entry.done}">${entry.done?'✓ 已完成':'完成这个热身'}</button>`;
    }
    const last=historyFor(action.id);
    const lastLine=last?`<p class="class-mode-last">上次 ${esc(String(last.sessionDate||'').slice(5).replace('-','.'))}：${esc(H().actualSummary(last))}</p>`:'';
    const step=loadStep(item,action),bodyweight=bodyweightLoad(action),repsUnit=dose.unit||'次';
    const rows=entry.sets.map((set,index)=>`<li class="class-mode-set${set.done?' done':''}">
      <span class="class-mode-set-no">${index+1}</span>
      ${step?stepper('load',index,set.load,'重量','kg',bodyweight?'自重':undefined):''}
      ${stepper('reps',index,set.reps,dose.unit==='秒'?'时间':dose.unit==='米'?'距离':'次数',repsUnit)}
      <button type="button" class="class-mode-check" data-class-done="${index}" aria-pressed="${set.done}" aria-label="第 ${index+1} 组${set.done?'已完成，点按撤销':'完成'}">✓</button>
    </li>`).join('');
    const swap=`<button type="button" class="class-mode-swap-open" data-class-swap-open>换动作${entry.replacementId?`<small>计划是 ${esc(H().plannedName(item))}</small>`:''}</button>`;
    const columns=`<div class="class-mode-set class-mode-set-labels" aria-hidden="true"><span></span>${step?`<span>${bodyweight?'加重 kg':'重量 kg'} · 每次 ${step}</span>`:''}<span>${dose.unit==='秒'?'秒':dose.unit==='米'?'米':'次数'}</span><span>完成</span></div>`;
    return `${head}${lastLine}${limits}<div class="class-mode-sets-wrap${step?'':' no-load'}">${columns}<ol class="class-mode-sets">${rows}</ol></div>
      <div class="class-mode-set-tools"><button type="button" data-class-same>后面各组同上</button><button type="button" data-class-add-set>+ 加一组</button>${entry.sets.length>1?'<button type="button" data-class-remove-set>− 减一组</button>':''}</div>${swap}`;
  }

  function summaryLine(item){
    const entry=state.entries[item.id];
    if(item.phase==='PREP')return entry.done?'已完成':'未完成';
    const done=entry.sets.filter(set=>set.done);
    if(!done.length)return '未完成';
    const patch=patchFor(item);
    return H().actualSummary({sets:patch.sets,reps:patch.reps,loadKg:patch.loadKg});
  }

  function summaryMarkup(){
    const rows=state.items.map(item=>`<li data-vb-bucket="${H().bucketFor(item)||'prep'}"><span class="vb-bead" aria-hidden="true">${BUCKET_GLYPH[H().bucketFor(item)||'prep']||'练'}</span><span class="class-mode-summary-name">${esc(itemAction(item,state.entries[item.id]).name)}</span><span class="vb-pill">${esc(summaryLine(item))}</span></li>`).join('');
    return `<h2 class="class-mode-action">本节小结</h2><p class="class-mode-last">没打勾的动作会记为未完成。</p><ul class="class-mode-summary">${rows}</ul><p class="class-mode-error" data-class-error role="alert" hidden></p>`;
  }

  function render(){
    const body=dialog.querySelector('[data-class-body]');
    const last=state.index===state.items.length-1;
    const content=state.summary?summaryMarkup():cardMarkup();
    const footer=state.summary
      ?`<button type="button" data-class-back-to-list>返回修改</button><button type="button" class="primary" data-class-complete${busy?' disabled':''}>${busy?'正在保存…':'确认完成本节课'}</button>`
      :`<button type="button" data-class-prev${state.index===0?' disabled':''}>上一个</button><button type="button" class="primary" data-class-next>${last?'完成本节课':'下一个'}</button>`;
    body.innerHTML=`<header class="class-mode-head">
        <button type="button" class="class-mode-exit" data-class-exit>退出</button>
        <div><h3 id="class-mode-title">${esc(state.session.sessionTitle||state.session.templateKey||'今天的课')}</h3><p>${esc(state.memberName)}</p></div>
      </header>
      <ol class="class-mode-beads" aria-label="动作进度">${beads()}</ol>
      <section class="class-mode-card" data-class-card>${content}</section>
      <div class="class-mode-rest" data-class-rest hidden><span class="vb-label">组间休息</span><strong data-class-rest-time>1:00</strong><button type="button" data-class-rest-add>+15 秒</button><button type="button" data-class-rest-skip>跳过</button></div>
      <footer class="class-mode-foot">${footer}</footer>`;
    if(state.rest)paintRest();
  }

  function paintRest(){
    const node=dialog.querySelector('[data-class-rest]');
    if(!node)return;
    const left=Math.max(0,Math.ceil((state.rest.endsAt-Date.now())/1000));
    node.hidden=false;
    node.classList.toggle('finished',left===0);
    node.querySelector('[data-class-rest-time]').textContent=left?`${Math.floor(left/60)}:${String(left%60).padStart(2,'0')}`:'休息结束';
    if(left===0&&!state.rest.notified){state.rest.notified=true;navigator.vibrate?.([200,100,200]);}
  }
  function startRest(){
    state.rest={endsAt:Date.now()+REST_SECONDS*1000,notified:false};
    clearInterval(restTimer);
    restTimer=setInterval(paintRest,250);
    paintRest();
  }
  function stopRest(){
    clearInterval(restTimer);restTimer=null;
    if(state)state.rest=null;
    const node=dialog?.querySelector('[data-class-rest]');
    if(node)node.hidden=true;
  }

  function goNext(){
    state.lastEdited=null;
    if(state.index===state.items.length-1){state.summary=true;stopRest();}
    else state.index+=1;
    saveDraft();render();dialog.querySelector('[data-class-card]')?.scrollIntoView?.({block:'start'});
  }
  function goPrev(){
    if(state.summary){state.summary=false;render();return;}
    if(state.index===0)return;
    state.index-=1;state.lastEdited=null;saveDraft();render();
  }

  // A horizontal swipe on the card turns the page: left for the next action, right for the previous one.
  let swipeStart=null;
  function onTouchStart(event){
    const touch=event.touches[0];
    swipeStart=state&&event.target.closest('[data-class-card]')&&!event.target.closest('input,select,.class-mode-stepper')?{x:touch.clientX,y:touch.clientY}:null;
  }
  function onTouchEnd(event){
    if(!swipeStart||!state||busy)return;
    const touch=event.changedTouches[0],dx=touch.clientX-swipeStart.x,dy=touch.clientY-swipeStart.y;
    swipeStart=null;
    if(Math.abs(dx)<60||Math.abs(dx)<Math.abs(dy)*1.5)return;
    if(dx<0&&!state.summary)goNext();else if(dx>0)goPrev();
  }

  function openPicker(){
    const item=state.items[state.index],entry=currentEntry(),snapshot=item.plannedActionSnapshot||{},planned=catalog()[item.plannedActionId]||{};
    window.V14ActionPicker.open({
      planned:{id:item.plannedActionId,name:H().plannedName(item),pattern:snapshot.pattern||planned.pattern,tier:planned.tier||snapshot.level},
      current:entry.replacementId||item.plannedActionId,
      candidates:H().replacementCandidates(item),
      onPick:id=>{
        if(!state)return;
        const before=itemAction(item,entry);
        entry.replacementId=id===item.plannedActionId?undefined:id;
        const after=itemAction(item,entry),last=historyFor(after.id);
        // No history for the new action: keep the load of the latest ticked set when both are loaded
        // (or both bodyweight), so the coach does not refill every set; otherwise leave it empty.
        const doneLoad=[...entry.sets].reverse().find(set=>set.done&&Number(set.load)>0)?.load??null;
        const carry=bodyweightLoad(before)===bodyweightLoad(after)?doneLoad:null;
        const load=last&&Number(last.loadKg)>0?Number(last.loadKg):carry;
        entry.sets.forEach(set=>{if(!set.done)set.load=load;});
        saveDraft();render();
      },
    });
  }

  // Editing a set carries the new value to every later set that is not ticked yet.
  function setValue(index,kind,value){
    const sets=currentEntry().sets;
    if(!sets[index])return;
    sets[index][kind]=value;state.lastEdited=index;
    sets.forEach((other,position)=>{if(position>index&&!other.done)other[kind]=value;});
  }

  function currentEntry(){return state.entries[state.items[state.index].id];}

  function handleChange(event){
    const target=event.target;

    if(target.matches('[data-class-input]')){
      const index=Number(target.dataset.classSet),raw=target.value.trim(),value=Number(raw);
      if(raw===''||(Number.isFinite(value)&&value>=0)){setValue(index,target.dataset.classInput,raw===''?null:value);saveDraft();render();}
    }
  }

  function handleClick(event){
    const target=event.target.closest('button');
    if(!target||!state)return;
    if(target.matches('[data-class-exit]')){dialog.close();return;}
    if(target.matches('[data-class-swap-open]')){openPicker();return;}
    if(target.matches('[data-class-jump]')){state.summary=false;state.lastEdited=null;state.index=Number(target.dataset.classJump);saveDraft();render();return;}
    if(target.matches('[data-class-prev]')){goPrev();return;}
    if(target.matches('[data-class-next]')){goNext();return;}
    if(target.matches('[data-class-back-to-list]')){state.summary=false;render();return;}
    if(target.matches('[data-class-complete]')){void complete();return;}
    if(target.matches('[data-class-rest-add]')){if(state.rest){state.rest.endsAt+=15000;state.rest.notified=false;paintRest();}return;}
    if(target.matches('[data-class-rest-skip]')){stopRest();return;}
    if(target.matches('[data-class-prep-done]')){
      // Marking a warm-up done moves on by itself; tapping it again only undoes it.
      const entry=currentEntry(),index=state.index;
      entry.done=!entry.done;saveDraft();render();
      if(entry.done)setTimeout(()=>{if(state&&!state.summary&&state.index===index)goNext();},350);
      return;
    }
    const entry=currentEntry();
    if(target.matches('[data-class-step]')){
      const set=entry.sets[Number(target.dataset.classSet)],kind=target.dataset.classStep,delta=Number(target.dataset.classDelta);
      if(!set)return;
      const item=state.items[state.index],size=kind==='load'?(loadStep(item,itemAction(item,entry))||2):(plannedDose(item).unit==='秒'?5:1);
      const base=set[kind]===null||set[kind]===undefined?(delta>0?0:size):Number(set[kind]);
      setValue(Number(target.dataset.classSet),kind,Math.max(0,Math.round((base+delta*size)*100)/100));
      saveDraft();render();return;
    }
    if(target.matches('[data-class-done]')){
      const set=entry.sets[Number(target.dataset.classDone)];
      if(!set)return;
      set.done=!set.done;
      // A ticked set hands its numbers to the next set still to do.
      if(set.done){const next=entry.sets.find((other,index)=>index>Number(target.dataset.classDone)&&!other.done);if(next){next.reps=set.reps;next.load=set.load;}}
      saveDraft();render();
      if(set.done)startRest();else stopRest();
      return;
    }
    if(target.matches('[data-class-same]')){
      const source=entry.sets[state.lastEdited??0]||entry.sets[0];
      entry.sets.forEach((other,index)=>{if(index>(state.lastEdited??0)&&!other.done){other.reps=source.reps;other.load=source.load;}});
      saveDraft();render();return;
    }
    if(target.matches('[data-class-add-set]')){const previous=entry.sets[entry.sets.length-1]||{reps:10,load:0};entry.sets.push({reps:previous.reps,load:previous.load,done:false});saveDraft();render();return;}
    if(target.matches('[data-class-remove-set]')){if(entry.sets.length>1)entry.sets.pop();saveDraft();render();}
  }

  function patchFor(item){
    const entry=state.entries[item.id];
    if(item.phase==='PREP')return {id:item.id,completed:!!entry.done};
    const done=entry.sets.filter(set=>set.done);
    if(!done.length)return {id:item.id,completed:false};
    const unit=plannedDose(item).unit;
    const reps=[...new Set(done.map(set=>String(set.reps)))];
    const patch={id:item.id,completed:true,sets:done.length,reps:(reps.length===1?reps[0]:done.map(set=>set.reps).join('/'))+(unit?` ${unit}`:'')};
    const action=itemAction(item,entry),heaviest=Math.max(...done.map(set=>Number(set.load)||0));
    if(loadStep(item,action)&&heaviest>0)patch.loadKg=heaviest;
    if(entry.replacementId){
      const replacement=catalog()[entry.replacementId];
      if(replacement){patch.performedActionId=replacement.id;patch.performedActionSnapshot=H().actionSnapshot(replacement);}
    }
    return patch;
  }

  async function complete(){
    if(busy)return;
    busy=true;render();
    const version=openVersion;
    try{
      await window.V14MemberAPI.completeSession(state.session.id,state.session.revision,state.items.map(patchFor));
      if(version!==openVersion)return;
      clearDraft();
      const changed=onChanged;
      state=null;busy=false;dialog.close();
      await changed?.();
    }catch(error){
      busy=false;
      if(version!==openVersion||!state)return;
      render();
      const node=dialog.querySelector('[data-class-error]');
      if(node){node.textContent=error?.status===409?'这节课已经在别处修改过，请退出后重新打开。':'保存失败，记录还在手机上，检查网络后再点一次。';node.hidden=false;}
    }
  }

  async function open(sessionId,trigger,changed){
    const root=ensureDialog(),version=++openVersion;
    onChanged=changed||null;busy=false;state=null;
    root.querySelector('[data-class-body]').innerHTML='<p class="class-mode-loading vb-loading"><span class="vb-spinner" aria-hidden="true"></span>正在打开这节课…</p>';
    if(!root.open){root.autofocus=true;root.showModal();}
    try{
      const data=await window.V14MemberAPI.getSession(sessionId);
      // A queued class from a package keeps a placeholder date; it takes the day it is actually taught.
      const day=window.V14MemberSnapshots?.localDate?.();
      if(data.session.status==='PLANNED'&&day&&data.session.sessionDate!==day){
        data.session=await window.V14MemberAPI.updateSession(data.session.id,data.session.revision,{sessionDate:day});
      }
      const memberId=data.session.memberId;
      const [member,context]=await Promise.all([
        window.V14MemberAPI.getMember(memberId).catch(()=>null),
        window.V14MemberAPI.getMemberTrainingContext(memberId).catch(()=>null),
      ]);
      if(version!==openVersion)return;
      // Warm-ups first, then the rest in their saved order.
      const items=(data.items||[]).slice().sort((a,b)=>Number(b.phase==='PREP')-Number(a.phase==='PREP')||a.sortOrder-b.sortOrder);
      state={session:data.session,items,context,index:0,summary:false,rest:null,entries:{},
        memberName:member?.displayName||context?.displayName||'',
        limits:Array.isArray(member?.trainingProfile?.movementConstraints)?member.trainingProfile.movementConstraints:[]};
      const draft=readDraft(data.session);
      for(const item of items)state.entries[item.id]=draft?.entries?.[item.id]||freshEntry(item);
      if(draft&&Number.isInteger(draft.index))state.index=Math.min(Math.max(draft.index,0),items.length-1);
      render();
    }catch(_){
      if(version!==openVersion)return;
      root.querySelector('[data-class-body]').innerHTML='<div class="class-mode-loading"><p>今天的课暂时打不开，请检查网络。</p><button type="button" data-class-exit>退出</button></div>';
      root.querySelector('[data-class-exit]').addEventListener('click',()=>root.close(),{once:true});
    }
  }

  window.V14MemberClassMode={open,weightStep,loadStep};
})();
