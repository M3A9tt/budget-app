import {roundMoney} from './ledger.js';
// «Сегодня можно ещё»: лимит на день фиксируется на начало дня, а не пересчитывается после каждой траты.
// s — результат dashboard(): free уже уменьшен на сегодняшние расходы, daily[последний] — расходы за сегодня
// (те же правила: личные расходы без обедов компании).
export function todayAllowance(s){
 const spent=s?.daily?.length?s.daily[s.daily.length-1].amount||0:0;
 if(!(s?.days>0))return null;
 const pool=roundMoney((s.free||0)+spent);
 if(pool<=0)return null;
 const start=roundMoney(pool/s.days),left=roundMoney(start-spent);
 return {start,spent,left,share:start>0?spent/start:0,over:left<0};
}

// «Хватит ли»: что останется после новой траты сегодня. Только подсказка в форме — ничего не записывает.
// Будущая дата — это план: дневной лимит не трогаем, план уменьшит «Можно потратить» после записи.
export function entryCheck(s,amount,date,today){
 if(!(amount>0)||!s||date!==today)return null;
 const t=todayAllowance(s),budgetLeft=roundMoney((s.free||0)-amount);
 if(budgetLeft<0)return {tone:'out',budgetLeft,dayLeft:t?roundMoney(t.left-amount):null,text:'Не хватит до дохода'};
 if(!t)return {tone:'plan',budgetLeft,dayLeft:null,text:'После записи можно потратить'};
 const dayLeft=roundMoney(t.left-amount);
 return dayLeft<0?{tone:'gold',budgetLeft,dayLeft,text:'Сверх ориентира на сегодня'}:{tone:'in',budgetLeft,dayLeft,text:'Сегодня останется'};
}

// Темп месяца: личные расходы с 1-го числа против того же отрезка прошлого месяца.
export function monthPace(transactions,today,rubOf){
 const day=+today.slice(8,10),[y,m]=[+today.slice(0,4),+today.slice(5,7)];
 const prev=new Date(Date.UTC(y,m-2,1)).toISOString().slice(0,7),prevDays=new Date(Date.UTC(y,m-1,0)).getUTCDate();
 const prevEnd=prev+'-'+String(Math.min(day,prevDays)).padStart(2,'0');
 let now=0,before=0;
 for(const t of transactions){
  if(t.type!=='expense'||t.cat==='lunch')continue;
  if(t.date>=today.slice(0,8)+'01'&&t.date<=today)now+=rubOf(t);
  else if(t.date>=prev+'-01'&&t.date<=prevEnd)before+=rubOf(t);
 }
 if(before<=0||day<3)return null;
 now=roundMoney(now);before=roundMoney(before);
 return {now,before,diff:roundMoney(now-before),share:roundMoney((now-before)/before*100)};
}
