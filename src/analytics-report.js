import {sumMoney,roundMoney} from './ledger.js';
import {CATEGORIES,money} from './mini-model.js';
import {analytics,rub} from './analytics.js';
import {reportPeriod} from './report-period.js';
import {personalExpense,fixedExpense,expenseGroup,EXPENSE_GROUPS} from './expense-groups.js';
import {expenseCategoryAmounts,expenseCategoryAmount,expenseCategoryIds} from './expense-allocations.js';
export {personalExpense,fixedExpense,expenseGroup,EXPENSE_GROUPS} from './expense-groups.js';
export function matchesInsight(t,f={}){return (!f.type?personalExpense(t):t.type===f.type&&(f.type!=='expense'||t.cat!=='lunch'))&&(!f.cat||expenseCategoryIds(t).includes(f.cat))&&(!f.date||t.date===f.date)&&(!f.from||t.date>=f.from)&&(!f.to||t.date<=f.to)&&(!f.accountId||t.accountId===f.accountId)&&(!f.group||expenseGroup(t)===f.group)&&(!f.transactionId||t.id===f.transactionId)&&(f.fixed===undefined||fixedExpense(t)===f.fixed);}
export function spendingReport(data,today,range='month'){
 const p=reportPeriod(today,range),a=analytics(data,today,p.days,p),current=data.transactions.filter(t=>t.date>=p.from&&t.date<=p.to&&(!p.accountId||t.accountId===p.accountId)),previous=data.transactions.filter(t=>t.date>=p.previousFrom&&t.date<=p.previousTo&&(!p.accountId||t.accountId===p.accountId)),expenses=current.filter(personalExpense),income=current.filter(t=>t.type==='income'),oldExpenses=previous.filter(personalExpense),oldIncome=previous.filter(t=>t.type==='income');
 const sum=rows=>sumMoney(rows,t=>rub(data,t)),oldCat=new Map();
 for(const t of oldExpenses)for(const {cat,amount} of expenseCategoryAmounts(t,rub(data,t)))oldCat.set(cat,roundMoney((oldCat.get(cat)||0)+amount));
 const categories=a.cats.map(c=>{
  const matches=expenses.filter(t=>expenseCategoryIds(t).includes(c.id));
  const value=t=>expenseCategoryAmount(t,rub(data,t),c.id);
  const previous=oldCat.get(c.id)||0;
  return {...c,previous,change:roundMoney(c.value-previous),count:matches.length,examples:matches.sort((x,y)=>value(y)-value(x)).slice(0,2).map(t=>t.note||c.name)};
 });
 const categoryRows=[...categories,...[...oldCat].filter(([id])=>!categories.some(c=>c.id===id)).map(([id,value])=>({id,name:[...CATEGORIES,...(data.customCats||[])].find(c=>c.id===id)?.name||'Без категории',value:0,previous:value,change:-value,count:0,color:'#8c98ad'}))].sort((x,y)=>y.value-x.value||y.previous-x.previous);
 const changes=categoryRows.filter(c=>Math.abs(c.change)>=.01).sort((x,y)=>Math.abs(y.change)-Math.abs(x.change)),filter={from:p.from,to:p.to,...(p.accountId?{accountId:p.accountId}:{})},previousFilter={...filter,from:p.previousFrom,to:p.previousTo};
 return {...a,...p,total:sum(expenses),previous:sum(oldExpenses),delta:roundMoney(sum(expenses)-sum(oldExpenses)),range,today,income:sum(income),previousIncome:sum(oldIncome),net:roundMoney(sum(income)-sum(expenses)),count:expenses.length,incomeCount:income.length,previousCount:oldExpenses.length,recordedDays:new Set(current.filter(t=>personalExpense(t)||t.type==='income').map(t=>t.date)).size,previousRecordedDays:new Set(previous.filter(t=>personalExpense(t)||t.type==='income').map(t=>t.date)).size,categories,categoryRows,changes,groups:EXPENSE_GROUPS.map(g=>({...g,value:sum(expenses.filter(t=>expenseGroup(t)===g.id)),count:expenses.filter(t=>expenseGroup(t)===g.id).length})),largest:[...expenses].sort((x,y)=>rub(data,y)-rub(data,x)).slice(0,3),filter,previousFilter};
}
export function reportFindings(r,data){
 const findings=[];
 if(r.count&&r.previousCount&&r.delta){const c=r.changes.find(c=>Math.sign(c.change)===Math.sign(r.delta));if(c)findings.push({id:'change',title:`Основной ${r.delta>0?'рост':'спад'} — ${c.name.toLocaleLowerCase('ru')}`,detail:`${money(c.previous)} → ${money(c.value)} · ${c.change>0?'+':'−'}${money(Math.abs(c.change))}`,filter:{...(c.value?r.filter:r.previousFilter),type:'expense',cat:c.id}});}
 const largest=r.largest[0],share=largest&&r.total?Math.round(rub(data,largest)/r.total*100):0;
 if(largest&&r.count>1&&share>=40)findings.push({id:'largest',title:`Одна покупка — ${share}% расходов`,detail:largest.note||r.categories.find(c=>c.id===largest.cat)?.name||'Открыть запись',filter:{...r.filter,type:'expense',transactionId:largest.id}});
 return findings.slice(0,2);
}
export const counted=(n,one,few,many)=>`${n} ${n%100>=11&&n%100<=14?many:n%10===1?one:n%10>=2&&n%10<=4?few:many}`;

