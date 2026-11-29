(function(){
  'use strict';

  // The queue of planned classes for one member. Order lives in sessionDate, without a schema change:
  // a class with a real date is scheduled for that day; an undated class gets a far-future placeholder
  // date (2090 onward, one day per slot) that only orders the queue and is shown as 「未定日期」.
  const PLACEHOLDER_YEAR=2080;
  const PLACEHOLDER_BASE='2090-06-01';

  const shift=(date,days)=>{const value=new Date(`${date}T00:00:00Z`);value.setUTCDate(value.getUTCDate()+days);return value.toISOString().slice(0,10);};
  const today=()=>window.V14MemberSnapshots?.localDate?.()||new Date().toISOString().slice(0,10);
  const isPlaceholder=date=>Number(String(date||'').slice(0,4))>=PLACEHOLDER_YEAR;
  const isOverdue=session=>session?.status==='PLANNED'&&!isPlaceholder(session.sessionDate)&&String(session.sessionDate)<today();

  function order(sessions){
    return (sessions||[]).filter(session=>session.status==='PLANNED')
      .sort((a,b)=>String(a.sessionDate).localeCompare(String(b.sessionDate))||String(a.createdAt).localeCompare(String(b.createdAt)));
  }

  function placeholders(queue){return queue.map(session=>session.sessionDate).filter(isPlaceholder).sort();}
  function lastSlot(queue){const list=placeholders(queue);return list.length?shift(list[list.length-1],1):PLACEHOLDER_BASE;}
  function firstSlot(queue){const list=placeholders(queue);return list.length?shift(list[0],-1):PLACEHOLDER_BASE;}

  // Dates for `count` new classes appended after the queue.
  function appendDates(queue,count){
    const start=lastSlot(queue);
    return Array.from({length:count},(_,index)=>shift(start,index));
  }

  function dateLabel(date){
    if(isPlaceholder(date))return '未定日期';
    const value=String(date||'');
    if(value===today())return '今天';
    return /^\d{4}-\d{2}-\d{2}$/.test(value)?`${Number(value.slice(5,7))}.${Number(value.slice(8,10))}`:'日期未记录';
  }

  async function setDate(session,date){
    return window.V14MemberAPI.updateSession(session.id,session.revision,{sessionDate:date});
  }

  // Swap two neighbours by exchanging their dates. Equal dates fall back to nudging one slot.
  async function swap(a,b){
    if(a.sessionDate===b.sessionDate){
      await setDate(b,isPlaceholder(b.sessionDate)?shift(b.sessionDate,-1):b.sessionDate);
      return;
    }
    const first=await setDate(a,b.sessionDate);
    try{await setDate(b,a.sessionDate);}catch(error){await setDate(first,a.sessionDate).catch(()=>{});throw error;}
  }

  async function move(sessions,id,direction){
    const queue=order(sessions),index=queue.findIndex(session=>session.id===id),other=queue[index+direction];
    if(index<0||!other)return false;
    await swap(queue[index],other);
    return true;
  }

  async function toEnd(sessions,id){
    const queue=order(sessions),session=queue.find(value=>value.id===id);
    if(!session)return false;
    await setDate(session,lastSlot(queue.filter(value=>value.id!==id)));
    return true;
  }

  async function toFront(sessions,id){
    const queue=order(sessions),session=queue.find(value=>value.id===id);
    if(!session)return false;
    await setDate(session,firstSlot(queue.filter(value=>value.id!==id)));
    return true;
  }

  async function remove(session){
    return window.V14MemberAPI.deletePlannedSession(session.id,session.revision);
  }

  window.V14MemberQueue={order,isPlaceholder,isOverdue,appendDates,firstSlot,lastSlot,dateLabel,move,toEnd,toFront,remove,setDate,today};
})();
