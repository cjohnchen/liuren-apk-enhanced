/* 六壬断课 App 前端逻辑 */
(function(){
'use strict';
const L=window.Liuren, $=id=>document.getElementById(id);
let curPan=null, curMeta=null, chat=[], busy=false;

/* 与 Android 原生桥：原生发 HTTP，避开 WebView 跨域 */
const Bridge={
  call(payload){ // payload: {url, key, body} → Promise<text>
    return new Promise((resolve,reject)=>{
      if(window.LiurenBridge&&window.LiurenBridge.request){
        const cbName='cb_'+Date.now()+'_'+Math.random().toString(36).slice(2,7);
        window[cbName]=(ok,resp)=>{ delete window[cbName]; ok?resolve(resp):reject(new Error(resp)); };
        window.LiurenBridge.request(JSON.stringify(payload),cbName);
      }else{ // 浏览器调试：直连
        fetch(payload.url,{method:'POST',headers:{'Content-Type':'application/json','Authorization':'Bearer '+payload.key},body:JSON.stringify(payload.body)})
          .then(r=>r.json()).then(j=>{
            if(j.error) throw new Error(j.error.message||JSON.stringify(j.error));
            resolve(j.choices?.[0]?.message?.content||JSON.stringify(j));
          }).catch(reject);
      }
    });
  },
  get(k,d){ try{ if(window.LiurenBridge?.getPref)return window.LiurenBridge.getPref(k)||d; }catch(e){} try{return localStorage.getItem(k)||d;}catch(e){return d;} },
  set(k,v){ try{ if(window.LiurenBridge?.setPref)window.LiurenBridge.setPref(k,v); }catch(e){} try{localStorage.setItem(k,v);}catch(e){} }
};

/* Tabs */
document.querySelectorAll('.tab').forEach(t=>t.onclick=()=>{
  document.querySelectorAll('.tab').forEach(x=>x.classList.remove('on'));
  document.querySelectorAll('.page').forEach(x=>x.classList.remove('on'));
  t.classList.add('on'); $(t.dataset.p).classList.add('on');
});

/* 时刻 → 六干支：日期+时间+夜子时为唯一源头，一次算齐年/月/日/时/月建/月将 */
const GZ_IDS=['sYear','sMonth','day','sHour','jian','jiang'];
const GZ60=[]; for(let i=0;i<60;i++) GZ60.push(L.GAN[i%10]+L.D[i%12]);
const pad2n=n=>String(n).padStart(2,'0');
function fillDaySelect(keep){
  const el=$('selDay'); if(!el) return;
  const y=parseInt(($('selYear')&&$('selYear').value)||'2026',10)||2026;
  const m=parseInt(($('selMonth')&&$('selMonth').value)||'1',10)||1;
  const days=new Date(y,m,0).getDate();
  const cur=keep!=null?String(keep):(el.value||'');
  let h=''; for(let i=1;i<=days;i++) h+='<option value="'+i+'">'+i+'日</option>';
  el.innerHTML=h;
  if(cur&&+cur>=1&&+cur<=days) el.value=String(+cur);
  else if(cur&&+cur>days) el.value=String(days);
}
function syncDatePickers(){
  const dv=($('date')&&$('date').value)||'';
  const dm=/^(\d{4})-(\d{1,2})-(\d{1,2})/.exec(dv);
  if(dm){
    if($('selYear')) $('selYear').value=String(+dm[1]);
    if($('selMonth')) $('selMonth').value=String(+dm[2]);
    fillDaySelect(+dm[3]);
    if($('selDay')) $('selDay').value=String(+dm[3]);
  }
  const ck=($('clock')&&$('clock').value)||'';
  const tm=/^(\d{1,2}):(\d{1,2})/.exec(ck);
  if(tm){
    if($('selHour')) $('selHour').value=String(Math.max(0,Math.min(23,+tm[1])));
    if($('selMinute')) $('selMinute').value=String(Math.max(0,Math.min(59,+tm[2])));
  }
}
function initDatePickers(){
  const y=$('selYear'); if(y){ let h=''; for(let i=2100;i>=1900;i--) h+='<option value="'+i+'">'+i+'年</option>'; y.innerHTML=h; }
  const mo=$('selMonth'); if(mo){ let h=''; for(let i=1;i<=12;i++) h+='<option value="'+i+'">'+i+'月</option>'; mo.innerHTML=h; }
  const hr=$('selHour'); if(hr){ let h=''; for(let i=0;i<24;i++){ const s=pad2n(i); h+='<option value="'+i+'">'+s+'时</option>'; } hr.innerHTML=h; }
  const mi=$('selMinute'); if(mi){ let h=''; for(let i=0;i<60;i++){ const s=pad2n(i); h+='<option value="'+i+'">'+s+'分</option>'; } mi.innerHTML=h; }
  fillDaySelect();
  const gzOpts=GZ60.map(v=>'<option value="'+v+'">'+v+'</option>').join('');
  ['sYear','sMonth'].forEach(id=>{ const el=$(id); if(el) el.innerHTML='<option value="">—</option>'+gzOpts; });
  ['day','sHour'].forEach(id=>{ const el=$(id); if(el) el.innerHTML=gzOpts; });
  const zOpts=L.D.map(v=>'<option value="'+v+'">'+v+'</option>').join('');
  ['jian','jiang'].forEach(id=>{ const el=$(id); if(el) el.innerHTML=zOpts; });
  syncDatePickers();
}
function onPickerChange(isYM){
  if(isYM) fillDaySelect();
  const y=parseInt(($('selYear')&&$('selYear').value)||'2026',10)||2026;
  const m=parseInt(($('selMonth')&&$('selMonth').value)||'1',10)||1;
  const d=parseInt(($('selDay')&&$('selDay').value)||'1',10)||1;
  const h=parseInt(($('selHour')&&$('selHour').value)||'0',10)||0;
  const mi=parseInt(($('selMinute')&&$('selMinute').value)||'0',10)||0;
  if($('date')) $('date').value=y+'-'+pad2n(m)+'-'+pad2n(d);
  if($('clock')) $('clock').value=pad2n(h)+':'+pad2n(mi);
  calcFromClock();
}
initDatePickers();
function clockToZhi(hhmm){
  let h=parseInt((hhmm||'12:00').split(':')[0],10); if(isNaN(h))h=12;
  return L.D[Math.floor(((h%24)+1)/2)%12]; // 23→子,0→子,22→亥
}
/* 真太阳时（可选，默认关）：经度差 + 均时差，可跨日；只校正输入的日期/时刻，后续仍走原排盘内核 */
function solarAdjust(y,m,d,hhmm){
  if(String(Bridge.get('liuren_trueSolar','false'))!=='true') return {y,m,d,hhmm};
  let [h,mi]=(hhmm||'12:00').split(':').map(Number); h=h||0; mi=mi||0;
  const stdLon=120, raw=($('longitude')&&$('longitude').value||'').trim();
  const lon=raw===''?stdLon:Number(raw); if(!isFinite(lon))return {y,m,d,hhmm};
  const doy=Math.floor((Date.UTC(y,m-1,d)-Date.UTC(y,0,1))/86400000)+1;
  const B=2*Math.PI*(doy-81)/364;
  const eot=9.87*Math.sin(2*B)-7.53*Math.cos(B)-1.5*Math.sin(B);
  const off=(lon-stdLon)*4+eot;
  let total=h*60+mi+off;
  const dd=Math.floor(total/1440); let rem=((total%1440)+1440)%1440;
  const nd=new Date(y,m-1,d+dd);
  return {y:nd.getFullYear(),m:nd.getMonth()+1,d:nd.getDate(),
    hhmm:String(Math.floor(rem/60)).padStart(2,'0')+':'+String(Math.round(rem%60)%60).padStart(2,'0')};
}
function calcFromClock(){
  const v=$('date').value; if(!v)return;
  let [y,m,d]=v.split('-').map(Number);
  const hhmm=$('clock').value||'12:00';
  const adj=solarAdjust(y,m,d,hhmm); y=adj.y; m=adj.m; d=adj.d; const shhmm=adj.hhmm;
  const yezi=$('yezi')&&$('yezi').checked;
  // 夜子时进位：23:00-23:59 且勾选 → 算次日
  if(yezi && parseInt(shhmm.split(':')[0],10)===23){
    const nd=new Date(y,m-1,d+1); y=nd.getFullYear(); m=nd.getMonth()+1; d=nd.getDate();
  }
  const shi=clockToZhi(shhmm);
  const full=L.ganzhiFull(y,m,d,shi);
  const jj=L.jianjiangFromDate(y,m,d);
  $('sYear').value=full.year; $('sMonth').value=full.month; $('day').value=full.day;
  $('sHour').value=full.hour; $('hour').value=shi;
  $('jian').value=jj[0]||''; $('jiang').value=jj[1]||'';
  GZ_IDS.forEach(id=>{ const el=$(id); if(el)el.parentElement.classList.remove('hand'); });
  setSrc(String(Bridge.get('liuren_trueSolar','false'))==='true'?'真太阳时':'自动',shhmm,shi);
  saveForm();
}
function setSrc(kind,hhmm,shi){
  const el=$('gzSrc'); if(!el)return;
  const t=kind==='手排'?'手排（干支已改，以手排为准）':(kind==='真太阳时'?'真太阳时校正后推算':'由时刻推算');
  el.textContent=`${t} · ${hhmm||$('clock').value||''} ${shi||$('hour').value||''}时；点干支可手改`;
}
/* 手改某干支：打手排标记；改日柱→时柱跟着重推（保留时辰地支） */
function onGzHand(id){
  const el=$(id); if(!el)return;
  el.parentElement.classList.add('hand');
  if(id==='day'){
    const dv=$('day').value.trim();
    if(L.GAN.includes(dv[0])&&dv.length>=2){
      const shi=$('hour').value||clockToZhi($('clock').value);
      const ratBase={甲:0,己:0,乙:2,庚:2,丙:4,辛:4,丁:6,壬:6,戊:8,癸:8}[dv[0]];
      $('sHour').value=L.GAN[(ratBase+L.D.indexOf(shi))%10]+shi;
    }
  }
  if(id==='sHour'){ const hv=$('sHour').value.trim(); if(L.D.includes(hv[1]))$('hour').value=hv[1]; }
  setSrc('手排');
  saveForm();
}
['date','clock'].forEach(id=>{ const el=$(id); if(el){ ['input','change'].forEach(ev=>el.addEventListener(ev,()=>{ syncDatePickers(); calcFromClock(); })); } });
['selYear','selMonth'].forEach(id=>{ const el=$(id); if(el) el.addEventListener('change',()=>onPickerChange(true)); });
['selDay','selHour','selMinute'].forEach(id=>{ const el=$(id); if(el) el.addEventListener('change',()=>onPickerChange(false)); });
if($('yezi'))$('yezi').addEventListener('change',calcFromClock);
if($('btnNow'))$('btnNow').onclick=()=>{
  const n=new Date(), p2=x=>String(x).padStart(2,'0');
  $('date').value=`${n.getFullYear()}-${p2(n.getMonth()+1)}-${p2(n.getDate())}`;
  $('clock').value=`${p2(n.getHours())}:${p2(n.getMinutes())}`;
  syncDatePickers();
  calcFromClock();
};
GZ_IDS.forEach(id=>{ const el=$(id); if(el)el.addEventListener('change',()=>onGzHand(id)); });
/* 起课表单持久化 */
const FORM_FIELDS=['date','clock','yezi','sYear','sMonth','day','sHour','jian','jiang','hour','sex','birthYear','ming','nian','year','gate','question'];
function saveForm(){
  const o={}; FORM_FIELDS.forEach(id=>{ const el=$(id); if(el)o[id]=(el.type==='checkbox'?el.checked:el.value); });
  Bridge.set('liuren_form',JSON.stringify(o));
}
function loadForm(){
  let o; try{ o=JSON.parse(Bridge.get('liuren_form','{}')||'{}'); }catch(e){}
  if(o) FORM_FIELDS.forEach(id=>{ const el=$(id); if(el){
    if(el.type==='checkbox'){ if(typeof o[id]==='boolean')el.checked=o[id]; }
    else if(typeof o[id]==='string'){
      if(el.tagName==='SELECT'&&!Array.from(el.options).some(x=>x.value===o[id])){
        if(o[id]!==''){ const op=document.createElement('option'); op.value=o[id]; op.textContent=o[id]; el.appendChild(op); }
      }
      el.value=o[id];
    }
  }});
  const gsel=$('gate');
  if(gsel&&o&&typeof o.gate==='string'){
    const v=o.gate.trim();
    if(v&&gsel.value!==v){
      const op=document.createElement('option'); op.value=v; op.textContent='自定义：'+v; gsel.appendChild(op); gsel.value=v;
    }
  }
  syncDatePickers();
  if(!o || typeof o.day!=='string' || !o.day) calcFromClock(); // 首次打开无存档：按时刻自动算
}
FORM_FIELDS.forEach(id=>{ const el=$(id); if(el){ el.addEventListener('change',saveForm); el.addEventListener('input',saveForm); } });

/* 行年自动推算：本命+太岁+性别 → B法地支；填出生年 → A法完整干支 */
function autoNian(){
  const ming=$('ming').value, taishui=$('year').value, sex=$('sex').value||'男', by=$('birthYear').value.trim();
  const hint=$('nianHint'); if(!hint)return;
  if(!ming||!taishui){ hint.textContent='选本命＋太岁＋性别，自动推行年；填出生年可定完整干支。'; return; }
  const curY=($('date').value||'').slice(0,4)||String(new Date().getFullYear());
  const r=L.xingnian(ming,taishui,sex,by,curY);
  if(!r){ hint.textContent='本命或太岁无效'; return; }
  $('nian').value=r.zhi;
  if(r.age){
    hint.textContent=`行年 ${r.full}（虚岁${r.age}·${sex}命，出生年精推；按本命+太岁推得 ${r.zhi}${r.agree?'一致':'不一致，以出生年为准'}）`;
  }else{
    hint.textContent=`行年 ${r.zhi}（${sex}命，本命+太岁推；填出生年可定天干成 ${sex==='女'?'壬':'丙'}起干支）`;
  }
  saveForm();
}
['ming','year','sex','birthYear'].forEach(id=>{ const el=$(id); if(el)el.addEventListener('change',autoNian); });
if($('birthYear')) $('birthYear').addEventListener('input',autoNian);
window.addEventListener('DOMContentLoaded',()=>{
  loadForm(); autoNian();
  if($('btnOffline')) $('btnOffline').onclick=analyzeOffline;
  window.addEventListener('error',function(ev){
    try{
      var old=document.getElementById('errToast'); if(old&&old.parentNode)old.parentNode.removeChild(old);
      var t=document.createElement('div'); t.id='errToast';
      t.style.cssText='position:fixed;left:8px;right:8px;bottom:10px;z-index:100000;background:#c0392b;color:#fff;font-size:12px;line-height:1.5;padding:8px 10px;border-radius:8px;box-shadow:0 4px 14px rgba(0,0,0,.3)';
      t.textContent='页面脚本出错：'+((ev&&ev.message)||'未知')+'（可截图反馈）';
      document.body.appendChild(t);
      setTimeout(function(){ if(t.parentNode)t.parentNode.removeChild(t); },6000);
    }catch(e){}
  });
});

/* ===== 传统九宫天地盘渲染 ===== */
const JG_POS=[['巳','午','未','申'],['辰',null,null,'酉'],['卯',null,null,'戌'],['寅','丑','子','亥']];
const JIANG_ABBR={'贵人':'贵','螣蛇':'蛇','朱雀':'雀','六合':'合','勾陈':'勾','青龙':'青','天空':'空','白虎':'虎','太常':'常','玄武':'玄','太阴':'阴','天后':'后'};
const esc=s=>String(s==null?'':s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
/* ===== 完整/简明盘面辅助（月宿、长生、时遁干、将神地关系、旺衰） ===== */
const PAN_CS12=['长生','沐浴','冠带','临官','帝旺','衰','病','死','墓','绝','胎','养'];
const PAN_CS0={木:'亥',火:'寅',土:'申',金:'巳',水:'申'}; // 五行长生，水土同宫
const PAN_WXG={甲:'木',乙:'木',丙:'火',丁:'火',戊:'土',己:'土',庚:'金',辛:'金',壬:'水',癸:'水'};
const PAN_WXZ={子:'水',丑:'土',寅:'木',卯:'木',辰:'土',巳:'火',午:'火',未:'土',申:'金',酉:'金',戌:'土',亥:'水'};
const PAN_SH={木:'火',火:'土',土:'金',金:'水',水:'木'}, PAN_KE={木:'土',土:'水',水:'火',火:'金',金:'木'};
const PAN_WS_COLOR={旺:'#B23A36',相:'#855F1F',休:'#3E6B57',囚:'#6B6456',死:'#4A4038'};
const PAN_GOD_WX={贵人:'土',螣蛇:'火',朱雀:'火',六合:'木',勾陈:'土',青龙:'木',天空:'土',白虎:'金',太常:'土',玄武:'水',太阴:'金',天后:'水'};
const PAN_GOD_ZHI={贵人:'丑',螣蛇:'巳',朱雀:'午',六合:'卯',勾陈:'辰',青龙:'寅',天空:'戌',白虎:'申',太常:'未',玄武:'亥',太阴:'酉',天后:'子'};
const PAN_LIUHE={子:'丑',丑:'子',寅:'亥',亥:'寅',卯:'戌',戌:'卯',辰:'酉',酉:'辰',巳:'申',申:'巳',午:'未',未:'午'};
const PAN_LIUCHONG={子:'午',午:'子',丑:'未',未:'丑',寅:'申',申:'寅',卯:'酉',酉:'卯',辰:'戌',戌:'辰',巳:'亥',亥:'巳'};
const PAN_LIUHAI={子:'未',未:'子',丑:'午',午:'丑',寅:'酉',酉:'寅',卯:'申',申:'卯',辰:'亥',亥:'辰',巳:'戌',戌:'巳'};
const PAN_ZIXING=['辰','午','酉','亥'];
const PAN_XING3={寅:'巳',巳:'申',申:'寅',丑:'戌',戌:'未',未:'丑'};
function panMode(){ return Bridge.get('liuren_panMode','full')==='simple'?'simple':'full'; }
function panWangshuai(zhi,jian){
  const w=PAN_WXZ[zhi], mw=PAN_WXZ[jian];
  if(!w||!mw)return '';
  return w===mw?'旺':PAN_SH[mw]===w?'相':PAN_SH[w]===mw?'休':PAN_KE[w]===mw?'囚':'死';
}
function panBranchCs(tz,di){
  const w=PAN_WXZ[tz], start=PAN_CS0[w];
  if(!start)return '';
  const i=((L.D.indexOf(di)-L.D.indexOf(start))%12+12)%12;
  return PAN_CS12[i]||'';
}
function panHourGan(dayGan,tz){
  const base={甲:0,己:0,乙:2,庚:2,丙:4,辛:4,丁:6,壬:6,戊:8,癸:8}[dayGan];
  if(base==null||!L.D.includes(tz))return '';
  return L.GAN[(base+L.D.indexOf(tz))%10]||'';
}
function panMonthXiu(meta){
  if(!window.Lunar||!meta||!meta.solarDate)return null;
  const m=/^(\d{4})-(\d{1,2})-(\d{1,2})/.exec(String(meta.solarDate).trim());
  if(!m)return null;
  try{ return window.Lunar.yuexiuOf(+m[1],+m[2],+m[3]); }catch(e){ return null; }
}
function panWxRel(a,b){
  if(!a||!b)return '';
  if(a===b)return '=';
  if(PAN_SH[a]===b)return '︾';
  if(PAN_SH[b]===a)return '︽';
  if(PAN_KE[a]===b)return '↓';
  if(PAN_KE[b]===a)return '↑';
  return '=';
}
function panZhiRel(a,b){
  if(!a||!b)return '';
  let s='';
  if(PAN_LIUHE[a]===b)s+='⌒';
  if(PAN_LIUCHONG[a]===b)s+='×';
  if(PAN_LIUHAI[a]===b)s+='•';
  if(a===b&&PAN_ZIXING.indexOf(a)>=0)s+='⊥';
  if((a==='子'&&b==='卯')||(a==='卯'&&b==='子'))s+='¦';
  if(PAN_XING3[a]===b)s+='∨';
  if(PAN_XING3[b]===a)s+='∧';
  return s;
}
function panWxPlain(a,b){
  if(!a||!b)return '';
  if(a===b)return '同'+a;
  if(PAN_SH[a]===b)return a+'生'+b;
  if(PAN_SH[b]===a)return b+'生'+a;
  if(PAN_KE[a]===b)return a+'克'+b;
  if(PAN_KE[b]===a)return b+'克'+a;
  return '';
}
function panZhiPlain(a,b){
  const s=panZhiRel(a,b);
  if(!s)return '无合冲刑害';
  const mp={'⌒':'六合','×':'六冲','•':'六害','⊥':'自刑','¦':'子卯相刑','∨':'三刑','∧':'三刑'};
  return s.split('').map(ch=>mp[ch]||ch).join('、');
}
function panPalaceRel(jiang,tz,di){
  const gw=PAN_GOD_WX[jiang]||'', gz=PAN_GOD_ZHI[jiang]||'';
  const tw=PAN_WXZ[tz]||'', dw=PAN_WXZ[di]||'';
  if(!gw||!gz||!tw||!dw)return {sym:'',desc:''};
  const s1=panWxRel(gw,tw)+panZhiRel(gz,tz);
  const s2=panWxRel(tw,dw)+panZhiRel(tz,di);
  const desc=`将${jiang}(${gw}/支${gz})对天盘${tz}(${tw})：五行${panWxPlain(gw,tw)}，地支${panZhiPlain(gz,tz)}；天盘${tz}对地盘${di}(${dw})：五行${panWxPlain(tw,dw)}，地支${panZhiPlain(tz,di)}`;
  return {sym:s1+' '+s2,desc};
}
function renderJiuGong(p,meta){
  if(!p._hits) p._hits=patternHits(p); // 300 格识格缓存到本盘
  meta=meta||{};
  const full=panMode()==='full';
  const mx=full?panMonthXiu(meta):null;
  const lunarTxt=full&&mx&&mx.lunar&&window.Lunar?window.Lunar.format(mx.lunar):'';
  const mz=p.kong; // 旬空两支
  // 三传落宫：天盘支 → 地盘位
  const chuanDi={}; p.chuan.forEach((c,k)=>{ if(c&&c.di) chuanDi[c.di]=['初','中','末'][k]; });
  const ganShang=p.sike&&p.sike[0]?p.sike[0].zhi:'';
  const ganShangCs=ganShang?L.changsheng(p.day[0],ganShang):'';
  // 每格：地盘支 d → 天盘支 tp[d] → cell 数据
  function cellAt(d){
    const tz=p.tianpan[d];
    if(!tz) return '';
    const g=L.xunGan(tz,p.xun);
    const shas=(p.shensha[tz]||[]).slice(0,2).map(x=>x[0]);
    const jab=JIANG_ABBR[p.jiangbu.map[tz]]||'';
    const big=chuanDi[d]||'';
    const isAct=big? ' act':'';
    const wst=full?panWangshuai(tz,p.jian):'';
    const wsColor=PAN_WS_COLOR[wst]||'';
    const zSty=wsColor?` style="color:${wsColor}"`:'';
    const wsSpan=full&&wst?`<span class="ws" style="color:${wsColor}">${wst}</span>`:'';
    const gz = g? `<span class="g">${g}</span><span class="z"${zSty}>${tz}</span>${wsSpan}`
                 : `<span class="z" style="color:#c0392b">空</span><span class="z"${zSty}>${tz}</span>${wsSpan}`;
    let extra='';
    if(full){
      const jfull=p.jiangbu.map[tz]||'';
      const rel=panPalaceRel(jfull,tz,d);
      const csEq=panBranchCs(tz,d);
      const hg=panHourGan(p.day[0],tz);
      const dpj=JIANG_ABBR[p.jiangbu.map[d]]||'';
      extra=(csEq?`<div class="cs" title="天地盘十二长生：${esc(PAN_WXZ[tz]||'')}${tz}临${d}为${esc(csEq)}（水土同宫）">${esc(csEq)}</div>`:'')
        +(tz===ganShang&&ganShangCs&&ganShangCs!=='?'?`<div class="sgc" title="干上神长生：${esc(p.day[0])}${esc(PAN_WXG[p.day[0]]||'')}长生起${esc(PAN_CS0[PAN_WXG[p.day[0]]]||'')}，干上神${esc(tz)}为${esc(ganShangCs)}">干上${esc(ganShangCs)}</div>`:'')
        +(mx&&tz===mx.zhi?`<div class="moon" title="月宿：${esc(mx.xiu)}宿，临天盘${esc(tz)}">月宿</div>`:'')
        +(rel.sym?`<div class="rel" title="${esc(rel.desc)}">${esc(rel.sym)}</div>`:'')
        +`<div class="dpg" title="地盘天将：地盘${esc(d)}乘${esc(p.jiangbu.map[d]||'')}">地${esc(dpj)}</div>`
        +`<div class="shig" title="时上遁干：${esc(p.day[0])}日${esc(p.shi)}时五鼠遁，天盘${esc(tz)}得${esc(hg)}">时${esc(hg)}</div>`;
    }
    return `<div class="jg-cell" data-di="${d}" title="点开看宫位细读" style="cursor:pointer" onclick="window.showCellDetail('${d}')">
      <div class="sha"><i>${esc(shas[0]||'')}</i><i>${esc(shas[1]||'')}</i></div>
      <div class="tp">${esc(jab)}</div>
      ${big?`<div class="big${isAct}">${big}</div>`:''}
      ${extra}
      <div class="gz">${gz}</div>
    </div>`;
  }
  let grid='', coreDone=false;
  for(let r=0;r<4;r++) for(let c=0;c<4;c++){
    const d=JG_POS[r][c];
    if(d===null){
      if(!coreDone){ grid+=coreHTML(p); coreDone=true; }
      continue;
    }
    grid+=cellAt(d);
  }
  // 顶部四柱
  const sz=meta.sizhu||{year:'',month:'',day:p.day,hour:''};
  const pillars=['年','月','日','时'].map((lb,k)=>{
    const gz=[sz.year,sz.month,sz.day,sz.hour][k];
    return `<div class="jg-pil"><div class="lb">${lb}</div><div class="gz">${esc(gz[0]||'')}</div><div class="gz">${esc(gz[1]||'')}</div></div>`;
  }).join('');
  const cal=meta.date||'';
  const jie=(p.season?p.season+' · ':'')+'月建'+p.jian;
  const side=`<div><span class="lb">性别</span><span>${esc(meta.sex||'男')}</span></div>`
    +`<div><span class="lb">本命</span><span>${esc(L.xunGan(p.ming,p.xun)||'□')}${esc(p.ming||'')}</span></div>`
    +`<div class="lb" style="background:#eaf2fc;color:#2f6fc0;text-align:center">行年 ${p.nian?((L.xunGan(p.nian,p.xun)||'')+p.nian):'—'}</div>`;
  // 神煞总览
  const shaAll=L.D.map(z=>(p.shensha[z]&&p.shensha[z].length)?`<b>${z}</b>:${p.shensha[z].map(x=>x[0]).join('·')}`:'').filter(Boolean).join('　');
  return `<div class="jg${full?' full':''}">
   <div class="jg-mode">
     <span class="mb${full?'':' on'}" onclick="window.setPanMode('simple')">简明</span>
     <span class="mb${full?' on':''}" onclick="window.setPanMode('full')">完整</span>
     <span class="mtip">${full?'十二宫补项＋四课三传全表':'点“完整”看长生·月宿·时遁·关系·旺衰·地盘天将'}</span>
   </div>
   <div class="jg-top">
     <div class="jg-pillars">${pillars}</div>
     <div class="jg-mid"><div class="cal">${esc(cal)}${lunarTxt?` <span style="font-weight:400;color:#7a8699">农历${esc(lunarTxt)}</span>`:''}</div><div class="jie">${esc(p.jiang)}将 · ${p.shi}时 · ${esc(p.season)} · ${esc(p.wangshuai.state)}</div></div>
     <div class="jg-side">${side}</div>
   </div>
   <div class="jg-bar"><span>旬首 <b>${esc(p.xun)}</b></span><span>空亡 <b>${mz}</b></span><span>月将 <b>${esc(p.jiang)}</b></span></div>
   <div class="jg-grid">${grid}</div>
   <div class="jg-sha-bar"><b>神煞</b> ${shaBar(p)}</div>
   <div class="jg-note"><b>取法</b> ${esc(p.mode)}${p.note?'　'+esc(p.note):''}　<b>格</b> <span id="geMore" onclick="window.showPatternList()" title="点开看全部命中格" style="color:var(--acc);cursor:pointer;text-decoration:underline">${esc(hitNames(p,3))} ▸</span> · ${p.day}日 ${p.jiang}将 ${p.shi}时</div>
   <div class="jg-cols"><span>干上 ${p.sike[0]?((L.xunGan(p.sike[0].zhi,p.xun)||'')+p.sike[0].zhi):''}·${p.day[0]}</span><span>干阴 ${p.sike[1]?((L.xunGan(p.sike[1].zhi,p.xun)||'')+p.sike[1].zhi):''}</span><span>支上 ${p.sike[2]?((L.xunGan(p.sike[2].zhi,p.xun)||'')+p.sike[2].zhi):''}</span><span>支阴 ${p.sike[3]?((L.xunGan(p.sike[3].zhi,p.xun)||'')+p.sike[3].zhi):''}</span></div>
   ${full?fullPanHTML(p,meta,mx):''}
  </div>`;
}
function fullPanHTML(p,meta,mx){
  const s4=p.sike||[], ch=p.chuan||[];
  const shaS=x=>{ if(!x||!x.sha||!x.sha.length)return '—'; return x.sha.slice(0,3).map(y=>y[0]).join('·')+(x.sha.length>3?'…':''); };
  const gzCell=x=>esc((L.xunGan(x.zhi,p.xun)||'空')+x.zhi);
  const four=s4.map((s,i)=>s?`<tr><td>${['干上','干阴','支上','支阴'][i]}</td><td>${esc(s.jiang||'')}</td><td class="up">${gzCell(s)}</td><td>${esc(i===0?(p.day[0]+'寄'+L.JI[p.day[0]]):s.di)}</td><td>${esc(s.lq||'')}</td><td>${esc(s.cs||'')}</td><td>${s.kong?'空':'—'}</td><td>${esc(shaS(s))}</td></tr>`:'').join('');
  const three=ch.map((c,k)=>c?`<tr><td>${['初传','中传','末传'][k]}</td><td>${esc(c.jiang||'')}</td><td class="up">${gzCell(c)}</td><td>${esc(c.di||'')}</td><td>${esc(c.lq||'')}</td><td>${esc(c.cs||'')}</td><td>${c.kong?'空':'—'}</td><td>${esc(shaS(c))}</td></tr>`:'').join('');
  const lun=mx&&mx.lunar&&window.Lunar?window.Lunar.format(mx.lunar):'';
  const mxText=mx?`${esc(mx.xiu)}宿（临${esc(mx.zhi)}支，天盘${esc(mx.zhi)}宫）`:'无公历日期或逢闰月，不排月宿';
  const wsLegend=['旺','相','休','囚','死'].map(s=>`<span class="wg" style="background:${PAN_WS_COLOR[s]}"></span>${s}`).join(' ');
  return `<div class="jg-title">四课全表</div><div class="jg-tbl-wrap"><table class="jg-tbl"><thead><tr><th>课</th><th>天将</th><th>上神</th><th>下神</th><th>六亲</th><th>长生</th><th>空</th><th>神煞</th></tr></thead><tbody>${four}</tbody></table></div>
  <div class="jg-title">三传全表</div><div class="jg-tbl-wrap"><table class="jg-tbl"><thead><tr><th>传</th><th>天将</th><th>传神</th><th>落宫</th><th>六亲</th><th>长生</th><th>空</th><th>神煞</th></tr></thead><tbody>${three}</tbody></table></div>
  <div class="jg-extra"><b>月宿</b> ${mxText}${lun?'　<b>农历</b> '+esc(lun):''}<br><b>旺衰</b> 天盘支色按本月月建（${esc(p.jian||'—')}）五行为 ${wsLegend}；表中<b>长生</b>为日干长生。</div>
  <div class="jg-legend"><b>十二宫补项</b>：左上＝天地盘十二长生（天盘支对地盘，水土同宫）｜右上＝天将｜右次＝地盘天将（地X）｜左下＝将神地关系｜右下＝时上遁干（时X，五鼠遁）｜顶部居中“月宿”标于月宿所临天盘支｜干上神宫加“干上长生”<br><b>关系符号</b> <span class="sym">=</span>同 <span class="sym">︾</span>前生后 <span class="sym">︽</span>后生前 <span class="sym">↓</span>前克后 <span class="sym">↑</span>后克前；<span class="sym">⌒</span>六合 <span class="sym">×</span>六冲 <span class="sym">•</span>六害 <span class="sym">⊥</span>自刑 <span class="sym">¦</span>子卯 <span class="sym">∨/∧</span>三刑（前段：将支→天盘支；后段：天盘支→地盘支）</div>`;
}
function paintPan(){
  if(!curPan)return;
  const html=renderJiuGong(curPan,curMeta||{});
  $('panView').innerHTML=html; $('panBox').style.display='block';
  $('panFull').innerHTML=html;
  updateChatHeader();
}
window.setPanMode=function(mode){
  Bridge.set('liuren_panMode',mode==='simple'?'simple':'full');
  paintPan();
};
function effectiveSolarDate(){
  const v=$('date')&&$('date').value; if(!v)return '';
  let [y,m,d]=v.split('-').map(Number); if(!y||!m||!d)return '';
  const hhmm=($('clock')&&$('clock').value)||'12:00';
  const adj=solarAdjust(y,m,d,hhmm); y=adj.y; m=adj.m; d=adj.d; const sh=adj.hhmm;
  let y2=y,m2=m,d2=d;
  if($('yezi')&&$('yezi').checked&&parseInt(sh.split(':')[0],10)===23){
    const nd=new Date(y,m-1,d+1); y2=nd.getFullYear(); m2=nd.getMonth()+1; d2=nd.getDate();
  }
  const p2=x=>String(x).padStart(2,'0');
  return `${y2}-${p2(m2)}-${p2(d2)}`;
}
function formMeta(p){
  const sd=effectiveSolarDate();
  const ck=($('clock')&&$('clock').value)||'';
  const val=id=>(($(id)&&$(id).value)||'').trim();
  return {sizhu:{year:val('sYear'),month:val('sMonth'),day:p.day,hour:val('sHour')},
    date:(sd?sd+(ck?' '+ck:''):''), solarDate:sd, clock:ck, sex:val('sex')||'男'};
}
function shaBar(p){
  return L.D.map(z=>p.shensha[z]&&p.shensha[z].length?`<b>${z}</b>${p.shensha[z].map(x=>x[0]).join('·')}`:'').filter(Boolean).join('　');
}
function coreHTML(p){
  const ct=p.chuan.map((c,k)=>{
    if(!c)return'<div></div>';
    const g=L.xunGan(c.zhi,p.xun)||'';
    return `<div><span class="lq">${esc(c.lq)}</span> <span class="gz3">${g}${c.zhi}</span> <span class="js">${esc(JIANG_ABBR[c.jiang]||'')}</span> <b>${['初','中','末'][k]}</b></div>`;
  }).join('');
  // 四课：上神（旬干+地支）压在地盘上；第一课地盘写日干庚（庚申日），其余课地盘写原下神
  const cs=p.sike.map((s,i)=>s?`<div><div class="j">${esc(JIANG_ABBR[s.jiang]||'')}</div><div class="gz">${esc(L.xunGan(s.zhi,p.xun)||'')}${s.zhi}</div><div class="di">${i===0?esc(p.day[0]):esc(s.di)}</div></div>`:'<div></div>').join('');
  return `<div class="jg-core"><div class="ct">${ct}</div><div class="cs">${cs}</div></div>`;
}
function renderPan(p){
  const c=(x)=>x?x.zhi:'—', j=(x)=>x?(x.jiang||''):'';
  const gz=(x)=>x?((L.xunGan(x.zhi,p.xun)||'')+x.zhi):'—'; // 四课：上神（旬干+地支）
  const dz=(x,i)=>x?(i===0?p.day[0]:(x.di||'')):'';          // 下神：第一课=日干庚，其余=原下神
  const sha=(x)=>x&&x.sha?x.sha.map(s=>s[0]).slice(0,4).join('·'):'';
  const s4=p.sike;
  return `
  <div class="sec">四课 · 三传</div>
  <div class="pan">
   <div><div class="k">干上</div><div class="v">${gz(s4[0])}</div><div class="ds">${dz(s4[0],0)}</div><div class="k">${j(s4[0])}·${s4[0]?.lq||''}</div></div>
   <div><div class="k">干阴</div><div class="v">${gz(s4[1])}</div><div class="ds">${dz(s4[1],1)}</div><div class="k">${j(s4[1])}·${s4[1]?.lq||''}</div></div>
   <div><div class="k">支上</div><div class="v">${gz(s4[2])}</div><div class="ds">${dz(s4[2],2)}</div><div class="k">${j(s4[2])}·${s4[2]?.lq||''}</div></div>
   <div><div class="k">支阴</div><div class="v">${gz(s4[3])}</div><div class="ds">${dz(s4[3],3)}</div><div class="k">${j(s4[3])}·${s4[3]?.lq||''}</div></div>
   <div><div class="k">初传</div><div class="v">${c(p.chuan[0])}</div><div class="k">${j(p.chuan[0])}·${p.chuan[0]?.lq||''}</div></div>
   <div><div class="k">中传</div><div class="v">${c(p.chuan[1])}</div><div class="k">${j(p.chuan[1])}·${p.chuan[1]?.lq||''}</div></div>
   <div><div class="k">末传</div><div class="v">${c(p.chuan[2])}</div><div class="k">${j(p.chuan[2])}·${p.chuan[2]?.lq||''}</div></div>
   <div><div class="k">空亡</div><div class="v" style="font-size:14px">${p.kong}</div><div class="k">旬首${p.xun}</div></div>
   <div><div class="k">取法</div><div class="v" style="font-size:12px">${p.mode}</div><div class="k">${p.season}·${p.wangshuai.state}</div></div>
  </div>
  <div class="chuan"><span>${p.chuan[0].zhi}</span><span class="ar">↓</span><span>${p.chuan[1].zhi}</span><span class="ar">↓</span><span>${p.chuan[2].zhi}</span></div>
  <div class="sec">年命</div>
  <div>本命 <b>${p.ming||'—'}</b> 上见 <b>${p.benming.shang?.zhi||'—'}</b>（${j(p.benming.shang)}）　行年 <b>${p.nian||'—'}</b> 上见 <b>${p.xingnian.shang?.zhi||'—'}</b>（${j(p.xingnian.shang)}）</div>
  <div class="sec">神煞总览</div>
  <div style="font-size:12px;line-height:2">${L.D.map(z=>p.shensha[z]&&p.shensha[z].length?`<span class="tag">${z}：${p.shensha[z].map(s=>s[0]+'('+s[1]+')').join('·')}</span>`:'').join('')}</div>
  <div class="hint" style="margin-top:10px">${p.day}日 · ${p.jiang}将 · ${p.shi}时 · 月建${p.jian}${p.year?' · 太岁'+p.year:''}</div>`;
}
$('btnPan').onclick=()=>{
  try{
    saveForm();
    const p={day:$('day').value.trim().replace('日',''),jiang:$('jiang').value.trim(),shi:$('hour').value,
      jian:$('jian').value.trim(),year:$('year').value.trim(),ming:$('ming').value.trim(),nian:$('nian').value.trim()};
    if(!L.GAN.includes(p.day[0])||!L.D.includes(p.day[1])||!L.D.includes(p.jiang)||!L.D.includes(p.jian)){
      throw new Error('日柱/月将/月建填错。日柱两位如庚申，月将/月建单支。'); }
    // 时辰与时柱地支保持一致：手改时柱地支即改时辰
    const sh=$('sHour').value.trim(); if(L.D.includes(sh[1]))p.shi=sh[1];
    curPan=L.paiPan(p);
    curMeta=formMeta(curPan);
    paintPan();
    findSameCases(true); // 排盘后自动列出同盘古案
    renderKbHit(curPan); // 自动检索本课资料
  }catch(e){ alert('排盘失败：'+e.message); }
};

/* 对话 */
function mdEscape(s){ return String(s==null?'':s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;'); }
function mdInline(s){
  return String(s==null?'':s)
    .replace(/\*\*(.+?)\*\*/g,'<strong>$1</strong>')
    .replace(/`([^`]+)`/g,'<code>$1</code>');
}
function splitRushou(text){
  const lines=String(text||'').split(/\r?\n/);
  let s=-1,e=-1;
  for(let i=0;i<Math.min(lines.length,14);i++){ if(/形\s*[＝=]/.test(lines[i])){ s=i; break; } }
  if(s<0) return null;
  for(let i=s;i<Math.min(lines.length,s+14);i++){ if(/办法\s*[＝=]/.test(lines[i])){ e=i; break; } }
  if(e<0) return null;
  const rawLines=lines.slice(s,e+1).map(x=>x.replace(/^\s*[-*]\s*/,'').trim()).filter(Boolean);
  let items=[];
  const joined=rawLines.join(' ');
  if(/[｜|]/.test(joined)) items=joined.split(/\s*[｜|]\s*/).map(x=>x.trim()).filter(Boolean);
  else items=rawLines;
  if(items.length<2) return null;
  return {start:s,end:e,items};
}
function renderMd(text){
  let raw=String(text==null?'':text).replace(/\r\n?/g,'\n');
  const rs=splitRushou(raw);
  let lines=raw.split('\n');
  const out=[];
  if(rs){
    out.push('<div class="md-rushou">'+rs.items.map(it=>'<div class="it">'+mdInline(mdEscape(it))+'</div>').join('')+'</div>');
    lines=lines.slice(0,rs.start).concat([''],lines.slice(rs.end+1));
  }
  let i=0;
  while(i<lines.length){
    const ln=lines[i];
    if(!ln.trim()){ i++; continue; }
    const hm=/^#{1,4}\s*(.+?)\s*#*$/.exec(ln);
    if(hm){ out.push('<div class="md-h">'+mdInline(mdEscape(hm[1]))+'</div>'); i++; continue; }
    if(/^[-*_]{3,}\s*$/.test(ln.trim())){ out.push('<hr>'); i++; continue; }
    if(/^\s*\|.*\|\s*$/.test(ln) && i+1<lines.length && /^\s*\|?[\s:|-]+\|[\s:|-]*\|?\s*$/.test(lines[i+1])){
      const parseRow=l=>l.trim().replace(/^\|/,'').replace(/\|$/,'').split('|').map(x=>mdInline(mdEscape(x.trim())));
      const head=parseRow(ln); i+=2;
      const rows=[];
      while(i<lines.length && /^\s*\|.*\|\s*$/.test(lines[i])){ rows.push(parseRow(lines[i])); i++; }
      out.push('<table><thead><tr>'+head.map(x=>'<th>'+x+'</th>').join('')+'</tr></thead>'+(rows.length?'<tbody>'+rows.map(r=>'<tr>'+r.map(x=>'<td>'+x+'</td>').join('')+'</tr>').join('')+'</tbody>':'')+'</table>');
      continue;
    }
    if(/^\s*>/.test(ln)){
      const buf=[];
      while(i<lines.length && /^\s*>/.test(lines[i])){ buf.push(lines[i].replace(/^\s*>\s?/,'')); i++; }
      out.push('<blockquote>'+mdInline(mdEscape(buf.join('\n'))).replace(/\n/g,'<br>')+'</blockquote>');
      continue;
    }
    if(/^\s*[-*•·]\s+/.test(ln)){
      const buf=[];
      while(i<lines.length && /^\s*[-*•·]\s+/.test(lines[i])){ buf.push(lines[i].replace(/^\s*[-*•·]\s+/,'')); i++; }
      out.push('<ul>'+buf.map(x=>'<li>'+mdInline(mdEscape(x))+'</li>').join('')+'</ul>');
      continue;
    }
    if(/^\s*\d+[.、)]\s+/.test(ln)){
      const buf=[];
      while(i<lines.length && /^\s*\d+[.、)]\s+/.test(lines[i])){ buf.push(lines[i].replace(/^\s*\d+[.、)]\s+/,'')); i++; }
      out.push('<ol>'+buf.map(x=>'<li>'+mdInline(mdEscape(x))+'</li>').join('')+'</ol>');
      continue;
    }
    const buf=[];
    while(i<lines.length && lines[i].trim() && !/^\s*(#{1,4}\s|\||>|[-*•·]\s|\d+[.、)]\s|[-*_]{3,}\s*$)/.test(lines[i])){
      buf.push(lines[i]); i++;
    }
    if(buf.length){ out.push('<p>'+mdInline(mdEscape(buf.join('\n'))).replace(/\n/g,'<br>')+'</p>'); continue; }
    out.push('<p>'+mdInline(mdEscape(ln))+'</p>'); i++;
  }
  return out.join('');
}
function updateChatHeader(){
  const t=$('chatPanTitle'), s=$('chatPanSub'); if(!t||!s) return;
  if(!curPan){ t.textContent='尚未起课'; s.textContent='先到「起课」排盘；断完可直接存盘'; return; }
  const gateRaw=($('gate')&&$('gate').value||'').trim();
  const q=($('question')&&$('question').value||'').trim();
  const sz=(curMeta&&curMeta.sizhu)||{};
  const szTxt=[sz.year,sz.month,curPan.day,sz.hour].filter(Boolean).join(' ');
  t.textContent=(szTxt?szTxt+' · ':(curPan.day+'日 · '))+curPan.jiang+'将 · '+curPan.shi+'时'
    +(curPan.ming?' · 本命'+curPan.ming:'')+(curPan.nian?' 行年'+curPan.nian:'')
    +(gateRaw?' · '+gateRaw.replace(/门$/,'')+'门':'');
  const parts=[];
  const dt=(curMeta&&curMeta.solarDate)?curMeta.solarDate+((curMeta&&curMeta.clock)?' '+curMeta.clock:''):'';
  if(dt) parts.push('时间：'+dt);
  if(curPan.mode) parts.push('课体：'+curPan.mode);
  if(curPan.kong) parts.push('旬空：'+curPan.kong);
  if(q) parts.push(q.length>26?q.slice(0,26)+'…':q);
  s.textContent=parts.join(' ｜ ')||'断完可直接点右上「存盘」';
}
function addMsg(who,text){
  const box=$('chat'), d=document.createElement('div'); d.className='msg '+(who==='我'?'me':'ai');
  const me=who==='我';
  const body=me?String(text||'').replace(/</g,'&lt;').replace(/>/g,'&gt;'):renderMd(text||'');
  d.innerHTML=`<div class="ava">${me?'我':'壬'}</div><div class="wrap"><div class="who">${me?'我':'大六壬断课'}</div><div class="bubble${me?'':' md md-body'}">${body}</div></div>`;
  box.appendChild(d); box.scrollTop=box.scrollHeight; return d;
}
/* 课体/课格/毕法 300 格：把本盘数据适配到 XSP.detect，命中项只作结构提示，不作断语 */
function xspPan(p){
  const inv=Object.fromEntries(L.D.map(z=>[p.tianpan[z],z]));
  const sha={}; for(const z of L.D) sha[z]=(p.shensha[z]||[]).map(x=>Array.isArray(x)?{name:x[0],type:x[1]}:x);
  const lab=['初传','中传','末传'];
  return {
    day:p.day, dayGan:p.day[0], dayZhi:p.day[1], jiang:p.jiang, shi:p.shi, jian:p.jian,
    yearZhi:(p.year||'').slice(-1), ming:p.ming, nian:p.nian, xun:p.xun,
    kong:Array.isArray(p.kong)?p.kong:String(p.kong||'').split(''),
    tp:p.tianpan, inv, jiangbu:p.jiangbu,
    sikeCells:p.sike.map(c=>c?Object.assign({},c,{gan:L.xunGan(c.zhi,p.xun)||''}):null),
    chuan:p.chuan.map((c,i)=>Object.assign({},c,{gan:L.xunGan(c.zhi,p.xun)||'',label:lab[i]})),
    shensha:sha, keti:p.mode, ketiSub:'',
    off:((L.D.indexOf(p.jiang)-L.D.indexOf(p.shi))%12+12)%12
  };
}
function patternHits(p){
  if(!window.XSP||!window.XS)return [];
  try{
    const PRI={strong:0,method:1,weak:2,look:3,'ge-chuan':4,'ge-kong':5,'ge-lu':6,'ge-jiang':7,'ge-gz':8,'bifa-struct':9,'bifa-sha':10,'bifa-li':11};
    return (window.XSP.detect(xspPan(p))||[]).sort((a,b)=>(PRI[a.tier]||9)-(PRI[b.tier]||9)).slice(0,16);
  }catch(e){ return []; }
}
function hitNames(p,max){
  const hs=(p&&p._hits)||[];
  if(!hs.length)return p&&p.ge?p.ge:'—';
  return hs.slice(0,max||3).map(x=>x.name).join('、')+(hs.length>(max||3)?'等'+hs.length+'格':'');
}
/* 统一全屏弹层：三段式绝对定位（不用 inset/vh/flex），老 WebView 也能正常显示与滚动 */
function sheet(title,hint,build){
  const old=document.getElementById('patternLayer'); if(old&&old.parentNode)old.parentNode.removeChild(old);
  const d=document.createElement('div'); d.id='patternLayer';
  d.style.cssText='position:fixed;left:0;top:0;right:0;bottom:0;background:rgba(0,0,0,.62);z-index:99999;color:#222';
  const box=document.createElement('div');
  box.style.cssText='position:absolute;left:6px;right:6px;top:14px;bottom:14px;background:#fff;border-radius:12px;overflow:hidden;box-shadow:0 10px 30px rgba(0,0,0,.35)';
  const hd=document.createElement('div');
  hd.style.cssText='position:absolute;left:0;right:0;top:0;padding:10px 14px 8px;box-sizing:border-box;border-bottom:1px solid #e8e8e8;background:#fff';
  hd.innerHTML='<div style="color:#111;font-weight:700;font-size:15px;line-height:21px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">'+esc(title)+'</div>'
    +'<div style="color:#8a8a8a;font-size:11px;line-height:15px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">'+esc(hint||'')+'</div>';
  const body=document.createElement('div');
  body.style.cssText='position:absolute;left:0;right:0;top:58px;bottom:52px;overflow-y:auto;overflow-x:hidden;-webkit-overflow-scrolling:touch;padding:4px 14px 14px;font-size:13px;line-height:1.75;color:#222;background:#fff';
  const ft=document.createElement('div');
  ft.style.cssText='position:absolute;left:0;right:0;bottom:0;height:52px;padding:8px 14px;box-sizing:border-box;border-top:1px solid #e8e8e8;background:#fff';
  const btn=document.createElement('button');
  btn.textContent='关闭';
  btn.style.cssText='width:100%;height:34px;border-radius:8px;border:1px solid #d0d0d0;background:#f7f7f7;color:#333;font-size:14px';
  btn.onclick=function(){ if(d.parentNode)d.parentNode.removeChild(d); };
  ft.appendChild(btn);
  box.appendChild(hd); box.appendChild(body); box.appendChild(ft);
  d.appendChild(box);
  d.onclick=function(e){ if(e.target===d && d.parentNode)d.parentNode.removeChild(d); };
  document.body.appendChild(d);
  if(build) build(body);
  body.style.top=(hd.offsetHeight||58)+'px';
  body.scrollTop=0;
  return {root:d,body:body,head:hd,foot:ft};
}
/* 判据全文：优先查 300 格目录，查不到再退回速查表 */
function patternInfo(name){
  try{ if(window.XSP&&XSP.lookup){ const c=XSP.lookup(name); if(c)return c; } }catch(e){}
  return null;
}
const TIER_CN={strong:'核心课体',method:'取传法',weak:'兼看课体',look:'象义参考', 'ge-chuan':'三传格','ge-kong':'空墓鬼格','ge-lu':'禄马贵格','ge-jiang':'神将格','ge-gz':'干支格','bifa-struct':'毕法·结构','bifa-sha':'毕法·神煞','bifa-li':'毕法·理气'};
function tierName(t){ if(!t)return''; return (TIER_CN[t]||t)+'（'+t+'）'; }
window.showPatternList=function(){
  const p=curPan; if(!p){ alert('请先起课'); return; }
  const hs=p._hits||[];
  sheet('本盘识格 · '+hs.length+' 条','点任一条展开判据原文；列表可上下滑动',function(body){
    if(!hs.length){ body.innerHTML='<div style="padding:18px 0;color:#888">本盘无自动命中格</div>'; return; }
    const bar=document.createElement('div');
    bar.style.cssText='display:flex;gap:8px;align-items:center;padding:8px 0;border-bottom:1px solid #eee';
    const all=document.createElement('button');
    all.textContent='全部展开';
    all.style.cssText='font-size:12px;padding:5px 10px;border-radius:6px;border:1px solid #d0d0d0;background:#fafafa;color:#333';
    const cat=document.createElement('button');
    cat.textContent='判据库 300 格';
    cat.style.cssText='font-size:12px;padding:5px 10px;border-radius:6px;border:1px solid #d0d0d0;background:#fafafa;color:#333;margin-left:auto';
    cat.onclick=function(){ window.showPatternCatalog(); };
    const cnt=document.createElement('span'); cnt.style.cssText='font-size:11px;color:#999'; cnt.textContent='共 '+hs.length+' 条';
    bar.appendChild(all); bar.appendChild(cnt); bar.appendChild(cat); body.appendChild(bar);
    const rows=[];
    hs.forEach(function(h,k){
      const wrap=document.createElement('div'); wrap.style.cssText='border-bottom:1px solid #eee';
      const head=document.createElement('div'); head.style.cssText='padding:10px 0;cursor:pointer';
      const nm=document.createElement('div');
      nm.innerHTML='<span style="font-weight:600">'+(k+1)+'. '+esc(h.name)+'</span><span style="margin-left:6px;font-size:11px;color:#c0392b">'+esc(tierName(h.tier))+'</span>';
      head.appendChild(nm);
      if(h.note){ const nt=document.createElement('div'); nt.style.cssText='color:#8a8a8a;font-size:12px;margin-top:2px'; nt.textContent=h.note; head.appendChild(nt); }
      const det=document.createElement('div');
      det.style.cssText='display:none;margin:0 0 10px 4px;padding:2px 0 2px 10px;border-left:2px solid #e6e6e6;font-size:12.5px;line-height:1.8';
      const c=patternInfo(h.name);
      let html='';
      if(c){
        html+='<div><b>出处</b> '+esc(c.s||'')+(c.a?'　<span style="color:#2f8f4e">可自动判</span>':'')+'</div>';
        if(c.c) html+='<div><b>判据</b> '+esc(c.c)+'</div>';
        if(c.r) html+='<div><b>读法</b> '+esc(c.r)+'</div>';
      }else if(h.note){ html+='<div>'+esc(h.note)+'</div>'; }
      else html+='<div style="color:#888">判据库无此格原文</div>';
      det.innerHTML=html;
      head.onclick=function(){
        const open=det.style.display==='none'; det.style.display=open?'block':'none';
        nm.setAttribute('data-open',open?'1':'0');
      };
      wrap.appendChild(head); wrap.appendChild(det); body.appendChild(wrap); rows.push(det);
    });
    all.onclick=function(){
      const open=!rows[0]||rows[0].style.display==='none';
      rows.forEach(function(x){ x.style.display=open?'block':'none'; });
      all.textContent=open?'全部收起':'全部展开';
    };
  });
};
/* 300 格判据速查（可按名称/判据关键词过滤） */
window.showPatternCatalog=function(){
  const cat=(window.XSP&&XSP.CATALOG)||[];
  sheet('判据库 · 300 格速查','输入关键词过滤（格名／判据／读法），点条目展开',function(body){
    const bar=document.createElement('div'); bar.style.cssText='padding:6px 0 8px;position:sticky;top:0;background:#fff;z-index:2';
    const inp=document.createElement('input'); inp.type='text'; inp.placeholder='如：轩盖、三交、空亡、禄';
    inp.style.cssText='width:100%;box-sizing:border-box;padding:8px 10px;border:1px solid #d5d5d5;border-radius:8px;font-size:13px;outline:none';
    bar.appendChild(inp); body.appendChild(bar);
    const list=document.createElement('div'); body.appendChild(list);
    function render(kw){
      list.innerHTML='';
      const hit=cat.filter(function(c){ return !kw || (c.n+' '+c.c+' '+c.r+' '+(c.s||'')).indexOf(kw)>=0; });
      const tip=document.createElement('div'); tip.style.cssText='font-size:11px;color:#999;padding:2px 0 6px'; tip.textContent='命中 '+hit.length+' 条'; list.appendChild(tip);
      hit.slice(0,120).forEach(function(c){
        const wrap=document.createElement('div'); wrap.style.cssText='border-bottom:1px solid #eee';
        const head=document.createElement('div'); head.style.cssText='padding:9px 0;cursor:pointer';
        head.innerHTML='<span style="font-weight:600">'+esc(c.n)+'</span><span style="margin-left:6px;font-size:11px;color:#c0392b">'+esc(tierName(c.t))+'</span><span style="margin-left:6px;font-size:11px;color:#999">'+esc(c.s||'')+'</span>';
        const det=document.createElement('div');
        det.style.cssText='display:none;margin:0 0 10px 4px;padding-left:10px;border-left:2px solid #e6e6e6;font-size:12.5px;line-height:1.8';
        det.innerHTML='<div><b>判据</b> '+esc(c.c||'')+'</div><div><b>读法</b> '+esc(c.r||'')+'</div>';
        head.onclick=function(){ det.style.display=det.style.display==='none'?'block':'none'; };
        wrap.appendChild(head); wrap.appendChild(det); list.appendChild(wrap);
      });
    }
    inp.oninput=function(){ render(inp.value.trim()); };
    render('');
  });
};
function showInfoLayer(title,hint,lines,extraBtn){
  sheet(title,hint,function(body){
    const wrap=document.createElement('div');
    let h='';
    lines.forEach(function(line,ix){
      const isHead=/^【/.test(line);
      h+='<div style="'+(isHead?'margin-top:10px;font-weight:600;color:#c0392b;border-bottom:1px solid #f0f0f0;padding-bottom:3px':'padding:5px 0;border-bottom:1px solid #f5f5f5')+'">'+esc(line)+'</div>';
    });
    wrap.innerHTML=h; body.appendChild(wrap);
    if(extraBtn){
      const b=document.createElement('button');
      b.textContent=extraBtn.text; b.style.cssText='margin-top:12px;width:100%;height:34px;border-radius:8px;border:1px solid #d0d0d0;background:#fafafa;color:#333;font-size:13px';
      b.onclick=extraBtn.fn; body.appendChild(b);
    }
  });
}
/* 离线象解（本地规则，不联网）：复用 XSA，按门类生成结构化报告 */
function analyzeOffline(){
  if(!curPan){ alert('请先起课'); return; }
  if(!window.XSA){ alert('离线象解模块未加载，请重装本版 APK'); return; }
  const cat=($('offlineCat')&&$('offlineCat').value)||'通用';
  const btn=$('btnOffline'), old=btn?btn.textContent:'';
  if(btn){ btn.textContent='推演中…'; btn.disabled=true; }
  setTimeout(function(){
    let lines=[];
    try{
      const xp=xspPan(curPan);
      const WXG={甲:'木',乙:'木',丙:'火',丁:'火',戊:'土',己:'土',庚:'金',辛:'金',壬:'水',癸:'水'};
      const WXZ={寅:'木',卯:'木',巳:'火',午:'火',申:'金',酉:'金',亥:'水',子:'水',辰:'土',戌:'土',丑:'土',未:'土'};
      xp.cal={sizhu:{year:$('sYear')?$('sYear').value:'',month:$('sMonth')?$('sMonth').value:'',day:curPan.day,hour:$('sHour')?$('sHour').value:''},correct:null};
      xp.wangshuai={dayWx:WXG[curPan.day[0]]||'',monthWx:WXZ[curPan.jian]||'',state:(curPan.wangshuai&&curPan.wangshuai.state)||'—'};
      xp.keti=curPan.mode;
      xp.question=($('question')&&$('question').value||'').trim();
      xp.category=cat;
      const r=window.XSA.analyze(xp,cat);
      if(r){
        if(r.summary) lines.push(r.summary);
        if(r.score!=null) lines.push('评分 '+(Math.round(Number(r.score)*10)/10)+(r.verdict&&r.verdict.label?'（'+r.verdict.label+'）':'')+(r.verdict&&r.verdict.note?' — '+r.verdict.note:''));
        (r.sections||[]).forEach(function(s){
          lines.push('【'+(s.title||'')+'】');
          (s.lines||[]).forEach(function(l){ lines.push((l.label?l.label+'：':'')+(l.text||'')); });
          if(s.note) lines.push(s.note);
        });
        if(r.factors&&r.factors.length) lines.push('【评分因子】'+r.factors.map(function(f){return f.name+(f.delta>0?'+':'')+f.delta;}).join('、'));
        if(r.disclaimer) lines.push(r.disclaimer);
      }
      if(!lines.length) lines.push('本门暂无自动条目，请看盘面识格与判据原文。');
      showInfoLayer('离线象解 · '+cat,(r&&r.headline)||(curPan.day+'日 '+curPan.jiang+'将 '+curPan.shi+'时'),lines,{text:'查看本盘识格',fn:function(){ window.showPatternList(); }});
    }catch(e){
      let brief='';
      try{ brief=panText(curPan); }catch(e2){ brief=''; }
      const arr=['离线象解出错：'+(e&&e.message?e.message:e),'可先看盘面识格与判据原文；把此条报给开发者即可定位。'];
      if(brief) arr.push('【盘面摘要】'+brief.replace(/\n/g,' '));
      showInfoLayer('离线象解 · '+cat,'本地规则推演异常',arr);
    }finally{
      if(btn){ btn.textContent=old||'离线象解'; btn.disabled=false; }
    }
  },30);
}
window.showCellDetail=function(d){
  const p=curPan;
  if(!p){ alert('请先起课'); return; }
  if(!d){ return; }
  try{
    const tz=p.tianpan[d]||'';
    if(!tz){ showInfoLayer('宫位细读','地盘 '+d,['该宫无天盘神，请重新起课']); return; }
    const g=L.xunGan(tz,p.xun)||'';
    const jb=(p.jiangbu&&p.jiangbu.map)||{};
    const kongStr=Array.isArray(p.kong)?p.kong.join(''):String(p.kong||'');
    const WX={寅:'木',卯:'木',巳:'火',午:'火',申:'金',酉:'金',亥:'水',子:'水',辰:'土',戌:'土',丑:'土',未:'土'};
    const SH={木:'火',火:'土',土:'金',金:'水',水:'木'}, KE={木:'土',土:'水',水:'火',火:'金',金:'木'};
    const w=WX[tz], mw=WX[p.jian];
    const st=!w||!mw?'—':(w===mw?'旺':SH[mw]===w?'相':SH[w]===mw?'休':KE[w]===mw?'囚':'死');
    const CS0={木:'亥',火:'寅',土:'申',金:'巳',水:'申'}; // 五行长生，水土同宫
    const WXG={甲:'木',乙:'木',丙:'火',丁:'火',戊:'土',己:'土',庚:'金',辛:'金',壬:'水',癸:'水'};
    const dgW=WXG[p.day[0]]||'', csAt=CS0[dgW]||'—';
    const ci=(p.chuan||[]).map(function(c){return c&&c.zhi;}).indexOf(tz);
    const shas=(p.shensha&&p.shensha[tz]||[]).map(function(x){ return Array.isArray(x)?x[0]:(x&&x.name)||x; }).filter(Boolean);
    const isBen=p.benming&&p.benming.zhi===d, isNian=p.xingnian&&p.xingnian.zhi===d;
    const csEq=panBranchCs(tz,d);
    const gsZhi=p.sike&&p.sike[0]?p.sike[0].zhi:'';
    const gsCs=gsZhi?(L.changsheng(p.day[0],gsZhi)||'—'):'—';
    const gsStart=CS0[dgW]||'—';
    const hg=panHourGan(p.day[0],tz)||'—';
    const dpGod=jb[d]||'—';
    const rel=panPalaceRel(jb[tz]||'',tz,d);
    const oMx=panMonthXiu(curMeta);
    const lines=[
      '地盘 '+d+' → 天盘 '+(g?g:'')+tz+(kongStr.indexOf(tz)>=0?'（旬空）':''),
      '天将：'+(jb[tz]||'—')+'　六亲：'+(L.liuqin(p.day[0],tz)||'—'),
      '长生：'+(L.changsheng(p.day[0],tz)||'—')+'（'+p.day[0]+dgW+'·长生'+csAt+'）　月令旺衰：'+st+'（月建 '+(p.jian||'—')+'）',
      '天地盘长生：'+(csEq||'—')+'（'+tz+(WX[tz]||'')+'临地盘'+d+'，五行长生起'+(CS0[WX[tz]]||'—')+'，水土同宫）　干上神长生：'+gsCs+'（'+p.day[0]+dgW+'长生起'+gsStart+'，干上神'+(gsZhi||'—')+'）',
      '时上遁干：'+hg+'（'+p.day[0]+'日五鼠遁）　地盘天将：'+dpGod+'（地盘'+d+'所乘天将）',
      '将神地关系：'+(rel.sym||'—')+(rel.desc?'（'+rel.desc+'）':''),
      '月宿：'+(oMx?(oMx.xiu+'宿（临'+oMx.zhi+'支，天盘'+oMx.zhi+'宫）'+(oMx.lunar&&window.Lunar?'　农历'+window.Lunar.format(oMx.lunar):'')):'无公历日期或逢闰月，不排月宿'),
      '三传：'+(ci<0?'不在三传':(['初','中','末'][ci]+'传'))+'　落宫：'+(p.chuan[ci]&&p.chuan[ci].di||d),
      '神煞：'+(shas.length?shas.join('、'):'—'),
      '与日干 '+p.day[0]+'：'+(L.liuqin(p.day[0],tz)||'—')+'　日支 '+p.day[1]+'（'+(WX[p.day[1]]||'—')+'）'+(tz===p.day[1]?'·同支':''),
      '与太岁：'+(p.year&&tz===String(p.year).slice(-1)?'同太岁':'—')+(isBen?'　本命落此宫':'')+(isNian?'　行年落此宫':'')
    ];
    /* 观变式宫格解释：取象（地支）＋天将乘临（天将×所乘天盘神）摘句 */
    if(window.KB){
      try{
        const xy=window.KB.xiangyiText&&window.KB.xiangyiText(tz);
        if(xy){
          const con=(xy.match(/^概念：(.*)$/m)||[])[1]||'';
          const wx=(xy.match(/^五行：(.*)$/m)||[])[1]||'';
          if(con||wx) lines.push('取象：'+(wx?'五行'+wx+'　':'')+(con?con.slice(0,150):''));
        }
        const ab=JIANG_ABBR[jb[tz]||'']||'';
        const cl=ab&&window.KB.tjclText&&window.KB.tjclText(ab,tz);
        if(cl) lines.push('天将乘临：'+cl.slice(0,150)+(cl.length>150?'…':''));
      }catch(e){}
    }
    showInfoLayer('宫位细读 · '+d+'宫',p.day+'日 '+p.jiang+'将 '+p.shi+'时',lines,{text:'查看本盘识格',fn:function(){ window.showPatternList(); }});
  }catch(e){
    showInfoLayer('宫位细读出错','地盘 '+d,['错误：'+(e&&e.message?e.message:e),'请重新起课后再点；若仍报错，把此条发给开发者。']);
  }
};
function panText(p){ if(!p)return'';
  const gz=x=>x?((L.xunGan(x.zhi,p.xun)||'空')+x.zhi):'—'; // 完整干支：旬干+地支，空亡标「空」
  const gateRaw=($('gate')&&$('gate').value||'').trim();
  const gate=gateRaw?gateRaw.replace(/门$/,'')+'门':'';
  const q=($('question')&&$('question').value||'').trim();
  const meta=curMeta||{}, sz=meta.sizhu||{};
  const four=[sz.year,sz.month,p.day,sz.hour].filter(Boolean).join(' ');
  const dstr=((meta.solarDate||'')+(meta.clock?' '+meta.clock:'')).trim();
  const orig=[dstr?'时间：'+dstr:'',four?'四柱：'+four:''].filter(Boolean).join('　');
  const mingTxt=p.ming?('本命'+p.ming+'上见'+gz(p.benming&&p.benming.shang)):'本命未给';
  const nianTxt=p.nian?('行年'+p.nian+'上见'+gz(p.xingnian&&p.xingnian.shang)):'行年未给';
  return `【盘面】${orig?orig+'　':''}${p.day}日 ${p.jiang}将 ${p.shi}时 月建${p.jian}${p.year?' 太岁'+p.year:''} 旬空${p.kong} 旬首${p.xun}${gate?'　门：'+gate:''}${q?'\n所占：'+q:''}\n四课：${p.sike.map(gz).join('/')}（天将：${p.sike.map(x=>x.jiang).join('/')}）\n三传：${p.chuan.map(x=>gz(x)+'('+x.jiang+'·'+x.lq+')').join(' → ')}　取法：${p.mode}　格：${hitNames(p,16)}\n${mingTxt}　${nianTxt}\n九宫(地盘位→天盘干支·天将)：${['巳','午','未','申','辰','酉','卯','戌','寅','丑','子','亥'].map(d=>d+'→'+gz({zhi:p.tianpan[d]})+p.jiangbu.map[p.tianpan[d]]).join(' ')}\n神煞：${L.D.map(z=>p.shensha[z]?.length?z+'['+p.shensha[z].map(s=>s[0]).join('·')+']':'').filter(Boolean).join(' ')}`; }
/* 判据库：core=核心判据（全部发）；full=核心判据＋标准判据全量按门追加
 * 45／46／47 方法正文原本在核心库后段（47 在 63%、46 在 96%），发卷时上移到「〇之前」之后、骨架总览之前，两种模式都靠前可见 */
function rulesFor(lvl){
  const core=window.PROMPT_CORE||'';
  if(!core) return '';
  const full=window.PROMPT_FULL||core;
  const gateRaw=($('gate')&&$('gate').value||'').trim();
  const gate=gateRaw?gateRaw.replace(/门$/,''):'';
  const GATE_SEC={
    官:['官门'],病:['病门'],财:['财门'],婚:['婚门'],宅:['宅门'],
    试:['试门','占试','考门'],讼:['讼门'],失:['失门','失物门'],行:['行门'],
    胎产:['胎产门','胎门'],天时:['天时门'],终身:['终身门'],前程:['前程门','官门'],
    谋望:['谋望门'],来意:['来意门'],比赛:['比赛门'],年运:['年运门','流年门'],
    其他:['其他门','通用']
  };
  const aliases=GATE_SEC[gate]||(gate?[gate+'门']:[]);
  const i47=core.indexOf('\n# 附：47 象典');
  const i46=core.indexOf('\n# 附：46 人随卦走');
  let head=core, b46='', b47='';
  if(i47>0&&i46>i47){
    b47=core.slice(i47+1,i46);
    b46=core.slice(i46+1);
    head=core.slice(0,i47);
  }
  let tail='', b45='';
  if(lvl==='full'&&full.length>core.length){
    tail=full.startsWith(core)?full.slice(core.length):full;
    const x=tail.indexOf('\n# 全量判据：形事类象断操作法');
    const y=tail.indexOf('\n# 全量判据：八条整改速查卡');
    if(x>=0&&y>x) b45=tail.slice(x+1,y);
  }
  const front=[b46,b45,b47].filter(Boolean).join('\n\n');
  let base=head;
  if(front){
    const k=head.indexOf('\n## 骨架总览');
    base=(k>0)?(head.slice(0,k)+'\n\n'+front+'\n'+head.slice(k)):(head+'\n\n'+front);
  }
  if(lvl!=='full'||!tail) return base;
  const parts=tail.split(/\n(?=#{1,2} )/);
  const KEY=/五步|六十一条|总则|断课稿|别做的事|神煞起例|起手|认门|铁律|查实|第一主轴/;
  const LIMIT=150000; let used=0; const extras=[];
  const seen=new Set();
  for(const ln of base.split('\n')) if(/^#{1,2} /.test(ln)) seen.add(ln.trim());
  for(const p of parts){
    const h=(p.split('\n')[0]||'').trim();
    if(!h||seen.has(h)||/^# 全量判据：形事类象断操作法/.test(h)) continue;
    if(KEY.test(h)&&used+p.length<=LIMIT){ seen.add(h); extras.push(p); used+=p.length; }
  }
  if(gate) for(const p of parts){
    const h=(p.split('\n')[0]||'').trim();
    if(!h||seen.has(h)) continue;
    if(!/〇前/.test(h)&&aliases.some(a=>h.includes(a))&&used+p.length<=LIMIT){ seen.add(h); extras.push(p); used+=p.length; }
  }
  return extras.length?(base+'\n\n'+extras.join('\n')):base;
}
function hasRushou(text){
  const head=String(text||'').slice(0,1200);
  return /形\s*[＝=]/.test(head)&&/(落事|人位)/.test(head)&&/字象/.test(head)&&/(动势|断\s*[＝=])/.test(head);
}
function sysPrompt(){
  const lvl=$('promptLevel').value||'core';
  const rules=rulesFor(lvl);
  const principles=`【总原则（每课必守，先于一切）】\n1. 详细看盘面：四课三传、天将、六亲、神煞、旬空、禄马、年命逐位看过，落到位次、旺衰、空墓绝、刑冲合害。看盘必检位次（每课逐位写过、不许遗漏）：①发用（初传）②干上③时（占时地支，非时上神／太阳）——三处必看、已做实即已成判断主快、末传与盘外不得压反转；④年命入四课三传（落干上/支上/四课/三传）必看；⑤年命上的类神、救神（子孙/天医/生气/德神/贵人）必看、须点名其位与旺衰空实、不许漏。年命最要紧、能反转局面、是唯一能翻案之处——年命不受\"末传与盘外不压已成判断\"之限（该铁律盘外神将指行年/太岁/月建，年命除外），命上见类神救神旺相不空或年命入传克应即可翻案，但须有据、不许空口拿年命二字翻案；官门青龙主象仍按官门专章独立成立。\n2. 课体课格与判据一起看：先认门、查课体强弱，写出「本课读作」，再逐条核对判据。\n3. 对判据要仔细研读：主句与限句一起看，门、类、位次、层都对上才许用，不许只抄半句或自造。\n4. 不分门跨而错用：别门的否决项、主轴、读法不许搬用（如空墓绝在病门与财官门相反）。\n5. 类不同，同一判据意义不同：先定「这一位在这道题里是谁」，再按本门本类读。\n6. 明文铁律不漏：六十一条铁律与〇前总则逐条自查，落点须能回查库内原文。\n\n8. ★硬约束·末传与盘外不得压已成判断：初传/干上/时已把判断做实即为已成判断、主快，末传与四课三传外神将（年命/行年/太岁/月建等）只表以后变化、不得翻案或下调把握度、严禁据以改判；末传空默认应期、唯真玄空破碎才否决。\n9. ★硬约束·官门青龙与格双主象并列、都重要、互不压制：格不成只否乙线、不得压青龙主象结论与把握度、不得据此判升迁不成；青龙旺不掩格不成。官门升迁成败的唯一开关＝青龙主象是否成立（旺相不空且得禄/印/马任一样「或」月建填，是「或」不是「且」）：主象成立即定能升，官星禄马入不入传、空不空、闭口坐墓、格成不成、末传空只降升哪一级/快慢/到任迟速，不改能升方向；只有主象休囚落空又无填才判不成。官星是站牌(无马不走)/看格不看克/官星空贵而无位/有官无印有位无凭/铸印先查印星/禄马坐墓/盘外官星禄马不入传，均为青龙主象成立后的细节层，严禁据此把能升翻成偏不成或实职无承。\n10. ★硬约束·禄马只认四课三传内现者、盘外不得压青龙；帘幕贵人只按日干贵位起，丑未仅甲戊庚日成立，不许见丑未就当帘幕、不许单凭帘幕临干断落选。\n11. ★硬约束·看盘必检位次（每课逐位写过、写进判词，漏一处＝没看盘不许出断语）：发用（初传）／干上／时（占时地支）三处必看、已做实即主快、末传与盘外不得压反转；年命入四课三传（落干上/支上/四课/三传）要看、命上类神救神（子孙/天医/生气/德神/贵人）也要看、不许漏；年命最要紧、能反转局面、唯一能翻案——年命不受\"末传与盘外不压已成判断\"之限（盘外神将指行年/太岁/月建，年命除外），命上见类神救神旺相不空或年命入传克应即可翻案、须有据。\n12. ★凡课必读·凡占总诀通用断法（《壬窍》，读法层不改成败）：①阴神为事之主——阳神为现阴神为藏，吉凶系于阴神，类在地盘即阴神、天盘即阳神，必看类神阴阳神生克；②重年命不重类神——凶神欲年命制之、吉神欲年命生合之，年命有路则应、临身虽无路亦应；③因类为言——所占何事看何类，非其事类勿言，类到则神煞应之、神煞随类而变；④月建引出——藏现俱无全无根柢须月建引出反凶为吉；⑤八占八门——正时先锋／时上值事／日上外事／辰上内事／初发端／中移易／末归计／年命变体；⑥喜惧空亡——凶神喜空吉神惧空、游行空尚存二三落底空全无；⑦课体吉凶随门转——最吉之课占病则凶；⑧四位占取用爻——三阴一阳以阳为用、三阳一阴以阴为用、二阴二阳以将为用；⑨旺衰第一枢机——旺从四时／相生／随日辰／从多，用神为衰旺之本；⑩丁主变动马主迁动。限句：本节只定认象读法与应期，不新增吉凶、不推翻案卷成败；官门青龙唯一开关、幕贵口径、年命唯一翻案按案卷／已定铁律。`;
  return `${principles}\n\n【入手八行·输出首段，先于一切】正文第一段必须先写这八行（每项一行，不得省略、合并或用占位符，写在六项硬检与判前七填之前；按 45／46：认形→落事→字象→类核验→象→断→办法）：形＝…｜落事：问事＝…｜现况＝…｜人位＝…｜类核验＝…｜字象＝（逐字落位：字→门×类→象｜取舍；未识写未识）｜象＝…｜动势→断＝…｜办法＝…（指到盘上某形）。形＝盘上两处以上的位置关系（加临／进退／夹引从／空破墓闭／格名／逼克／合冲）；形写不出＝停——只回「形未出，缺：…」不出结论；类神不得写在形前；字象未定门类不填；象必须是一句「谁 对 谁 做了什么」白话句，不许写成条款或三证；现况只作填位、定段、验门，不当结论；断＝动势对二值，应期后置；办法从象的阻点／通路出，不许套话。\n\n你是大六壬断课专家，严格按以下判据体系断课。判据在手，不许凭空发挥；每条断语都要落到盘上具体的字（哪一课哪一传、什么天将神煞、什么应期月），不许说「压力大、有转机」这类放之四海皆准的层话。问什么答什么，说不清的写「不识」。\n\n${rules}\n\n${window.PROMPT_ORACLE ? ('\n\n' + window.PROMPT_ORACLE) : ''}\n\n【课体／课格／毕法目录（300条，识格只作结构提示，不作断语；唯干支五态（生／败／死／墓／绝）取象与三传关系（初末吉凶／三传递生克／传干支／末助初／传墓入墓／前后引从／三传空）已在取象层放开为可下断语，照 ORACLE 判语读（含限句））】\n${window.PATTERN_DIGEST||''}${styleBlock()}${kbContextFor(curPan)}

输出顺序：先写「总体判断」（直说结论、轻重、把握），再写「判断细节」（站位→课名→三层→断→应期→把握）。「讨论整合重写」也照此顺序。`;
}
async function ask(text){
  if(busy)return;
  const prov=providerOf();
  const endpoint=chatEndpoint();
  const key=currentKey();
  if(!endpoint){ alert('请先在「设置」填写 API 地址'); const t=document.querySelector('[data-p=p4]'); if(t)t.click(); return; }
  if(!key && prov.id!=='custom'){ alert('请先在「设置」填 '+prov.name+' 的 API Key'); const t=document.querySelector('[data-p=p4]'); if(t)t.click(); return; }
  busy=true; $('btnSend').disabled=true;
  const bubble=addMsg('…','正在断课…');
  chat.push({role:'user',content:(panText(curPan)?panText(curPan)+'\n\n':'')+(text||'请按此盘断课')});
  try{
    const mdl=($('model')&&$('model').value.trim())||(prov.models&&prov.models[0])||'';
    const body={model:mdl,messages:[{role:'system',content:sysPrompt()},...chat.slice(-12)],stream:false};
    applyThinkParam(body,prov);
    const resp=await Bridge.call({url:endpoint,key,body});
    let answer=resp;
    if(!hasRushou(answer)){
      try{
        const fixBody=Object.assign({},body,{messages:[{role:'system',content:sysPrompt()},...chat.slice(-12),{role:'assistant',content:answer},{role:'user',content:'上面的断课没有以「入手八行」开头。请保留原判断，按同一格式整篇重写：正文第一段必须先写「入手八行」（每项一行，写在「总体判断」之前）：形＝…｜落事：问事＝…｜现况＝…｜人位＝…｜类核验＝…｜字象（逐字落位：字→门×类→象｜取舍；未识写未识）＝…｜象＝…｜动势→断＝…｜办法＝…（指到盘上某形）。形写不出＝停：只回「形未出，缺：…」不出结论；类神不得写在形前；象必须是一句「谁 对 谁 做了什么」白话句。只输出重写后的全文，不要解释。'}]});
        const fixed=await Bridge.call({url:endpoint,key,body:fixBody});
        if(fixed&&hasRushou(fixed)) answer=fixed.trim();
      }catch(e){}
    }
    chat.push({role:'assistant',content:answer});
    bubble.querySelector('.who').textContent='AI';
    const bb=bubble.querySelector('.bubble');
    bb.innerHTML=renderMd(answer); bb.classList.add('md','md-body');
  }catch(e){ bubble.querySelector('.who').textContent='错误'; bubble.querySelector('.bubble').textContent='请求失败：'+(e&&e.message?e.message:e); }
  busy=false; $('btnSend').disabled=false; $('chat').scrollTop=$('chat').scrollHeight;
}
$('btnAsk').onclick=()=>{
  if(!curPan){ alert('请先起课'); return; }
  // 断课前用当前表单重新同步盘面（年命/日/将/时等改了未重新起课时，以表单为准）
  const fp={day:$('day').value.trim().replace('日',''),jiang:$('jiang').value.trim(),shi:$('hour').value,
    jian:$('jian').value.trim(),year:$('year').value.trim(),ming:$('ming').value.trim(),nian:$('nian').value.trim()};
  const changed=['day','jiang','shi','jian','year','ming','nian'].some(k=>fp[k]!==curPan[k]);
  if(changed){ try{ curPan=L.paiPan(fp); curMeta=formMeta(curPan); paintPan(); findSameCases(true); renderKbHit(curPan); }catch(e){} }
  document.querySelector('[data-p=p3]').click();
  if($('chatSaveMsg')) $('chatSaveMsg').textContent='';
  const q=$('question').value.trim()||'请按此盘断课';
  chat=[]; $('chat').innerHTML=''; addMsg('我',q); ask(q);
  updateChatHeader();
};
$('btnSend').onclick=()=>{ const t=$('input').value.trim(); if(!t)return; $('input').value=''; addMsg('我',t); ask(t); };
$('input').addEventListener('keydown',e=>{ if(e.key==='Enter'&&!e.shiftKey){e.preventDefault();$('btnSend').click();} });
if($('btnClearChat')) $('btnClearChat').onclick=()=>{
  if(chat.length&&!confirm('清空当前对话？')) return;
  chat=[]; $('chat').innerHTML=''; addMsg('AI','对话已清空。可继续提问，或重新起课。');
  if($('chatSaveMsg')) $('chatSaveMsg').textContent='';
};

/* ===== 设置 / 服务商 / 风格 / 快捷问题 ===== */
const PROVIDERS=[
 {id:'deepseek',name:'深度求索 DeepSeek',base:'https://api.deepseek.com',models:['deepseek-flash','deepseek-v4-pro','deepseek-chat','deepseek-reasoner']},
 {id:'openai',name:'OpenAI',base:'https://api.openai.com/v1',models:['gpt-4o','gpt-4o-mini','o1','o3-mini']},
 {id:'qwen',name:'通义千问（阿里云 DashScope）',base:'https://dashscope.aliyuncs.com/compatible-mode/v1',models:['qwen-max','qwen-plus','qwen-turbo','qwen3-max','qwen3.5-plus']},
 {id:'glm',name:'智谱 GLM',base:'https://open.bigmodel.cn/api/paas/v4',models:['glm-4.7','glm-4.6','glm-4.5','glm-4-flash','glm-5.2','glm-5.3','glm-5.4']},
 {id:'kimi',name:'月之暗面 Kimi',base:'https://api.moonshot.cn/v1',models:['kimi-k2.6','kimi-k2','kimi-k3','moonshot-v1-8k','moonshot-v1-128k']},
 {id:'wenxin',name:'文心（百度千帆）',base:'https://qianfan.baidubce.com/v2',models:['ernie-4.5','ernie-4.0','ernie-3.5-8k']},
 {id:'spark',name:'讯飞星火',base:'https://spark-api-open.xf-yun.com/v1',models:['lite','generalv3.5','spark-x']},
 {id:'doubao',name:'豆包（火山方舟）',base:'https://ark.cn-beijing.volces.com/api/v3',models:['doubao-pro','doubao-lite','doubao-seed','doubao-deep-thinking']},
 {id:'baichuan',name:'百川',base:'https://api.baichuan-ai.com/v1',models:['baichuan4','baichuan3-turbo']},
 {id:'lingyi',name:'零一万物',base:'https://api.lingyiwanwu.com/v1',models:['yi-lightning']},
 {id:'stepfun',name:'阶跃星辰',base:'https://api.stepfun.com/v1',models:['step-2','step-1-flash']},
 {id:'siliconflow',name:'硅基流动',base:'https://api.siliconflow.cn/v1',models:['deepseek-ai/DeepSeek-V3','Qwen/Qwen3-8B','zai-org/GLM-4.6']},
 {id:'hunyuan',name:'腾讯混元',base:'https://api.hunyuan.cloud.tencent.com/v1',models:['hunyuan-turbos-latest','hunyuan-turbo','hunyuan-thinking']},
 {id:'minimax',name:'稀宇 MiniMax',base:'https://api.minimax.io/v1',models:['MiniMax-M2','MiniMax-M1']},
 {id:'gemini',name:'谷歌 Gemini（OpenAI 兼容）',base:'https://generativelanguage.googleapis.com/v1beta/openai',models:['gemini-2.0-flash','gemini-1.5-pro']},
 {id:'mistral',name:'Mistral',base:'https://api.mistral.ai/v1',models:['mistral-large','mistral-small']},
 {id:'custom',name:'自定义接口',base:'',models:[]}
];
const THINK_CAP={
 deepseek:{key:'thinking',wrap:true,always:true},
 qwen:{key:'enable_thinking',wrap:false},
 glm:{key:'thinking',wrap:true},
 kimi:{key:'thinking',wrap:true},
 doubao:{key:'thinking',wrap:true},
 hunyuan:{key:'thinking',wrap:true}
};
const PROMPT_STYLES={
 standard:'',
 classic:'【断课风格·古籍考据·理法派】在严格遵守上方总原则、铁律与入手八行的前提下，论证侧重古籍考据与理法：先盘面实录（取传法/贵人昼夜/月将），再课体定格（引课经/毕法原文并标出处），再理气分析（类神、旺相休囚、空亡、刑冲破合，逐条写明依据），再象义辨析（古法本象、多家说法差异），最后理法总结；不得堆砌神煞、不得以风格为由省略入手八行或违反铁律。',
 practical:'【断课风格·实战占断·事向派】在严格遵守上方总原则、铁律与入手八行的前提下，表达侧重实战：先定主客与专用类神，再按三传推时序（初发端/中移易/末归计，标快慢应期线索），点明阻碍与助力、空亡不实、合绊之处，给出人事情态与进退建议；结论直给但必须落盘上字，不得脱离占题空谈。',
 teaching:'【断课风格·教学向导·拆解派】在严格遵守上方总原则、铁律与入手八行的前提下，按教学步骤展开：基础标定（最先要抓的关键点）→识课体→定用神与类神→逐传拆解（每步带提问式引导）→神将组合取象原则→风险与验证点→一条可存入案例库的学习笔记；推理路径完整可复盘，不得因教学口吻而省略入手八行或违反铁律。'
};
const DEFAULT_QUICK=[
 '解本课：请按判据完整断此课',
 '三传取象：逐传看象与人事',
 '应期参考：应期在何时？请细分月份',
 '同类古例：查同课古例并对照',
 '财运如何？财在何处、何时得',
 '婚姻感情如何？对方与结果',
 '事业官运如何？能否升迁',
 '疾病吉凶与愈期',
 '考试功名能否通过',
 '出行是否顺利',
 '失物能否找回',
 '年命与行年对此事影响如何'
];
function providerOf(){
  const el=$('provider');
  const id=(el&&el.value)||Bridge.get('liuren_provider','deepseek');
  return PROVIDERS.find(p=>p.id===id)||PROVIDERS[0];
}
function currentKey(){
  const v=($('apikey')&&$('apikey').value||'').trim();
  if(v) return v;
  const id=providerOf().id;
  let keys={}; try{ keys=JSON.parse(Bridge.get('liuren_keys','{}')||'{}'); }catch(e){}
  if(keys[id]) return keys[id];
  return Bridge.get('liuren_key','');
}
function chatEndpoint(){
  const prov=providerOf();
  let base=(($('baseUrl')&&$('baseUrl').value)||Bridge.get('liuren_base','')||prov.base||'').trim().replace(/\/+$/,'');
  if(!base) base=prov.base||'';
  if(!base) return '';
  return /\/chat\/completions$/.test(base)?base:base+'/chat/completions';
}
function applyThinkParam(body,prov){
  const th=($('think')&&$('think').value)||Bridge.get('liuren_think','false');
  const cap=THINK_CAP[prov.id];
  if(!cap) return;
  if(th==='true'){ body[cap.key]=cap.wrap?{type:'enabled'}:true; }
  else if(cap.always){ body[cap.key]=cap.wrap?{type:'disabled'}:false; }
}
function fillProviderOptions(){
  const sel=$('provider'); if(!sel) return;
  sel.innerHTML=PROVIDERS.map(p=>`<option value="${p.id}">${esc(p.name)}</option>`).join('');
  sel.value=Bridge.get('liuren_provider','deepseek');
  if(!sel.value) sel.value='deepseek';
}
function syncProviderUI(provId,loadDefaults){
  const prov=PROVIDERS.find(p=>p.id===provId)||PROVIDERS[0];
  const dl=$('modelList'); if(dl) dl.innerHTML=(prov.models||[]).map(m=>`<option value="${esc(m)}">`).join('');
  if(loadDefaults){
    $('baseUrl').value=Bridge.get('liuren_base','')||prov.base||'';
    if(loadDefaults==='switch'){
      $('model').value=(prov.models&&prov.models[0])||'';
      $('baseUrl').value=prov.base||'';
    }
    let keys={}; try{ keys=JSON.parse(Bridge.get('liuren_keys','{}')||'{}'); }catch(e){}
    $('apikey').value=keys[prov.id]!=null?keys[prov.id]:(prov.id==='deepseek'?Bridge.get('liuren_key',''):'');
  }
  const hint=$('provHint');
  if(hint) hint.textContent=prov.id==='custom'?'自定义接口：填完整 OpenAI 兼容地址与模型名；Key 可留空（如本地无鉴权服务）。':'接口需兼容 OpenAI Chat Completions（POST，返回 choices[0].message.content）。切换服务商会自动填入默认地址与模型，Key 按服务商分别保存。';
}
function loadSet(){
  fillProviderOptions();
  const prov=Bridge.get('liuren_provider','deepseek');
  $('baseUrl').value=Bridge.get('liuren_base','');
  $('model').value=Bridge.get('liuren_model','deepseek-flash');
  syncProviderUI(prov,true);
  if(!$('model').value) $('model').value=(providerOf().models&&providerOf().models[0])||'';
  $('promptLevel').value=Bridge.get('liuren_level','core');
  $('promptStyle').value=Bridge.get('liuren_style','standard');
  $('think').value=Bridge.get('liuren_think','false');
  $('trueSolar').checked=String(Bridge.get('liuren_trueSolar','false'))==='true';
  $('oracleOn').checked=String(Bridge.get('liuren_oracle','false'))==='true';
  $('longitude').value=Bridge.get('liuren_longitude','');
  ['jiyin','liqi','zhizhi','keti','flz','shensha','same','guji','kejing','kelibifa','xiangyi','liuqin','changsheng','tjcl'].forEach(k=>{
    const el=$('kb_'+k); if(el) el.checked=String(Bridge.get('liuren_kb_'+k,'1'))==='1';
  });
  if(Bridge.get('liuren_kbBudget_mig','0')!=='1'){ Bridge.set('liuren_kbBudget','150000'); Bridge.set('liuren_kbBudget_mig','1'); }
  $('kbBudget').value=Bridge.get('liuren_kbBudget','150000');
  const qe=$('quickEdit'); if(qe) qe.value=quickList().join('\n');
}
if($('provider')) $('provider').addEventListener('change',()=>{ syncProviderUI($('provider').value,'switch'); });
$('btnSave').onclick=()=>{
  const prov=providerOf();
  const key=($('apikey').value||'').trim();
  Bridge.set('liuren_provider',prov.id);
  Bridge.set('liuren_base',($('baseUrl').value||'').trim());
  let keys={}; try{ keys=JSON.parse(Bridge.get('liuren_keys','{}')||'{}'); }catch(e){}
  if(key) keys[prov.id]=key; else delete keys[prov.id];
  Bridge.set('liuren_keys',JSON.stringify(keys));
  Bridge.set('liuren_key',key);
  Bridge.set('liuren_model',($('model').value||'').trim());
  Bridge.set('liuren_level',$('promptLevel').value);
  Bridge.set('liuren_style',$('promptStyle').value);
  Bridge.set('liuren_think',$('think').value);
  Bridge.set('liuren_trueSolar',$('trueSolar').checked?'true':'false');
  Bridge.set('liuren_oracle',$('oracleOn').checked?'true':'false');
  Bridge.set('liuren_longitude',$('longitude').value.trim());
  ['jiyin','liqi','zhizhi','keti','flz','shensha','same','guji','kejing','kelibifa','xiangyi','liuqin','changsheng','tjcl'].forEach(k=>{
    const el=$('kb_'+k); if(el) Bridge.set('liuren_kb_'+k,el.checked?'1':'0');
  });
  Bridge.set('liuren_kbBudget',$('kbBudget').value);
  $('setMsg').innerHTML='<span class="ok">已保存到本机</span>';
};
function quickList(){
  try{
    const a=JSON.parse(Bridge.get('liuren_quick','[]')||'[]');
    if(Array.isArray(a)&&a.length) return a.map(x=>String(x||'').trim()).filter(Boolean).slice(0,12);
  }catch(e){}
  return DEFAULT_QUICK.slice();
}
function renderQuick(){
  const box=$('quickChips'); if(!box) return;
  const arr=quickList();
  box.innerHTML=arr.map((q,k)=>`<span class="chip" data-k="${k}">${esc(q)}</span>`).join('');
  box.querySelectorAll('.chip').forEach(el=>el.onclick=()=>{
    if(!curPan){ alert('请先起课排盘'); return; }
    const t=arr[+el.dataset.k]; if(!t) return;
    addMsg('我',t); ask(t);
  });
}
if($('btnQuickSave')) $('btnQuickSave').onclick=()=>{
  const arr=$('quickEdit').value.split(/\n+/).map(x=>x.trim()).filter(Boolean).slice(0,12);
  if(!arr.length){ $('quickMsg').textContent='至少保留一条快捷问题'; return; }
  Bridge.set('liuren_quick',JSON.stringify(arr));
  $('quickMsg').innerHTML='<span class="ok">已保存 '+arr.length+' 条快捷问题</span>';
  renderQuick();
};
if($('btnQuickReset')) $('btnQuickReset').onclick=()=>{
  Bridge.set('liuren_quick',JSON.stringify(DEFAULT_QUICK));
  $('quickEdit').value=DEFAULT_QUICK.join('\n');
  $('quickMsg').innerHTML='<span class="ok">已恢复默认 12 条</span>';
  renderQuick();
};
window.addEventListener('DOMContentLoaded',loadSet);


/* ===== 本地资料库：本课命中 / 阅读 / AI 上下文 ===== */
function styleBlock(){
  const st=Bridge.get('liuren_style','standard');
  const tx=PROMPT_STYLES[st];
  return tx?('\n\n'+tx):'';
}
function kbOptions(){
  const on=k=>String(Bridge.get('liuren_kb_'+k,'1'))==='1';
  return {jiyin:on('jiyin'),liqi:on('liqi'),zhizhi:on('zhizhi'),keti:on('keti'),flz:on('flz'),shensha:on('shensha'),same:on('same'),guji:on('guji'),kejing:on('kejing'),kelibifa:on('kelibifa'),xiangyi:on('xiangyi'),liuqin:on('liuqin'),changsheng:on('changsheng'),tjcl:on('tjcl')};
}
function kbSourcesForPan(p){
  if(!window.KB||!p) return [];
  const gate=($('gate')&&$('gate').value||'').trim();
  const hits=(p._hits||[]).map(h=>h.name).concat(String(p.mode||'').split(/[^\u4e00-\u9fa5]+/)).filter(Boolean);
  const src=KB.makeSources(p,{gate,hits});
  const same=sameCasesForCur();
  if(same.length){
    src.push({key:'same',title:'同盘古案（四课三传全同 · '+same.length+' 条）',
      text:same.slice(0,12).map(c=>'【'+c.src+' '+c.id+'】'+(c.q||'')+'｜'+c.day+'日 '+c.jiang+'将 '+c.shi+'时\n'+(c.text||'').slice(0,500)).join('\n\n')});
  }
  return src;
}
function kbContextFor(pan){
  if(!window.KB||!pan) return '';
  const opts=kbOptions();
  const budget=parseInt(Bridge.get('liuren_kbBudget','150000'),10)||150000;
  const sources=kbSourcesForPan(pan).filter(s=>opts[s.key]);
  if(!sources.length) return '';
  const CAP={jiyin:6000,zhizhi:5000,liqi:2500,keti:3000,flz:4500,shensha:2500,same:2500,guji:2000,kejing:3000,kelibifa:3000,xiangyi:3000,liuqin:2000,changsheng:1500,tjcl:2500};
  const scale=Math.max(1,budget/16000);
  let used=0; const part=[];
  for(const s of sources){
    if(used>=budget) break;
    let t=s.text||'';
    const cap=Math.max(0,Math.min(Math.round((CAP[s.key]||3000)*scale),budget-used));
    if(cap<=80) break;
    let cut=false;
    if(t.length>cap){ t=t.slice(0,cap); cut=true; }
    part.push('【'+s.title+'】\n'+t+(cut?'\n（以上为按上限截断的节选，全文可在 App「资料」页查看）':''));
    used+=t.length+60;
  }
  if(!part.length) return '';
  return '\n\n【本地资料库·本课检索（仅供参校，非硬判据；与上方判据库/总原则/铁律冲突时，以判据库与铁律为准。参校资料中如出现与本App既定口径不同者，从本App判据：如十干派除日禄外只对照不作断、胎神从五行派火土同宫）】\n'+part.join('\n\n');
}
function renderKbHit(p){
  const el=$('kbHit'); if(!el) return;
  if(!window.KB){ el.textContent='资料库未加载'; return; }
  if(!p){ el.textContent='排盘后自动按日柱与干上神检索本地资料库。'; return; }
  try{
    const gate=($('gate')&&$('gate').value||'').trim();
    const hits=(p._hits||[]).map(h=>h.name);
    const m=KB.match(p,{gate,hits});
    const rows=[];
    rows.push(['集应钤', m.jiyin?m.jiyin.title+' · '+m.jiyin.text.length+'字 — '+m.jiyin.text.replace(/\s+/g,' ').slice(0,62)+'…':'未收录']);
    rows.push(['理气', m.liqi?((m.liqi.raw['盘局']||'')+(m.liqi.raw['用神气势']?' · '+m.liqi.raw['用神气势'].slice(0,40)+'…':'')):'未收录']);
    rows.push(['直指', m.zhizhi?((m.zhizhi.raw['课体']||'')+'（'+m.zhizhi.keys.length+'家）'):'未收录']);
    rows.push(['课体象义', m.keti.entries.length?m.keti.entries.map(e=>e.name).join('、')+'（'+m.keti.entries.length+'条）':'无']);
    rows.push(['课经', m.kejing&&m.kejing.entries.length?m.kejing.names.join('、')+'（'+m.kejing.entries.length+'篇）':'无']);
    rows.push(['课例毕法', m.kelibifa&&m.kelibifa.length?m.kelibifa.length+' 句：'+m.kelibifa.slice(0,3).map(e=>e.ju).join('、')+(m.kelibifa.length>3?'…':''):'无']);
    rows.push(['取象', m.xiangyi&&m.xiangyi.length?'本盘 '+m.xiangyi.length+' 项：'+m.xiangyi.slice(0,6).map(e=>e.label).join('、')+(m.xiangyi.length>6?'…':''):'无']);
    rows.push(['六亲取象', m.liuqin&&m.liuqin.length?m.liuqin.map(e=>e.name).join('、'):'无']);
    rows.push(['长生十二宫', m.changsheng&&m.changsheng.length?m.changsheng.map(e=>e.name).join('、'):'无']);
    rows.push(['天将乘临', m.tjcl&&m.tjcl.length?'命中 '+m.tjcl.length+' 组：'+m.tjcl.slice(0,4).map(e=>e.godName+'乘'+e.zhi).join('、')+(m.tjcl.length>4?'…':''):'无']);
    rows.push(['神煞释义', m.shensha.length?'命中 '+m.shensha.length+' 个：'+m.shensha.slice(0,6).map(x=>x.name).join('、')+(m.shensha.length>6?'…':''):'无命中']);
    rows.push(['分类占验', (m.flz.entries.length?m.flz.entries.length+' 条':'无')+(m.flzCases.length?' · 同课古例 '+m.flzCases.length+' 条':'')]);
    const same=sameCasesForCur();
    if(same.length) rows.push(['同盘古案', same.length+' 条']);
    el.innerHTML=rows.map(r=>`<div class="kb-line"><b>${esc(r[0])}</b>：${esc(r[1])}</div>`).join('');
  }catch(e){ el.textContent='资料命中出错：'+(e&&e.message?e.message:e); }
}
window.showKbHit=function(){
  const p=curPan; if(!p){ alert('请先起课排盘'); return; }
  const sources=kbSourcesForPan(p);
  sheet('本课资料 · '+p.day+'日 '+p.jiang+'将 '+p.shi+'时','干上神 '+(p.sike[0]&&p.sike[0].zhi||'')+' · 集应钤 / 理气 / 直指 / 课经 / 课例毕法 / 课体象义 / 取象 / 六亲 / 长生 / 天将乘临 / 神煞 / 占验 / 古例 / 古籍',function(body){
    if(!sources.length){ body.innerHTML='<div style="padding:18px 0;color:#888">本盘无匹配资料</div>'; return; }
    const bar=document.createElement('div');
    bar.style.cssText='display:flex;gap:8px;align-items:center;padding:6px 0 8px;position:sticky;top:0;background:#fff;z-index:2;border-bottom:1px solid #eee';
    const all=document.createElement('button');
    all.textContent='全部展开';
    all.style.cssText='font-size:12px;padding:5px 10px;border-radius:6px;border:1px solid #d0d0d0;background:#fafafa;color:#333';
    const cnt=document.createElement('span'); cnt.style.cssText='font-size:11px;color:#999'; cnt.textContent='共 '+sources.length+' 项';
    bar.appendChild(all); bar.appendChild(cnt); body.appendChild(bar);
    const bds=[];
    sources.forEach(s=>{
      const wrap=document.createElement('div'); wrap.className='kb-acc';
      const hd=document.createElement('div'); hd.className='hd';
      hd.textContent=(s.title||s.key)+'（'+String(s.text||'').length+'字）';
      const bd=document.createElement('div'); bd.className='bd';
      bd.textContent=s.text||'';
      hd.onclick=()=>bd.classList.toggle('on');
      wrap.appendChild(hd); wrap.appendChild(bd); body.appendChild(wrap); bds.push(bd);
    });
    all.onclick=()=>{
      if(!bds.length) return;
      const open=!bds[0].classList.contains('on');
      bds.forEach(x=>x.classList.toggle('on',open));
      all.textContent=open?'全部收起':'全部展开';
    };
  });
};
function closeLayer(){ const d=document.getElementById('patternLayer'); if(d&&d.parentNode) d.parentNode.removeChild(d); }
function kbTextHtml(text){
  const raw=String(text==null?'':text);
  if(!raw) return '<span style="color:#888">（无内容）</span>';
  return raw.replace(/\r\n?/g,'\n').split('\n').map(ln=>{
    const h=/^#{1,3}\s+(.+?)\s*#*$/.exec(ln);
    if(h) return '<span class="rh">'+mdInline(mdEscape(h[1]))+'</span>';
    return mdInline(mdEscape(ln));
  }).join('\n');
}
function kbReader(title,hint,text){
  sheet(title,hint,function(body){
    const d=document.createElement('div');
    d.className='kb-reader-text';
    d.innerHTML=kbTextHtml(text);
    body.appendChild(d);
  });
}
function mkRelItem(title,preview,text,opts){
  opts=opts||{};
  const it=document.createElement('div'); it.className='kb-rel-item';
  const h=document.createElement('div'); h.className='ri-t'; h.textContent=title||'';
  it.appendChild(h);
  if(preview){ const p=document.createElement('div'); p.className='ri-p'; p.textContent=String(preview).slice(0,140); it.appendChild(p); }
  const btns=document.createElement('div'); btns.className='ri-btns';
  const bd=document.createElement('div');
  bd.style.cssText='display:none;margin-top:6px;padding:6px 7px;border-left:2px solid #d8dee8;background:#fff;white-space:pre-wrap;word-break:break-word;font-size:12px;line-height:1.75;color:#2a3444;max-height:260px;overflow-y:auto';
  bd.innerHTML=kbTextHtml(text||'');
  const bTxt=document.createElement('button'); bTxt.textContent='展开原文';
  bTxt.onclick=()=>{ const on=bd.style.display==='none'; bd.style.display=on?'block':'none'; bTxt.textContent=on?'收起':'展开原文'; };
  btns.appendChild(bTxt);
  if(opts.pan){ const bPan=document.createElement('button'); bPan.textContent='排此盘'; bPan.onclick=opts.pan; btns.appendChild(bPan); }
  if(opts.ai){ const bAi=document.createElement('button'); bAi.textContent='问 AI'; bAi.onclick=opts.ai; btns.appendChild(bAi); }
  it.appendChild(btns); it.appendChild(bd);
  return it;
}
function kbCaseRelItem(c){
  return mkRelItem('['+(c.src||'')+' '+(c.id||'')+'] '+(c.q||c.day||''),
    (c.day||'')+'日 '+(c.jiang||'')+'将 '+(c.shi||'')+'时 '+(c.keti||'')+(c.gate?' · '+c.gate+'门':''),
    KB.caseText(c),
    {pan:()=>{ closeLayer(); loadCaseToPan(c); }, ai:()=>askLearnCase(c)});
}
function openKbEntry(r){
  if(!r) return;
  let terms=[]; try{ terms=KB.relatedTerms(r)||[]; }catch(e){}
  sheet((r.cat?r.cat+' · ':'')+(r.title||''), terms.length?'关联词：'+terms.join(' / '):'本地知识库条目', function(body){
    const meta=document.createElement('div'); meta.className='kb-reader-meta';
    meta.innerHTML='<span class="tag">'+esc(r.cat||'知识')+'</span>'+terms.slice(0,6).map(t=>'<span class="tag">'+esc(t)+'</span>').join('');
    const acts=document.createElement('div'); acts.className='kb-reader-actions';
    const askBtn=document.createElement('button'); askBtn.textContent='问 AI 此条';
    const relBtn=document.createElement('button'); relBtn.textContent='相关库存案例 ↓';
    acts.appendChild(askBtn); acts.appendChild(relBtn);
    const txt=document.createElement('div'); txt.className='kb-reader-text'; txt.innerHTML=kbTextHtml(r.text||'');
    body.appendChild(meta); body.appendChild(acts); body.appendChild(txt);
    let relWrap=null;
    let cases=[];
    try{ cases=r._case?[r._case]:KB.relatedCases(r,8); }catch(e){ cases=[]; }
    if(cases&&cases.length){
      relWrap=document.createElement('div'); relWrap.className='kb-related';
      const rt=document.createElement('div'); rt.className='rt'; rt.textContent='相关库存案例（'+cases.length+' 条，可展开原文或直接排盘）';
      relWrap.appendChild(rt);
      cases.forEach(c=>relWrap.appendChild(kbCaseRelItem(c)));
      body.appendChild(relWrap);
    }
    askBtn.onclick=()=>askLearnEntry(r);
    relBtn.onclick=()=>{
      if(relWrap&&relWrap.scrollIntoView) relWrap.scrollIntoView({block:'start'});
      else fillLearn('请结合知识库讲解：'+(r.cat?r.cat+' · ':'')+(r.title||''));
    };
  });
}
function openCaseInKb(c){
  if(!c) return;
  const isMy=(c.src==='我的')||String(c.id||'').indexOf('my:')===0;
  const title=(isMy?'我的案例 · ':'库存案例 · ')+'['+(c.src||'')+' '+(c.id||'')+'] '+(c.q||'');
  const hint=(c.day||'')+'日 '+(c.jiang||'')+'将 '+(c.shi||'')+'时'+(c.keti?' · '+c.keti:'')+(c.gate?' · '+c.gate+'门':'')+(c.verdict?' · '+c.verdict:'');
  sheet(title,hint,function(body){
    const meta=document.createElement('div'); meta.className='kb-reader-meta';
    meta.innerHTML='<span class="tag">'+esc(isMy?'我的案例':'库存案例')+'</span>'
      +(c.gate?'<span class="tag">'+esc(c.gate)+'门</span>':'')
      +(c.verdict?'<span class="tag">'+esc(c.verdict)+'</span>':'')
      +((Array.isArray(c.tags)?c.tags:[]).map(t=>'<span class="tag">'+esc(t)+'</span>').join(''));
    const acts=document.createElement('div'); acts.className='kb-reader-actions';
    const panBtn=document.createElement('button'); panBtn.textContent='排此盘';
    const aiBtn=document.createElement('button'); aiBtn.textContent='问 AI 此案';
    acts.appendChild(panBtn); acts.appendChild(aiBtn);
    const txt=document.createElement('div'); txt.className='kb-reader-text'; txt.innerHTML=kbTextHtml(KB.caseText(c));
    body.appendChild(meta); body.appendChild(acts); body.appendChild(txt);
    const chatArr=Array.isArray(c.chat)?c.chat:[];
    if(chatArr.length){
      const cw=document.createElement('div'); cw.style.cssText='margin-top:10px;border-top:1px dashed #d8dee8;padding-top:8px';
      renderCaseChat(cw,chatArr); body.appendChild(cw);
    }
    let rel=[]; try{ rel=KB.relatedForCase(c,10)||[]; }catch(e){}
    if(rel.length){
      const wrap=document.createElement('div'); wrap.className='kb-related';
      const rt=document.createElement('div'); rt.className='rt'; rt.textContent='相关知识点（'+rel.length+' 条，可展开原文或问 AI）';
      wrap.appendChild(rt);
      rel.forEach(e=>{
        wrap.appendChild(mkRelItem('【'+(e.cat||'')+'】'+(e.title||''), e.preview||'', e.text||'', {ai:()=>askLearnEntry(e)}));
      });
      body.appendChild(wrap);
    }
    panBtn.onclick=()=>{ closeLayer(); loadCaseToPan(c); };
    aiBtn.onclick=()=>askLearnCase(c);
  });
}
function showCaseKnowledge(c){ if(!c) return; openCaseInKb(c); }
let kbCur=[], kbLimit=40;
function showKbResult(r){
  if(!r) return;
  if(r._my) return openCaseInKb(r._my);
  if(r._case) return openCaseInKb(r._case);
  if(r.cat==='库存案例') return openCaseInKb({src:'',id:'',q:r.title||'',text:r.text||''});
  openKbEntry(r);
}
function myCaseEntry(c){
  const tags=(Array.isArray(c.tags)?c.tags:[]).filter(Boolean).join('、');
  return {cat:'我的案例',title:'['+(c.src||'我的')+' '+(c.id||'')+'] '+(c.q||c.day||'案例'),
    text:KB.caseText(c), _my:c,
    preview:(c.day||'')+'日 '+(c.jiang||'')+'将 '+(c.shi||'')+'时 '+(c.keti||'')+(c.gate?' · '+c.gate+'门':'')+(c.verdict?' · '+c.verdict:'')+(tags?' · '+tags:'')};
}
function myCaseMatch(c,kws){
  if(!kws||!kws.length) return true;
  const hay=(c.q||'')+' '+(c.question||'')+' '+(c.text||'')+' '+(c.day||'')+' '+(c.keti||'')+' '+(c.gate||'')+' '+(c.verdict||'')+' '+((Array.isArray(c.tags)?c.tags:[]).join(' '));
  return kws.every(k=>hay.indexOf(k)>=0);
}
function paintKbResults(res,cat,kw){
  const box=$('kbList'); if(!box) return;
  kbCur=res;
  if(!res.length){ box.innerHTML='<div class="hint">'+(cat==='我的案例'?'我的案例中无匹配；可在断课页或案例页存盘。':'无匹配资料。可换关键词，或清空关键词按分类浏览。')+'</div>'; return; }
  const show=res.slice(0,kbLimit);
  const left=res.length-show.length;
  box.innerHTML='<div class="hint" style="margin-bottom:4px">命中 '+res.length+' 条 · 已显示 '+show.length+' 条'+(cat==='全部'&&kw?'（全库搜索每类最多 40 条）':'')+'</div>'
    +show.map((r,k)=>`<div class="kb-row" data-k="${k}"><div class="kb-t"><span class="tag">${esc(r.cat||'')}</span>${esc(r.title||'')}</div><div class="kb-p">${esc(r.preview||'')}</div></div>`).join('')
    +(left>0?`<button class="kb-more" id="kbMore">加载更多（还有 ${left} 条）</button>`:'');
  box.querySelectorAll('.kb-row').forEach(el=>el.onclick=()=>showKbResult(kbCur[+el.dataset.k]));
  if($('kbMore')) $('kbMore').onclick=()=>{ kbLimit+=40; paintKbResults(kbCur,cat,kw); };
}
function renderKbList(resetPage){
  const box=$('kbList'); if(!box) return;
  if(!window.KB){ box.innerHTML='<div class="hint">资料库脚本未加载，请重装本版。</div>'; return; }
  if($('kbStat')) $('kbStat').textContent=KB.stats();
  const cat=$('kbCat')?$('kbCat').value:'全部';
  const kw=$('kbQ')?$('kbQ').value.trim():'';
  if(resetPage!==false) kbLimit=40;
  if(cat==='全部'&&!kw){
    let tiles=[]; try{ tiles=KB.indexList(); }catch(e){}
    const mine=myCases();
    const all=[{cat:'我的案例',name:'我的案例（本机）',n:mine.length,desc:'断课存盘案例与 AI 问答留档'}].concat(tiles);
    box.innerHTML='<div class="hint" style="margin-bottom:4px">完整索引 · '+all.length+' 类（点方块进入分类；上方输入关键词可全库搜索）</div>'
      +'<div class="kb-index-grid">'+all.map((t,i)=>'<div class="kb-index-tile" data-k="'+i+'"><b>'+esc(t.name||t.cat)+'</b><span>'+esc(t.desc||'')+'</span><div class="n">'+esc(String(t.n))+' 条</div></div>').join('')+'</div>';
    box.querySelectorAll('.kb-index-tile').forEach(el=>el.onclick=()=>{
      const t=all[+el.dataset.k]; if(!t) return;
      if($('kbCat')) $('kbCat').value=t.cat;
      renderKbList();
    });
    return;
  }
  const kws=kw?kw.split(/\s+/):[];
  let res=[];
  if(cat==='我的案例'){
    res=myCases().filter(c=>myCaseMatch(c,kws)).map(myCaseEntry);
  }else{
    try{ res=KB.search(cat,kw); }catch(e){ box.innerHTML='<div class="hint">检索出错：'+esc(e&&e.message?e.message:e)+'</div>'; return; }
    if(res.length===1&&res[0].cat==='提示'){ box.innerHTML='<div class="hint">'+esc(res[0].preview||res[0].title)+'</div>'; return; }
    if(cat==='全部'&&kw){
      const mine=myCases().filter(c=>myCaseMatch(c,kws)).slice(0,20).map(myCaseEntry);
      if(mine.length) res=mine.concat(res);
    }
  }
  paintKbResults(res,cat,kw);
}
/* ===== AI 学问：本地知识库检索 + AI 讲解 ===== */
let learnMsgs=[], learnBusy=false;
function learnAdd(who,html,isMd,srcText){
  const box=$('learnChat'); if(!box) return null;
  const me=who==='我';
  const d=document.createElement('div'); d.className='learn-msg'+(me?' me':'');
  const ava=document.createElement('div'); ava.className='ava'; ava.textContent=me?'我':'壬';
  const wrap=document.createElement('div'); wrap.className='wrap';
  const b=document.createElement('div'); b.className='bubble'+(isMd?' md-body':'');
  if(isMd) b.innerHTML=html; else b.textContent=html;
  wrap.appendChild(b);
  if(srcText){ const s=document.createElement('div'); s.className='learn-src'; s.textContent=srcText; wrap.appendChild(s); }
  d.appendChild(ava); d.appendChild(wrap);
  box.appendChild(d); box.scrollTop=box.scrollHeight; return d;
}
function learnWelcome(){
  const box=$('learnChat'); if(!box) return;
  if(box.children.length) return;
  learnAdd('AI','你好，我是知识库学问助教。可以问：某课体怎么断、某神煞怎么取、某门看什么、某条判据怎么理解；我会先检索本地知识库与库存案例，再据此讲解。',false,'');
}
function learnReady(){
  try{ return !!(chatEndpoint()&&(currentKey()||providerOf().id==='custom')); }catch(e){ return false; }
}
function fillLearn(q){
  const tab=document.querySelector('[data-p=p6]'); if(tab) tab.click();
  if($('learnInput')) $('learnInput').value=q;
  if(learnReady()&&$('learnSend')){ $('learnSend').click(); }
  else{
    if($('learnMsg')) $('learnMsg').textContent='已填入问题；到「设置」配置 API 后可点「问」';
    if($('learnInput')) $('learnInput').focus();
  }
}
function askLearnEntry(r){
  if(!r) return;
  closeLayer();
  fillLearn('请结合知识库与相关库存案例讲解：'+(r.cat?r.cat+' · ':'')+(r.title||''));
}
function askLearnCase(c){
  if(!c) return;
  closeLayer();
  const ri=replayInfo(c);
  const bits=[];
  const t=((ri.date||'')+(ri.clock?' '+ri.clock:'')).trim(); if(t) bits.push('原盘时间'+t);
  const sz=[ri.sizhu.year,ri.sizhu.month,ri.day,ri.sizhu.hour].filter(Boolean).join(' ');
  if(sz) bits.push('四柱'+sz);
  bits.push((ri.day||'')+'日 '+(ri.jiang||'')+'将 '+(ri.shi||'')+'时'+(ri.jian?' 月建'+ri.jian:''));
  if(ri.ming||ri.nian) bits.push('年命：'+(ri.ming?'本命'+ri.ming:'')+(ri.ming&&ri.nian?'，':'')+(ri.nian?'行年'+ri.nian:''));
  if(ri.gate) bits.push('原门：'+(ri.gate==='胎产'?'胎产门':ri.gate+'门'));
  fillLearn('请讲解案例【'+(c.src||'')+' '+(c.id||'')+'】'+(c.q||'')+'（'+bits.join('；')+'）；并指出对应的课格、判据与同类案例。');
}
async function learnAsk(q){
  q=String(q||'').trim();
  if(!q||learnBusy) return;
  if(!window.KB){ alert('知识库未加载，请重装本版'); return; }
  const prov=providerOf(), endpoint=chatEndpoint(), key=currentKey();
  if(!endpoint){ alert('请先在「设置」填写 API 地址'); const t=document.querySelector('[data-p=p4]'); if(t)t.click(); return; }
  if(!key&&prov.id!=='custom'){ alert('请先在「设置」填 '+prov.name+' 的 API Key'); const t=document.querySelector('[data-p=p4]'); if(t)t.click(); return; }
  learnBusy=true; if($('learnSend')) $('learnSend').disabled=true;
  const box=$('learnChat'); if(box&&!box.children.length) learnWelcome();
  learnAdd('我',q,false,'');
  if($('learnMsg')) $('learnMsg').textContent='正在检索本地知识库…';
  let hits=[]; try{ hits=KB.retrieve(q,8)||[]; }catch(e){ hits=[]; }
  const wait=learnAdd('AI','正在检索知识库并请 AI 讲解…',false,'');
  const ctx=hits.map((r,i)=>'【资料'+(i+1)+'｜'+(r.cat||'')+'｜'+(r.title||'')+'】\n'+String(r.text||'').slice(0,1200)).join('\n\n');
  const sys='你是「大六壬知识库」的 AI 学问助教。请只依据下方【本地知识库检索结果】回答用户问题；涉及断课口径必须遵守：条款带门、跨门不生效（别门的否决项、主轴、读法不许搬用），判课以判据库与六十一条铁律为准，未在本地资料出现的内容须明确写「本地库未载」，不得编造条款、出处或案例。引用时用「《分类 · 标题》」标注来源。回答用简体中文、Markdown（标题/列表/表格/粗体），先给结论，再给依据与例证对照，最后给学习要点。'
    +(hits.length?'\n\n【本地知识库检索结果（'+hits.length+' 条）】\n'+ctx:'\n\n【本地知识库检索结果】无直接命中，请如实说明本地库未载，只能给常识性说明。');
  try{
    const mdl=($('model')&&$('model').value.trim())||(prov.models&&prov.models[0])||'';
    const body={model:mdl,messages:[{role:'system',content:sys},...learnMsgs.slice(-6),{role:'user',content:q}],stream:false};
    applyThinkParam(body,prov);
    const resp=await Bridge.call({url:endpoint,key,body});
    const answer=String(resp||'').trim()||'（AI 未返回内容）';
    learnMsgs.push({role:'user',content:q},{role:'assistant',content:answer});
    if(learnMsgs.length>40) learnMsgs=learnMsgs.slice(-40);
    if(wait){
      const b=wait.querySelector('.bubble'); if(b){ b.classList.add('md-body'); b.innerHTML=renderMd(answer); }
      const src=document.createElement('div'); src.className='learn-src';
      src.textContent=hits.length?('参考：'+hits.slice(0,6).map(r=>(r.cat||'')+'·'+(r.title||'')).join('；')+(hits.length>6?' 等共 '+hits.length+' 条':'')):'本地库未检索到直接相关条目（回答中的「本地库未载」请留意）';
      const w=wait.querySelector('.wrap'); if(w) w.appendChild(src);
    }
    if($('learnMsg')) $('learnMsg').textContent='已检索 '+hits.length+' 条本地资料并完成讲解';
  }catch(e){
    if(wait){ const b=wait.querySelector('.bubble'); if(b) b.textContent='请求失败：'+(e&&e.message?e.message:e); }
    if($('learnMsg')) $('learnMsg').textContent='请求失败';
  }
  learnBusy=false; if($('learnSend')) $('learnSend').disabled=false;
  if(box) box.scrollTop=box.scrollHeight;
}
const KB_HOT=['伏吟','反吟','天乙贵人','三传','旬空','课体','求财','官运','婚姻','疾病','失物','出行'];
const LEARN_QUICK=['伏吟课怎么断？','天乙贵人怎么取？','财门求财看什么？','官门升迁看什么？','病门吉凶怎么判？','三传如何取象？'];
function initKbUI(){
  if($('kbHot')){
    $('kbHot').innerHTML=KB_HOT.map(w=>'<span class="chip" data-w="'+esc(w)+'">'+esc(w)+'</span>').join('');
    $('kbHot').querySelectorAll('.chip').forEach(el=>el.onclick=()=>{
      if($('kbCat')) $('kbCat').value='全部';
      if($('kbQ')) $('kbQ').value=el.dataset.w||'';
      renderKbList();
    });
  }
  if($('kbCat')) $('kbCat').onchange=()=>renderKbList();
  if($('kbGo')) $('kbGo').onclick=()=>renderKbList();
  if($('kbQ')) $('kbQ').addEventListener('keydown',e=>{if(e.key==='Enter')renderKbList();});
  if($('kbPan')) $('kbPan').onclick=()=>{ if(!curPan){alert('请先起课排盘');return;} window.showKbHit(); };
  if($('kbRandom')) $('kbRandom').onclick=()=>{
    if(!window.KB_JIYIN) return;
    const keys=Object.keys(window.KB_JIYIN);
    if(!keys.length) return;
    const k=keys[Math.floor(Math.random()*keys.length)];
    openKbEntry({cat:'集应钤',title:k.slice(0,2)+'日干上'+k.slice(2),text:window.KB_JIYIN[k]||''});
  };
  if($('btnKbHit')) $('btnKbHit').onclick=()=>{ if(!curPan){alert('请先起课排盘');return;} window.showKbHit(); };
  if($('btnKbOpen')) $('btnKbOpen').onclick=()=>{ const t=document.querySelector('[data-p=p6]'); if(t)t.click(); renderKbList(); };
  if($('learnQuick')){
    $('learnQuick').innerHTML=LEARN_QUICK.map(w=>'<span class="chip" data-w="'+esc(w)+'">'+esc(w)+'</span>').join('');
    $('learnQuick').querySelectorAll('.chip').forEach(el=>el.onclick=()=>{
      const q=el.dataset.w||''; if(!q) return;
      if($('learnInput')) $('learnInput').value=q;
      if($('learnSend')) $('learnSend').click();
    });
  }
  if($('learnSend')) $('learnSend').onclick=()=>{
    const q=($('learnInput')&&$('learnInput').value||'').trim(); if(!q) return;
    if($('learnInput')) $('learnInput').value='';
    learnAsk(q);
  };
  if($('learnInput')) $('learnInput').addEventListener('keydown',e=>{ if(e.key==='Enter'&&!e.shiftKey){ e.preventDefault(); if($('learnSend')) $('learnSend').click(); } });
  if($('learnClear')) $('learnClear').onclick=()=>{
    if(learnMsgs.length&&!confirm('清空学问对话？')) return;
    learnMsgs=[]; if($('learnChat')) $('learnChat').innerHTML='';
    if($('learnMsg')) $('learnMsg').textContent=''; learnWelcome();
  };
  learnWelcome();
  renderKbList();
}

/* ===== 案例库 ===== */
const CASES=window.CASES||[];
function myCases(){ try{ const a=JSON.parse(Bridge.get('liuren_cases','[]')||'[]'); return Array.isArray(a)?a:[]; }catch(e){ return []; } }
function saveMyCases(a){ Bridge.set('liuren_cases',JSON.stringify(a)); }
function parseTags(v){
  if(Array.isArray(v)) return v.map(x=>String(x||'').trim()).filter(Boolean).slice(0,12);
  return String(v||'').split(/[,，、;；\s]+/).map(x=>x.trim()).filter(Boolean).slice(0,12);
}
function verdictStats(a){
  const st={total:a.length,pending:0,ok:0,part:0,bad:0};
  (a||[]).forEach(c=>{
    const v=(c&&c.verdict)||'待验';
    if(v==='应验') st.ok++; else if(v==='部分应验') st.part++; else if(v==='未验') st.bad++; else st.pending++;
  });
  st.done=st.ok+st.part+st.bad;
  st.rate=st.done?Math.round((st.ok+st.part*0.5)/st.done*100):0;
  return st;
}
function caseListHTML(list){
  if(!list.length) return '<div class="hint">无匹配案例。</div>';
  return list.slice(0,60).map((c,k)=>{
    const tags=(Array.isArray(c.tags)?c.tags:[]).filter(Boolean);
    const v=c.verdict&&c.verdict!=='待验'?c.verdict:'';
    const vc=v==='应验'?'v-ok':(v==='未验'?'v-bad':(v==='部分应验'?'v-part':''));
    const meta=tags.length||v?`<div style="font-size:11px;margin-top:2px">${tags.map(t=>`<span class="tag">${esc(t)}</span>`).join('')}${v?`<span class="tag ${vc}">${esc(v)}</span>`:''}</div>`:'';
    return `<div class="case-item" data-k="${k}" style="padding:7px 8px;border-bottom:1px solid var(--line);cursor:pointer">
    <div style="display:flex;justify-content:space-between;align-items:center">
      <div style="color:var(--acc);font-size:13px">[${esc(c.src)}] ${esc(c.id)} ${c.gate&&c.gate!=='其他'?'· '+esc(c.gate):''}</div>
      <button class="btn2 case-pan-btn" data-k="${k}" style="padding:3px 8px;font-size:11px;flex:none">排此盘</button>
    </div>
    <div style="font-size:12px;color:var(--mut)">${esc(c.day)} ${esc(c.jiang)}将${esc(c.shi)}时 ${c.keti?'· '+esc(c.keti):''}</div>
    <div style="font-size:12px">${esc((c.q||c.text||'').slice(0,50))}</div>${meta}
  </div>`;
  }).join('')+(list.length>60?`<div class="hint">仅显示前 60 条，共 ${list.length} 条。</div>`:'');
}
function bindList(listEl,detailEl,bodyEl,backEl,getCur,kbBtnId){
  const bk=$(backEl);
  if(bk) bk.onclick=()=>{ $(detailEl).style.display='none'; $(listEl).style.display='block'; };
  $(listEl).querySelectorAll('.case-item').forEach(el=>el.onclick=(ev)=>{
    if(ev.target.classList.contains('case-pan-btn')) return; // 排此盘按钮单独处理
    const c=getCur()[+el.dataset.k];
    $(bodyEl).textContent=`【${c.src} ${c.id}】${c.q||''}\n${c.day} ${c.jiang}将 ${c.shi}时 ${c.keti||''}\n门：${c.gate||'—'}\n\n${c.text||'（无原文）'}`;
    if(kbBtnId&&$(kbBtnId)) $(kbBtnId).onclick=()=>showCaseKnowledge(c);
    $(detailEl).style.display='block'; $(listEl).style.display='none';
  });
}
/* ===== 古案复盘：还原原盘时间、四柱、年命、门 ===== */
const RE_GZ=/^[甲乙丙丁戊己庚辛壬癸][子丑寅卯辰巳午未申酉戌亥]$/;
const GZ_SRC='[甲乙丙丁戊己庚辛壬癸][子丑寅卯辰巳午未申酉戌亥]';
const ZHI_SRC='[子丑寅卯辰巳午未申酉戌亥]';
const ZODIAC_ZHI={鼠:'子',牛:'丑',虎:'寅',兔:'卯',龙:'辰',蛇:'巳',马:'午',羊:'未',猴:'申',鸡:'酉',狗:'戌',猪:'亥'};
const HOUR_GAN_BASE={甲:0,己:0,乙:2,庚:2,丙:4,辛:4,丁:6,壬:6,戊:8,癸:8};
function cleanGZ(s){ s=String(s||'').replace(/[年月日时]/g,'').trim(); return RE_GZ.test(s)?s:''; }
function hourGZOf(day,shi){ const g=cleanDay(day)[0], z=cleanZhi(shi); if(!g||!z) return ''; const b=HOUR_GAN_BASE[g]; return b==null?'':(L.GAN[(b+L.D.indexOf(z))%10]+z); }
function normGateVal(g){ g=String(g||'').replace(/门$/,'').trim(); return g==='胎'?'胎产':g; }
function setGateSelect(v){
  const gsel=$('gate'); if(!gsel) return '';
  const val=normGateVal(v);
  if(val&&!Array.from(gsel.options).some(o=>o.value===val)){
    const op=document.createElement('option'); op.value=val; op.textContent=val+'（自定义）'; gsel.appendChild(op);
  }
  gsel.value=val; return val;
}
function caseOrigin(c){
  c=c||{};
  const text=String(c.text||''), head=text.slice(0,1600);
  const day=cleanDay(c.day);
  const out={sizhu:{year:'',month:'',day:day,hour:''},date:'',clock:'',ming:'',nian:'',sex:'',jian:'',jiang:cleanZhi(c.jiang)||'',shi:cleanZhi(c.shi)||'',gate:normGateVal(c.gate)};
  /* 四柱：结构化 sizhu / 干支:八字 / 四柱行 / 单列年月日时 */
  let cands=[];
  const cs=String(c.sizhu||'').match(new RegExp(GZ_SRC,'g'));
  if(cs&&cs.length>=4) cands.push(cs.slice(0,4));
  let m=head.match(new RegExp('干支[：:]\\s*((?:'+GZ_SRC+'){4})'));
  if(m){ const s=m[1]; cands.push([s.slice(0,2),s.slice(2,4),s.slice(4,6),s.slice(6,8)]); }
  const re4=new RegExp('('+GZ_SRC+')(?:[年月日时])?[\\s　]+('+GZ_SRC+')(?:[年月日时])?[\\s　]+('+GZ_SRC+')(?:[年月日时])?[\\s　]+('+GZ_SRC+')(?:[年月日时])?','g');
  while((m=re4.exec(head))) cands.push([m[1],m[2],m[3],m[4]]);
  let sz=null;
  for(const a of cands){ if(a[2]===day){ sz=a.slice(); break; } }
  if(!sz&&cands.length) sz=cands[0].slice();
  let monthZhi='';
  if(sz){ out.sizhu={year:sz[0],month:sz[1],day:sz[2]||day,hour:sz[3]}; monthZhi=sz[1][1]; }
  if(!out.sizhu.year){ m=head.match(new RegExp('('+GZ_SRC+')年')); if(m) out.sizhu.year=m[1]; }
  if(!out.sizhu.month){ m=head.match(new RegExp('('+GZ_SRC+')月')); if(m) out.sizhu.month=m[1]; }
  if(!monthZhi){ m=head.match(new RegExp('('+ZHI_SRC+')月')); if(m) monthZhi=m[1]; }
  if(!out.sizhu.day){ m=head.match(new RegExp('('+GZ_SRC+')日')); if(m) out.sizhu.day=m[1]; else out.sizhu.day=day; }
  if(!out.sizhu.hour){ m=head.match(new RegExp('('+GZ_SRC+')时')); if(m) out.sizhu.hour=m[1]; }
  if(!out.shi&&out.sizhu.hour) out.shi=out.sizhu.hour[1];
  if(!out.shi){ m=head.match(new RegExp('('+ZHI_SRC+')时')); if(m) out.shi=m[1]; }
  if(!out.sizhu.hour&&out.sizhu.day&&out.shi) out.sizhu.hour=hourGZOf(out.sizhu.day,out.shi);
  out.jian=cleanZhi(c.jian)||monthZhi||'';
  /* 公历日期与时刻 */
  let dm=head.match(/时间[：:]\s*(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})(?:[ T]+(\d{1,2})[:：时](\d{1,2})?)?/);
  if(!dm) dm=head.match(/(\d{4})\s*年\s*(\d{1,2})\s*月\s*(\d{1,2})\s*日(?:\s*(?:上午|下午)?\s*(\d{1,2})\s*[时:：点]\s*(\d{0,2})\s*分?)?/);
  if(!dm) dm=head.match(/(\d{4})-(\d{1,2})-(\d{1,2})(?:\s+(\d{1,2}):(\d{1,2}))?/);
  if(!dm && c.date) dm=String(c.date).match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})(?:[ T]+(\d{1,2}):(\d{1,2}))?/);
  if(dm){
    out.date=dm[1]+'-'+pad2n(+(dm[2]))+'-'+pad2n(+(dm[3]));
    if(dm[4]!=null&&String(dm[4])!=='') out.clock=pad2n(+dm[4])+':'+pad2n(+(dm[5]||0));
  }
  /* 年命：男女命/本命/行年（正文优先，q 次之） */
  const q=[String(c.q||''),String(c.question||'')].join(' ');
  const GZopt='(?:'+GZ_SRC+')?';
  let mm;
  if((mm=head.match(new RegExp('([男女])命\\s*[：:]?\\s*(?:为|是)?\\s*'+GZopt+'('+ZHI_SRC+')')))){ out.sex=mm[1]; out.ming=mm[2]; }
  if(!out.ming && (mm=head.match(new RegExp('本命\\s*[：:]?\\s*(?:为|是|在)?\\s*(?:\\d{4}\\s*年\\s*)?'+GZopt+'('+ZHI_SRC+')')))) out.ming=mm[1];
  if(!out.ming && (mm=head.match(/本命\s*属\s*([鼠牛虎兔龙蛇马羊猴鸡狗猪])/))) out.ming=ZODIAC_ZHI[mm[1]]||'';
  if((mm=head.match(new RegExp('行年\\s*[：:]\\s*占人\\s*'+GZopt+'('+ZHI_SRC+')命\\s*'+GZopt+'('+ZHI_SRC+')年')))){ if(!out.ming) out.ming=mm[1]; out.nian=mm[2]; }
  if(!out.nian && (mm=head.match(new RegExp('行年\\s*[：:]?\\s*(?:为|是|在|到)?\\s*'+GZopt+'('+ZHI_SRC+')')))) out.nian=mm[1];
  if(!out.nian && (mm=head.match(new RegExp('[男女]命\\s*[：:]?\\s*'+GZopt+'('+ZHI_SRC+')命\\s*'+GZopt+'('+ZHI_SRC+')年')))){ if(!out.ming) out.ming=mm[1]; out.nian=mm[2]; }
  if(!out.nian && out.ming && (mm=head.match(new RegExp('命\\s*('+ZHI_SRC+')年')))) out.nian=mm[1];
  if(!out.ming && (mm=q.match(new RegExp(GZopt+'('+ZHI_SRC+')命')))) out.ming=mm[1];
  if(!out.ming && (mm=q.match(new RegExp('本命\\s*[：:]?\\s*'+GZopt+'('+ZHI_SRC+')')))) out.ming=mm[1];
  if(!out.ming && (mm=q.match(/本命\s*属\s*([鼠牛虎兔龙蛇马羊猴鸡狗猪])/))) out.ming=ZODIAC_ZHI[mm[1]]||'';
  if(!out.ming && (mm=q.match(new RegExp('属\\s*('+ZHI_SRC+')')))) out.ming=mm[1];
  if(!out.ming && (mm=q.match(/属\s*([鼠牛虎兔龙蛇马羊猴鸡狗猪])/))) out.ming=ZODIAC_ZHI[mm[1]]||'';
  if(!out.nian && (mm=q.match(new RegExp('行年\\s*[：:]?\\s*'+GZopt+'('+ZHI_SRC+')')))) out.nian=mm[1];
  if(!out.nian && out.ming && (mm=q.match(new RegExp(ZHI_SRC+'命\\s*'+GZopt+'('+ZHI_SRC+')年')))) out.nian=mm[1];
  if(!out.sex){
    if((mm=head.match(/([男女])\s*(?:命|人)?\s*(?:\d+\s*岁|占|问|求测)/))) out.sex=mm[1];
    else if((mm=q.match(/([男女])(?:命|占|问|求测|人)/))) out.sex=mm[1];
  }
  /* 我的案例旧存盘：盘面文字里能还原月建/年命/门/太岁 */
  if(!out.jian && (mm=head.match(new RegExp('月建('+ZHI_SRC+')')))) out.jian=mm[1];
  if(!out.ming && (mm=head.match(new RegExp('本命('+ZHI_SRC+')上见')))) out.ming=mm[1];
  if(!out.nian && (mm=head.match(new RegExp('行年('+ZHI_SRC+')上见')))) out.nian=mm[1];
  return out;
}
function replayInfo(c){
  c=c||{};
  const ex=caseOrigin(c);
  const ri={day:cleanDay(c.day)||ex.sizhu.day,jiang:cleanZhi(c.jiang)||ex.jiang,shi:cleanZhi(c.shi)||ex.shi,
    jian:cleanZhi(c.jian)||ex.jian,ming:cleanZhi(c.ming)||ex.ming,nian:cleanZhi(c.nian)||ex.nian,
    sex:(c.sex==='女'||ex.sex==='女')?'女':((c.sex==='男'||ex.sex==='男')?'男':''),
    gate:normGateVal(c.gate)||ex.gate,birthYear:String(c.birthYear||''),
    date:'',clock:'',year:'',sizhu:{year:'',month:'',day:'',hour:''}};
  const cs=String(c.sizhu||'').match(new RegExp(GZ_SRC,'g'));
  if(cs&&cs.length>=4) ri.sizhu={year:cs[0],month:cs[1],day:cs[2],hour:cs[3]};
  if(!ri.sizhu.year) ri.sizhu.year=cleanGZ(c.sizhuYear)||ex.sizhu.year||'';
  if(!ri.sizhu.month) ri.sizhu.month=cleanGZ(c.sizhuMonth)||ex.sizhu.month||'';
  if(!ri.sizhu.day) ri.sizhu.day=cleanGZ(c.sizhuDay)||ex.sizhu.day||ri.day||'';
  if(!ri.sizhu.hour) ri.sizhu.hour=cleanGZ(c.sizhuHour)||ex.sizhu.hour||'';
  if(!ri.day) ri.day=ri.sizhu.day||'';
  if(!ri.sizhu.day) ri.sizhu.day=ri.day;
  if(!ri.sizhu.hour&&ri.day&&ri.shi) ri.sizhu.hour=hourGZOf(ri.day,ri.shi);
  let dtxt=String(c.date||c.solarDate||'').trim();
  if(dtxt){
    const dm=dtxt.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})(?:[ T]+(\d{1,2}):(\d{1,2}))?/);
    if(dm){ ri.date=dm[1]+'-'+pad2n(+(dm[2]))+'-'+pad2n(+(dm[3])); if(dm[4]!=null) ri.clock=pad2n(+dm[4])+':'+pad2n(+(dm[5]||0)); }
  }
  if(!ri.date) ri.date=ex.date;
  if(!ri.clock) ri.clock=String(c.clock||'').trim()||ex.clock;
  ri.year=cleanZhi(c.year||c.taishui)||'';
  if(!ri.year&&ri.sizhu.year) ri.year=ri.sizhu.year[1];
  if(!ri.year){ const yy=String(c.text||'').match(new RegExp('太岁('+ZHI_SRC+')')); if(yy) ri.year=yy[1]; }
  if(!ri.gate){ const gg=String(c.text||'').match(/门：([^\s　\n]+?门)/); if(gg) ri.gate=normGateVal(gg[1]); }
  if(!ri.jian&&ri.sizhu.month) ri.jian=ri.sizhu.month[1];
  if(!ri.jian) ri.jian=ri.jiang||'';
  if(!ri.sex) ri.sex='男';
  return ri;
}
function caseOriginText(ri){
  const parts=[];
  const t=((ri.date||'')+(ri.clock?' '+ri.clock:'')).trim();
  if(t) parts.push('原盘时间：'+t);
  const sz=[ri.sizhu.year,ri.sizhu.month,ri.day,ri.sizhu.hour].filter(Boolean).join(' ');
  if(sz) parts.push('四柱：'+sz);
  const jj=[ri.jiang?ri.jiang+'将':'',ri.shi?ri.shi+'时':'',ri.jian?'月建'+ri.jian:''].filter(Boolean).join(' ');
  if(jj) parts.push(jj);
  if(ri.ming||ri.nian) parts.push('年命：'+(ri.ming?'本命'+ri.ming:'')+(ri.ming&&ri.nian?'，':'')+(ri.nian?'行年'+ri.nian:''));
  if(ri.gate) parts.push('原门：'+(ri.gate==='胎产'?'胎产门':ri.gate+'门'));
  return parts.join('；');
}
function fillCaseForm(c){
  const ri=replayInfo(c);
  if(!ri.day||!ri.jiang||!ri.shi) return {ok:false,ri};
  $('day').value=ri.day; $('jiang').value=ri.jiang; $('hour').value=ri.shi;
  $('jian').value=ri.jian||ri.jiang;
  $('sYear').value=ri.sizhu.year||''; $('sMonth').value=ri.sizhu.month||'';
  $('sHour').value=ri.sizhu.hour||hourGZOf(ri.day,ri.shi);
  $('date').value=ri.date||''; $('clock').value=ri.clock||'';
  if(typeof syncDatePickers==='function') syncDatePickers();
  if($('ming')) $('ming').value=ri.ming||'';
  if($('nian')) $('nian').value=ri.nian||'';
  if($('year')) $('year').value=ri.year||'';
  if($('sex')) $('sex').value=ri.sex==='女'?'女':'男';
  if($('birthYear')) $('birthYear').value=ri.birthYear||'';
  setGateSelect(ri.gate);
  GZ_IDS.forEach(id=>{ const el=$(id); if(el)el.parentElement.classList.add('hand'); });
  setSrc('手排',ri.clock,ri.shi);
  if(!ri.nian && ri.ming && ri.year){ try{ autoNian(); }catch(e){} } // 原案缺行年：按本命+太岁+性别推
  ri.ming=($('ming')&&$('ming').value||'').trim();
  ri.nian=($('nian')&&$('nian').value||'').trim();
  ri.year=($('year')&&$('year').value||'').trim();
  ri.jian=($('jian')&&$('jian').value||'').trim()||ri.jian;
  ri.gate=($('gate')&&$('gate').value||'').trim()||ri.gate;
  return {ok:true,ri};
}
/* 把古案排成盘并回填起课表单 */
function loadCaseToPan(c){
  const f=fillCaseForm(c); const ri=f.ri;
  if(!f.ok){ alert('此案缺日/将/时，无法排盘（原案：'+(c.day||'')+' '+(c.jiang||'')+' '+(c.shi||'')+'）'); return; }
  const day=ri.day, j=ri.jiang, s=ri.shi, jian=ri.jian||j;
  $('question').value='【重断古案 '+(c.id||'')+'】'+(c.q||'')+'\n'+caseOriginText(ri);
  saveForm();
  try{
    curPan=L.paiPan({day,jiang:j,shi:s,jian:jian,year:ri.year,ming:ri.ming,nian:ri.nian});
    curMeta={sizhu:{year:ri.sizhu.year,month:ri.sizhu.month,day:day,hour:ri.sizhu.hour},
      date:(ri.date?ri.date+(ri.clock?' '+ri.clock:''):'古案 '+(c.id||'')),solarDate:ri.date||'',clock:ri.clock||'',sex:ri.sex||'男'};
    paintPan();
    findSameCases(true); renderKbHit(curPan);
  }catch(e){ alert('排盘失败：'+e.message); return; }
  document.querySelectorAll('.page').forEach(pg=>pg.classList.remove('on'));
  $('p1').classList.add('on');
  document.querySelectorAll('.tab').forEach(t=>t.classList.toggle('on',t.dataset.p==='p1'));
  window.scrollTo(0,0);
}
function bindPanButtons(listEl,getCur){
  $(listEl).querySelectorAll('.case-pan-btn').forEach(btn=>btn.onclick=(ev)=>{
    ev.stopPropagation();
    loadCaseToPan(getCur()[+btn.dataset.k]);
  });
}
/* --- 三库古案 --- */
let caseCur=[];
function showCaseList(list){
  caseCur=list; $('caseDetail').style.display='none'; $('caseList').style.display='block';
  $('caseList').innerHTML=caseListHTML(list);
  bindList('caseList','caseDetail','caseBody','caseBack',()=>caseCur,'caseKbBtn');
  bindPanButtons('caseList',()=>caseCur);
}
function searchCases(){
  const q=$('caseQ').value.trim(), src=$('caseSrc').value, gate=$('caseGate').value;
  let pool=CASES.slice();
  if(src==='观变') pool=pool.filter(c=>String(c.src||'').indexOf('观变')===0);
  else if(src) pool=pool.filter(c=>c.src===src);
  if(gate==='胎产') pool=pool.filter(c=>c.gate==='胎产'||c.gate==='胎');
  else if(gate) pool=pool.filter(c=>(c.gate||'')===gate);
  if(q){ const kws=q.split(/\s+/); pool=pool.filter(c=>kws.every(k=>((c.q||'')+(c.text||'')+(c.keti||'')+(c.id||'')+(c.gate||'')+(c.cat||'')+(c.src||'')+(c.ch||'')).includes(k))); }
  showCaseList(pool);
}
$('caseGo').onclick=searchCases;
$('caseQ').addEventListener('keydown',e=>{if(e.key==='Enter')searchCases();});
$('caseSrc').onchange=searchCases; $('caseGate').onchange=searchCases;
/* --- 我的案例（独立，不混三库） --- */
let myCur=[], myCurSel=null;
/* 把案例里存的对话渲染成只读留档 */
function renderCaseChat(el,chatArr){
  if(!el) return;
  const arr=Array.isArray(chatArr)?chatArr:[];
  if(!arr.length){ el.innerHTML='<div class="hint">（此案例未存 AI 问答）</div>'; return; }
  const esc2=s=>String(s==null?'':s).replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
  el.innerHTML='<div class="sec" style="margin-top:6px">当时的 AI 问答（留档）</div>'+arr.map(m=>{
    const who=m.role==='user'?'我':(m.role==='assistant'?'AI':(m.role||''));
    const isMe=m.role==='user';
    const body=isMe?esc2(m.content):renderMd(m.content);
    return '<div style="margin:5px 0;padding:6px 8px;border-radius:6px;background:'+(isMe?'rgba(120,150,190,.10)':'rgba(200,170,90,.08)')+';border-left:3px solid '+(isMe?'var(--mut)':'var(--acc)')+'">'
      +'<div style="font-size:11px;color:var(--mut);margin-bottom:3px">'+esc2(who)+'</div>'
      +'<div class="'+(isMe?'':'md-body ')+'" style="font-size:12.5px;line-height:1.7;'+(isMe?'white-space:pre-wrap;':'')+'word-break:break-word">'+body+'</div></div>';
  }).join('');
}
/* 用案例的盘从零重新断课（不接续旧对话） */
function redoCase(c){
  if(!c) return;
  const f=fillCaseForm(c); const ri=f.ri;
  if(!f.ok){ alert('此案缺日/将/时，无法重断'); return; }
  try{
    const pan=L.paiPan({day:ri.day,jiang:ri.jiang,shi:ri.shi,jian:ri.jian||ri.jiang,year:ri.year,ming:ri.ming,nian:ri.nian});
    if(!pan||!pan.sike||!pan.chuan) throw new Error('排盘返回不完整');
    curPan=pan;
    curMeta={sizhu:{year:ri.sizhu.year,month:ri.sizhu.month,day:pan.day,hour:ri.sizhu.hour},
      date:(ri.date?ri.date+(ri.clock?' '+ri.clock:''):'重断 '+(c.id||'')),solarDate:ri.date||'',clock:ri.clock||'',sex:ri.sex||'男'};
    paintPan();
    findSameCases(true); renderKbHit(pan);
  }catch(e){ alert('恢复此盘失败：'+e.message); return; }
  // 切到对话页，清空旧对话，从所占之事从零重断
  const tab3=document.querySelector('[data-p=p3]'); if(tab3) tab3.click(); else { document.querySelectorAll('.page').forEach(pg=>pg.classList.remove('on')); $('p3').classList.add('on'); }
  const base=((c.question||c.q||'请按此盘断课').trim()||'请按此盘断课');
  const q=base+'\n'+caseOriginText(ri);
  $('question').value=q;
  saveForm();
  $('input').value='';
  chat=[]; $('chat').innerHTML='';
  addMsg('我',base);
  window.scrollTo(0,0);
  ask(q);
}
function myStatText(a){
  const st=verdictStats(a);
  let txt=`${a.length} 条`;
  if(st.done) txt+=` · 已验 ${st.done}（应验 ${st.ok} / 部分 ${st.part} / 未验 ${st.bad}）· 参考命中率 ${st.rate}%`;
  else if(a.length) txt+=' · 尚未标记应验情况';
  return txt;
}
function refreshMy(){
  const a=myCases();
  if($('myStat')) $('myStat').textContent=myStatText(a);
  const q=($('myQ')&&$('myQ').value||'').trim();
  const vf=($('myVerdictF')&&$('myVerdictF').value)||'';
  const tf=($('myTagF')&&$('myTagF').value||'').trim();
  let pool=a.slice();
  if(q){ const kws=q.split(/\s+/); pool=pool.filter(c=>kws.every(k=>(((c.q||'')+(c.text||'')+(c.day||'')+' '+((Array.isArray(c.tags)?c.tags:[]).join(' '))).indexOf(k)>=0))); }
  if(vf) pool=pool.filter(c=>((c.verdict||'待验')===vf));
  if(tf) pool=pool.filter(c=>(Array.isArray(c.tags)?c.tags:[]).some(t=>String(t).indexOf(tf)>=0));
  myCur=pool; myCurSel=null; $('myDetail').style.display='none'; $('myList').style.display='block';
  let html=caseListHTML(pool);
  if(pool.length!==a.length) html+='<div class="hint">已筛选：'+pool.length+' / '+a.length+' 条</div>';
  $('myList').innerHTML=html;
  bindPanButtons('myList',()=>myCur);
  $('myList').querySelectorAll('.case-item').forEach(el=>el.onclick=(ev)=>{
    if(ev.target.classList.contains('case-pan-btn')) return;
    const c=myCur[+el.dataset.k]; if(!c) return; myCurSel=c.id;
    const v=c.verdict||'待验'; const tg=(Array.isArray(c.tags)?c.tags:[]).join('、');
    $('myBody').textContent=`【${c.src} ${c.id}】${c.q||''}\n${c.day} ${c.jiang}将 ${c.shi}时 ${c.keti||''}\n门：${c.gate||'—'}　应验：${v}${tg?'　标签：'+tg:''}\n\n${c.text||'（无原文）'}`;
    if($('myVerdictSel')) $('myVerdictSel').value=['待验','应验','部分应验','未验'].indexOf(v)>=0?v:'待验';
    if($('myTagsEdit')) $('myTagsEdit').value=tg;
    if($('myMetaMsg')) $('myMetaMsg').textContent='';
    renderCaseChat($('myChat'),c.chat);
    if($('myKbBtn')) $('myKbBtn').onclick=()=>showCaseKnowledge(c);
    $('myDetail').style.display='block'; $('myList').style.display='none';
  });
  $('myBack').onclick=()=>{ $('myDetail').style.display='none'; $('myList').style.display='block'; };
  $('myRedo').onclick=()=>{
    const c=myCases().find(x=>x.id===myCurSel);
    if(!c){ alert('请先点一条案例'); return; }
    if(chat.length && !confirm('将从零重新断此盘，清空当前对话。继续？')) return;
    redoCase(c);
  };
}
$('myGo').onclick=refreshMy;
$('myQ').addEventListener('keydown',e=>{if(e.key==='Enter')refreshMy();});
$('myDel').onclick=()=>{
  if(!myCurSel){ alert('请先点一条案例'); return; }
  if(!confirm('删除这条我的案例？')) return;
  saveMyCases(myCases().filter(x=>x.id!==myCurSel));
  myCurSel=null; refreshMy();
};
if($('myVerdictF')) $('myVerdictF').onchange=refreshMy;
if($('myTagF')){
  $('myTagF').addEventListener('keydown',e=>{if(e.key==='Enter')refreshMy();});
  $('myTagF').addEventListener('change',refreshMy);
}
if($('myMetaSave')) $('myMetaSave').onclick=()=>{
  if(!myCurSel){ alert('请先点一条案例'); return; }
  const arr=myCases(); const c=arr.find(x=>x.id===myCurSel);
  if(!c){ alert('案例不存在'); return; }
  c.verdict=($('myVerdictSel')&&$('myVerdictSel').value)||'待验';
  c.tags=parseTags(($('myTagsEdit')&&$('myTagsEdit').value)||'');
  c.updatedAt=Date.now();
  saveMyCases(arr);
  if($('myMetaMsg')) $('myMetaMsg').innerHTML='<span class="ok">已保存：'+esc(c.verdict)+(c.tags.length?' · 标签 '+esc(c.tags.join('、')):'')+'</span>';
  if($('myStat')) $('myStat').textContent=myStatText(arr);
  const mc=myCur.find(x=>x.id===myCurSel); if(mc){ mc.verdict=c.verdict; mc.tags=c.tags; }
  const tg2=(c.tags||[]).join('、');
  if($('myBody')) $('myBody').textContent=`【${c.src} ${c.id}】${c.q||''}\n${c.day} ${c.jiang}将 ${c.shi}时 ${c.keti||''}\n门：${c.gate||'—'}　应验：${c.verdict}${tg2?'　标签：'+tg2:''}\n\n${c.text||'（无原文）'}`;
};
function copyText(t){
  try{
    const ta=document.createElement('textarea'); ta.value=t; ta.setAttribute('readonly','');
    ta.style.cssText='position:fixed;left:-9999px;top:0;opacity:0';
    document.body.appendChild(ta); ta.focus(); ta.select();
    let ok=false; try{ ok=document.execCommand('copy'); }catch(e){}
    document.body.removeChild(ta);
    if(ok) return true;
  }catch(e){}
  try{ if(navigator.clipboard&&navigator.clipboard.writeText){ navigator.clipboard.writeText(t); return true; } }catch(e){}
  return false;
}
function normalizeMyCase(c){
  const verdict=['待验','应验','部分应验','未验'];
  const id=String(c.id||'');
  return {
    id:id||('my:'+Date.now()+':'+Math.random().toString(36).slice(2,6)),
    src:'我的',
    gate:String(c.gate||'其他'),
    day:String(c.day||'').replace('日',''),
    jiang:String(c.jiang||''),
    shi:String(c.shi||''),
    keti:String(c.keti||''),
    jian:String(c.jian||''),
    year:String(c.year||c.taishui||''),
    ming:String(c.ming||''),
    nian:String(c.nian||''),
    sex:String(c.sex||''),
    date:String(c.date||c.solarDate||''),
    clock:String(c.clock||''),
    sizhu:String(c.sizhu||''),
    birthYear:String(c.birthYear||''),
    q:String(c.q||c.question||''),
    question:String(c.question||c.q||''),
    tags:parseTags(c.tags||[]),
    verdict:verdict.indexOf(c.verdict)>=0?c.verdict:'待验',
    createdAt:Number(c.createdAt)||Date.now(),
    updatedAt:Number(c.updatedAt)||Date.now(),
    chat:Array.isArray(c.chat)?c.chat.map(m=>({role:String(m&&m.role||'user'),content:String(m&&m.content||'')})):[],
    text:String(c.text||'')
  };
}
if($('myExport')) $('myExport').onclick=()=>{
  const cases=myCases();
  const data={app:'liuren-apk-enhanced',version:1,exportedAt:new Date().toISOString(),count:cases.length,cases};
  const text=JSON.stringify(data);
  sheet('导出我的案例备份','共 '+cases.length+' 条；仅含案例与标签/应验记录，不含 API Key。复制下方文本保存到安全位置。',function(body){
    const btn=document.createElement('button');
    btn.textContent='复制全部备份 JSON';
    btn.style.cssText='width:100%;height:34px;border-radius:8px;border:0;background:#c8a45c;color:#1a1408;font-size:13px;font-weight:600';
    const msg=document.createElement('div'); msg.style.cssText='font-size:11px;color:#2f8f4e;padding:4px 0 8px';
    const ta=document.createElement('textarea');
    ta.value=text; ta.setAttribute('readonly','');
    ta.style.cssText='width:100%;height:300px;box-sizing:border-box;font-size:11px;line-height:1.5;padding:8px;border:1px solid #d5d5d5;border-radius:6px;color:#222;background:#fafafa';
    btn.onclick=()=>{ if(copyText(text)){ msg.textContent='已复制到剪贴板'; } else { msg.textContent='自动复制失败：请长按文本框全选复制'; ta.focus(); ta.select(); } };
    body.appendChild(btn); body.appendChild(msg); body.appendChild(ta);
  });
};
if($('myImport')) $('myImport').onclick=()=>{
  sheet('导入案例备份','粘贴导出的 JSON（支持 {cases:[...]} 或案例数组）；按 id 合并或覆盖现有案例。',function(body){
    const ta=document.createElement('textarea');
    ta.placeholder='在此粘贴备份 JSON…';
    ta.style.cssText='width:100%;height:200px;box-sizing:border-box;font-size:12px;line-height:1.5;padding:8px;border:1px solid #d5d5d5;border-radius:6px;color:#222;background:#fafafa';
    const row=document.createElement('div'); row.style.cssText='display:flex;gap:8px;margin-top:8px';
    const bMerge=document.createElement('button'); bMerge.textContent='合并导入';
    bMerge.style.cssText='flex:1;height:34px;border-radius:8px;border:0;background:#c8a45c;color:#1a1408;font-size:13px;font-weight:600';
    const bReplace=document.createElement('button'); bReplace.textContent='覆盖导入';
    bReplace.style.cssText='flex:1;height:34px;border-radius:8px;border:1px solid #d0d0d0;background:#fafafa;color:#333;font-size:13px';
    const msg=document.createElement('div'); msg.style.cssText='font-size:12px;color:#666;padding:6px 0 2px';
    function parseInput(){
      let j; try{ j=JSON.parse(String(ta.value||'').trim()); }catch(e){ msg.textContent='JSON 解析失败：'+e.message; return null; }
      const arr=Array.isArray(j)?j:(j&&Array.isArray(j.cases)?j.cases:null);
      if(!arr){ msg.textContent='未找到 cases 数组'; return null; }
      const clean=arr.filter(x=>x&&typeof x==='object'&&x.day&&x.jiang&&x.shi).map(normalizeMyCase);
      if(!clean.length){ msg.textContent='没有可导入的有效案例（需含 day / jiang / shi）'; return null; }
      return clean;
    }
    bMerge.onclick=()=>{
      const clean=parseInput(); if(!clean) return;
      const cur=myCases(); const byId={};
      cur.forEach(c=>{ if(c&&c.id) byId[c.id]=c; });
      clean.forEach(c=>{ byId[c.id]=Object.assign({},byId[c.id]||{},c); });
      const next=Object.keys(byId).map(k=>byId[k]).sort((x,y)=>(Number(y.createdAt)||0)-(Number(x.createdAt)||0));
      saveMyCases(next); msg.style.color='#2f8f4e'; msg.textContent='已合并导入 '+clean.length+' 条，当前共 '+next.length+' 条';
      refreshMy();
    };
    bReplace.onclick=()=>{
      const clean=parseInput(); if(!clean) return;
      const cur=myCases();
      if(cur.length && !confirm('覆盖导入会清空现有 '+cur.length+' 条案例，确定继续？')) return;
      saveMyCases(clean); msg.style.color='#2f8f4e'; msg.textContent='已覆盖导入 '+clean.length+' 条';
      refreshMy();
    };
    row.appendChild(bMerge); row.appendChild(bReplace);
    body.appendChild(ta); body.appendChild(row); body.appendChild(msg);
  });
};
$('caseSeg').querySelectorAll('div').forEach(d=>d.onclick=()=>{
  $('caseSeg').querySelectorAll('div').forEach(x=>x.classList.remove('on'));
  d.classList.add('on');
  const my=d.dataset.t==='my';
  $('caseGu').style.display=my?'none':'block'; $('caseMy').style.display=my?'block':'none';
  if(my) refreshMy();
});
function saveCurCase(title,note,msgId){
  if(!curPan){ alert('请先起课'); return false; }
  const t=(title||'').trim()||curPan.day+'日盘';
  const gateRaw=($('gate')&&$('gate').value||'').trim();
  const gate=gateRaw||'其他';
  const tags=parseTags(($('caseTags')&&$('caseTags').value)||'');
  const verdict=($('caseVerdictSel')&&$('caseVerdictSel').value)||'待验';
  const a=myCases(); const now=Date.now();
  const meta=curMeta||{}, sz=meta.sizhu||{};
  const sizhu=[sz.year,sz.month,curPan.day,sz.hour].filter(Boolean).join(' ');
  a.unshift({id:'my:'+now,src:'我的',gate,day:curPan.day,jiang:curPan.jiang,shi:curPan.shi,
    jian:curPan.jian||'',year:curPan.year||'',ming:curPan.ming||'',nian:curPan.nian||'',
    sex:meta.sex||($('sex')&&$('sex').value)||'男',
    date:meta.solarDate||'',clock:meta.clock||($('clock')&&$('clock').value)||'',
    sizhu,birthYear:($('birthYear')&&$('birthYear').value||'').trim(),
    keti:curPan.mode,q:t,question:($('question')&&$('question').value||'').trim(),
    tags,verdict,createdAt:now,updatedAt:now,
    chat:chat.filter(m=>m&&m.content!=null&&m.role).map(m=>({role:m.role,content:String(m.content)})),
    text:(note?note+'\n\n':'')+'【盘面】\n'+panText(curPan)});
  saveMyCases(a);
  const nChat=chat.filter(m=>m&&m.content!=null&&m.role).length;
  if($(msgId)) $(msgId).innerHTML='<span class="ok">已存到「我的案例」，共 '+a.length+' 条'+(nChat?'（含 '+nChat+' 条 AI 问答）':'')+'</span>';
  updateChatHeader();
  refreshMy();
  return true;
}
$('caseSave').onclick=()=>{
  const ok=saveCurCase($('caseTitle').value.trim()||curPan?.day+'日盘',$('caseNote').value.trim(),'caseSaveMsg');
  if(ok){
    $('caseTitle').value=''; $('caseNote').value='';
    if($('caseTags')) $('caseTags').value='';
    if($('caseVerdictSel')) $('caseVerdictSel').value='待验';
  }
};
// 对话页就地保存：断完课直接存盘面+整段AI对话，标题取所占之事（顶部常驻按钮与底部按钮共用）
function saveChatNow(){
  if(!curPan){ alert('请先起课'); return; }
  const q=($('question')&&$('question').value||'').trim();
  saveCurCase(q||('AI断课 '+curPan.day),'','chatSaveMsg');
}
if($('btnSaveChat')) $('btnSaveChat').onclick=saveChatNow;
if($('btnSaveChatTop')) $('btnSaveChatTop').onclick=saveChatNow;
/* --- 同盘古案：四课三传精确匹配（在盘面页） --- */
function cleanDay(s){ s=(s||'').replace(/日/g,'').trim(); return L.GAN.includes(s[0])&&L.D.includes(s[1])?s:''; }
function cleanZhi(s){ s=(s||'').replace(/[将时]/g,'').trim(); return L.D.includes(s)?s:''; }
function panSig(p){ return p.sike.map(x=>x.zhi).join('')+'|'+p.chuan.map(x=>x.zhi).join(''); }
let sameCur=[], sameSig='';
function sameCasesForCur(){ return (curPan&&sameSig&&sameSig===panSig(curPan))?sameCur:[]; }
function findSameCases(quiet){
  if(!curPan){ if(!quiet)alert('请先起课'); return; }
  const key=panSig(curPan); let computable=0;
  const hit=[];
  for(const c of CASES){
    const day=cleanDay(c.day), j=cleanZhi(c.jiang), s=cleanZhi(c.shi);
    if(!day||!j||!s) continue;
    computable++;
    try{ const p=L.paiPan({day,jiang:j,shi:s,jian:'子'}); if(panSig(p)===key) hit.push(c); }catch(e){}
  }
  sameCur=hit; sameSig=key;
  $('sameDetail').style.display='none'; $('sameList').style.display='block';
  $('sameList').innerHTML=`<div class="hint">当前盘签名 四课 ${esc(key.split('|')[0])} ／ 三传 ${esc(key.split('|')[1])}；已比对 ${computable} 条可反算古案，命中 ${hit.length} 条。</div>`+caseListHTML(hit);
  bindList('sameList','sameDetail','sameBody','sameBack',()=>sameCur,'sameKbBtn');
  bindPanButtons('sameList',()=>sameCur);
}
$('caseSame').onclick=()=>findSameCases(false);
window.addEventListener('DOMContentLoaded',()=>{ $('caseStat').textContent=CASES.length+' 案'; showCaseList(CASES); refreshMy(); renderQuick(); initKbUI(); updateChatHeader(); if($('gate')) $('gate').addEventListener('change',()=>{ if(curPan) renderKbHit(curPan); updateChatHeader(); }); if($('question')) $('question').addEventListener('input',updateChatHeader); if(curPan) renderKbHit(curPan); });
})();
