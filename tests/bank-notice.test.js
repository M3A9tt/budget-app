import test from 'node:test';import assert from 'node:assert/strict';import {bankNotice} from '../src/bank-notice.js';import {parseEntry} from '../src/quick-entry.js';import {CATEGORIES} from '../src/mini-model.js';
const acc=[{id:'card',name:'Карта',currency:'RUB',balance:5000}],today='2026-12-03';
const parse=t=>parseEntry(t,acc,CATEGORIES,today);
test('Typical bank purchase notices become one expense without balance, card or time',()=>{
 for(const [text,amount,note] of [
  ['СЧЁТ1234 12:05 Покупка 450р PYATEROCHKA Баланс: 12 345.67р',450,'PYATEROCHKA'],
  ['Покупка, карта *1234. 1 290,00 RUB. VKUSVILL. Доступно 8 410,55 RUB',1290,'VKUSVILL'],
  ['Оплата 299 ₽ Яндекс Плюс. Карта •1234. Остаток 4 701 ₽',299,'Яндекс Плюс'],
  ['MIR-1234 03.12 18:40 списание 750р YANDEX GO баланс 3000р',750,'YANDEX GO']]){
  const d=parse(text);assert.equal(d.type,'expense',text);assert.equal(d.amount,amount,text);assert.equal(d.note,note,text);assert.equal(d.date,today);assert.equal(d.accountId,'card');
 }
});
test('Incoming transfers and refunds are income; SBP is kept as the payment method',()=>{
 const a=parse('Перевод от Иван И. 3 000р Карта *1234 Баланс 8000р');assert.equal(a.type,'income');assert.equal(a.amount,3000);
 const b=parse('Зачисление 56 000,00 ₽ на счёт *5678. Доступно 60 000 ₽');assert.equal(b.type,'income');assert.equal(b.amount,56000);
 const c=parse('Оплата по СБП 500 ₽ ИП Петров. Карта *1234');assert.equal(c.type,'expense');assert.equal(c.paymentMethod,'sbp');assert.equal(c.amount,500);
});
test('Ordinary quick input is not treated as a bank notice',()=>{
 for(const t of ['кофе 180','такси 450 вчера','+3000 подработка','перевод 500'])assert.equal(bankNotice(t),null,t);
 assert.equal(parse('кофе 180').note,'кофе');
});
