import React,{useMemo,useState} from 'react';
import Icon from './mini-icons.jsx';
import {smartSignals} from './smart-signals.js';
import {todayMoscow} from './mini-model.js';
// Подсказки на главной: не больше двух, каждую можно скрыть. Скрытые хранятся только в этом браузере
// (localStorage) и не попадают в данные: это удобство показа, а не финансовое состояние.
const STORE='byurdzhet:dismissed-signals';
const TONE={out:'var(--bz-out)',in:'var(--bz-in)',move:'var(--bz-move)',plan:'var(--bz-plan)',gold:'var(--bz-gold)'};
const ICON={price:'trend',recurring:'repeat',double:'receipt',limit:'percent',goal:'goal',week:'calendar',envelope:'savings'};
const readDismissed=()=>{try{return new Set(JSON.parse(localStorage.getItem(STORE)||'[]'));}catch{return new Set();}};
export default function SmartSignals({data,onInspect,onMore,limit=2}){
 const today=todayMoscow(data.settings.timeZone);
 const [dismissed,setDismissed]=useState(readDismissed),[all,setAll]=useState(false);
 const list=useMemo(()=>smartSignals(data,today),[data,today]).filter(s=>!dismissed.has(s.id));
 if(!list.length)return null;
 const shown=all?list:list.slice(0,limit);
 const hide=id=>{const next=new Set(dismissed);next.add(id);setDismissed(next);try{localStorage.setItem(STORE,JSON.stringify([...next].slice(-200)));}catch{}};
 const open=a=>{if(a.type==='history')onInspect(a.filter);else if(a.type==='payments')onMore('payments');else if(a.type==='accounts')onMore('accounts');else if(a.type==='goal')onMore('savings');};
 return <section className="smart-signals" aria-label="Бюрджет заметил">
  <div className="smart-signals-head"><h2>Заметил</h2>{list.length>limit&&<button type="button" className="mini-text-button" onClick={()=>setAll(!all)}>{all?'Свернуть':'Ещё '+(list.length-limit)}</button>}</div>
  {shown.map(s=><div className="smart-signal" key={s.id} style={{'--c':TONE[s.tone]||TONE.plan}}>
   <button type="button" className="smart-signal-main" onClick={()=>open(s.action)}><span className="bz-badge"><Icon name={ICON[s.kind]||'bulb'} size={18}/></span><span className="smart-signal-text"><b>{s.title}</b><small>{s.detail}</small></span></button>
   <button type="button" className="smart-signal-hide" aria-label={'Скрыть: '+s.title} onClick={()=>hide(s.id)}><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg></button>
  </div>)}
 </section>;
}
