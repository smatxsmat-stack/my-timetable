const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),path=require('node:path');
const root=path.join(__dirname,'..'),read=f=>fs.readFileSync(path.join(root,f),'utf8');
function app(){
 const ids=[...read('index.html').matchAll(/id="([^"]+)"/g)].map(m=>m[1]),elements={};
 for(const id of ids)elements[id]={value:id==='day'?'auto':id==='extraRoute'?'sansai_nagano':'',innerHTML:'',textContent:'',hidden:false,handlers:{},addEventListener(n,fn){this.handlers[n]=fn;}};
 const bundle=JSON.parse(read('dist/bundle.json'));
 for(const r of Object.values(bundle.data.routes))r.status='verified';
 for(const r of Object.values(bundle.connections.segments))r.status='verified';bundle.connections.policy.status='verified';
 for(const r of Object.values(bundle.fares.groups))r.status='verified';bundle.status.alerts=[];
 const sandbox={BUILTIN:bundle,Timetable:{...require('../core'),japanNow:()=>({date:'2026-12-17',time:'12:00'})},document:{getElementById:id=>{assert(elements[id],id);return elements[id]},querySelectorAll:()=>[],addEventListener(){}},localStorage:{getItem:()=>null,setItem(){}},navigator:{onLine:true},location:{protocol:'file:'},setInterval(){},window:{addEventListener(){}},console};
 vm.createContext(sandbox);vm.runInContext(read('app.js'),sandbox);return {elements,run:s=>vm.runInContext(s,sandbox)};
}
test('app renders transfer legs/fare and preserves bus/Asahi routes after origin selection',()=>{const a=app();a.run("origin='権堂駅'; $('time').value='06:00'; live=false;render()");const html=a.elements.tripList.innerHTML;assert.match(html,/権堂駅 → 長野駅 → 三才駅/);assert.match(html,/権堂駅 → 朝陽駅/);assert.match(html,/63系統/);assert.match(html,/64系統/);assert.match(html,/乗換\d+分/);assert.match(html,/合計 460円/);assert.match(a.elements.sources.innerHTML,/接続用データ/);assert.match(a.elements.origins.innerHTML,/data-origin="権堂バス停"/);});
test('changing search date/time never changes today final-connection section',()=>{const a=app(),before=a.elements.lastList.innerHTML;assert.match(before,/22:27/);assert.match(before,/21:28/);a.run("$('date').value='2027-01-01';$('time').value='23:59';render()");assert.equal(a.elements.lastList.innerHTML,before);assert.match(a.elements.lastDate.textContent,/2026-12-17/);});
test('source failure hides only affected connections and shows an explicit warning',()=>{const a=app();a.run("connections.segments.gondo_nagano.status='review_required';origin='権堂駅';render()");assert.doesNotMatch(a.elements.tripList.innerHTML,/権堂駅 → 長野駅 → 三才駅/);assert.match(a.elements.tripList.innerHTML,/権堂駅 → 朝陽駅/);assert.match(a.elements.warning.textContent,/未検証の区間を使う接続は表示していません/);assert.match(a.elements.lastList.innerHTML,/最終便未確認/);});
