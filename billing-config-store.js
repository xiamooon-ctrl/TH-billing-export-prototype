// Shared synthetic configuration store; one customer + one model, independent of billing period.
// Prototype only; no production data, authentication, or backend persistence.
(function(){
'use strict';
const KEY='tokenhub-billing-config-v12-modelid',LEGACY_KEY='tokenhub-billing-config-v8-modelid',MODEL_IDS=Object.freeze({'示例模型 A':'DEMO-MODEL-A','示例模型 B':'DEMO-MODEL-B','示例模型 C':'DEMO-MODEL-C','MiniMax':'DEMO-MODEL-MINIMAX'}),MODELS=Object.keys(MODEL_IDS);
const copy=x=>JSON.parse(JSON.stringify(x));
const cycleOf=s=>s==='natural'?'calendar':s;
const idFor=(clientId,model)=>[clientId,MODEL_IDS[model]||model].map(encodeURIComponent).join('|');
const iso=d=>d.toISOString().slice(0,10);
const modelOf=p=>p.model||p.models?.[0];
const validDate=s=>typeof s==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(s)&&!isNaN(Date.parse(s+'T00:00:00Z'))&&iso(new Date(s+'T00:00:00Z'))===s;
const validStamp=s=>typeof s==='string'&&/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(s)&&validDate(s.slice(0,10))&&Number(s.slice(11,13))<24&&Number(s.slice(14,16))<60;
const minOf=s=>Number(s.slice(11,13))*60+Number(s.slice(14,16));
const bad=m=>{throw Error(m)};
// An immutable, entirely fictional stand-in for the existing contract/pricing
// service. It is NOT the operator-maintained MiniMax configuration store.
const CONTRACT_CALENDAR_HOLIDAYS=Object.freeze(['2026-11-11','2026-12-25','2027-01-01','2027-02-08']);
function isBusyDate(date){if(!validDate(date))return false;const wd=new Date(date+'T00:00:00Z').getUTCDay();return wd>=1&&wd<=5&&!CONTRACT_CALENDAR_HOLIDAYS.includes(date)}
function dayWindows(model,date,billingPeriods){
 const busyIdle=billingPeriods?billingPeriods.some(x=>x.segment==='忙时')&&billingPeriods.some(x=>x.segment==='闲时'):model==='示例模型 A';
 if(!busyIdle)return [{segment:'全天',windows:[[0,1440]]}];
 if(!isBusyDate(date))return [{segment:'闲时',windows:[[0,1440]]}];
 return [{segment:'忙时',windows:[[540,1260]]},{segment:'闲时',windows:[[0,540],[1260,1440]]}];
}
const ITEMS_BY_MODEL=Object.freeze({'示例模型 A':['未命中输入Token','缓存读取Token','输出Token'],'示例模型 B':['图片输入','图片输出（高清）','图片输出（标清）'],'示例模型 C':['视频输出']});
const ITEM_QUANTITY_UNITS=Object.freeze({'未命中输入Token':'Token','缓存读取Token':'Token','输出Token':'Token','图片输入':'张','图片输出（高清）':'张','图片输出（标清）':'张','视频输出':'秒'});
const UNIT_SIZES=Object.freeze({'Token':1,'千Token':1000,'百万Token':1000000,'张':1,'秒':1});
const CONTRACTS=(()=>{
 const rows=[];
 for(const [i,name] of ['A','B','C','D'].entries())for(const [j,model] of MODELS.slice(0,3).entries()){
  // Explicit missing-contract, missing-formal-date, missing-price fixtures.
  if(name==='B'&&j===2)continue;
  const client={id:'DEMO-1000'+(i+1),name:'示例客户'+name},id='DEMO-CONTRACT-'+name+'-'+['A','B','C'][j],factor=i+1;
  const formalStart=name==='B'&&j===1?null:'2026-11-03T'+(j===0?'12:00':'00:00');
  const contractStart=name==='D'&&j===0?'2026-11-10':'2026-10-26',contractEnd=name==='D'&&j===2?'2026-11-20':'';
  const billingPeriods=j===0?[{segment:'忙时',description:'工作日 09:00–21:00（非演示节假日）'},{segment:'闲时',description:'其余时段'}]:[{segment:'全天',description:'00:00–24:00'}];
  const row={id,client,model,modelId:MODEL_IDS[model],contractStart,contractEnd,formalStart,billingPeriods,priceRecords:[]};
  const add=(version,versionState,effective,end,segment,billingItem,unit,price)=>row.priceRecords.push({version,versionState,effective,end,segment,billingItem,unit,price:Number((price*factor).toFixed(12))});
  if(j===0){
   for(const [segment,base,next] of [['忙时',[2,.2,8],[3,.3,9]],['闲时',[1,.1,4],[1.5,.15,5]]]){
    for(const [k,item] of ITEMS_BY_MODEL[model].entries()){
     // The three billing items deliberately have different price version dates.
     const oldEnd=['2026-11-15','2026-11-17','2026-11-19'][k],newStart=['2026-11-16','2026-11-18','2026-11-20'][k];
     const unit=['百万Token','千Token','Token'][k],divisor=[1,1000,1000000][k];
     add('V1','历史','2026-10-26',oldEnd,segment,item,unit,base[k]/divisor);
     add('V2','当前',newStart,'',segment,item,unit,next[k]/divisor);
    }
   }
  }else if(j===1){
   ITEMS_BY_MODEL[model].forEach((item,k)=>add('V1',name==='C'&&k===1?'历史':'当前','2026-10-26',name==='C'&&k===1?'2026-11-10':'','全天',item,'张',[.02,.08,.04][k]));
  }else ITEMS_BY_MODEL[model].forEach(item=>add('V1','当前','2026-10-26','','全天',item,'秒',.12));
  rows.push(row);
 }
 return rows;
})();
function contractGet(clientId,model){const r=CONTRACTS.find(c=>c.client.id===clientId&&(c.model===model||c.modelId===model));return r?copy(r):undefined}
function contractPrice(row){
 const unitSize=UNIT_SIZES[row.unit],quantityUnit=ITEM_QUANTITY_UNITS[row.billingItem];
 if(!unitSize||!quantityUnit||!(quantityUnit==='Token'?['Token','千Token','百万Token'].includes(row.unit):row.unit===quantityUnit))bad('合同计费项或单位缺失、不匹配');
 const value=number(row.price,12,'合同最终结算单价');
 return {unit:row.unit,quantityUnit,unitSize,price:Number(value.toFixed(12))};
}
function contractFail(kind,message){const e=Error(message);e.kind=kind;throw e;}

function number(v,d,label,max=Infinity){
 if(v===null||v===undefined||String(v).trim()==='')bad(label+'不能为空。');
 if(typeof v!=='number'&&(typeof v!=='string'||!/^[-+]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][-+]?\d+)?$/.test(v.trim())))bad(label+'必须为有效数值。');
 const n=Number(v),scale=10**d,scaled=Math.round(n*scale);
 if(!Number.isFinite(n)||n<0||n>max||!Number.isSafeInteger(scaled)||Math.abs(n*scale-scaled)>1e-5)bad(label+'无效，必须为非负数且最多'+d+'位小数。');
 return n;
}
function price(values,label='三类单价'){
 if(!Array.isArray(values)||values.length!==3)bad(label+'必须填写三类非负单价。');
 return values.map((v,i)=>number(v,6,label+'（'+['未命中输入','缓存读取','输出'][i]+'）'));
}
function tpm(v){const n=number(v,0,'每日计费TPM');if(!Number.isSafeInteger(n)||!Number.isSafeInteger(n*1440))bad('计费TPM必须为有效非负整数。');return n;}
function rangesOf(input,kind,halfOpen=kind==='tpm'){
 if(input===undefined||input===null)return [];
 if(!Array.isArray(input))bad('日期分段格式无效。');
 const labels={tpm:'TPM',discount:'综合折扣',price:'折前单价'},label=labels[kind];
 const rows=input.map((r,i)=>{
  const lo=r.lo,hi=r.hi??'',v=r.values;
  if(!validDate(lo)||!(hi===''||validDate(hi))||hi&&(halfOpen?hi<=lo:hi<lo))bad(label+'第'+(i+1)+'段起止日期无效。');
  let values;
  try{if(kind==='price')values=price(v,label);
  else{
   if(!Array.isArray(v)||v.length!==1)bad(label+'第'+(i+1)+'段缺少数值。');
   values=[kind==='tpm'?tpm(v[0]):v[0]==='pending'?'pending':number(v[0],2,label,100)];
  }}catch(e){bad(lo+' 起的'+label+'日期段：'+e.message)}
  return {lo,hi,values};
 }).sort((a,b)=>a.lo.localeCompare(b.lo));
 for(let i=1;i<rows.length;i++)if(!rows[i-1].hi||(halfOpen?rows[i].lo<rows[i-1].hi:rows[i].lo<=rows[i-1].hi))bad(label+'日期段不可重叠：'+rows[i].lo+'。');
 return rows;
}
function nextDate(day){
 const d=new Date(day+'T00:00:00Z');d.setUTCDate(d.getUTCDate()+1);
 const next=iso(d);if(!validDate(next))bad('TPM结束日期超出可用范围。');return next;
}
// Legacy ranges ended inclusively; replace each old daily override with an
// equivalent one-day interval. Keep gaps, infinite tails and explicit zeroes.
function migrateTpmRanges(source,ui){
 if(ui.tpmRangeVersion===2){
  if(Object.values(ui.dailyOverrides||{}).some(v=>v!==null&&v!==undefined&&String(v).trim()!==''))bad('新版TPM只支持日期段，不支持逐日覆盖。');
  return rangesOf(source,'tpm',true);
 }
 if(ui.tpmRangeVersion!==undefined&&ui.tpmRangeVersion!==1)bad('无法识别TPM日期段版本。');
 let rows=rangesOf(source,'tpm',false).map(r=>({...r,hi:r.hi?nextDate(r.hi):''}));
 for(const [day,value] of Object.entries(ui.dailyOverrides||{}).sort(([a],[b])=>a.localeCompare(b))){
  if(!validDate(day))bad('原逐日TPM日期无效。');
  if(value===null||value===undefined||String(value).trim()==='')continue;
  const n=tpm(value),next=nextDate(day),i=rows.findIndex(r=>r.lo<=day&&(!r.hi||day<r.hi));
  if(i<0){rows.push({lo:day,hi:next,values:[n]});continue}
  const old=rows[i];if(old.values[0]===n)continue;
  const replacement=[];
  if(old.lo<day)replacement.push({...old,hi:day});
  replacement.push({lo:day,hi:next,values:[n]});
  if(!old.hi||next<old.hi)replacement.push({...old,lo:next});
  rows.splice(i,1,...replacement);
 }
 return rangesOf(rows,'tpm',true);
}
function normalize(p,updatedAt){
 const client=p.client,model=modelOf(p),mode=p.mode,formalStart=p.formalStart;
 if(!client||!/^DEMO-\d+$/.test(client.id)||!/^示例客户/.test(client.name)||model!=='MiniMax'||mode!=='tpm'||p.models?.length>1)bad('请按客户实际计费模式逐模型保存演示配置。');
 if(!validStamp(formalStart))bad('请填写有效的转正时间。');
 const item={id:idFor(client.id,model),client:copy(client),model,modelId:MODEL_IDS[model],models:[model],mode,formalStart,updatedAt:updatedAt||p.updatedAt||new Date().toISOString(),status:p.status||'已保存'};
  const ui=p.ui||{},source=ui.ranges||{},hasExplicitPrice=Object.prototype.hasOwnProperty.call(source,'price');
  let priceRows=rangesOf(source.price,'price');
  // Explicit price ranges, including an empty array, are the source of truth.
  // Only records predating the field may migrate an actual old single price.
  if(!hasExplicitPrice&&!ui.splitPrice&&Array.isArray(ui.basePrice)&&ui.basePrice.length&&ui.basePrice.some(v=>String(v??'').trim()!=='')){
   priceRows=[{lo:formalStart.slice(0,10),hi:'',values:price(ui.basePrice,'三类折前单价')}];
  }
  item.ui={tpmRangeVersion:2,ranges:{tpm:migrateTpmRanges(source.tpm,ui),discount:rangesOf(source.discount,'discount'),price:priceRows},basePrice:[],splitPrice:true};
 return item;
}
function seed(){
 const client={id:'DEMO-10001',name:'示例客户A'},formalStart='2026-11-03T00:00';
 return ['MiniMax'].map(model=>{
  const rec={client,model,mode:'tpm',formalStart,status:'已保存'};
   rec.ui={tpmRangeVersion:2,ranges:{tpm:[{lo:'2026-11-03',hi:'2026-11-15',values:[32000]},{lo:'2026-11-15',hi:'2026-11-19',values:[48000]},{lo:'2026-11-19',hi:'2026-11-20',values:[0]},{lo:'2026-11-20',hi:'',values:[48000]}],discount:[{lo:'2026-11-03',hi:'2026-11-14',values:[80]},{lo:'2026-11-15',hi:'',values:[70]}],price:[{lo:'2026-11-03',hi:'',values:[2.4,.18,7.6]}]},basePrice:[],splitPrice:true};
  return normalize(rec,'2026-12-01T00:00:00.000Z');
 });
}
function read(){
 let raw,legacy=false;
 try{raw=localStorage.getItem(KEY);if(raw===null){raw=localStorage.getItem(LEGACY_KEY);legacy=raw!==null}}catch(e){bad('当前浏览器无法读取演示计费配置。')}
 if(raw===null){const data=seed();write(data);return data}
 let data;
 try{data=JSON.parse(raw);if(!Array.isArray(data)||new Set(data.map(r=>r.id)).size!==data.length)throw Error()}catch(e){bad('演示计费配置损坏，请联系运营重新配置。')}
 // Only preserve MiniMax. The old storage key is never overwritten; ordinary
 // pricing now comes entirely from the independent contract source.
 let changed=legacy||data.some(r=>r.mode!=='tpm');
 const migrated=data.filter(r=>r.mode==='tpm').map(r=>{
  if(r.ui?.tpmRangeVersion===2&&Object.prototype.hasOwnProperty.call(r.ui.ranges||{},'price')){
   if(r.ui.splitPrice===true&&Array.isArray(r.ui.basePrice)&&r.ui.basePrice.length===0)return r;
   // Retire duplicate legacy fields without interpreting or rewriting the
   // explicit ranges, including invalid/empty ranges that must block export.
   changed=true;return {...r,ui:{...r.ui,basePrice:[],splitPrice:true}};
  }
  const normalized=normalize(r);changed=true;return {...r,ui:normalized.ui};
 });
 if(changed)write(migrated);
 return migrated;
}
function write(data){try{localStorage.setItem(KEY,JSON.stringify(data))}catch(e){bad('当前浏览器无法保存演示计费配置。')}}
function list(){return copy(read())}
function get(id){const r=read().find(x=>x.id===id);return r?copy(r):undefined}
function getByModel(clientId,model){return get(idFor(clientId,model))}
function save(payload){
 if(payload.mode!=='tpm'||modelOf(payload)!=='MiniMax')bad('普通按量无需手工出账配置，请核对合同和价格来源。');
 const record=normalize(copy(payload),new Date().toISOString()),all=read(),i=all.findIndex(x=>x.id===record.id);
 if(i===-1)all.push(record);else all[i]=record;write(all);return copy(record);
}
function remove(id){const all=read(),next=all.filter(x=>x.id!==id);if(next.length===all.length)return false;write(next);return true}
// Closed-period rule in Shanghai time; completion of a calendar period is
// not a claim that the underlying financial settlement/data are finalized.
function maxClosedMonth(cycle,now=new Date()){
 cycle=cycleOf(cycle);
 if(!['financial','calendar'].includes(cycle))bad('请选择有效账期类型。');
 if(typeof now==='string'&&!/([Zz]|[+-]\d{2}:?\d{2})$/.test(now))bad('用于校验账期的时间必须包含时区。');
 const t=new Date(now);
 if(!Number.isFinite(t.getTime()))bad('当前时间无效，无法校验账期。');
 const parts=Object.fromEntries(new Intl.DateTimeFormat('en-CA-u-ca-gregory-nu-latn',{timeZone:'Asia/Shanghai',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(t).filter(p=>p.type!=='literal').map(p=>[p.type,Number(p.value)]));
 let y=parts.year,m=parts.month;
 if(cycle==='calendar'||parts.day<=25){if(--m===0){m=12;y--}}
 return String(y).padStart(4,'0')+'-'+String(m).padStart(2,'0');
}
// For custom intervals, use the latest completed financial-month end as
// the demo settlement cutoff. This does not assert actual financial settlement.
function maxSettledDate(now=new Date()){return maxClosedMonth('financial',now)+'-25'}
function customScope(period){
 if(typeof period!=='string'||!/^\d{4}-\d{2}-\d{2}~\d{4}-\d{2}-\d{2}$/.test(period))bad('请选择完整的自定义开始和结束日期。');
 const [lo,hi]=period.split('~');
 if(!validDate(lo)||!validDate(hi))bad('请选择有效的自定义起止日期。');
 if(lo>hi)bad('开始日期不能晚于结束日期。');
 return {lo,hi};
}
function assertClosedMonth(period,cycle,now=new Date()){
 cycle=cycleOf(cycle);
 if(cycle==='custom'){
  const {hi}=customScope(period),cutoff=maxSettledDate(now);
  if(hi>cutoff)bad('结束日期超出已结束财务月的演示结算范围，最晚可选 '+cutoff+'（上海时间）。');
  return period;
 }
 if(typeof period!=='string'||!/^\d{4}-(0[1-9]|1[0-2])$/.test(period))bad('请选择有效账单月份。');
 const max=maxClosedMonth(cycle,now);
 if(period>max)bad('所选账期尚未结束，暂不能导出。当前可选的最近完整账单月份为 '+max+'（上海时间）。');
 return period;
}
function dateScope(period,cycle){
 cycle=cycleOf(cycle);
 if(cycle==='custom')return customScope(period);
 if(!/^\d{4}-(0[1-9]|1[0-2])$/.test(period||'')||!['financial','calendar'].includes(cycle))bad('请选择有效账期。');
 const [y,m]=period.split('-').map(Number),fin=cycle==='financial';
 return {lo:iso(new Date(Date.UTC(y,fin?m-2:m-1,fin?26:1))),hi:iso(new Date(Date.UTC(y,fin?m-1:m,fin?25:0)))};
}
function deriveContract(r,period,cycle,scope){
 if(!r)contractFail('contract','未查询到客户模型的有效合同，请联系商务核对合同');
 if(!validStamp(r.formalStart))contractFail('contract','合同缺正式计费开始时间，请核对合同');
 if(!validDate(r.contractStart)||r.contractEnd&&(!validDate(r.contractEnd)||r.contractEnd<r.contractStart))contractFail('contract','合同有效期缺失或无效，请核对合同');
 const start=scope.lo+'T00:00',contractStart=r.contractStart+'T00:00',end=scope.hi+'T23:59',from=[start,r.formalStart].sort().at(-1);
 if(from>end)contractFail('contract','本账期尚未正式计费，请核对合同生效时间');
 // The demo has continuous formal usage. Never truncate already-observed
 // formal usage just because contract validity does not cover the period.
 if(from<contractStart)contractFail('contract',from.slice(0,10)+' 已有正式计费用量但合同尚未生效，请核对合同');
 if(r.contractEnd&&end.slice(0,10)>r.contractEnd)contractFail('contract',[from.slice(0,10),nextDate(r.contractEnd)].sort().at(-1)+' 已有正式计费用量但合同已到期，请核对续签合同');
 const days=[];
 for(let d=new Date(from.slice(0,10)+'T00:00:00Z');iso(d)<=end.slice(0,10);d.setUTCDate(d.getUTCDate()+1)){
  const date=iso(d),startMin=date===from.slice(0,10)?minOf(from):0,slots=[];
  for(const {segment,windows} of dayWindows(r.model,date,r.billingPeriods)){
   const fullMinutes=windows.reduce((n,[a,b])=>n+b-a,0),minutes=windows.reduce((n,[a,b])=>n+Math.max(0,b-Math.max(a,startMin)),0);
   if(!minutes)continue;
   const items=ITEMS_BY_MODEL[r.model].map(billingItem=>{
    const active=r.priceRecords.filter(p=>p.segment===segment&&p.billingItem===billingItem&&validDate(p.effective)&&p.effective<=date&&(!p.end||validDate(p.end)&&date<=p.end));
    if(active.length!==1)contractFail('price',date+' '+segment+' '+billingItem+(active.length?'存在多个有效合同价版本':'缺少有效合同价')+'，请联系商务核对定价');
    const row=active[0];let normalized;
    try{normalized=contractPrice(row)}catch(e){contractFail('price',date+' '+segment+' '+billingItem+' '+e.message+'，请联系商务核对定价')}
    return {billingItem,effective:row.effective,end:row.end,version:row.version,versionState:row.versionState,contractId:r.id,...normalized};
   });
   slots.push({slot:segment,minutes,fullMinutes,items});
  }
  days.push({date,slots});
 }
 return {client:r.client,mode:'pay',model:r.model,models:[r.model],modelId:r.modelId,contractId:r.id,source:'contract',contractStart:r.contractStart,contractEnd:r.contractEnd,formalStart:r.formalStart,period,cycle,from,end,days};
}
function derive(record,period,cycle,scope){
 const r=normalize(record),start=scope.lo+'T00:00',end=scope.hi+'T23:59',from=r.formalStart>start?r.formalStart:start;
 if(['待核对','待配置','未配置','未确认'].includes(r.status))bad('配置尚未确认');
 if(from>end)bad('本账期内尚未转正，无正式计费范围');
 const result={...r,period,cycle,from,end};delete result.overrides;
 const days=[];for(let day=new Date(from.slice(0,10)+'T00:00:00Z');iso(day)<=scope.hi;day.setUTCDate(day.getUTCDate()+1))days.push(iso(day));
 if(r.mode!=='tpm')bad('普通按量请使用合同价格来源。');
 {
  const {ranges}=r.ui;
  const findRange=(kind,date)=>ranges[kind].find(x=>x.lo<=date&&(!x.hi||(kind==='tpm'?date<x.hi:date<=x.hi)));
  result.days=days.map(date=>{
   const tr=findRange('tpm',date),dr=findRange('discount',date),pr=findRange('price',date);
   const final=tr?.values[0];
   if(final===undefined)bad(date+'缺少计费TPM');
   if(!dr)bad(date+'缺少综合折扣');
   if(!pr)bad(date+'缺少三类折前单价');
   return {date,final,discount:dr.values[0]==='pending'?100:dr.values[0],discountPending:dr.values[0]==='pending',price:pr.values.slice(),valid:true};
  });
 }
 return result;
}
function find(clientId,models,period,cycle){
 cycle=cycleOf(cycle);assertClosedMonth(period,cycle);const scope=dateScope(period,cycle),parts=[],missing=[],reasons={},missingKinds={};
 for(const model of [...new Set(models||[])]){
  const isTpm=model==='MiniMax'||model===MODEL_IDS.MiniMax;
  try{
   if(isTpm){const r=read().find(x=>x.id===idFor(clientId,model));if(!r)bad('未维护客户模型的MiniMax出账配置');parts.push(derive(r,period,cycle,scope))}
   else parts.push(deriveContract(contractGet(clientId,model),period,cycle,scope));
  }catch(e){missing.push(model);reasons[model]=e.message;missingKinds[model]=isTpm?'tpm':e.kind||'contract';}
 }
 return {parts:missing.length?[]:parts,missing,reasons,missingKinds};
}
window.BillingContracts=Object.freeze({list:()=>copy(CONTRACTS),get:contractGet,isBusyDate,holidayDates:()=>CONTRACT_CALENDAR_HOLIDAYS.slice(),dayWindows:(model,date)=>copy(dayWindows(model,date))});
window.BillingConfig=Object.freeze({list,get,getByModel,save,remove,find,maxClosedMonth,maxSettledDate,assertClosedMonth,periodBounds:dateScope,key:KEY});
})();
