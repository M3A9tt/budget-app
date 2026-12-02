// Подсказки, которые Бюрджет замечает сам. Только чтение: ничего не записывает и не меняет деньги.
// Каждая подсказка — факт из записей пользователя плюс одно действие для проверки.
import {roundMoney,sumMoney} from './ledger.js';
import {rub} from './analytics.js';
import {personalExpense} from './expense-groups.js';
import {expenseCategoryAmounts} from './expense-allocations.js';
import {CATEGORIES} from './mini-model.js';

const shift=(date,n)=>{const d=new Date(date+'T12:00:00Z');d.setUTCDate(d.getUTCDate()+n);return d.toISOString().slice(0,10);};
const monthDays=date=>new Date(Date.UTC(+date.slice(0,4),+date.slice(5,7),0)).getUTCDate();
const key=t=>(t.note||'').trim().toLocaleLowerCase('ru');
const monthsBetween=(a,b)=>(+b.slice(0,4)-+a.slice(0,4))*12+(+b.slice(5,7)-+a.slice(5,7));
const catName=(data,id)=>[...CATEGORIES,...(data.customCats||[])].find(c=>c.id===id)?.name||'Без категории';
const weekday=date=>(new Date(date+'T12:00:00Z').getUTCDay()+6)%7; // 0 — понедельник

// Покупки с одинаковым названием, по одной на месяц подряд: подписки и регулярные траты.
function monthlySeries(expenses){
 const groups=new Map();
 for(const t of expenses){const k=key(t);if(!k)continue;(groups.get(k)||groups.set(k,[]).get(k)).push(t);}
 const out=[];
 for(const list of groups.values()){
  const byMonth=new Map();for(const t of list.sort((a,b)=>a.date.localeCompare(b.date)))byMonth.set(t.date.slice(0,7),t);
  const months=[...byMonth.values()];if(months.length<2)continue;
  let run=[months[months.length-1]];
  for(let i=months.length-2;i>=0;i--){if(monthsBetween(months[i].date,run[0].date)===1)run.unshift(months[i]);else break;}
  if(run.length>=2)out.push(run);
 }
 return out;
}

