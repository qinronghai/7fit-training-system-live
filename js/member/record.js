(function(){
  'use strict';

  // Extra sections for a completed class record: how it went, the class flow, after-class corrections,
  // the coach's note and a summary to send the member.
  const esc=value=>String(value??'').replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
  const H=()=>window.V14MemberSessionUI.helpers;

  function setsOf(item){
    if(Number.isInteger(item.sets))return item.sets;
    const planned=item.plannedPrescriptionSnapshot;
    if(Number.isInteger(planned?.sets))return planned.sets;
    const match=String(planned?.rawText||'').match(/(\d+)\s*(?:[–-]\s*\d+\s*)?组/);
    return match?Number(match[1]):0;
  }

  function overview(session,items,details){
    const main=items.filter(item=>item.phase!=='PREP'),prep=items.filter(item=>item.phase==='PREP');
    const mainDone=main.filter(item=>item.completed===true),prepDone=prep.filter(item=>item.completed===true);
    const sets=mainDone.reduce((sum,item)=>sum+setsOf(item),0);
    const tile=(value,label)=>`<div><b>${esc(value)}</b><span>${esc(label)}</span></div>`;
    const stage=(bucket,glyph,name,detail)=>`<li data-vb-bucket="${bucket}"><span class="vb-bead" aria-hidden="true">${glyph}</span><span>${esc(name)}</span><em>${esc(detail)}</em></li>`;
    const foam=Array.isArray(details.foam)?details.foam.length:0,recovery=(details.recoveryDetails||details.recovery||[]).length;
    return `<section class="record-overview" data-record-overview>
      <div class="record-tiles">${tile(`${mainDone.length} / ${main.length}`,'力量完成')}${tile(sets,'总组数')}${tile(prep.length?`${prepDone.length} / ${prep.length}`:'—','热身完成')}</div>
      <ul class="record-flow" aria-label="本节流程">
        ${foam?stage('prep','松','泡沫轴',`${foam} 个`):''}
        ${stage('prep','热','动态热身',prep.length?`${prepDone.length} / ${prep.length}`:'未记录')}
        ${stage('lower','力','力量训练',`${mainDone.length} / ${main.length}`)}
        ${stage('recovery','伸','拉伸',recovery?`${recovery} 个`:'未记录')}
        ${details.postCardio||details.postCardioPlan?stage('cardio','氧','课后有氧','按会员处方'):''}
      </ul>
    </section>`;
  }

  function amendForm(items){
    const rows=items.filter(item=>item.phase!=='PREP').map(item=>{
      const field=(key,label,value,mode)=>`<label>${label}<input name="${key}" value="${esc(value??'')}" inputmode="${mode}" autocomplete="off"></label>`;
      return `<li data-record-item="${esc(item.id)}"><div class="record-amend-head"><b>${esc(H().performedName(item))}</b><label class="record-done"><input type="checkbox" name="completed"${item.completed===true?' checked':''}> 做了</label></div>
        <div class="record-amend-grid">${field('sets','组数',item.sets,'numeric')}${field('loadKg','重量 kg',item.loadKg,'decimal')}${field('reps','次数',item.reps,'text')}</div></li>`;
    }).join('');
    return `<form class="record-amend" data-record-amend hidden><ol>${rows}</ol><p class="record-error" data-record-amend-error role="alert" hidden></p>
      <div class="record-actions"><button type="button" data-record-amend-cancel>取消</button><button type="submit" class="primary">保存补记</button></div></form>`;
  }

  function summaryText(session,items,memberName){
    const done=items.filter(item=>item.phase!=='PREP'&&item.completed===true);
    const title=String(session.sessionTitle||'').split('｜').pop();
    const lines=[`${memberName||'你好'}，今天练得很好！`,`${title}，${done.length} 个力量动作完成。`];
    const best=done.find(item=>item.loadKg!=null);
    if(best)lines.push(`${H().performedName(best)} ${H().actualSummary(best)}。`);
    lines.push('回家记得拉伸，下节课见。');
    return lines.join('\n');
  }

  function markup(session,items,details,memberName){
    if(session.status!=='COMPLETED')return {top:'',bottom:''};
    const summary=session.memberCopyText||summaryText(session,items,memberName);
    return {
      top:overview(session,items,details),
      bottom:`<section class="member-session-section record-tools">
        <div class="record-tools-head"><h4>补记 / 修改</h4><button type="button" data-record-amend-open>修改实练数据</button></div>
        ${amendForm(items)}
      </section>
      <section class="member-session-section record-note"><h4>课后备注</h4>
        <textarea data-record-note rows="3" maxlength="4000" aria-label="课后备注" placeholder="只有你看得到，下次排课时会提示">${esc(session.coachNote||'')}</textarea>
        <div class="record-actions"><span data-record-note-status role="status"></span><button type="button" data-record-note-save>保存备注</button></div>
      </section>
      <section class="member-session-section record-summary"><h4>发给会员的小结</h4>
        <textarea data-record-summary rows="5" maxlength="12000" aria-label="发给会员的小结">${esc(summary)}</textarea>
        <div class="record-actions"><span data-record-summary-status role="status"></span><button type="button" class="primary" data-record-copy>复制小结发微信</button></div>
      </section>`,
    };
  }

  // Saves, refreshes the record, then writes the status into the refreshed panel.
  async function amend(ctx,payload,statusSelector,doneText){
    const status=text=>{const node=statusSelector&&document.querySelector(`[data-member-session-detail] ${statusSelector}`);if(node){node.textContent=text;node.hidden=!text;}};
    try{
      await window.V14MemberAPI.amendCompletedSession(ctx.session.id,ctx.session.revision,payload);
      await ctx.reload();
      status(doneText);
      await ctx.changed?.();
      return true;
    }catch(error){
      status(error?.status===409?'这节课在别处改过了，请关闭后重新打开。':'保存失败，请检查网络后重试。');
      return false;
    }
  }

  function readAmendments(form,items){
    const patches=[];
    for(const row of form.querySelectorAll('[data-record-item]')){
      const item=items.find(value=>value.id===row.dataset.recordItem);
      if(!item)continue;
      const read=name=>row.querySelector(`[name="${name}"]`).value.trim();
      const patch={id:item.id},sets=read('sets'),reps=read('reps'),load=read('loadKg'),completed=row.querySelector('[name="completed"]').checked;
      const nextSets=sets===''?null:Number(sets),nextLoad=load===''?null:Number(load),nextReps=reps===''?null:reps;
      if(nextSets!==null&&!(Number.isInteger(nextSets)&&nextSets>=0&&nextSets<=100))throw new TypeError(`${H().performedName(item)}：组数请填 0–100 的整数。`);
      if(nextLoad!==null&&!(Number.isFinite(nextLoad)&&nextLoad>=0))throw new TypeError(`${H().performedName(item)}：重量请填数字。`);
      if(nextSets!==(item.sets??null))patch.sets=nextSets;
      if(nextReps!==(item.reps==null?null:String(item.reps)))patch.reps=nextReps;
      if(nextLoad!==(item.loadKg==null?null:Number(item.loadKg)))patch.loadKg=nextLoad;
      if(completed!==(item.completed===true))patch.completed=completed;
      if(Object.keys(patch).length>1)patches.push(patch);
    }
    return patches;
  }

  // Returns true when it handled the click.
  function click(target,ctx){
    const root=target.closest('[data-member-session-detail]');
    if(target.matches('[data-record-amend-open]')){const form=root.querySelector('[data-record-amend]');form.hidden=!form.hidden;if(!form.hidden)form.querySelector('input[name="sets"]')?.focus();return true;}
    if(target.matches('[data-record-amend-cancel]')){root.querySelector('[data-record-amend]').hidden=true;return true;}
    if(target.matches('[data-record-note-save]')){
      void amend(ctx,{patch:{coachNote:root.querySelector('[data-record-note]').value.trim()||null}},'[data-record-note-status]','备注已保存');
      return true;
    }
    if(target.matches('[data-record-copy]')){
      const text=root.querySelector('[data-record-summary]').value,status=root.querySelector('[data-record-summary-status]');
      void (async()=>{
        try{await navigator.clipboard.writeText(text);status.textContent='已复制，去微信粘贴';}
        catch(_){status.textContent='复制失败，请长按文字手动复制';}
        if(text!==(ctx.session.memberCopyText||''))await amend(ctx,{patch:{memberCopyText:text}},'[data-record-summary-status]',status.textContent);
      })();
      return true;
    }
    return false;
  }

  function submit(form,ctx){
    if(!form.matches('[data-record-amend]'))return false;
    const error=form.querySelector('[data-record-amend-error]');
    let items;
    try{items=readAmendments(form,ctx.items);}catch(failure){error.textContent=failure.message;error.hidden=false;return true;}
    if(!items.length){form.hidden=true;return true;}
    error.hidden=true;
    void amend(ctx,{items},'[data-record-amend-error]','');
    return true;
  }

  window.V14MemberRecord={markup,click,submit,summaryText};
})();
