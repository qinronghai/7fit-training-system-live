(function(){
  'use strict';

  // The member home page sections below the today card: header facts, notes, progress, body tests and the four-week ring.
  const esc=value=>String(value??'').replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
  const LEVEL_NAMES={L1:'动作控制',L2:'基础负重',L3:'负重进阶',L4:'完整能力'};
  const BUCKETS=[['lower','下肢'],['upper','上肢'],['support','支撑'],['core','核心']];
  const METRICS=[
    ['weightKg','体重','kg'],['bodyFatPct','体脂率','%'],['skeletalMuscleKg','骨骼肌','kg'],['waistCm','腰围','cm'],
    ['hipCm','臀围','cm'],['thighCm','大腿围','cm'],['upperArmCm','上臂围','cm'],['chestCm','胸围','cm'],['restingHr','静息心率','次/分'],
  ];
  const shortDate=value=>typeof value==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(value)?`${Number(value.slice(5,7))}.${Number(value.slice(8,10))}`:'';
  const num=value=>Number.isFinite(Number(value))?String(Math.round(Number(value)*10)/10):'';

  function daysSince(date,today){
    if(!date||!today)return null;
    return Math.round((Date.parse(`${today}T00:00:00Z`)-Date.parse(`${date}T00:00:00Z`))/86400000);
  }

  function details(member){return member?.profileDetails||{};}

  function factsLine(member){
    const d=details(member);
    return [d.sex==='F'?'女':d.sex==='M'?'男':'',Number.isInteger(d.age)?`${d.age} 岁`:'',d.heightCm?`${num(d.heightCm)} cm`:'',d.weightKg?`${num(d.weightKg)} kg`:'',d.weeklySessions?`每周 ${d.weeklySessions} 次`:''].filter(Boolean).join(' · ');
  }

  function heroMarkup(member,context,today){
    const d=details(member),stats=context?.stats||{};
    const tags=[member.trainingLevel?`<span class="mh-tag strong">${esc(member.trainingLevel)} ${esc(LEVEL_NAMES[member.trainingLevel]||'')}</span>`:'',
      ...(Array.isArray(d.goals)?d.goals:[]).map(goal=>`<span class="mh-tag">${esc(goal)}</span>`)].join('');
    const legacyGoal=!d.goals?.length&&member.primaryGoal?`<span class="mh-tag">${esc(member.primaryGoal)}</span>`:'';
    const facts=factsLine(member);
    const gap=daysSince(context?.lastCompletedSession?.sessionDate,today);
    const stat=(value,label)=>`<div><b>${value}</b><span>${label}</span></div>`;
    return `${tags||legacyGoal?`<p class="mh-tags">${tags}${legacyGoal}</p>`:''}
      ${facts?`<p class="mh-facts">${esc(facts)}</p>`:''}
      <div class="mh-stats">${stat(stats.thisMonthSessions??0,'本月节数')}${stat(gap===null?'—':gap===0?'今天':`${gap} 天`,'距上次')}${stat(stats.totalCompletedSessions??0,'累计节数')}</div>`;
  }

  function notesMarkup(member){
    const d=details(member),flags=Array.isArray(d.healthFlags)?d.healthFlags:[];
    const limits=Array.isArray(member.trainingProfile?.movementConstraints)?member.trainingProfile.movementConstraints:[];
    if(!flags.length&&!limits.length){
      return `<section class="mh-card mh-notes empty" aria-labelledby="mh-notes-title"><span class="vb-bead" aria-hidden="true">注</span><div><h2 id="mh-notes-title">注意事项</h2><p>还没有记录伤病和动作限制</p></div><button type="button" class="mh-link" data-member-edit="${esc(member.id)}">添加</button></section>`;
    }
    return `<section class="mh-card mh-notes" aria-labelledby="mh-notes-title" data-member-notes><span class="vb-bead" aria-hidden="true">注</span><div><h2 id="mh-notes-title">注意事项</h2>
      ${flags.length?`<p class="mh-flags">${flags.map(flag=>`<span>${esc(flag)}</span>`).join('')}</p>`:''}
      ${limits.length?`<ul>${limits.map(limit=>`<li>${esc(limit)}</li>`).join('')}</ul>`:''}</div>
      <button type="button" class="mh-link" data-member-edit="${esc(member.id)}">编辑</button></section>`;
  }

  function progressMarkup(context){
    const rows=Array.isArray(context?.actionProgress)?context.actionProgress:[];
    if(!rows.length)return '';
    const items=rows.map(row=>{
      const loads=row.points.map(point=>Number(point.loadKg)||0),max=Math.max(...loads)||1;
      const bars=row.points.map((point,index)=>`<span style="height:${Math.max(18,Math.round(34*(Number(point.loadKg)||0)/max))}px;opacity:${(0.45+0.55*(index+1)/row.points.length).toFixed(2)}"></span>`).join('');
      return `<li><span class="mh-name">${esc(row.actionNameSnapshot)}</span><span class="mh-bars" aria-hidden="true">${bars}</span><span class="vb-pill">${num(loads[0])} → ${num(loads[loads.length-1])} kg</span></li>`;
    }).join('');
    return `<section class="mh-card" aria-labelledby="mh-progress-title" data-member-progress><div class="mh-head"><h2 id="mh-progress-title">进步</h2><span>最重一组</span></div><ul class="mh-rows">${items}</ul></section>`;
  }

  function bodyMarkup(member,measurements){
    const rows=Array.isArray(measurements)?measurements:[];
    const d=details(member),meta=[d.heightCm?`${num(d.heightCm)} cm`:'',Number.isInteger(d.age)?`${d.age} 岁`:'',rows[0]?`${shortDate(rows[0].measuredOn)} 测`:''].filter(Boolean).join(' · ');
    const shown=METRICS.filter(([key])=>rows.some(row=>row[key]!==undefined&&row[key]!==null)).slice(0,3);
    const tiles=shown.map(([key,label,unit])=>{
      const withValue=rows.filter(row=>row[key]!==undefined&&row[key]!==null),latest=withValue[0],previous=withValue[1];
      const delta=previous?Math.round((latest[key]-previous[key])*10)/10:null;
      return `<div class="mh-metric"><span>${label}</span><b>${num(latest[key])}<small> ${unit}</small></b><em>${delta===null?'第一次记录':`比 ${shortDate(previous.measuredOn)} ${delta>0?'+':delta<0?'−':'±'}${num(Math.abs(delta))}`}</em></div>`;
    }).join('');
    return `<section class="mh-card" aria-labelledby="mh-body-title" data-member-body><div class="mh-head"><h2 id="mh-body-title">体测</h2><span>${esc(meta)}</span></div>
      ${tiles?`<div class="mh-metrics">${tiles}</div>`:'<p class="mh-muted">还没有体测记录</p>'}
      <div class="mh-actions"><button type="button" data-member-body-open>${rows.length?`全部体测（${rows.length}）`:'体测记录'}</button><button type="button" class="accent" data-member-body-add>+ 记一次体测</button></div></section>`;
  }

  function weeksMarkup(context){
    const stats=context?.stats;
    if(!stats)return '';
    const sets=stats.setsByBucket||{},total=BUCKETS.reduce((sum,[key])=>sum+(sets[key]||0),0);
    const size=132,stroke=16,radius=(size-stroke)/2,center=size/2,circumference=2*Math.PI*radius;
    const active=BUCKETS.filter(([key])=>sets[key]>0),gap=active.length>1?stroke*1.5:0;
    let offset=0;
    const arcs=total?active.map(([key])=>{
      const length=Math.max(0,circumference*sets[key]/total-gap);
      const arc=`<circle cx="${center}" cy="${center}" r="${radius}" fill="none" stroke="var(--vb-bucket-${key})" stroke-width="${stroke}" stroke-linecap="round" stroke-dasharray="${length.toFixed(1)} ${circumference.toFixed(1)}" stroke-dashoffset="${(-offset-gap/2).toFixed(1)}" transform="rotate(-90 ${center} ${center})"/>`;
      offset+=circumference*sets[key]/total;return arc;
    }).join(''):'';
    const legend=BUCKETS.map(([key,label])=>`<li data-vb-bucket="${key}"><span class="mh-dot" aria-hidden="true"></span><span>${label}</span><b>${sets[key]||0} 组</b></li>`).join('');
    return `<section class="mh-card" aria-labelledby="mh-weeks-title" data-member-weeks><h2 id="mh-weeks-title">最近 4 周</h2><div class="mh-weeks">
      <div class="mh-ring"><svg viewBox="0 0 ${size} ${size}" aria-hidden="true"><circle cx="${center}" cy="${center}" r="${radius}" fill="none" stroke="var(--vb-well)" stroke-width="${stroke}"/>${arcs}</svg><div><b>${stats.last4WeeksSessions||0}<small> 节</small></b><span>4 周</span></div></div>
      <ul>${legend}</ul></div></section>`;
  }

  // ---- Profile form ----
  const GOAL_GROUPS=[
    ['体重与塑形',['减脂减重','减脂塑形','增肌塑形','手臂塑形','腰腹塑形','臀腿塑形','体态调整','增重增肌','肩背塑形']],
    ['能力提升',['提升力量','心肺耐力','柔韧灵活','核心稳定','运动表现']],
    ['健康与恢复',['肩颈改善','腰背改善','产后修复','伤后恢复','健康维持']],
  ];
  const HEALTH_FLAGS=['高血压','心脏问题','糖尿病','孕期','产后一年内','近期手术','腰椎问题','膝关节问题','肩关节问题'];
  const KNOWN_GOALS=new Set(GOAL_GROUPS.flatMap(([,goals])=>goals));
  const chip=(name,value,type='checkbox')=>`<label class="mf-chip"><input type="${type}" name="${name}" value="${esc(value)}"><span>${esc(value)}</span></label>`;
  const segment=(name,options)=>`<div class="mf-segment" role="radiogroup">${options.map(([value,label,sub])=>`<label><input type="radio" name="${name}" value="${esc(value)}"><span>${esc(label)}${sub?`<small>${esc(sub)}</small>`:''}</span></label>`).join('')}</div>`;

  function formMarkup(){
    return `<dialog class="member-form-dialog" data-member-form-dialog aria-labelledby="member-form-title"><form class="member-form-panel" data-member-form novalidate>
      <header class="member-form-head"><div><h2 id="member-form-title">新增会员</h2><p>改完点保存</p></div><button type="button" data-member-form-cancel>取消</button></header>
      <div class="member-form-fields">
        <section class="mf-group">
          <label class="mf-field">会员姓名<input name="displayName" required maxlength="120" autocomplete="name"></label>
          <div class="mf-row3">
            <label class="mf-field">身高 cm<input name="heightCm" type="number" inputmode="decimal" min="80" max="250" step="0.1"></label>
            <label class="mf-field">体重 kg<input name="weightKg" type="number" inputmode="decimal" min="20" max="300" step="0.1"></label>
            <label class="mf-field">年龄<input name="age" type="number" inputmode="numeric" min="5" max="100" step="1"></label>
          </div>
          <p class="mf-hint">体重会跟着最近一次体测自动更新</p>
          <div class="mf-field" role="group" aria-label="性别"><span>性别</span>${segment('sex',[['F','女'],['M','男']])}</div>
          <div class="mf-field" role="group" aria-label="训练等级"><span>训练等级</span>${segment('trainingLevel',Object.entries(LEVEL_NAMES).map(([code,name])=>[code,code,name]))}<p class="mf-hint">决定编课时的动作难度、支撑和核心级别、热身强度</p></div>
          <div class="mf-field"><span>训练目标</span>
            <details class="mf-fold" data-member-goals><summary><span data-member-goals-summary>还没选</span><em>更换 / 添加</em></summary>
              ${GOAL_GROUPS.map(([group,goals])=>`<p class="mf-group-label">${group}</p><div class="mf-chips">${goals.map(goal=>chip('goals',goal)).join('')}</div>`).join('')}
              <label class="mf-field">其他目标（用顿号分隔）<input name="customGoals" maxlength="120"></label>
            </details>
          </div>
          <div class="mf-field" role="group" aria-label="每周训练"><span>每周训练</span>${segment('weeklySessions',[['1','1 次'],['2','2 次'],['3','3 次'],['4','4 次+']])}</div>
          <label class="mf-field">手机号（可选）<input name="phone" type="tel" inputmode="tel" maxlength="30" placeholder="方便联系和约课"></label>
        </section>
        <section class="mf-group">
          <h3>注意事项</h3>
          <p class="mf-hint">会显示在会员主页和上课模式的每个动作上</p>
          <div class="mf-chips">${HEALTH_FLAGS.map(flag=>chip('healthFlags',flag)).join('')}</div>
          <label class="mf-field">具体说明（每行一条）<textarea name="movementConstraints" rows="3" placeholder="例如：左膝深屈时不适，深蹲到大腿水平"></textarea></label>
        </section>
        <section class="mf-group">
          <label class="mf-field">教练备注（只有你看得到）<textarea name="coachNotes" rows="3" maxlength="4000"></textarea></label>
        </section>
        <p class="member-form-error" data-member-form-error role="alert" hidden></p>
      </div>
      <footer class="member-form-actions"><button type="button" data-member-form-cancel>取消</button><button class="primary" type="submit" data-member-form-submit>保存资料</button></footer>
    </form></dialog>`;
  }

  function syncGoalSummary(form){
    const node=form.querySelector('[data-member-goals-summary]');
    if(!node)return;
    const picked=[...form.querySelectorAll('input[name="goals"]:checked')].map(input=>input.value);
    const custom=String(form.elements.customGoals?.value||'').split(/[、,，]/).map(value=>value.trim()).filter(Boolean);
    node.textContent=[...picked,...custom].join('、')||'还没选';
  }

  function fillForm(form,member){
    const d=details(member),profile=member?.trainingProfile||{};
    form.elements.displayName.value=member?.displayName||'';
    form.elements.heightCm.value=d.heightCm??'';
    form.elements.weightKg.value=d.weightKg??'';
    form.elements.age.value=d.age??'';
    const setRadio=(name,value)=>form.querySelectorAll(`input[name="${name}"]`).forEach(input=>{input.checked=input.value===String(value??'');});
    setRadio('sex',d.sex);setRadio('trainingLevel',member?.trainingLevel);
    setRadio('weeklySessions',d.weeklySessions?Math.min(d.weeklySessions,4):'');
    const goals=Array.isArray(d.goals)&&d.goals.length?d.goals:String(member?.primaryGoal||'').split(/[、,，]/).map(value=>value.trim()).filter(Boolean);
    form.querySelectorAll('input[name="goals"]').forEach(input=>{input.checked=goals.includes(input.value);});
    form.elements.customGoals.value=goals.filter(goal=>!KNOWN_GOALS.has(goal)).join('、');
    form.querySelectorAll('input[name="healthFlags"]').forEach(input=>{input.checked=(d.healthFlags||[]).includes(input.value);});
    form.elements.movementConstraints.value=(profile.movementConstraints||[]).join('\n');
    form.elements.phone.value=d.phone||'';
    form.elements.coachNotes.value=member?.coachNotes||'';
    form.querySelector('[data-member-goals]').open=false;
    syncGoalSummary(form);
  }

  // Returns the save payload (without id) or { error } for the form's message line.
  function readForm(form){
    const lines=value=>String(value||'').split(/\r?\n/).map(item=>item.trim()).filter(Boolean);
    const number=(name,integer)=>{const raw=String(form.elements[name].value).trim();if(!raw)return null;const value=Number(raw);return Number.isFinite(value)?(integer?Math.round(value):value):NaN;};
    const radio=name=>form.querySelector(`input[name="${name}"]:checked`)?.value||null;
    const movementConstraints=lines(form.elements.movementConstraints.value);
    if(movementConstraints.length>40||movementConstraints.some(value=>value.length>240))return {error:'具体说明最多 40 条，每条不超过 240 字。'};
    const custom=String(form.elements.customGoals.value||'').split(/[、,，]/).map(value=>value.trim()).filter(Boolean);
    const goals=[...new Set([...[...form.querySelectorAll('input[name="goals"]:checked')].map(input=>input.value),...custom])];
    if(goals.length>20||goals.some(goal=>goal.length>40))return {error:'训练目标最多 20 个，每个不超过 40 字。'};
    const heightCm=number('heightCm'),weightKg=number('weightKg'),age=number('age',true);
    if([heightCm,weightKg,age].some(Number.isNaN))return {error:'身高、体重、年龄请填数字。'};
    if(heightCm!==null&&(heightCm<80||heightCm>250))return {error:'身高请填 80–250 cm。'};
    if(weightKg!==null&&(weightKg<20||weightKg>300))return {error:'体重请填 20–300 kg。'};
    if(age!==null&&(age<5||age>100))return {error:'年龄请填 5–100。'};
    const phone=String(form.elements.phone.value).trim();
    if(phone&&!/^[0-9+\- ]{3,30}$/.test(phone))return {error:'手机号只能填数字、空格、+ 和 -。'};
    const weekly=radio('weeklySessions');
    return {
      displayName:form.elements.displayName.value.trim(),
      trainingLevel:radio('trainingLevel'),
      primaryGoal:goals.join('、').slice(0,240)||null,
      trainingProfile:{schemaVersion:1,movementConstraints},
      profileDetails:{schemaVersion:1,sex:radio('sex'),age,heightCm,weightKg,goals,
        healthFlags:[...form.querySelectorAll('input[name="healthFlags"]:checked')].map(input=>input.value),
        weeklySessions:weekly?Number(weekly):null,phone:phone||null},
      coachNotes:form.elements.coachNotes.value.trim()||null,
    };
  }

  window.V14MemberHome={heroMarkup,notesMarkup,progressMarkup,bodyMarkup,weeksMarkup,formMarkup,fillForm,readForm,syncGoalSummary,METRICS,LEVEL_NAMES,factsLine};
})();
