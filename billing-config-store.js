// Shared synthetic configuration store; one customer + one model, independent of billing period.
// Prototype only; no production data, authentication, or backend persistence.
(function(){
'use strict';
const KEY='tokenhub-billing-config-v8-modelid',MODEL_IDS=Object.freeze({'示例模型 A':'DEMO-MODEL-A','示例模型 B':'DEMO-MODEL-B','示例模型 C':'DEMO-MODEL-C','MiniMax':'DEMO-MODEL-MINIMAX'}),MODELS=Object.keys(MODEL_IDS);
const copy=x=>JSON.parse(JSON.stringify(x));
const cycleOf=s=>s==='natural'?'calendar':s;
const idFor=(clientId,model)=>[clientId,MODEL_IDS[model]||model].map(encodeURIComponent).join('|');
const iso=d=>d.toISOString().slice(0,10);
const modelOf=p=>p.model||p.models?.[0];
const validDate=s=>typeof s==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(s)&&!isNaN(Date.parse(s+'T00:00:00Z'))&&iso(new Date(s+'T00:00:00Z'))===s;
const validStamp=s=>typeof s==='string'&&/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(s)&&validDate(s.slice(0,10))&&Number(s.slice(11,13))<24&&Number(s.slice(14,16))<60;
const minOf=s=>Number(s.slice(11,13))*60+Number(s.slice(14,16));
const slotOf=s=>s==='全时段'?'全天':s;
const slots=m=>m==='示例模型 A'?[['忙时',480,1440],['闲时',0,480]]:[['全天',0,1440]];
const bad=m=>{throw Error(m)};
function number(v,d,label,max=Infinity){
 if(v===null||v===undefined||String(v).trim()==='')bad(label+'不能为空。');
 const n=Number(v),scale=10**d,scaled=Math.round(n*scale);
 if(!Number.isFinite(n)||n<0||n>max||!Number.isSafeInteger(scaled)||Math.abs(n*scale-scaled)>1e-5)bad(label+'无效，必须为非负数且最多'+d+'位小数。');
 return n;
}
function price(values,label='三类单价'){
 if(!Array.isArray(values)||values.length!==3)bad(label+'必须填写三类非负单价。');
 return values.map(v=>number(v,6,label));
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
  if(kind==='price')values=price(v,label);
  else{
   if(!Array.isArray(v)||v.length!==1)bad(label+'第'+(i+1)+'段缺少数值。');
   values=[kind==='tpm'?tpm(v[0]):v[0]==='pending'?'pending':number(v[0],2,label,100)];
  }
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
 if(!client||!/^DEMO-\d+$/.test(client.id)||!/^示例客户/.test(client.name)||!MODELS.includes(model)||!['pay','tpm'].includes(mode)||p.models?.length>1||(model==='MiniMax')!==(mode==='tpm'))bad('请按客户实际计费模式逐模型保存演示配置。');
 if(!validStamp(formalStart))bad('请填写有效的转正时间。');
 const item={id:idFor(client.id,model),client:copy(client),model,modelId:MODEL_IDS[model],models:[model],mode,formalStart,updatedAt:updatedAt||p.updatedAt||new Date().toISOString(),status:p.status||'已保存'};
 if(mode==='pay'){
  if(p.prices!==undefined&&!Array.isArray(p.prices))bad('价格生效配置格式无效。');
  const keys=new Set();
  item.prices=(p.prices||[]).map(r=>{
   const segment=slotOf(r.segment||r.slot);
   if(r.model&&r.model!==model||!slots(model).some(([s])=>s===segment)||!validDate(r.effective))bad('模型计费时段或价格生效日期无效。');
   const k=segment+'|'+r.effective;if(keys.has(k))bad('同一时段、同一生效日不能重复配置。');keys.add(k);
   return {model,segment,effective:r.effective,price:price(r.price)};
  }).sort((a,b)=>a.segment.localeCompare(b.segment)||a.effective.localeCompare(b.effective));
  if(p.overrides)item.overrides=copy(p.overrides);
 }else{
  const ui=p.ui||{},source=ui.ranges||{},splitPrice=!!ui.splitPrice;
  let basePrice=[],priceRows=rangesOf(source.price,'price');
  if(Array.isArray(ui.basePrice)&&ui.basePrice.length&&ui.basePrice.some(v=>String(v??'').trim()!==''))basePrice=price(ui.basePrice,'三类折前单价');
  if(!splitPrice&&basePrice.length)priceRows=[{lo:formalStart.slice(0,10),hi:'',values:basePrice.slice()}];
  // Price is always stored as date segments even if the editor uses one base price.
  if(!splitPrice&&!basePrice.length&&priceRows.length===1)basePrice=priceRows[0].values.slice();
  item.ui={tpmRangeVersion:2,ranges:{tpm:migrateTpmRanges(source.tpm,ui),discount:rangesOf(source.discount,'discount'),price:priceRows},basePrice,splitPrice};
 }
 return item;
}
function seed(){
 const client={id:'DEMO-10001',name:'示例客户A'},formalStart='2026-11-03T00:00';
 return MODELS.map(model=>{
  const mode=model==='MiniMax'?'tpm':'pay',rec={client,model,mode,formalStart,status:'已保存'};
  if(mode==='pay'){
   const setups=model==='示例模型 A'?[['忙时',[2,.2,8]],['闲时',[1,.1,4]]]:[['全天',model==='示例模型 B'?[1.5,.15,6]:[2.2,.3,6.5]]];
   rec.prices=setups.map(([segment,price])=>({model,segment,price,effective:'2026-10-26'}));
  }else{
   rec.ui={tpmRangeVersion:2,ranges:{tpm:[{lo:'2026-11-03',hi:'2026-11-15',values:[32000]},{lo:'2026-11-15',hi:'2026-11-19',values:[48000]},{lo:'2026-11-19',hi:'2026-11-20',values:[0]},{lo:'2026-11-20',hi:'',values:[48000]}],discount:[{lo:'2026-11-03',hi:'2026-11-14',values:[80]},{lo:'2026-11-15',hi:'',values:[70]}],price:[{lo:'2026-11-03',hi:'',values:[2.4,.18,7.6]}]},basePrice:[2.4,.18,7.6],splitPrice:false};
  }
  return normalize(rec,'2026-12-01T00:00:00.000Z');
 });
}
function read(){
 let raw;try{raw=localStorage.getItem(KEY)}catch(e){bad('当前浏览器无法读取演示计费配置。')}
 if(raw===null){const data=seed();write(data);return data}
 let data;
 try{data=JSON.parse(raw);if(!Array.isArray(data)||new Set(data.map(r=>r.id)).size!==data.length)throw Error()}catch(e){bad('演示计费配置损坏，请联系运营重新配置。')}
 let changed=false;
 const migrated=data.map(r=>{
  if(r.mode!=='tpm'||r.ui?.tpmRangeVersion===2)return r;
  // Validate before writing anything; invalid legacy data remain untouched.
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
 const record=normalize(copy(payload),new Date().toISOString()),all=read(),i=all.findIndex(x=>x.id===record.id);
 if(i===-1)all.push(record);else all[i]=record;write(all);return copy(record);
}
function remove(id){const all=read(),next=all.filter(x=>x.id!==id);if(next.length===all.length)return false;write(next);return true}
function dateScope(period,cycle){
 if(!/^\d{4}-(0[1-9]|1[0-2])$/.test(period||'')||!['financial','calendar'].includes(cycle))bad('请选择有效账期。');
 const [y,m]=period.split('-').map(Number),fin=cycle==='financial';
 return {lo:iso(new Date(Date.UTC(y,fin?m-2:m-1,fin?26:1))),hi:iso(new Date(Date.UTC(y,fin?m-1:m,fin?25:0)))};
}
function derive(record,period,cycle,scope){
 const r=normalize(record),start=scope.lo+'T00:00',end=scope.hi+'T23:59',from=r.formalStart>start?r.formalStart:start;
 if(['待核对','待配置','未配置','未确认'].includes(r.status))bad('配置尚未确认');
 if(from>end)bad('本账期内尚未转正，无正式计费范围');
 const result={...r,period,cycle,from,end};delete result.overrides;
 const days=[];for(let day=new Date(from.slice(0,10)+'T00:00:00Z');iso(day)<=scope.hi;day.setUTCDate(day.getUTCDate()+1))days.push(iso(day));
 if(r.mode==='pay'){
  for(const day of days)for(const [segment,a,b] of slots(r.model)){
   if(day===from.slice(0,10)&&minOf(from)>=b)continue;
   if(!r.prices.some(p=>p.segment===segment&&p.effective<=day))bad(day+' '+segment+'缺少已生效价格');
  }
 }else{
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
 cycle=cycleOf(cycle);const scope=dateScope(period,cycle),all=read(),parts=[],missing=[],reasons={};
 for(const model of [...new Set(models||[])]){
  const r=all.find(x=>x.id===idFor(clientId,model));
  if(!r){missing.push(model);reasons[model]='未维护客户模型的计费配置';continue}
  try{parts.push(derive(r,period,cycle,scope))}catch(e){missing.push(model);reasons[model]=e.message}
 }
 return {parts,missing,reasons};
}
window.BillingConfig=Object.freeze({list,get,getByModel,save,remove,find,key:KEY});
})();