// Дополнительные показатели экрана аналитики. Считаются из тех же записей и по тем же правилам,
// что и spendingReport (личные расходы, выбранный счёт, исторический курс), и ничего не меняют.
const daysInMonth=date=>new Date(Date.UTC(+date.slice(0,4),+date.slice(5,7),0)).getUTCDate();
const weekdayIndex=date=>(new Date(date+'T12:00:00Z').getUTCDay()+6)%7; // 0 = понедельник
export function reportExtras(data,r){
 const inRange=(t,from,to)=>t.date>=from&&t.date<=to&&(!r.accountId||t.accountId===r.accountId)&&personalExpense(t);
 const expenses=data.transactions.filter(t=>inRange(t,r.from,r.to));
 const value=t=>rub(data,t);
 const avgPerDay=r.days>0?roundMoney(r.total/r.days):0;
 const weekdays=Array.from({length:7},()=>({total:0,count:0}));
 const byDay=new Map();
 for(const t of expenses){const w=weekdays[weekdayIndex(t.date)];w.total=roundMoney(w.total+value(t));w.count++;byDay.set(t.date,roundMoney((byDay.get(t.date)||0)+value(t)));}
 const topWeekday=weekdays.some(w=>w.total>0)?weekdays.reduce((best,w,i)=>w.total>weekdays[best].total?i:best,0):-1;
 const biggestDay=[...byDay].sort((a,b)=>b[1]-a[1])[0]||null;
 const groups=new Map();
 for(const t of expenses){const name=(t.note||'').trim();if(!name)continue;const key=name.toLocaleLowerCase('ru');const g=groups.get(key)||{name,count:0,total:0,cat:t.cat};g.count++;g.total=roundMoney(g.total+value(t));groups.set(key,g);}
 const frequent=[...groups.values()].filter(g=>g.count>1).sort((a,b)=>b.count-a.count||b.total-a.total).slice(0,5);
 let month=null;
 if(r.from===r.to.slice(0,8)+'01'&&r.to===r.today){
  const total=daysInMonth(r.to),elapsed=+r.to.slice(8,10);
  const prevEnd=new Date(Date.UTC(+r.to.slice(0,4),+r.to.slice(5,7)-1,0)).toISOString().slice(0,10),prevStart=prevEnd.slice(0,8)+'01';
  const previousMonth=sumMoney(data.transactions.filter(t=>inRange(t,prevStart,prevEnd)),value);
  month={daysInMonth:total,elapsed,daysLeft:total-elapsed,projected:elapsed?roundMoney(r.total/elapsed*total):0,previousMonth};
 }
 return {avgPerDay,weekdays,topWeekday,biggestDay:biggestDay&&{date:biggestDay[0],total:biggestDay[1]},frequent,month};
}
