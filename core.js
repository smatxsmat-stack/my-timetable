(function(root){
'use strict';
const DAYS=['all','weekday','saturday','holiday','weekend'];
function minutes(t){return Number(t.slice(0,2))*60+Number(t.slice(3));}
function validTime(t){return /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(t);}
function japanNow(now=new Date()){const p=Object.fromEntries(new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Tokyo',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).formatToParts(now).map(x=>[x.type,x.value]));return {date:`${p.year}-${p.month}-${p.day}`,time:`${p.hour}:${p.minute}`};}
function dayKind(date,calendar){if(!/^\d{4}-\d{2}-\d{2}$/.test(date)||date<calendar.validFrom||date>calendar.validThrough)return 'unknown';if(calendar.days[date])return 'holiday';const d=new Date(date+'T12:00:00+09:00').getUTCDay();return d===0?'holiday':d===6?'saturday':'weekday';}
function routeDay(route,date,kind){const md=date.slice(5);if(route.busSpecialCalendar){if(md==='01-01')return 'closed';if(md>='12-29'||md<='01-03'||(md>='08-13'&&md<='08-16'))return kind==='saturday'?'saturday':kind==='unknown'?'unknown':'holiday';}return kind;}
function operates(trip,route,date,kind){const d=routeDay(route,date,kind);if(['unknown','closed'].includes(d))return false;if(trip[2]==='weekday'&&(route.weekdayExcludedMonthDays||[]).includes(date.slice(5)))return false;return trip[2]==='all'||trip[2]===d||(trip[2]==='weekend'&&['holiday','saturday'].includes(d));}
function tripOrigin(key,r,t){if(r.type!=='bus')return r.from;if(key==='sansai_gondo_bus')return t[4]||'三才駅付近';return '権堂バス停';}
function trips(db,{origin='all',direction='all',date,time,kind,extras={}}){let list=[];for(const [key,r]of Object.entries(db.routes)){if(direction==='go'&&!['sansai_nagano','asahi_gondo','sansai_gondo_bus'].includes(key))continue;if(direction==='back'&&!['nagano_sansai','gondo_asahi','gondo_sansai_bus'].includes(key))continue;for(const [i,t]of [...r.times,...(extras[key]||[])].entries()){const from=tripOrigin(key,r,t);if(origin!=='all'&&origin!==from)continue;if(operates(t,r,date,kind)&&minutes(t[0])>=minutes(time))list.push({key,route:r,trip:t,from,custom:i>=r.times.length});}}return list.sort((a,b)=>minutes(a.trip[0])-minutes(b.trip[0])||a.key.localeCompare(b.key));}
function parseExtras(s){return s.split(/\r?\n/).filter(x=>x.trim()).map(line=>{const t=line.split(',').map(x=>x.trim());if(t.length<2||t.length>5||!t.slice(0,2).every(validTime)||minutes(t[1])<=minutes(t[0]))throw Error('発着時刻を HH:MM で入力し、到着を出発より後にしてください。');t[2]=t[2]||'all';if(!DAYS.includes(t[2]))throw Error('曜日は all / weekday / saturday / holiday / weekend です。');return t;});}
function validData(d){return d?.schemaVersion===3&&d.routes&&Object.keys(d.routes).length===6&&Object.values(d.routes).every(r=>Array.isArray(r.times)&&r.times.length>0&&r.times.every(t=>Array.isArray(t)&&t.slice(0,2).every(validTime)&&DAYS.includes(t[2])));}
// Fare records are independent of the preserved timetable rows.
function fareFor(fares,key,t,date,custom=false){
 const id=key.endsWith('_bus')?'bus'+t[3]:['sansai_nagano','nagano_sansai'].includes(key)?'shinano':['gondo_nagano','nagano_gondo'].includes(key)?'nagaden_short':'nagaden';
 const f=fares?.groups?.[id];
 if(custom||!f||f.status!=='verified'||date<f.validFrom)return '大人運賃：未確認';
 if(key.endsWith('_bus')&&t[4]!=='三才駅前')return '大人運賃：未確認（県道停留所）';
 if(!Number.isInteger(f.cash)||f.cash<=0)return '大人運賃：未確認';
 if(id==='shinano')return `大人 きっぷ ${f.cash}円 / IC ${Number.isInteger(f.ic)?f.ic+'円':'未確認'}`;
 if(id==='nagaden'||id==='nagaden_short'){
  if(t[3]&&!['A特急','B特急'].includes(t[3]))return '大人運賃：未確認（種別要確認）';
  if(['A特急','B特急'].includes(t[3]))return Number.isInteger(f.express)?`大人 ${f.cash+f.express}円（普通${f.cash}円＋特急${f.express}円）`:'大人 特急料金：未確認';
  return `大人 普通 ${f.cash}円（IC直接乗車不可）`;
 }
 return `大人 現金 ${f.cash}円 / IC 未確認`;
}
// Always use today's actual JST calendar, independent of the search controls.
// Custom/temporary departures and the next day's service are deliberately excluded.
function lastServices(db,calendar,approved,now=japanNow()){
 const kind=dayKind(now.date,calendar),out=[];
 for(const [key,r]of Object.entries(db.routes)){
  const isBus=r.type==='bus',proof=approved?.rail?.[key];
  const source=isBus?r.times:(proof?.times||[]);
  const groups=isBus?[...new Map(r.times.map(t=>[`${t[3]}|${t[4]}`,[t[3],t[4]]])).values()]:[['','']];
  for(const [line,stop]of groups){
   const from=isBus?(key==='sansai_gondo_bus'?stop:'権堂バス停'):r.from;
   const to=isBus?(key==='sansai_gondo_bus'?'権堂バス停':stop):r.to;
   const entry={key,label:isBus?`長電バス ${line}系統`:r.label,from,to,time:null,state:'unknown'};
   const verified=r.status==='verified'&&now.date>=r.validFrom&&(isBus||(proof?.verified===true&&now.date>=proof.validFrom));
   if(verified&&kind!=='unknown'){
    const eligible=source.filter(t=>(!isBus||(t[3]===line&&t[4]===stop))&&operates(t,r,now.date,kind));
    const last=eligible.sort((a,b)=>minutes(b[0])-minutes(a[0]))[0];
    if(!last)entry.state='no_service';
    else{entry.time=last[0];entry.state=minutes(now.time)>minutes(last[0])?'ended':minutes(now.time)===minutes(last[0])?'departing':'upcoming';}
   }
   out.push(entry);
  }
 }
 return out;
}
// Connection segments are separately audited; the original six routes stay intact.
const CONNECTIONS=[['gondo_nagano_sansai','gondo_nagano','nagano_sansai','back'],['sansai_nagano_gondo','sansai_nagano','nagano_gondo','go']];
function validConnections(c){return c?.schemaVersion===1&&c.policy?.minimumMinutes===20&&['sansai_nagano','nagano_sansai','gondo_nagano','nagano_gondo'].every(k=>{const r=c.segments?.[k];return r&&typeof r.from==='string'&&typeof r.to==='string'&&Array.isArray(r.times)&&r.times.length>0&&r.times.every(t=>Array.isArray(t)&&t.slice(0,2).every(validTime)&&minutes(t[1])>minutes(t[0])&&DAYS.includes(t[2])&&(!t[3]||['A特急','B特急'].includes(t[3])));});}
function segmentReady(r,date){return r?.status==='verified'&&date>=r.validFrom;}
function originMatches(origin,from){return origin==='all'||origin===from||(origin==='権堂駅'&&from==='権堂バス停')||(origin==='三才駅'&&['三才駅前','三才駅(県道)'].includes(from));}
function connectionTrips(c,{origin='all',direction='all',date,time,kind}){
 if(!validConnections(c)||c.policy.status!=='verified'||kind==='unknown')return [];
 const out=[];
 for(const [key,first,second,dir]of CONNECTIONS){
  const a=c.segments[first],b=c.segments[second];
  if(!segmentReady(a,date)||!segmentReady(b,date)||!originMatches(origin,a.from)||(direction!=='all'&&direction!==dir))continue;
  const onward=b.times.filter(t=>operates(t,b,date,kind)).sort((x,y)=>minutes(x[1])-minutes(y[1])||minutes(x[0])-minutes(y[0]));
  for(const t of a.times){
   if(!operates(t,a,date,kind)||minutes(t[0])<minutes(time))continue;
   // Same service date, earliest arrival for each first train. Never wrap to tomorrow.
   const u=onward.find(u=>minutes(u[0])-minutes(t[1])>=c.policy.minimumMinutes);
   if(!u)continue;
   out.push({key,from:a.from,route:{label:'長野乗換 · 長野電鉄＋北しなの線',from:a.from,to:b.to,type:'connection',status:'verified',validFrom:a.validFrom>b.validFrom?a.validFrom:b.validFrom},trip:[t[0],u[1],'all'],legs:[{key:first,trip:t},{key:second,trip:u}],wait:minutes(u[0])-minutes(t[1]),custom:false});
  }
 }
 return out.sort((a,b)=>minutes(a.trip[0])-minutes(b.trip[0]));
}
function searchTrips(db,c,options){
 const rows=trips(db,{...options,origin:'all'}).filter(x=>originMatches(options.origin||'all',x.from));
 if(validConnections(c))for(const [key,dir]of [['gondo_nagano','back'],['nagano_gondo','back']]){
  const r=c.segments[key];
  if(!segmentReady(r,options.date)||!originMatches(options.origin||'all',r.from)||(options.direction!=='all'&&options.direction!==undefined&&options.direction!==dir))continue;
  for(const t of r.times)if(operates(t,r,options.date,options.kind)&&minutes(t[0])>=minutes(options.time))rows.push({key,route:r,trip:t,from:r.from,custom:false});
 }
 return [...rows,...connectionTrips(c,options)].sort((a,b)=>minutes(a.trip[0])-minutes(b.trip[0])||a.key.localeCompare(b.key));
}
function connectionFare(fares,row,date){
 const a=fares?.groups?.shinano,b=fares?.groups?.nagaden_short;
 if(![a,b].every(f=>f?.status==='verified'&&date>=f.validFrom&&Number.isInteger(f.cash)))return '大人運賃：未確認';
 const train=row.legs.find(l=>['gondo_nagano','nagano_gondo'].includes(l.key))?.trip;
 if(!train||train[3]&&!['A特急','B特急'].includes(train[3]))return '大人運賃：未確認';
 const surcharge=train[3]?b.express:0;
 if(!Number.isInteger(surcharge))return '大人 特急料金：未確認';
 return `大人 合計 ${a.cash+b.cash+surcharge}円（北しなの${a.cash}円＋長電${b.cash}円${surcharge?`＋特急自由席${surcharge}円`:''}） / 北しなののみIC：${Number.isInteger(a.ic)?a.ic+b.cash+surcharge+'円':'未確認'}（長電はきっぷ）`;
}
function lastConnections(c,calendar,now=japanNow()){
 const kind=dayKind(now.date,calendar),valid=validConnections(c),out=[];
 const rows=connectionTrips(c,{date:now.date,time:'00:00',kind});
 for(const [key,first,second]of CONNECTIONS){
  const a=c?.segments?.[first],b=c?.segments?.[second];
  const entry={key,label:'長野乗換・最終接続',from:a?.from|| (first==='gondo_nagano'?'権堂駅':'三才駅'),to:b?.to||(second==='nagano_sansai'?'三才駅':'権堂駅'),time:null,state:'unknown'};
  if(valid&&c.policy.status==='verified'&&kind!=='unknown'&&segmentReady(a,now.date)&&segmentReady(b,now.date)){
   const last=rows.filter(x=>x.key===key).at(-1);
   if(!last)entry.state='no_service';
   else{entry.time=last.trip[0];entry.arrival=last.trip[1];entry.changeArrival=last.legs[0].trip[1];entry.changeDeparture=last.legs[1].trip[0];entry.state=minutes(now.time)>minutes(entry.time)?'ended':now.time===entry.time?'departing':'upcoming';}
  }
  out.push(entry);
 }
 for(const key of ['gondo_nagano','nagano_gondo']){
  const r=c?.segments?.[key];if(!r)continue;
  const entry={key,label:r.label,from:r.from,to:r.to,time:null,state:'unknown'};
  if(valid&&segmentReady(r,now.date)&&kind!=='unknown'){
   const last=r.times.filter(t=>operates(t,r,now.date,kind)).sort((a,b)=>minutes(b[0])-minutes(a[0]))[0];
   if(!last)entry.state='no_service';else{entry.time=last[0];entry.state=minutes(now.time)>minutes(last[0])?'ended':now.time===last[0]?'departing':'upcoming';}
  }out.push(entry);
 }
 return out;
}

const api={validConnections,searchTrips,connectionTrips,connectionFare,lastConnections,fareFor,lastServices,minutes,validTime,japanNow,dayKind,routeDay,operates,trips,parseExtras,validData};if(typeof module!=='undefined')module.exports=api;else root.Timetable=api;
})(typeof window==='undefined'?globalThis:window);
