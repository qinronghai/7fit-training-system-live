(function(){
  'use strict';

  // Body-part and function tags for every action, shared by the action library and the replacement panel.
  const PARTS=['臀','腿前侧','腿后侧','背','胸','肩','手臂','核心'];
  const ROLES=['主项','辅项','支撑','核心','热身','拉伸','泡沫轴','有氧'];
  const MUSCLE_PARTS=[
    [/臀/,'臀'],[/股四头|股直肌|股外侧|髂腰|内收/,'腿前侧'],[/腘绳|股二头|腓肠|比目鱼|小腿/,'腿后侧'],
    [/背阔|菱形|斜方|竖脊|背伸|上背|胸腰段|胸椎旁|肩胛周围/,'背'],[/胸大肌|胸廓前侧|胸前/,'胸'],
    [/三角肌|肩袖|肩后侧|肩周|前锯/,'肩'],[/肱二头|肱三头|前臂/,'手臂'],[/腹|腰方|核心/,'核心'],
  ];
  const D=()=>window.V14_DATA||{};
  let cache=null;

  function build(){
    const data=D(),composer=data.composer||{},main=new Set(),aux=new Set(),foam=new Set();
    for(const mode of [...Object.values(composer.lowerModes||{}),...Object.values(composer.upperModes||{})])for(const candidate of mode.candidates||[])main.add(candidate.id);
    for(const side of Object.values(composer.auxiliaryRules||{}))for(const pool of Object.values(side||{}))for(const id of pool||[])aux.add(id);
    for(const id of data.foamRollIds||[])if(data.foamRollDetails?.[id]?.actionId)foam.add(data.foamRollDetails[id].actionId);
    const map=new Map();
    for(const action of Object.values(data.actions||{})){
      const anatomy=window.V14_ANATOMY?.records?.[action.id]||{};
      const muscles=[...(anatomy.primary||[])];
      const parts=PARTS.filter(part=>muscles.some(muscle=>MUSCLE_PARTS.some(([pattern,name])=>name===part&&pattern.test(muscle))));
      const roles=[];
      if(foam.has(action.id))roles.push('泡沫轴');
      else if(action.category==='放松')roles.push('拉伸');
      else if(action.category==='体能')roles.push('有氧');
      else if(['热身','激活','活动'].includes(action.category))roles.push('热身');
      if(action.isSupport)roles.push('支撑');
      if(action.isCore)roles.push('核心');
      if(main.has(action.id))roles.push('主项');
      if(aux.has(action.id))roles.push('辅项');
      if(!roles.length&&action.category==='主训练')roles.push(action.status==='可自动编排'?'辅项':'主项');
      if(!roles.length)roles.push(action.warmupEligible||action.prepGrades?.length||/绕环|伸展|旋转|活动/.test(action.name)?'热身':'辅项');
      map.set(action.id,{parts,roles,muscles});
    }
    return map;
  }

  function tagsFor(actionId){
    cache ||= build();
    return cache.get(actionId)||{parts:[],roles:[],muscles:[]};
  }

  function matches(action,{part='',role='',query=''}={}){
    const tags=tagsFor(action.id),text=String(query||'').trim().toLowerCase();
    if(part&&!tags.parts.includes(part))return false;
    if(role&&!tags.roles.includes(role))return false;
    if(text){
      const haystack=[action.name,action.equipment,action.pattern,...tags.parts,...tags.roles,...tags.muscles].join(' ').toLowerCase();
      if(!text.split(/\s+/).every(word=>haystack.includes(word)))return false;
    }
    return true;
  }

  window.V14ActionTags={PARTS,ROLES,tagsFor,matches};
})();
