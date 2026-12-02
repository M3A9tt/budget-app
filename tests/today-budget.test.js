import test from 'node:test';import assert from 'node:assert/strict';import {todayAllowance} from '../src/today-budget.js';
const s=(free,days,today)=>({free,days,daily:[{amount:999},{amount:today}]});
test('The daily limit is fixed at the start of the day and shrinks only by today’s spending',()=>{
 const a=todayAllowance(s(9000,10,1000));
 assert.deepEqual(a,{start:1000,spent:1000,left:0,share:1,over:false});
 const b=todayAllowance(s(9500,10,500));assert.equal(b.start,1000);assert.equal(b.left,500);assert.equal(b.share,.5);
});
test('Overspending today is reported as a negative remainder, not hidden',()=>{
 const a=todayAllowance(s(8000,10,1500));assert.equal(a.start,950);assert.equal(a.left,-550);assert.equal(a.over,true);
});
test('No horizon or no free money gives no daily limit instead of a misleading number',()=>{
 assert.equal(todayAllowance(s(1000,0,0)),null);assert.equal(todayAllowance(s(-500,10,100)),null);assert.equal(todayAllowance(null),null);
});

import {entryCheck,monthPace} from '../src/today-budget.js';
test('entryCheck: дневной ориентир, превышение и нехватка до дохода',()=>{
 const s={free:9000,days:10,daily:[{amount:0}]};
 assert.deepEqual(entryCheck(s,300,'2026-12-03','2026-12-03'),{tone:'in',budgetLeft:8700,dayLeft:600,text:'Сегодня останется'});
 assert.equal(entryCheck(s,1500,'2026-12-03','2026-12-03').tone,'gold');
 assert.equal(entryCheck(s,9500,'2026-12-03','2026-12-03').tone,'out');
 assert.equal(entryCheck(s,300,'2026-12-10','2026-12-03'),null,'план не проверяем');
 assert.equal(entryCheck(s,0,'2026-12-03','2026-12-03'),null);
});
test('monthPace: тот же отрезок прошлого месяца, обеды компании не считаются',()=>{
 const tx=[{type:'expense',cat:'food',date:'2026-12-02',amount:1000},{type:'expense',cat:'food',date:'2026-11-02',amount:2000},
  {type:'expense',cat:'food',date:'2026-11-20',amount:9000},{type:'expense',cat:'lunch',date:'2026-12-01',amount:500},{type:'income',date:'2026-12-01',amount:50000}];
 assert.deepEqual(monthPace(tx,'2026-12-05',t=>t.amount),{now:1000,before:2000,diff:-1000,share:-50});
 assert.equal(monthPace(tx,'2026-12-02',t=>t.amount),null,'первые дни месяца молчим');
});
