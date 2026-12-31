// Parameter-driven internal billing demo. Usage is deterministic, fabricated data.
// Loaded after the existing operations workbook helpers, before the new UI code.
(function(){
'use strict';
const fail=(m,model,kind)=>{const e=Error(m);if(model)e.model=model;if(kind)e.kind=kind;throw e};
const iso=d=>d.toISOString().slice(0,10);
const dateOK=s=>typeof s==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(s)&&!isNaN(Date.parse(s+'T00:00:00Z'))&&iso(new Date(s+'T00:00:00Z'))===s;
function stamp(s){return typeof s==='string'&&/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(s)&&dateOK(s.slice(0,10))&&Number(s.slice(11,13))<24&&Number(s.slice(14,16))<60;}
function dateBounds(p){
 const {lo,hi}=window.BillingConfig.periodBounds(p.period,p.cycle);
 return [lo,hi];
}
function daysBetween(a,b){const days=[];for(let d=new Date(a+'T00:00:00Z');iso(d)<=b;d.setUTCDate(d.getUTCDate()+1))days.push(iso(d));return days}
const minute=s=>Number(s.slice(11,13))*60+Number(s.slice(14,16));
function interval(p){
 const [lo,hi]=dateBounds(p),start=lo+'T00:00',end=hi+'T23:59';
 if(!stamp(p.from)||!stamp(p.end))fail('请填写有效的正式计费起止时间。');
 if(p.mode==='pay'){if(p.end>end||p.end.slice(11)!=='23:59'||p.end<start)fail('普通按量结束时间必须位于所选账期有效合同范围。')}else if(p.end!==end)fail('结束时间必须为所选账期最后一天23:59。');
 return {lo,hi,start,end:p.mode==='pay'?p.end:end,from:p.from>start?p.from:start};
}
function decimal(value,digits,label,max=Infinity){
 if(value===null||value===undefined||String(value).trim()==='')fail(label+'不能为空。');
 if(typeof value!=='number'&&(typeof value!=='string'||!/^[-+]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][-+]?\d+)?$/.test(value.trim())))fail(label+'必须为有效数值。');
 const n=Number(value),scale=10**digits,scaled=Math.round(n*scale);
 if(!Number.isFinite(n)||n<0||n>max||!Number.isSafeInteger(scaled)||Math.abs(n*scale-scaled)>1e-5)fail(label+'必须为有效非负数，最多'+digits+'位小数。');
 return BigInt(scaled);
}
function price(v){if(!Array.isArray(v)||v.length!==3)fail('请完整填写三类单价。');return v.map((x,i)=>decimal(x,6,['未命中输入','缓存读取','输出'][i]+'单价'))}
function integer(v,label){if(v===null||v===undefined||String(v).trim()==='')fail(label+'不能为空，明确为零时请填写0。');if(typeof v!=='number'&&(typeof v!=='string'||!/^[-+]?\d+$/.test(v.trim())))fail(label+'必须为有效非负整数。');const n=Number(v);if(!Number.isSafeInteger(n)||n<0||!Number.isSafeInteger(n*1440))fail(label+'必须为有效非负整数。');return n}
function countUsage(p,model,date,slot,minutes,maxMinutes){
 // All usage numbers are fictional. Minute slicing simulates the system querying
 // only the intersection of the formal period and the configured daily slot.
 const seed=(p.client.id+'|'+model+'|'+date+'|'+slot).split('').reduce((v,c)=>(Math.imul(v,31)+c.charCodeAt(0))>>>0,0);
 // Fictional rows deliberately use integer multiples of 10,000 Tokens.
 // Full day/slot: 1, 2 or 3 million input + same output. The first partial
 // slot uses only its intersecting duration. Preserve cache/input=20% and
 // miss/cache/output proportions=40%/10%/50%, even in a partial-day example.
 const units=Math.max(1,Math.round((1+seed%3)*100*minutes/maxMinutes));
 // A reproducible confirmed zero-actual-usage day (distinct from missing data).
 if(p.mode==='tpm'&&(p.client.id==='DEMO-10004'&&date.slice(-2)==='13'||p.client.id==='DEMO-10001'&&date==='2026-12-13'))return {input:0,cache:0,write:0,miss:0,output:0,total:0,calls:0};
 const input=units*10000,cache=units*2000,output=units*10000;
 return {input,cache,write:0,miss:input-cache,output,total:input+output,calls:units,imageInput:units,imageOutputHigh:Math.max(1,Math.round(units/4)),imageOutputStd:Math.max(1,Math.round(units/2)),videoOutputSeconds:units*5};
}
function checkClient(c){
 if(!c||!/^DEMO-[0-9]+$/.test(String(c.id))||!/^示例客户/.test(String(c.name)))fail('仅允许选择演示客户。');
}
function stable(v){
 if(Array.isArray(v))return v.map(stable);
 if(v&&typeof v==='object')return Object.fromEntries(Object.keys(v).sort().map(k=>[k,stable(v[k])]));
 return v;
}
function canonicalPart(p,scope){
 const model=p.model,result=window.BillingConfig.find(p.client.id,[model],p.period,p.cycle);
 if(result.missing.length)fail(model+' '+result.reasons[model],model,result.missingKinds[model]);
 const c=result.parts[0],kind=p.mode==='tpm'?'tpm':'contract';
 if(!c||c.mode!==p.mode||p.from!==c.from||scope.from!==c.from||scope.end!==c.end)fail(model+' 正式计费时间或计费方式与当前有效配置不一致，请重新选择后导出。',model,kind);
 // Revalidate the whole selected interval against canonical sources before
 // building any workbook. Never accept missing or tampered date parameters.
 if(!Array.isArray(p.days))fail(model+' '+c.from.slice(0,10)+' 缺少每日计费参数。',model,kind);
 const supplied=new Map(p.days.map(d=>[d?.date,d]));
 for(const d of c.days){
  const got=supplied.get(d.date);
  if(!got)fail(model+' '+d.date+' 缺少每日计费参数。',model,kind);
  if(JSON.stringify(stable(got))!==JSON.stringify(stable(d))){
   if(p.mode==='tpm'){
    const blank=v=>v===null||v===undefined||typeof v==='boolean'||String(v).trim()==='';
    if(blank(got.final))fail(model+' '+d.date+' 缺少计费TPM。',model,'tpm');
    if(!Array.isArray(got.price)||got.price.length!==3||got.price.some(blank)){
     const missing=['未命中输入','缓存读取','输出'].filter((x,i)=>blank(got.price?.[i]));
     fail(model+' '+d.date+' 缺少折前单价'+(missing.length?'（'+missing.join('、')+'）':'')+'。',model,'tpm');
    }
    if(blank(got.discount))fail(model+' '+d.date+' 缺少综合折扣。',model,'tpm');
   }
   fail(model+' '+d.date+' 每日计费项或价格、参数与当前有效来源不一致，请重新导出。',model,p.mode==='tpm'?'tpm':'price');
  }
 }
 if(supplied.size!==c.days.length||p.days.length!==c.days.length)fail(model+' 每日计费参数存在重复或不在所选账期的日期。',model,kind);
 return c;
}
function validateTpmUsage(u,model,date){
 const fields=[['input','实际总输入Token'],['cache','实际缓存读取Token'],['miss','实际未命中输入Token'],['output','实际输出Token'],['total','实际总Token'],['calls','成功调用次数']];
 for(const [key,label] of fields)if(!Number.isSafeInteger(u?.[key])||u[key]<0)fail(model+' '+date+' 缺少有效'+label+'。',model,'usage');
 if(u.cache>u.input||u.miss!==u.input-u.cache||u.total!==u.input+u.output)fail(model+' '+date+' 实际Token用量不一致，无法按比例分摊。',model,'usage');
}
function ordinary(p,scope){
 if(p.source!=='contract'||!p.model||!['示例模型 A','示例模型 B','示例模型 C'].includes(p.model))fail('普通按量必须通过有效合同和历史价格来源出账，不接受手工单价。');
 const c=canonicalPart(p,scope),model=c.model,items=[];
 const quantityFields={'未命中输入Token':['miss','Token'],'缓存读取Token':['cache','Token'],'输出Token':['output','Token'],'图片输入':['imageInput','张'],'图片输出（高清）':['imageOutputHigh','张'],'图片输出（标清）':['imageOutputStd','张'],'视频输出':['videoOutputSeconds','秒']};
 for(const {date,slots} of c.days){
  for(const slot of slots){
   const u=countUsage(c,model,date,slot.slot,slot.minutes,slot.fullMinutes),mi=['示例模型 A','示例模型 B','示例模型 C'].indexOf(model);
   for(const r of slot.items){
    const spec=quantityFields[r.billingItem],quantity=spec?u?.[spec[0]]:undefined;
    if(!spec||r.quantityUnit!==spec[1]||!Number.isSafeInteger(r.unitSize)||r.unitSize<=0)fail(model+' '+date+' '+r.billingItem+' 计费项或结算单位无效。',model,'price');
    if(!Number.isSafeInteger(quantity)||quantity<0)fail(model+' '+date+' '+slot.slot+' '+r.billingItem+' 缺少有效用量。',model,'usage');
    const scaled=decimal(r.price,12,'最终合同单价'),raw=rational(BigInt(quantity)*scaled,BigInt(r.unitSize)*10000000000n);
    items.push({date,model,segment:slot.slot,billingItem:r.billingItem,quantity,quantityUnit:r.quantityUnit,unit:r.unit,unitSize:r.unitSize,price:Number(scaled)/1000000000000,raw,status:'已确认',region:'虚构地域'+(mi%2?'B':'A'),provider:'虚构厂商'+(mi%2?'B':'A'),priceKey:r.contractId+' / '+r.version,version:r.version,versionState:r.versionState,effective:r.effective,end:r.end});
   }
  }
 }
 return {items,days:[],models:[model]};
}
function tpm(p,scope){
 const model=p.model||'MiniMax';
 if(model!=='MiniMax')fail('当前演示仅 MiniMax 使用 TPM 包模式。');
 p=canonicalPart(p,scope);
 if(scope.from>scope.end)fail('本账期无正式计费日期。');
 const expected=daysBetween(scope.from.slice(0,10),scope.hi),map=new Map(),result=[];
 if(!Array.isArray(p.days))fail('请填写每日计费TPM、价格和综合折扣。');
 for(const d of p.days){
  if(!expected.includes(d.date)||map.has(d.date))fail('TPM日期重复或不在计费范围。');
  map.set(d.date,d);
 }
 for(const date of expected){
  const d=map.get(date);if(!d)fail(date+' 缺少每日TPM、价格及综合折扣。');
  const ps=price(d.price),t=integer(d.final,date+' 计费TPM'),discount=decimal(d.discount,2,date+' 综合折扣',100),discountPending=d.discountPending===true;
  if(discountPending&&discount!==10000n)fail(date+' 待确认折扣的对客参考值必须为100%。');
  const minutes=date===scope.from.slice(0,10)?1440-minute(scope.from):1440;
  const u=countUsage(p,model,date,'全天',minutes,1440);
  validateTpmUsage(u,model,date);
  // The configured TPM still exposes the theoretical daily package quantity.
  // If actual usage is confirmed all-zero, effective billable tokens are zero.
  const theoreticalCharge=t*1440,charge=u.total===0?0:theoreticalCharge;
  let raw=null,split=null,status='已确认',reason='';
  if(charge===0){split=[0,0,0];raw=zeroRat}
  else{
   split=[charge*u.miss/u.total,charge*u.cache/u.total,charge*u.output/u.total];
   const weighted=BigInt(u.miss)*ps[0]+BigInt(u.cache)*ps[1]+BigInt(u.output)*ps[2];
   raw=rational(BigInt(charge)*weighted*discount,BigInt(u.total)*100000000000000n);
  }
  if(discountPending){status='折扣待确认';reason='综合折扣尚未确认，正式费用待核对。'}
  result.push({...u,model,date,tpm:t,theoreticalCharge,charge,discountPending,discount:Number(discount),price:ps.map(x=>Number(x)/10000),split,raw,status,reason});
 }
 return {items:[],days:result,models:[model]};
}
function customerTpmTable(data){
 const rows=[['日期','成功调用次数','实际总输入 Token','实际缓存命中 Token','实际未命中输入 Token','实际输出 Token','实际总 Token','缓存命中率','当日计费 TPM','当日计费 Token','计费未命中输入','计费缓存命中','计费输出','未命中输入折前单价（元/百万 Token）','缓存读取折前单价（元/百万 Token）','输出折前单价（元/百万 Token）','综合折扣','当日费用（元）']];
 for(const [i,r] of data.days.entries()){
  const n=i+2,splitF=(key,amount)=>r.split?fx('IF(J'+n+'=0,0,J'+n+'*'+key+n+'/G'+n+')',amount,Number.isInteger(amount)?0:4):null;
  rows.push([r.date,r.calls,r.input,r.cache,fx('C'+n+'-D'+n,r.miss),r.output,fx('C'+n+'+F'+n,r.total),r.input?fx('D'+n+'/C'+n,r.cache/r.input,3):null,r.tpm,r.charge===null?null:fx('IF(G'+n+'=0,0,I'+n+'*1440)',r.charge),splitF('E',r.split?.[0]),splitF('D',r.split?.[1]),splitF('F',r.split?.[2]),...r.price.map(p=>num(p/100,0)),num(r.discount/10000,3),fx('IF(J'+n+'=0,0,(K'+n+'*N'+n+'+L'+n+'*O'+n+'+M'+n+'*P'+n+')*Q'+n+'/1000000)',rawYuan(r.raw),2)]);
 }
 return {name:'MiniMax日计费',rows,widths:[17,17,21,23,23,21,20,15,20,21,24,23,22,36,36,32,17,23]};
}
function makeParamBill(payload,internal=true){
 const ps=Array.isArray(payload)?payload:[payload];
 if(!ps.length||ps.some(p=>!p))fail('缺少出账配置。');
 const base=ps[0],items=[],days=[],models=[],ranges=[];
 window.BillingConfig.assertClosedMonth(base.period,base.cycle);
 for(const p of ps){
  try{checkClient(p.client);
  if(['待核对','待配置','未配置','未确认'].includes(p.status))fail('所选计费配置尚未确认，请联系商务对接人。');
  if(p.client.id!==base.client.id||p.period!==base.period||p.cycle!==base.cycle)fail('同一账单仅允许同一客户、同一账期。');
  const scope=interval(p);
  const part=p.mode==='pay'?ordinary(p,scope):p.mode==='tpm'?tpm(p,scope):fail('计费模式无效。');
  if(part.models.some(m=>models.includes(m)))fail('同一模型不得重复出账。');
  items.push(...part.items);days.push(...part.days);models.push(...part.models);ranges.push(p.model+'：'+scope.from+' 至 '+scope.end);
  }catch(e){if(!e.model)e.model=p.model;if(!e.kind)e.kind=p.mode==='tpm'?'tpm':'contract';throw e}
 }
 if(!items.length&&!days.length)fail('本账期没有有效正式计费用量。');
 const records=[...items,...days],valid=records.filter(r=>(r.status==='已确认'||!internal&&r.status==='折扣待确认')&&r.raw),pending=records.filter(r=>r.status!=='已确认'),pendingDiscount=days.filter(r=>r.discountPending),pendingUsage=pending.filter(r=>r.status!=='折扣待确认'),data={items,days};
 if(pendingUsage.length){const r=pendingUsage[0];fail(r.model+' '+r.date+' '+(r.reason||'存在待核对用量或费用')+'，本次账单不能导出。',r.model,'usage')}
 const parts=[{sheet:'普通按量',column:internal?'L':'H',count:items.length},{sheet:'MiniMax日计费',column:'R',count:days.length}];
 const [lo,hi]=dateBounds(base),summary=[
 [internal?'运营内部核对账单':'客户参考账单'],['客户名称',base.client.name],['租户ID',base.client.id],['币种','CNY'],['生成时间',new Date().toISOString()],
 ['账单金额合计',valid.length?fx(amountExpression(parts),roundYuan(sumRat(valid.map(r=>r.raw))),1):null],
 ['账期类型',base.cycle==='custom'?'自定义时间范围（按日，含开始及结束日）':base.cycle==='financial'?'财务月（上月26日至本月25日）':'自然月'],['账期范围',lo+' 00:00 至 '+hi+' 23:59（上海时间）'],['实际计费范围',ranges.join('；')],['模型筛选',models.join('、')],
 internal?['内部用途','仅供内部使用，勿直接对客发放']:['结算声明','账单数据仅供参考，实际费用以最终商务对接确认的结算口径为准']
 ];
 if(internal&&pendingDiscount.length)summary.push(['折扣说明','MiniMax折扣未录入完全，暂按 100% 参考']);
 const sheets=[{name:'账单摘要',rows:summary,widths:[26,125]},payTable(base.period,base.client,data,internal)];
 if(days.length)sheets.push(internal?tpmTable(base.period,base.client,data,true):customerTpmTable(data));
 return xlsx(sheets);
}
window.makeParamBill=makeParamBill;
})();
