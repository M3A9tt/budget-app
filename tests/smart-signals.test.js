import test from 'node:test';import assert from 'node:assert/strict';import {EMPTY} from '../src/mini-model.js';import {smartSignals} from '../src/smart-signals.js';
const base=tx=>({...structuredClone(EMPTY),accounts:[{id:'card',name:'Карта',balance:10000,currency:'RUB'},{id:'save',name:'Копилка',balance:20000,currency:'RUB',accType:'savings'}],transactions:tx});
const e=(id,date,amount,note,cat='subs',accountId='card')=>({id,type:'expense',date,amount,note,cat,accountId});
const kinds=s=>s.map(x=>x.kind);
test('A monthly purchase that became more expensive is reported with both amounts',()=>{
 const s=smartSignals(base([e('a','2026-09-03',299,'Музыка'),e('b','2026-10-03',349,'музыка ')]),'2026-10-18');
 const p=s.find(x=>x.kind==='price');assert.ok(p);assert.deepEqual(p.amounts,[299,349]);assert.equal(p.action.filter.transactionId,'b');
});
test('Three steady months suggest a payment, but not when such a plan already exists',()=>{
 const tx=[e('a','2026-08-05',800,'Интернет','comm'),e('b','2026-09-05',800,'Интернет','comm'),e('c','2026-10-05',820,'Интернет','comm')];
 const s=smartSignals(base(tx),'2026-10-18'),r=s.find(x=>x.kind==='recurring');assert.ok(r);assert.equal(r.suggestion.name,'Интернет');assert.equal(r.suggestion.dueDay,5);assert.ok(Math.abs(r.suggestion.amount-806.67)<0.01);
 const d=base(tx);d.recurring=[{id:'net',name:'интернет',amount:800,active:true,frequency:'monthly'}];assert.ok(!kinds(smartSignals(d,'2026-10-18')).includes('recurring'));
});
test('Same amount, account and name within a day looks like a double charge; different accounts do not',()=>{
 assert.ok(kinds(smartSignals(base([e('a','2026-10-16',1290,'Пятёрочка','food'),e('b','2026-10-17',1290,'Пятёрочка','food')]),'2026-10-18')).includes('double'));
 assert.ok(!kinds(smartSignals(base([e('a','2026-10-16',1290,'Пятёрочка','food'),e('b','2026-10-17',1290,'Пятёрочка','food','save')]),'2026-10-18')).includes('double'));
 assert.ok(!kinds(smartSignals(base([e('a','2026-10-10',1290,'Пятёрочка','food'),e('b','2026-10-17',1290,'Пятёрочка','food')]),'2026-10-18')).includes('double'));
});
test('Limit pace warns from the 5th day and an exceeded limit is a separate fact',()=>{
 const d=base([e('a','2026-10-02',4000,'Кафе','fun')]);d.categoryBudgets={fun:6000};
 assert.equal(smartSignals(d,'2026-10-04').filter(x=>x.kind==='limit').length,0);
 const pace=smartSignals(d,'2026-10-10').find(x=>x.kind==='limit');assert.ok(pace);assert.equal(pace.tone,'gold');
 d.transactions.push(e('b','2026-10-11',2500,'Бар','fun'));assert.equal(smartSignals(d,'2026-10-12').find(x=>x.kind==='limit').tone,'out');
});
test('A goal with a deadline shows the monthly amount and the effect of cutting the main discretionary category',()=>{
 const d=base([e('a','2026-10-03',3000,'Кафе','fun'),e('b','2026-10-05',1500,'Кино','fun')]);d.goals=[{id:'g',name:'Отпуск',target:80000,accountId:'save',targetDate:'2027-04-18'}];
 const g=smartSignals(d,'2026-10-10').find(x=>x.kind==='goal');assert.ok(g);assert.match(g.title,/10000 ₽ в месяц/);assert.match(g.detail,/на 20% меньше/);
});
test('Weekly summary appears only on Monday; signals never change the data',()=>{
 const d=base([e('a','2026-10-14',500,'Обед','food')]),before=structuredClone(d);
 assert.ok(kinds(smartSignals(d,'2026-10-19')).includes('week'));assert.ok(!kinds(smartSignals(d,'2026-10-18')).includes('week'));assert.deepEqual(d,before);
 assert.deepEqual(smartSignals(structuredClone(EMPTY),'2026-10-19'),[]);
});
test('At month end an unused limit suggests moving the rest to a goal, never earlier',()=>{
 const d=base([e('a','2026-10-10',1000,'Кафе','fun')]);d.categoryBudgets={fun:5000,taxi:200};d.goals=[{id:'g',name:'Отпуск',target:80000,accountId:'save'}];
 const s=smartSignals(d,'2026-10-30').find(x=>x.kind==='envelope');assert.ok(s);assert.equal(s.amount,4000);assert.equal(s.action.goalId,'g');
 assert.ok(!kinds(smartSignals(d,'2026-10-20')).includes('envelope'));
 d.goals=[];assert.ok(!kinds(smartSignals(d,'2026-10-30')).includes('envelope'));
});
