import test from 'node:test';import assert from 'node:assert/strict';import {EMPTY} from '../src/mini-model.js';import {spendingReport,reportExtras} from '../src/analytics-report.js';
const today='2026-10-18';
const data=()=>({...structuredClone(EMPTY),transactions:[
 {id:'a',type:'expense',cat:'food',amount:300,date:'2026-10-05',note:'Кофе'},
 {id:'b',type:'expense',cat:'food',amount:200,date:'2026-10-12',note:'кофе '},
 {id:'c',type:'expense',cat:'transport',amount:900,date:'2026-10-12',note:'Такси'},
 {id:'d',type:'income',amount:5000,date:'2026-10-10'},
 {id:'e',type:'expense',cat:'food',amount:3100,date:'2026-09-20'},
 {id:'f',type:'expense',cat:'lunch',amount:450,date:'2026-10-13'}
]});
test('Extras use the same expenses as the report and project the month from the elapsed days',()=>{
 const d=data(),r=spendingReport(d,today,{period:'month'}),x=reportExtras(d,r);
 assert.equal(r.total,1400);assert.equal(x.avgPerDay,Math.round(1400/18*100)/100);
 assert.equal(x.month.daysInMonth,31);assert.equal(x.month.elapsed,18);assert.equal(x.month.daysLeft,13);
 assert.equal(x.month.projected,Math.round(1400/18*31*100)/100);assert.equal(x.month.previousMonth,3100);
});
test('Weekdays, biggest day and frequent purchases group the same records without income or company lunch',()=>{
 const d=data(),x=reportExtras(d,spendingReport(d,today,{period:'month'}));
 assert.equal(x.weekdays.reduce((s,w)=>s+w.total,0),1400);assert.equal(x.weekdays[0].total,1400);assert.equal(x.topWeekday,0);
 assert.deepEqual(x.biggestDay,{date:'2026-10-12',total:1100});
 assert.equal(x.frequent.length,1);assert.equal(x.frequent[0].count,2);assert.equal(x.frequent[0].total,500);
});
test('Non-month periods and empty data give finite values and no projection',()=>{
 const e=structuredClone(EMPTY),x=reportExtras(e,spendingReport(e,today,'7'));
 assert.equal(x.avgPerDay,0);assert.equal(x.topWeekday,-1);assert.equal(x.biggestDay,null);assert.deepEqual(x.frequent,[]);assert.equal(x.month,null);
});