export function smartSignals(data,today){
 const rubOf=t=>rub(data,t),signals=[];
 const expenses=data.transactions.filter(t=>personalExpense(t)&&t.date<=today);
 const recent=expenses.filter(t=>t.date>=shift(today,-150));
 const series=monthlySeries(recent);

 // 1. Подорожание: та же ежемесячная покупка стала дороже (≥5% и ≥30 ₽).
 for(const run of series){
  const last=run[run.length-1],prev=run[run.length-2],a=rubOf(prev),b=rubOf(last);
  if(last.date<shift(today,-45))continue;
  if(b-a>=30&&b>=a*1.05)signals.push({id:'price:'+key(last)+':'+last.date,kind:'price',tone:'out',priority:2,
   title:`${last.note.trim()} подорожала`,detail:`${roundMoney(a)} → ${roundMoney(b)} ₽ в месяц`,amounts:[roundMoney(a),roundMoney(b)],
   action:{type:'history',filter:{type:'expense',transactionId:last.id}}});
 }

 // 2. Повторяется 3+ месяца подряд и не оформлено платежом — предложить платёж.
 const planned=new Set((data.recurring||[]).filter(r=>r.active!==false).map(r=>(r.name||'').trim().toLocaleLowerCase('ru')));
 for(const run of series){
  if(run.length<3)continue;const last=run[run.length-1];
  if(planned.has(key(last))||last.date<shift(today,-45))continue;
  const values=run.map(rubOf),avg=roundMoney(sumMoney(run,rubOf)/run.length);
  if(Math.max(...values)>avg*1.15||Math.min(...values)<avg*.85)continue;
  signals.push({id:'recurring:'+key(last),kind:'recurring',tone:'plan',priority:3,
   title:`${last.note.trim()} — каждый месяц`,detail:`${run.length} месяца подряд, около ${avg} ₽. Сделать платежом, чтобы учитывать заранее?`,
   suggestion:{name:last.note.trim(),amount:avg,cat:last.cat,accountId:last.accountId,dueDay:+last.date.slice(8,10)},
   action:{type:'payments'}});
 }

 // 3. Возможное двойное списание: та же сумма, тот же счёт и название за двое суток.
 const fresh=expenses.filter(t=>t.date>=shift(today,-14)).sort((a,b)=>a.date.localeCompare(b.date)||String(a.id).localeCompare(String(b.id)));
 const seen=new Set();
 for(let i=0;i<fresh.length;i++)for(let j=i+1;j<fresh.length;j++){
  const a=fresh[i],b=fresh[j];
  if(b.date>shift(a.date,1))break;
  if(a.accountId!==b.accountId||rubOf(a)!==rubOf(b)||rubOf(a)<100)continue;
  if((key(a)||a.cat)!==(key(b)||b.cat))continue;
  const id='double:'+a.id+':'+b.id;if(seen.has(a.id)||seen.has(b.id))continue;seen.add(a.id);seen.add(b.id);
  signals.push({id,kind:'double',tone:'out',priority:1,title:'Похоже на двойное списание',
   detail:`${(a.note||catName(data,a.cat)).trim()} · ${roundMoney(rubOf(a))} ₽ дважды`,action:{type:'history',filter:{type:'expense',from:a.date,to:b.date}}});
 }

 // 4. Темп лимита: категория придёт к превышению до конца месяца (не раньше 5-го числа).
 const day=+today.slice(8,10),dim=monthDays(today),monthStart=today.slice(0,8)+'01';
 const byCat=new Map();
 for(const t of expenses.filter(t=>t.date>=monthStart))for(const {cat,amount} of expenseCategoryAmounts(t,rubOf(t)))byCat.set(cat,roundMoney((byCat.get(cat)||0)+amount));
 for(const [cat,limit] of Object.entries(data.categoryBudgets||{})){
  if(!(typeof limit==='number'&&limit>0))continue;const spent=byCat.get(cat)||0;
  if(spent>=limit){signals.push({id:'limit-over:'+cat+':'+today.slice(0,7),kind:'limit',tone:'out',priority:1,title:`${catName(data,cat)}: лимит превышен`,detail:`${spent} из ${limit} ₽`,action:{type:'history',filter:{type:'expense',cat,from:monthStart,to:today}}});continue;}
  if(day<5)continue;
  const projected=roundMoney(spent/day*dim);
  if(projected>limit*1.05)signals.push({id:'limit-pace:'+cat+':'+today.slice(0,7),kind:'limit',tone:'gold',priority:2,
   title:`${catName(data,cat)} идёт к превышению`,detail:`${spent} из ${limit} ₽, к концу месяца около ${projected}`,action:{type:'history',filter:{type:'expense',cat,from:monthStart,to:today}}});
 }

 // 5. Цель со сроком: сколько откладывать в месяц и что даст сокращение главной необязательной траты.
 for(const g of data.goals||[]){
  if(!g.targetDate||g.targetDate<=today)continue;
  const account=g.accountId&&data.accounts.find(a=>a.id===g.accountId);
  const saved=account?account.balance:(g.saved||0),left=roundMoney((g.target||0)-saved);
  if(left<=0)continue;
  const months=Math.max(1,monthsBetween(today,g.targetDate)); // целых календарных месяцев до срока, минимум один
  const perMonth=roundMoney(left/months);
  const discretionary=[...byCat].filter(([c])=>!['housing','comm','subs','health','lunch'].includes(c)).sort((a,b)=>b[1]-a[1])[0];
  const cut=discretionary&&day>=7?roundMoney(discretionary[1]/day*dim*.2):0;
  signals.push({id:'goal:'+g.id+':'+today.slice(0,7),kind:'goal',tone:'plan',priority:4,title:`«${g.name}»: ${perMonth} ₽ в месяц`,
   detail:`Осталось ${left} ₽ до ${g.targetDate.split('-').reverse().join('.')}.`+(cut>=100?` Если тратить на «${catName(data,discretionary[0])}» на 20% меньше, освободится около ${cut} ₽ в месяц.`:''),
   action:{type:'goal',goalId:g.id}});
 }

 // 5б. Конверты → цели: в последние три дня месяца недотраченный лимит предлагаем отложить в цель.
 // Только подсказка: перевод в накопления человек делает сам, это не расход.
 const goal=(data.goals||[]).find(g=>(g.target||0)>0&&!(g.targetDate&&g.targetDate<=today));
 if(goal&&day>=dim-2){
  const unused=Object.entries(data.categoryBudgets||{}).filter(([,l])=>typeof l==='number'&&l>0).map(([cat,l])=>[cat,roundMoney(l-(byCat.get(cat)||0))]).filter(([,v])=>v>=300).sort((a,b)=>b[1]-a[1]);
  if(unused.length){const total=roundMoney(unused.reduce((n,[,v])=>n+v,0));
   signals.push({id:'envelope:'+today.slice(0,7),kind:'envelope',tone:'in',priority:3,title:`Лимиты недотрачены на ${total} ₽`,
    detail:`Больше всего — «${catName(data,unused[0][0])}». Можно перевести остаток в цель «${goal.name}».`,amount:total,action:{type:'goal',goalId:goal.id}});}
 }

 // 6. Итоги недели: в понедельник — прошлая неделя против позапрошлой и сверка остатков.
 if(weekday(today)===0){
  const lastWeek=expenses.filter(t=>t.date>=shift(today,-7)&&t.date<today),before=expenses.filter(t=>t.date>=shift(today,-14)&&t.date<shift(today,-7));
  if(lastWeek.length){const a=roundMoney(sumMoney(lastWeek,rubOf)),b=roundMoney(sumMoney(before,rubOf));
   signals.push({id:'week:'+today,kind:'week',tone:'move',priority:3,title:'Итоги недели',
    detail:`Потрачено ${a} ₽`+(b?` (неделей раньше ${b} ₽)`:'')+'. Минута на сверку остатков — и прогноз останется точным.',action:{type:'accounts'}});}
 }

 return signals.sort((a,b)=>a.priority-b.priority||a.id.localeCompare(b.id));
}
