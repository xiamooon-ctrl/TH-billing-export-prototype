// Parameter-driven internal billing demo. Usage is deterministic, fabricated data.
// Loaded after the existing operations workbook helpers, before the new UI code.
(function(){
'use strict';
const fail=m=>{throw Error(m)};
const iso=d=>d.toISOString().slice(0,10);
const dateOK=s=>typeof s==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(s)&&!isNaN(Date.parse(s+'T00:00:00Z'))&&iso(new Date(s+'T00:00:00Z'))===s;
function stamp(s){return typeof s==='string'&&/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(s)&&dateOK(s.slice(0,10))&&Number(s.slice(11,13))<24&&Number(s.slice(14,16))<60;}
function dateBounds(p){
 if(!/^\d{4}-(0[1-9]|1[0-2])$/.test(p.period||''))fail('请选择有效账单月份。');
 if(!['financial','calendar','natural'].includes(p.cycle))fail('请选择账期类型。');
 const [y,m]=p.period.split('-').map(Number),fin=p.cycle==='financial';
 return [iso(new Date(Date.UTC(y,fin?m-2:m-1,fin?26:1))),iso(new Date(Date.UTC(y,fin?m-1:m,fin?25:0)))];
}
function daysBetween(a,b){const days=[];for(let d=new Date(a+'T00:00:00Z');iso(d)<=b;d.setUTCDate(d.getUTCDate()+1))days.push(iso(d));return days}
const minute=s=>Number(s.slice(11,13))*60+Number(s.slice(14,16));
function interval(p){
 const [lo,hi]=dateBounds(p),start=lo+'T00:00',end=hi+'T23:59';
 if(!stamp(p.from)||!stamp(p.end))fail('请填写有效的正式计费起止时间。');
 if(p.end!==end)fail('结束时间必须为所选账期最后一天23:59。');
 return {lo,hi,start,end,from:p.from>start?p.from:start};
}
function decimal(value,digits,label,max=Infinity){
 if(value===null||value===undefined||String(value).trim()==='')fail(label+'不能为空。');
 const n=Number(value),scale=10**digits,scaled=Math.round(n*scale);
 if(!Number.isFinite(n)||n<0||n>max||!Number.isSafeInteger(scaled)||Math.abs(n*scale-scaled)>1e-5)fail(label+'必须为有效非负数，最多'+digits+'位小数。');
 return BigInt(scaled);
}
function price(v){if(!Array.isArray(v)||v.length!==3)fail('请完整填写三类单价。');return v.map((x,i)=>decimal(x,6,['未命中输入','缓存读取','输出'][i]+'单价'))}
function integer(v,label){if(v===null||v===undefined||String(v).trim()==='')fail(label+'不能为空，明确为零时请填写0。');const n=Number(v);if(!Number.isSafeInteger(n)||n<0||!Number.isSafeInteger(n*1440))fail(label+'必须为有效非负整数。');return n}
function slots(model){return model==='示例模型 A'?[['忙时',480,1440],['闲时',0,480]]:[['全天',0,1440]]}
function segment(s){return s==='全时段'?'全天':s}
function countUsage(p,model,date,slot,minutes,maxMinutes){
 // All usage numbers are fictional. Minute slicing simulates the system querying
 // only the intersection of the formal period and the configured daily slot.
 const seed=(p.client.id+'|'+model+'|'+date+'|'+slot).split('').reduce((v,c)=>(Math.imul(v,31)+c.charCodeAt(0))>>>0,0);
 // Fictional rows deliberately use integer multiples of 10,000 Tokens.
 // Full day/slot: 1, 2 or 3 million input + same output. The first partial
 // slot uses only its intersecting duration. Preserve cache/input=20% and
 // miss/cache/output proportions=40%/10%/50%, even in a partial-day example.
 const units=Math.max(1,Math.round((1+seed%3)*100*minutes/maxMinutes));
 // A reproducible empty actual-usage case, to show positive TPM cannot be priced.
 if(p.mode==='tpm'&&p.client.id==='DEMO-10004'&&date.slice(-2)==='13')return {input:0,cache:0,write:0,miss:0,output:0,total:0,calls:0};
 const input=units*10000,cache=units*2000,output=units*10000;
 return {input,cache,write:0,miss:input-cache,output,total:input+output,calls:units};
}
function checkClient(c){
 if(!c||!/^DEMO-[0-9]+$/.test(String(c.id))||!/^示例客户/.test(String(c.name)))fail('仅允许选择演示客户。');
}
function ordinary(p,scope){
 const models=p.models?.length?p.models:[p.model],items=[];
 if(!models.length||models.some(x=>!['示例模型 A','示例模型 B','示例模型 C'].includes(x))||new Set(models).size!==models.length)fail('请选择有效普通按量模型。');
 const useSlots=Array.isArray(p.days)&&!Array.isArray(p.prices);
 const prices=useSlots?[]:(p.prices||[]),keys=new Set();
 for(const r of prices){
  if(!models.includes(r.model)||!slots(r.model).some(([s])=>s===segment(r.segment||r.slot))||!dateOK(r.effective))fail('价格行模型、计费时段或生效日期无效。');
  const k=[r.model,segment(r.segment||r.slot),r.effective].join('|');
  if(keys.has(k))fail('同一模型、时段和生效日不能存在重复价档。');keys.add(k);price(r.price);
 }
 for(const model of models){
  const o=p.overrides?.[model];
  if(o&&!stamp(o))fail(model+' 转正时间无效。');
  const start=o?o:scope.from,from=start>scope.start?start:scope.start;
  if(from>scope.end)continue;
  for(const date of daysBetween(from.slice(0,10),scope.hi)){
   for(const [slot,a,b] of slots(model)){
    const lower=date===from.slice(0,10)?Math.max(a,minute(from)):a,mins=Math.max(0,b-lower);
    if(mins===0)continue;
    let r;
    if(useSlots){
     const hits=p.days.filter(d=>d.date===date).flatMap(d=>d.slots||[]).filter(x=>segment(x.slot||x.segment)===slot);
     if(hits.length!==1||Number(hits[0].minutes)!==mins)fail(model+' '+date+' '+slot+'缺少唯一有效时段配置。');
     r=hits[0];
    }else{
     r=prices.filter(x=>x.model===model&&segment(x.segment||x.slot)===slot&&x.effective<=date).sort((x,y)=>y.effective.localeCompare(x.effective))[0];
    }
    if(!r||!dateOK(r.effective)||r.effective>date)fail(model+' '+date+' '+slot+' 缺少已生效价格，不能出账。');
    const ps=price(r.price),u=countUsage(p,model,date,slot,mins,b-a);
    const weighted=BigInt(u.miss)*ps[0]+BigInt(u.cache)*ps[1]+BigInt(u.output)*ps[2];
    const raw=rational(weighted,10000000000n);
    const mi=['示例模型 A','示例模型 B','示例模型 C'].indexOf(model);
    items.push({...u,model,date,segment:slot,price:ps.map(x=>Number(x)/10000),raw,status:'已确认',region:'虚构地域'+(mi%2?'B':'A'),provider:'虚构厂商'+(mi%2?'B':'A'),priceKey:'演示按量-'+r.effective+'-'+slot,effective:r.effective+' 00:00'});
   }
  }
 }
 return {items,days:[],models};
}
function tpm(p,scope){
 const model=p.model||'MiniMax';
 if(model!=='MiniMax')fail('当前演示仅 MiniMax 使用 TPM 包模式。');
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
  const u=countUsage(p,model,date,'全天',minutes,1440),charge=t*1440;
  let raw=null,split=null,status='已确认',reason='';
  if(t===0){split=[0,0,0];raw=zeroRat}
  else if(!u.total){status='待核对';reason='演示：确认TPM为正但没有有效实际总Token，不能按比例分摊。'}
  else{
   split=[charge*u.miss/u.total,charge*u.cache/u.total,charge*u.output/u.total];
   const weighted=BigInt(u.miss)*ps[0]+BigInt(u.cache)*ps[1]+BigInt(u.output)*ps[2];
   raw=rational(BigInt(charge)*weighted*discount,BigInt(u.total)*100000000000000n);
  }
  if(discountPending){if(status==='已确认'){status='折扣待确认';reason='综合折扣尚未确认，正式费用待核对。'}else{status='折扣待确认 / 用量待核对';reason='综合折扣尚未确认；'+reason}}
  result.push({...u,model,date,tpm:t,charge,discountPending,discount:Number(discount),price:ps.map(x=>Number(x)/10000),split,raw,status,reason});
 }
 return {items:[],days:result,models:[model]};
}
function customerTpmTable(data){
 const rows=[['日期','成功调用次数','实际总输入 Token','实际缓存命中 Token','实际未命中输入 Token','实际输出 Token','实际总 Token','缓存命中率','当日计费 TPM','当日计费 Token','计费未命中输入','计费缓存命中','计费输出','未命中输入折前单价（元/百万 Token）','缓存读取折前单价（元/百万 Token）','输出折前单价（元/百万 Token）','综合折扣','当日费用（元）']];
 for(const [i,r] of data.days.entries()){
  const n=i+2,splitF=(key,amount)=>r.split?fx('IF(I'+n+'=0,0,J'+n+'*'+key+n+'/G'+n+')',amount,Number.isInteger(amount)?0:4):null;
  rows.push([r.date,r.calls,r.input,r.cache,fx('C'+n+'-D'+n,r.miss),r.output,fx('C'+n+'+F'+n,r.total),r.input?fx('D'+n+'/C'+n,r.cache/r.input,3):null,r.tpm,r.charge===null?null:fx('I'+n+'*1440',r.charge),splitF('E',r.split?.[0]),splitF('D',r.split?.[1]),splitF('F',r.split?.[2]),...r.price.map(p=>num(p/100,0)),num(r.discount/10000,3),fx('IF(I'+n+'=0,0,(K'+n+'*N'+n+'+L'+n+'*O'+n+'+M'+n+'*P'+n+')*Q'+n+'/1000000)',rawYuan(r.raw),2)]);
 }
 return {name:'MiniMax日计费',rows,widths:[17,17,21,23,23,21,20,15,20,21,24,23,22,36,36,32,17,23]};
}
function makeParamBill(payload,internal=true){
 const ps=Array.isArray(payload)?payload:[payload];
 if(!ps.length||ps.some(p=>!p))fail('缺少出账配置。');
 const base=ps[0],items=[],days=[],models=[],ranges=[];
 for(const p of ps){
  checkClient(p.client);
  if(!internal&&['待核对','待配置','未配置','未确认'].includes(p.status))fail('所选计费配置尚未确认，请联系商务对接人。');
  if(p.client.id!==base.client.id||p.period!==base.period||p.cycle!==base.cycle)fail('同一账单仅允许同一客户、同一账期。');
  const scope=interval(p);
  const part=p.mode==='pay'?ordinary(p,scope):p.mode==='tpm'?tpm(p,scope):fail('计费模式无效。');
  if(part.models.some(m=>models.includes(m)))fail('同一模型不得重复出账。');
  items.push(...part.items);days.push(...part.days);models.push(...part.models);ranges.push(p.mode==='pay'&&p.overrides?part.models.map(m=>m+'：'+(p.overrides[m]&&p.overrides[m]>scope.start?p.overrides[m]:p.overrides[m]?scope.start:scope.from)).join('；'):(p.mode==='tpm'?'MiniMax：':'普通按量：')+scope.from);
 }
 if(!items.length&&!days.length)fail('本账期没有有效正式计费用量。');
 const records=[...items,...days],valid=records.filter(r=>(r.status==='已确认'||!internal&&r.status==='折扣待确认')&&r.raw),pending=records.filter(r=>r.status!=='已确认'),pendingDiscount=days.filter(r=>r.discountPending),pendingUsage=pending.filter(r=>r.status!=='折扣待确认'),data={items,days};
 if(!internal&&pendingUsage.length)fail('所选账期存在待核对用量或费用，暂不可导出，请联系商务对接人。');
 const parts=[{sheet:'普通按量',column:internal?'R':'N',count:items.length},{sheet:'MiniMax日计费',column:'R',count:days.length}];
 const [lo,hi]=dateBounds(base),summary=[
 [internal?'运营内部核对账单（虚构演示）':'客户参考账单（虚构演示）'],['客户名称',base.client.name],['租户ID',base.client.id],['账单月份',base.period],['币种','CNY'],['生成时间',new Date().toISOString()],
 ['账单金额合计（元）',valid.length?fx(amountExpression(parts),roundYuan(sumRat(valid.map(r=>r.raw))),1):null],
 ['账期类型',base.cycle==='financial'?'财务月（上月26日至本月25日）':'自然月'],['账期范围',lo+' 00:00 至 '+hi+' 23:59（上海时间）'],['实际计费起点',ranges.join('；')],['模型筛选',models.join('、')],
 ['合计说明','普通按量按实际结算净价，不重复计费缓存写入；每日/时段原始金额先汇总，最后按分舍入。'],
 ['数据说明','本账单客户、用量、单价、TPM及折扣均为虚构演示；系统取数仅计正式生效后范围；整数示例数据便于手工核验。'],
 internal?['内部用途','仅供内部使用，勿直接对客发放']:['结算声明','账单数据仅供参考，实际费用以最终商务对接确认的结算口径为准']
 ];
 if(days.length)summary.push(['TPM包说明','计费 Token=确认 TPM×1440；按实际用量占比分摊；折前价×综合折扣，仅应用一次。首日实际用量仅统计转正以后，支付按当日确认 TPM×1440；不足整日的TPM规则待确认。']);
 if(pendingDiscount.length)summary.push(['折扣说明',internal?'以下日期综合折扣待确认，费用留空、不计入已确认合计：'+pendingDiscount.map(r=>r.date).join('、'):'以下日期综合折扣尚未确认，暂按100%（不打折）计算参考金额，最终费用以商务确认的结算口径为准：'+pendingDiscount.map(r=>r.date).join('、')]);
 if(internal&&pending.length)summary.push(['未完成计价说明','有 '+pending.length+' 项费用待核对，金额留空、不计合计；'+pending.map(r=>r.date+'（'+r.reason+'）').join('；')]);
 const sheets=[{name:'账单摘要',rows:summary,widths:[26,125]},payTable(base.period,base.client,data,internal)];
 if(days.length)sheets.push(internal?tpmTable(base.period,base.client,data,true):customerTpmTable(data));
 return xlsx(sheets);
}
window.makeParamBill=makeParamBill;
})();
