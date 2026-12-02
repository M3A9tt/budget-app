import {commitBotAction} from '../server/bot-commit.js';
import {navigationCommand,botKeyboard,extraMenu,miniAppButton} from '../server/bot-navigation.js';
import {broadcastRelease} from '../server/releases.js';
import {botChat,showBotView,compactMenuRows} from '../server/bot-chat.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {DatabaseSync} from 'node:sqlite';
import worker from '../server/worker.js';
import {EMPTY,todayMoscow,dashboard} from '../src/mini-model.js';
import {botView} from '../server/bot-views.js';
import {applyBotAction,fieldsFor,botImportPreview,parseField} from '../server/bot-catalog.js';
import {debtRemaining} from '../src/debt-state.js';
import {moveDate,scheduledEvents} from '../src/finance-events.js';
const today=todayMoscow();
const seed=()=>({...structuredClone(EMPTY),settings:{...EMPTY.settings,interfaceVersion:1,legacyInterfaceOptIn:true},accounts:[{id:'bank',name:'Банк',currency:'RUB',balance:10000},{id:'reserve',name:'Наличный резерв',currency:'RUB',balance:2000,accType:'savings',storageKind:'cash'}],installments:[],reconciliations:[]});
function fixture(data=seed()){
 const sqlite=new DatabaseSync(':memory:');sqlite.exec(fs.readFileSync(new URL('../server/schema.sql',import.meta.url),'utf8'));
 const DB={prepare(sql){let args=[];const s={bind(...a){args=a.map(x=>x instanceof ArrayBuffer?new Uint8Array(x):x);return s;},async first(){return sqlite.prepare(sql).get(...args)||null;},async all(){return{results:sqlite.prepare(sql).all(...args)};},async run(){return{meta:{changes:Number(sqlite.prepare(sql).run(...args).changes)}};}};return s;},async batch(statements){sqlite.exec('BEGIN');try{const result=[];for(const s of statements)result.push(await s.run());sqlite.exec('COMMIT');return result;}catch(e){sqlite.exec('ROLLBACK');throw e;}}};
 const env={DB,TELEGRAM_OWNER_ID:'111',TELEGRAM_ALLOWED_IDS:'222',TELEGRAM_BOT_TOKEN:'test-only',TELEGRAM_WEBHOOK_SECRET:'test-hook',API_TOKEN:'test-api',MINI_APP_URL:'https://budget.test'};
 for(const id of ['111','222'])sqlite.prepare('INSERT INTO user_finance_state VALUES(?,1,?,?)').run(id,JSON.stringify(data),'test');sqlite.prepare("INSERT INTO legacy_owner_migrations VALUES('111',0)").run();
 const sent=[],files=new Map(),original=globalThis.fetch;let sequence=100;
 globalThis.fetch=async(url,options={})=>{
  if(String(url).includes('/file/bot'))return new Response(files.get(String(url).split('/').at(-1))||'');
  if(options.body instanceof FormData&&['sendPhoto','editMessageMedia'].some(m=>String(url).endsWith('/'+m))){const resultId=Number(options.body.get('message_id'))||++sequence;sent.push({method:String(url).split('/').at(-1),body:{chat_id:options.body.get('chat_id'),message_id:resultId,text:options.body.get('caption')||JSON.parse(options.body.get('media')).caption,reply_markup:JSON.parse(options.body.get('reply_markup')),photo:true}});return Response.json({ok:true,result:{message_id:resultId,photo:[{file_id:'cached-photo'}]}});}
  if(options.body instanceof FormData){sent.push({method:'sendDocument',body:{chat_id:options.body.get('chat_id'),document:await options.body.get('document').text()}});return Response.json({ok:true,result:{message_id:++sequence}});}
  const body=JSON.parse(options.body);if(body.caption!==undefined){body.text=body.caption;body.photo=true;}sent.push({method:String(url).split('/').at(-1),body});if(String(url).endsWith('/getFile'))return Response.json({ok:true,result:{file_path:'documents/'+body.file_id}});return Response.json({ok:true,result:{message_id:body.message_id||++sequence}});
 };
 async function update(text='',callback,who=111,extra={}){const content=callback?{callback_query:{id:'c'+sequence,from:{id:who},message:{message_id:last()?.message_id||sequence,chat:{id:who,type:'private'},...(last()?.photo?{photo:[{file_id:'cached-photo'}]}:{})},data:callback}}:{message:{message_id:sequence,from:{id:who},chat:{id:who,type:'private'},text,...extra}};const response=await worker.fetch(new Request('https://budget.test/telegram/webhook',{method:'POST',headers:{'X-Telegram-Bot-Api-Secret-Token':'test-hook','Content-Type':'application/json'},body:JSON.stringify({update_id:++sequence,...content})}),env);assert.equal(response.status,200);}
 const last=()=>sent.filter(x=>['sendMessage','sendPhoto','editMessageText','editMessageMedia','editMessageCaption'].includes(x.method)).at(-1)?.body;
 function button(label){const b=last()?.reply_markup?.inline_keyboard?.flat().find(b=>typeof label==='string'?b.text===label:label.test(b.text));assert.ok(b,`Missing button ${label} in ${JSON.stringify(last())}`);return b.callback_data;}
 const press=async(label,who=111)=>update('',button(label),who);
 const snapshot=(id='111')=>JSON.parse(sqlite.prepare('SELECT data FROM user_finance_state WHERE user_id=?').get(id).data);
 return {env,sqlite,sent,files,update,last,button,press,snapshot,close:()=>{globalThis.fetch=original;sqlite.close();}};
}
async function run(fn,data){const f=fixture(data);try{await fn(f);}finally{f.close();}}
test('Widget menu receives authenticated private queries and opens the existing add menu',()=>run(async f=>{
 await f.update('/widget on');
 const widget=f.sent.at(-1);
 assert.equal(widget.method,'sendWidget');
 assert.deepEqual(widget.body.reply_markup,{remove_keyboard:true});
 const before=f.snapshot();
 const query=async(data,secret='test-hook',who=111)=>worker.fetch(new Request('https://budget.test/telegram/webhook',{
  method:'POST',headers:{'X-Telegram-Bot-Api-Secret-Token':secret,'Content-Type':'application/json'},
  body:JSON.stringify({widget_query:{id:data,from:{id:who},chat:{id:who,type:'private'},message_id:101,type:{type:'data'},data:data.startsWith('budget-')?data:'budget-menu:'+data}})
 }),f.env);
 assert.equal((await query('home','wrong')).status,401);
 assert.equal((await query('home','test-hook',333)).status,200);
 assert.equal(f.sent.at(-1),widget);
 await f.update('/widget',null,222);
 assert.equal(f.sent.at(-1).method,'sendWidget');
 assert.equal(f.sent.at(-1).body.chat_id,222);
 assert.equal((await query('home','test-hook',222)).status,200);
 assert.equal(JSON.parse(f.sent.at(-1).body.data).page,'home');
 assert.equal((await query('home')).status,200);
 assert.equal(f.sent.at(-1).method,'answerWidgetQuery');
 assert.equal(JSON.parse(f.sent.at(-1).body.data).page,'home');
 assert.equal((await query('add')).status,200);
 assert(f.last().reply_markup.inline_keyboard.flat().some(button=>/Расход/.test(button.text)));
 assert.deepEqual(f.snapshot(),before);
 await query('budget-entry:form');
 const form=JSON.parse(f.sent.at(-1).body.data);
 await query('budget-entry:a:0');
 assert.deepEqual(JSON.parse(f.sent.at(-1).body.data).options[0][3],['#648fa2','#8e7aab']);
 await query('budget-entry:c:0');
 assert.match(JSON.parse(f.sent.at(-1).body.data).options[0][3][0],/^#[0-9a-f]{6}$/i);
 await query('budget-entry:A:0');
 assert.match(JSON.parse(f.sent.at(-1).body.data).options[0][5],/^linear-gradient/);
 await query('budget-entry:C:0');
 const categories=f.sent.at(-1).body.data;
 assert(Buffer.byteLength(categories)<=1024);
 assert.match(JSON.parse(categories).options[0][4],/M5 3v8/);
 await query('budget-entry:p:e:'+form.revision+':0:0:180.50');
 const {token}=JSON.parse(f.sent.at(-1).body.data);
 assert.match(token,/^bw_[a-f0-9]{32}$/);
 assert.deepEqual(f.snapshot(),before);
 await query('budget-entry:s:'+token);
 assert.deepEqual(JSON.parse(f.sent.at(-1).body.data),{saved:true});
 const saved=f.snapshot();
 assert.equal(saved.accounts[0].balance,9819.5);
 assert.equal(saved.transactions.length,1);
 await query('budget-entry:s:'+token);
 assert.deepEqual(f.snapshot(),saved);
 await query('budget-entry:p:i:'+form.revision+':0:0:200');
 assert(JSON.parse(f.sent.at(-1).body.data).error);
 await query('budget-entry:form');
 const fresh=JSON.parse(f.sent.at(-1).body.data);
 await query('budget-entry:p:i:'+fresh.revision+':0:0:200');
 const income=JSON.parse(f.sent.at(-1).body.data);
 assert.match(income.amount,/^\+/);
 await query('budget-entry:s:'+income.token);
 assert.equal(f.snapshot().accounts[0].balance,10019.5);
 assert.equal(f.snapshot().transactions.length,2);
 for(const [command,page] of [['/budget','home'],['/calendar','calendar'],['/history','history']]){
  await f.update(command);
  const sent=f.sent.at(-1);
  assert.equal(sent.method,'sendWidget');
  assert.equal(JSON.parse(sent.body.chat_data).page,page);
 }
 await f.update('/add');
 const entry=f.sent.at(-1);
 assert.equal(entry.method,'sendWidget');
 assert.equal(JSON.parse(entry.body.chat_data).draft.revision,fresh.revision+1);
 await f.update('/accounts');
 const accounts=f.sent.at(-1);
 assert.equal(accounts.method,'sendWidget');
 const [bank]=JSON.parse(accounts.body.chat_data).rows;
 assert.equal(bank[0],'Банк');
 await query(bank[3]);
 const account=JSON.parse(f.sent.at(-1).body.data);
 assert.equal(account.title,'Банк');
 assert.ok(account.rows.some(row=>row[1].startsWith('+200')));
 assert.ok(account.rows.every(row=>/^\d{2}\.\d{2}\.\d{4}$/.test(row[4])));
 await query(account.controls[0][1]);
 assert.equal(JSON.parse(f.sent.at(-1).body.data).title,'Счета');
 const beforeRefresh=f.snapshot();
 f.sqlite.prepare("UPDATE user_finance_state SET revision=revision+1 WHERE user_id='111'").run();
 await query(bank[3]);
 const refreshed=JSON.parse(f.sent.at(-1).body.data);
 assert.equal(refreshed.title,'Счета');
 assert.notEqual(refreshed.rows[0][3],bank[3]);
 assert.deepEqual(f.snapshot(),beforeRefresh);
 await f.update('/widget off');
 await query(refreshed.rows[0][3]);
 assert.match(JSON.parse(f.sent.at(-1).body.data).error,/отключён/);
 await f.update('/accounts');
 assert.notEqual(f.sent.at(-1).method,'sendWidget');
 await f.update('/history');
 assert.notEqual(f.sent.at(-1).method,'sendWidget');
}));
test('Bot history includes transfers, filters both account endpoints and opens neutral movement details',()=>run(async f=>{
 const {transferMoney}=await import('../src/ledger.js');
 const data=transferMoney(f.snapshot(),{id:'visible-move',date:today,from:'bank',to:'reserve',amount:500,fee:5,note:'На учёбу'});
 f.sqlite.prepare("UPDATE user_finance_state SET data=? WHERE user_id='111'").run(JSON.stringify(data));
 const before=f.snapshot();await f.update('/history');f.button(/Банк → Наличный резерв/);await f.press('Переводы');
 const labels=f.last().reply_markup.inline_keyboard.flat().map(b=>b.text).join('\n');assert.match(labels,/Банк → Наличный резерв/);assert.doesNotMatch(labels,/Комиссия за перевод/);
 await f.press(/Банк → Наличный резерв/);assert.match(f.last().text,/Перевод между счетами/);assert.match(f.last().text,/На учёбу/);assert.match(f.last().text,/учтена в расходах/);assert.deepEqual(f.snapshot(),before);
 for(const accountId of ['bank','reserve'])assert.ok(botView(before,'history',{accountId}).actions.some(a=>a.view==='movement'&&a.args.id==='visible-move'));
 assert.ok(botView(before,'history',{query:'Наличный резерв'}).actions.some(a=>a.view==='movement'&&a.args.id==='visible-move'));
 assert.ok(botView(before,'history',{type:'expense'}).actions.every(a=>a.view!=='movement'));
}));
test('Expense reminder history opens only its day and personal expenses without completing the check or changing balances',()=>run(async f=>{
 const {setDayCheck}=await import('../server/habits.js'),day=new Date(Date.parse(today+'T12:00:00Z')-86400000).toISOString().slice(0,10),d=f.snapshot();
 d.transactions=[{id:'a',date:day,type:'expense',cat:'food',amount:180,currency:'RUB',note:'Кофе вчера'},{id:'b',date:today,type:'expense',cat:'food',amount:300,note:'Покупка сегодня'},{id:'c',date:day,type:'lunch',cat:'lunch',amount:350,note:'Обед компании'},{id:'d',date:day,type:'income',cat:'income',amount:5000,note:'Зарплата'}];
 f.sqlite.prepare("UPDATE user_finance_state SET data=? WHERE user_id='111'").run(JSON.stringify(d));await setDayCheck(f.env,'111',day,'expense','open');
 const before=f.snapshot();await f.update('','check:'+day+':history');
 const labels=f.last().reply_markup.inline_keyboard.flat().map(b=>b.text).join('\n');assert.match(labels,/Кофе вчера/);assert.doesNotMatch(labels,/Покупка сегодня|Обед компании|Зарплата/);assert.deepEqual(f.snapshot(),before);
 assert.equal(f.sqlite.prepare("SELECT status FROM user_day_checks WHERE user_id='111' AND day=?").get(day).status,'open');
 await f.update('','check:'+day+':history',222);assert.deepEqual(f.snapshot('222'),seed());
}));
test('Native installment guide previews dates before confirmation and records only remaining future payments',()=>run(async f=>{
 await f.update('/payments');await f.press('Кредиты и сплит');await f.press('＋ Обязательство');assert.match(f.last().text,/деньги сейчас не спишутся/);
 await f.update('Телефон');await f.press('Сплит');await f.press('Каждые 2 недели');assert.match(f.last().text,/из 12 000 уже оплатил 3 000/);
 await f.update('9000');await f.update('3');assert.match(f.last().text,/а не дата покупки/);await f.update(today);await f.press(/Банк/);
 assert.match(f.last().text,/9\s000/);assert.match(f.last().text,/Создание графика не списывает/);assert.match(f.last().text,new RegExp(today));assert.equal(f.snapshot().installments.length,0);assert.equal(f.snapshot().accounts[0].balance,10000);
 const confirm=f.button('✅ Подтвердить');await f.update('',confirm);await f.update('',confirm);const d=f.snapshot();assert.equal(d.installments.length,1);assert.equal(d.installments[0].payments.length,3);assert.equal(d.installments[0].total,9000);assert.equal(d.transactions.length,0);assert.equal(d.accounts[0].balance,10000);
}));
test('Native expense wizard writes the shared budget only after confirmation, repeat callback cannot duplicate',()=>run(async f=>{
 await f.update('/add');await f.press('− Расход');await f.update('180');const oldConfirm=f.button('✅ Подтвердить');assert.match(f.last().text,/180/);assert.equal(f.snapshot().transactions.length,0);
 await f.press('💳 Счёт');const oldAccountButton=f.button(/Банк/);await f.press(/Банк/);await f.update('',oldAccountButton);assert.match(f.last().text,/последнего шага/);await f.update('',oldConfirm);assert.equal(f.snapshot().transactions.length,0);
 await f.update('/add');await f.press('▶️ Продолжить запись');await f.press('🏷 Категория');await f.update('not a choice');assert.match(f.last().text,/Выбери вариант/);await f.press('Еда');await f.press('💬 Комментарий');await f.update('Кофе');assert.match(f.last().text,/Проверь|Запись операции/);assert.equal(f.snapshot().transactions.length,0);const confirm=f.button('✅ Подтвердить');await f.update('',confirm);assert.equal(f.snapshot().accounts[0].balance,9820);assert.equal(f.snapshot().transactions[0].note,'Кофе');await f.update('',confirm);assert.equal(f.snapshot().transactions.length,1);assert.ok(f.sqlite.prepare("SELECT * FROM user_state_backups WHERE user_id='111' AND revision=1").get());
}));
test('Native savings transfer and linked debt return use the same account and reserve calculations',()=>run(async f=>{
 await f.update('/savings');await f.press(/Наличный резерв/);await f.press('＋ Отложить сюда');await f.press(/Банк/);await f.update('500');await f.press(/^Оставить:/);await f.press('✅ Подтвердить');let d=f.snapshot();assert.equal(d.accounts[0].balance,9500);assert.equal(dashboard(d,today).reserve,2500);assert.equal(d.transactions.length,0);assert.equal(d.transfers.length,1);
 await f.update('/debts');await f.press('＋ Существующий долг');await f.update('Друг');await f.press('Я должен');await f.update('1000');await f.press('RUB');await f.press('Пропустить');await f.press('Пропустить');await f.press('✅ Подтвердить');assert.equal(f.snapshot().accounts[0].balance,9500);
 await f.update('/debts');await f.press(/Друг/);await f.press('Вернуть');await f.update('400');await f.press(/Банк/);await f.press(/^Оставить:/);await f.press('✅ Подтвердить');d=f.snapshot();assert.equal(d.accounts[0].balance,9100);assert.equal(debtRemaining(d.debts[0],d),600);assert.match(f.last().text,/600/);assert.equal(d.transactions.length,1);
}));
test('Native deposit creation retains metadata; schedule confirmation checks actual amount',()=>run(async f=>{
 await f.update('/accounts');await f.press('＋ Добавить');await f.update('Вклад');await f.press('Вклад');await f.press('RUB');await f.press('Уже отложено — указать остаток');await f.update('5000');await f.press('В банке');await f.update('12');await f.update('2027-01-15');await f.press('✅ Подтвердить');const a=f.snapshot().accounts.at(-1);assert.equal(a.savingsKind,'deposit');assert.equal(a.annualRate,12);assert.equal(a.balance,5000);
 const d=f.snapshot();d.recurring=[{id:'rent',name:'ЖКХ',type:'expense',amount:1000,currency:'RUB',accountId:'bank',cat:'housing',frequency:'once',startDate:today,active:true}];f.sqlite.prepare("UPDATE user_finance_state SET data=? WHERE user_id='111'").run(JSON.stringify(d));
 await f.update('/payments');await f.press('Оплатить сейчас');await f.press(/ЖКХ/);await f.press('Подтвердить / изменить сумму');await f.press('Нет');await f.press(/^Оставить:/);assert.match(f.last().text,/Изменения применятся/);assert.equal(f.snapshot().accounts[0].balance,10000);await f.press('✅ Подтвердить');assert.equal(f.snapshot().accounts[0].balance,9000);assert.equal(f.snapshot().transactions[0].recurringId,'rent');
}));
test('Native import maps unknown accounts, previews rows and deduplicates without moving historical balances',()=>run(async f=>{
 await f.update('/import');await f.update(JSON.stringify({format:'burget-operations',version:1,operations:[{date:today,type:'expense',amount:180,currency:'RUB',account:'Альфа из выписки',category:'food',note:'Кофе'}]}));await f.press(/Банк/);await f.press('Нет, это старая история');assert.match(f.last().text,/Новых: 1/);assert.equal(f.snapshot().transactions.length,0);await f.press('✅ Импортировать 1');assert.equal(f.snapshot().transactions.length,1);assert.equal(f.snapshot().accounts[0].balance,10000);
 await f.update('/import');f.files.set('statement.json',JSON.stringify({format:'burget-operations',version:1,operations:[{date:today,type:'expense',amount:180,currency:'RUB',account:'Банк',category:'food',note:'Кофе'}]}));await f.update('',undefined,111,{document:{file_id:'statement.json',file_size:500,file_name:'statement.json'}});await f.press('Нет, это старая история');assert.match(f.last().text,/похожих: 1/);assert.ok(!f.last().reply_markup.inline_keyboard.flat().some(b=>b.text.startsWith('✅ Импортировать')));assert.equal(f.snapshot().transactions.length,1);
}));
test('Native minute settings and test messages do not write fictitious financial operations',()=>run(async f=>{
 await f.update('/reminders');await f.press(/^Время проверки:/);await f.update('20:37');await f.press('✅ Подтвердить');assert.equal(f.snapshot().settings.checkTime,'20:37');await f.update('/widget off');await f.update('/tests');await f.press('Вопрос об обеде');assert.match(f.last().text,/Тест/);assert.ok(f.last().reply_markup.inline_keyboard.flat().every(b=>b.callback_data.startsWith('test:')));assert.equal(f.snapshot().transactions.length,0);
}));
test('A payment widget reviews a payment and records it exactly once on confirmation',()=>run(async f=>{
 const before=f.snapshot();
 const tap=async(data,message_id=1)=>{
  const response=await worker.fetch(new Request('https://budget.test/telegram/webhook',{
   method:'POST',headers:{'X-Telegram-Bot-Api-Secret-Token':'test-hook'},
   body:JSON.stringify({widget_query:{id:crypto.randomUUID(),data,from:{id:111},
    chat:{id:111,type:'private'},message_id,type:{type:'data'}}})
  }),f.env);
  assert.equal(response.status,200);
  assert.equal(f.sent.at(-1).method,'answerWidgetQuery');
  return JSON.parse(f.sent.at(-1).body.data);
 };
 const due=await tap('b:v:due');
 assert.equal(due.title,'Платежи на сегодня');
 assert.equal(due.rows[0][0],'Интернет');
 const prompt=await tap(due.rows[0][3]);
 assert.equal(prompt.title,'Интернет');
 assert.match(prompt.foot,/Изменилась ли сумма/);
 const no=prompt.controls.find(([label])=>label==='Нет')[1];
 assert.match((await tap(no,2)).error,/актуальный шаг/);
 const date=await tap(no);
 const preview=await tap(date.input.command+today);
 const confirm=preview.controls.find(([label])=>label==='Подтвердить')[1];
 assert.match(preview.foot,/Проверь/);
 assert.deepEqual(f.snapshot(),before);
 assert.equal((await tap(confirm)).done,true);
 assert.equal((await tap(confirm)).done,true);
 assert.equal(f.snapshot().accounts[0].balance,9200);
 assert.equal(f.snapshot().transactions.length,1);
 assert.deepEqual((await tap(due.refresh)).rows,[]);
 assert.ok(f.sent.every(call=>call.method==='answerWidgetQuery'));
},{...seed(),recurring:[{id:'internet',name:'Интернет',amount:800,type:'expense',frequency:'once',
 startDate:today,accountId:'bank',currency:'RUB',cat:'housing',active:true}]}));
test('A reminder opens a future payment while its occurrence is current',async()=>{
 const date=moveDate(today,3),data={...seed(),recurring:[{id:'internet',name:'Интернет',amount:800,
  type:'expense',frequency:'once',startDate:date,accountId:'bank',currency:'RUB',cat:'housing',active:true}]};
 const [event]=scheduledEvents(data,today,date);
 data.paymentReminders={[event.id]:{at:Date.now()-1000,date}};
 await run(async f=>{
  await f.update('','b:n:p:internet:once');
  assert.match(f.last().text,/Изменилась ли сумма/);
  assert.equal(f.snapshot().accounts[0].balance,10000);
  await f.update('/cancel');
  f.sqlite.prepare("UPDATE user_finance_state SET data=json_set(data,'$.recurring[0].startDate',?) WHERE user_id='111'").run(moveDate(date,1));
  await f.update('','b:n:p:internet:once');
  assert.ok(f.sent.some(x=>x.body.text?.includes('платёж уже закрыт или изменён')));
  assert.equal(f.snapshot().transactions.length,0);
 },data);
});
test('Foreign profiles cannot use form callbacks; changed Mini App state requires another preview',()=>run(async f=>{
 await f.update('/accounts');await f.press(/Банк/);await f.press('Переименовать');await f.update('Основной');const token=f.button('✅ Подтвердить');await f.update('',token,222);assert.equal(f.snapshot('222').accounts[0].name,'Банк');const d=f.snapshot();d.accounts[0].balance=7000;f.sqlite.prepare("UPDATE user_finance_state SET data=?,revision=revision+1 WHERE user_id='111'").run(JSON.stringify(d));await f.update('',token);assert.equal(f.snapshot().accounts[0].name,'Банк');await f.press('✅ Подтвердить');assert.equal(f.snapshot().accounts[0].name,'Основной');assert.equal(f.snapshot().accounts[0].balance,7000);
}));
test('Native restore sends a before-copy, requires acknowledgement and shares the normal backup format',()=>run(async f=>{
 await f.update('/backup');await f.press('Скачать полный JSON');assert.equal(JSON.parse(f.sent.at(-1).body.document).accounts[0].balance,10000);await f.update('/backup');await f.press('Восстановить из файла');assert.ok(f.sent.some(x=>x.method==='sendDocument'));const candidate=seed();candidate.accounts[0].balance=42;await f.update(JSON.stringify(candidate));await f.update('ВОССТАНОВИТЬ');assert.equal(f.snapshot().accounts[0].balance,10000);await f.press('✅ Подтвердить');assert.equal(f.snapshot().accounts[0].balance,42);
}));
test('Native views cover all sections, long histories paginate and callback labels stay bounded',()=>{const d=seed();d.transactions=Array.from({length:30},(_,i)=>({id:'t'+i,date:today,type:'expense',cat:'food',amount:i+1,currency:'RUB',note:'Покупка '+i}));for(const name of ['home','allocation','add','accounts','savings','movements','history','goals','wishes','payments','plans','due','installments','debts','lunch','lunchDays','lunchMonths','analytics','limits','settings','modules','categories','tests','backup','help','updates','admin']){const result=botView(d,name,{},true);assert.ok(result.title);assert.ok(result.actions.length);assert.ok(result.actions.every(a=>a.view||a.op||a.command||a.special),name);}const h=botView(d,'history');assert.ok(h.actions.some(a=>a.label==='Дальше →'));assert.throws(()=>botView(d,'admin',{},false));});
test('Native imported new cash reserve and personal lunches preserve separate financial meaning',()=>{let d=seed(),v={content:JSON.stringify({format:'burget-operations',version:1,operations:[{date:today,type:'transfer',amount:100,currency:'RUB',from:'Банк',to:'Новая копилка',note:'Отложил'}]}),map_0:'new-savings',map_balance_0:300,affectBalances:false};const p=botImportPreview(d,v);assert.equal(p.sources.length,0);d=applyBotAction(d,'import',{},v);assert.equal(d.accounts.at(-1).accType,'savings');assert.equal(d.accounts.at(-1).balance,300);assert.equal(d.accounts[0].balance,10000);d=applyBotAction(d,'tx',{type:'expense',ownLunch:true},{amount:50,accountId:'bank',currency:'RUB',date:today,note:'Доплата'});assert.ok(d.transactions.at(-1).tags.includes('обед-за-свои'));assert.equal(d.accounts[0].balance,9950);});
test('Native invalid values reject early; editing USD transaction retains its currency',()=>{assert.throws(()=>parseField({type:'time'},'25:70'));assert.throws(()=>parseField({type:'date'},'2026-02-30'));assert.throws(()=>parseField({type:'money'},'1.001'));let d=seed();d.transactions=[{id:'fx',revision:1,type:'expense',cat:'other',amount:10,currency:'USD',accountId:'bank',accountAmount:920,amountRub:920,date:today}];d=applyBotAction(d,'tx',{id:'fx'},{amount:11,currency:'USD',accountId:'bank',cat:'other',date:today,note:'FX'});assert.equal(d.transactions[0].currency,'USD');assert.equal(d.accounts[0].balance,9908);assert.ok(fieldsFor(d,'restore').some(f=>f.key==='ack'));});

test('Native edit from history changes the same operation; deletion and undo restore balances and debt state',()=>run(async f=>{
 await f.update('/add');await f.press('− Расход');await f.update('100');await f.press('✅ Подтвердить');assert.equal(f.snapshot().accounts[0].balance,9900);
 await f.update('/history');await f.press(/Еда ·/);await f.press('✏️ Изменить');await f.update('200');await f.press('✅ Подтвердить');assert.equal(f.snapshot().transactions.length,1);assert.equal(f.snapshot().accounts[0].balance,9800);
 await f.update('/history');await f.press(/Еда ·/);await f.press('⋯ Действия');await f.press('Удалить запись');await f.press('✅ Подтвердить');assert.equal(f.snapshot().accounts[0].balance,10000);
 await f.update('/history');await f.press('Отменить изменение');await f.press(/^Удаление/);await f.press('✅ Подтвердить');assert.equal(f.snapshot().accounts[0].balance,9800);assert.equal(f.snapshot().transactions.length,1);
}));
test('Native wizard cancellation preserves pending lunch input; a test callback never runs real reminder actions',()=>run(async f=>{
 await f.update('/add');await f.press('− Расход');await f.update('100');await f.update('/cancel');assert.equal(f.snapshot().transactions.length,0);await f.update('/tests');await f.press('Вопрос об обеде');const callback=f.last().reply_markup.inline_keyboard[0][0].callback_data;await f.update('',callback);assert.equal(f.snapshot().transactions.length,0);
 await f.update('/menu');const keyboard=f.sent.filter(x=>x.body.reply_markup?.keyboard).at(-1).body.reply_markup.keyboard;assert.equal(keyboard.flat().length,6);assert.equal(keyboard[0][0].text,'💰 Бюджет');assert.ok(f.sent.flatMap(x=>x.body.reply_markup?.inline_keyboard?.flat()||[]).every(x=>Buffer.byteLength(x.callback_data||'')<=64));
}));
test('Native personal goals, wished purchases and installment actions share domain ledgers',()=>{let d=seed();d=applyBotAction(d,'goal',{}, {name:'Подушка',target:3000,accountId:'reserve'});d=applyBotAction(d,'fundGoal',{id:d.goals[0].id},{from:'bank',amount:100,date:today});assert.equal(d.accounts[1].balance,2100);assert.equal(d.transactions.length,0);assert.throws(()=>applyBotAction(d,'wish',{}, {name:'ТВ',target:3000,currency:'RUB',accountId:'reserve'}));d=applyBotAction(d,'wish',{}, {name:'ТВ',note:'Для комнаты',priority:'main',target:30000,currency:'RUB',accountId:''});d=applyBotAction(d,'wishDone',{id:d.wishes[0].id,done:true});assert.equal(d.wishes[0].done,true);d=applyBotAction(d,'installment',{}, {name:'Сплит',total:300,count:3,firstDate:today,accountId:'bank',cat:'tech',obligationKind:'split',cadence:'biweekly'});d=applyBotAction(d,'payInstallment',{id:d.installments[0].id,paymentId:d.installments[0].payments[0].id},{date:today});assert.equal(d.accounts[0].balance,9800);assert.equal(d.transactions.length,1);});

test('Native import fixes an uncertain JSON date inside the chat without writing until final import',()=>run(async f=>{
 await f.update('/import');await f.update(JSON.stringify({format:'burget-operations',version:1,operations:[{date:null,type:'expense',amount:180,currency:'RUB',account:'Банк',category:'food',note:'Кофе'}]}));await f.press('Нет, это старая история');assert.match(f.last().text,/ошибок: 1/);await f.press('✏️ Исправить строку 1');await f.press('Дата');await f.update(today);assert.match(f.last().text,/ошибок: 0/);assert.equal(f.snapshot().transactions.length,0);await f.press('✅ Импортировать 1');assert.equal(f.snapshot().transactions[0].date,today);
}));

test('New reserve can be funded atomically from an existing account in the native creation wizard',()=>run(async f=>{
 await f.update('/savings');await f.press('＋ Добавить');await f.update('На отпуск');await f.press('Накопления');await f.press('RUB');await f.press('Отложить с моего счёта');await f.press(/Банк/);await f.update('300');await f.press(/^Оставить:/);await f.press('Наличными');assert.equal(f.snapshot().accounts.length,2);await f.press('✅ Подтвердить');const d=f.snapshot();assert.equal(d.accounts.length,3);assert.equal(d.accounts[0].balance,9700);assert.equal(d.accounts.at(-1).balance,300);assert.equal(d.accounts.at(-1).storageKind,'cash');assert.equal(d.transfers.length,1);assert.equal(d.transactions.length,0);
}));
test('Picture generation failure keeps native menus usable and does not mutate finances',()=>run(async f=>{
 const before=f.snapshot();f.env.BROWSER={};await f.update('/budget');assert.match(f.last().text,/Твой бюджет/);assert.ok(f.last().reply_markup.inline_keyboard.flat().some(x=>x.text==='✍️ Записать'));assert.ok(!f.last().reply_markup.inline_keyboard.flat().some(x=>x.web_app));assert.deepEqual(f.snapshot(),before);await f.update('/more');await f.press('⋯ Инструменты');await f.press('🖼 Картинки');assert.match(f.last().text,/Миниаппа в картинках/);assert.ok(f.last().reply_markup.inline_keyboard.flat().some(x=>x.text==='💚 Бюджет'));await f.press('⌂ Главное меню');assert.match(f.last().text,/Бюджет|бюджет/);
}));
test('Opening a section sends the image with its real actions immediately; text mode and editing remain connected',()=>run(async f=>{
 let captures=0;const api={readState:async()=>({revision:1,data:f.snapshot(),isOwner:true}),telegram:async(_env,method,body)=>{f.sent.push({method,body});return {};},capturePicture:async()=>{captures++;const b=new Uint8Array(24);b.set([137,80,78,71,13,10,26,10]);const v=new DataView(b.buffer);v.setUint32(16,1280);v.setUint32(20,922);return b;}};
 for(const name of ['home','analytics','lunch','savings','goals']){
  const before=f.sent.length;await showBotView(f.env,'111',api,name);const messages=f.sent.slice(before).filter(x=>['sendMessage','sendPhoto','editMessageText','editMessageMedia'].includes(x.method));assert.equal(messages.length,1);assert.ok(['sendPhoto','editMessageMedia'].includes(messages[0].method));assert.ok(!f.last().reply_markup.inline_keyboard.flat().some(x=>x.web_app));assert.ok(f.last().reply_markup.inline_keyboard.flat().some(x=>x.text==='📄 Скачать PNG'));assert.ok(!f.last().reply_markup.inline_keyboard.flat().some(x=>x.text==='🖼 Показать картинкой'));
 }
 assert.equal(captures,4); // savings and goals reuse the same current snapshot.
 await showBotView(f.env,'111',api,'analytics',{chart:'categories',days:7});assert.match(f.last().text,/Разобраться в деньгах · 7 дней/);const beforeText=captures;await showBotView(f.env,'111',api,'analytics',{textOnly:true});assert.equal(f.sent.filter(x=>['sendMessage','editMessageText'].includes(x.method)).at(-1).method,'sendMessage');assert.equal(captures,beforeText);
 await showBotView(f.env,'111',api,'home');await f.press('✍️ Записать');assert.match(f.last().text,/Что записать/);assert.equal(f.snapshot().transactions.length,0);
}));
test('Savings and goals page buttons match six items in the image',()=>{
 const d=seed();d.accounts=Array.from({length:13},(_,i)=>({id:'s'+i,name:'Reserve '+i,accType:'savings',balance:100,currency:'RUB'}));d.goals=d.accounts.map((a,i)=>({id:'g'+i,name:'Goal '+i,accountId:a.id,target:1000,currency:'RUB'}));
 for(const name of ['savings','goals']){const s=botView(d,name,{page:1});assert.match(s.lines[0],/7–12 из 13/);assert.equal(s.picture.page,1);assert.equal(s.actions.filter(x=>['account','goal'].includes(x.view)).length,6);}
});
test('Section navigation edits the current card, falls back for expired cards, and quick repeat still requires review',()=>run(async f=>{
 const api={readState:async()=>({revision:1,data:f.snapshot()}),telegram:async(_env,method,body)=>{f.sent.push({method,body});if(method==='editMessageText'&&body.message_id===404)throw Object.assign(Error('expired'),{telegramCode:400,telegramDescription:'Bad Request: message to edit not found'});return {message_id:body.message_id||100};}};
 await showBotView(f.env,'111',{...api,viewMessage:{message_id:123}},'accounts');assert.equal(f.sent.at(-1).method,'editMessageText');assert.equal(f.sent.at(-1).body.message_id,123);
 await showBotView(f.env,'111',{...api,viewMessage:{message_id:404}},'accounts');assert.equal(f.sent.filter(x=>['sendMessage','editMessageText'].includes(x.method)).at(-1).method,'sendMessage');
 const d=f.snapshot();d.transactions=[{id:'coffee',date:today,type:'expense',cat:'food',amount:180,currency:'RUB',accountId:'bank',note:'Кофе',paymentMethod:'card'}];f.sqlite.prepare("UPDATE user_finance_state SET data=? WHERE user_id='111'").run(JSON.stringify(d));
 await f.update('/add');await f.press(/↻ Кофе/);assert.match(f.last().text,/180/);assert.equal(f.snapshot().transactions.length,1);
 await f.press('✏️ Изменить поля');await f.press('Сумма');await f.update('190');assert.equal(f.snapshot().transactions.length,1);await f.press('✅ Подтвердить');const result=f.snapshot();assert.equal(result.transactions.length,2);assert.equal(result.transactions[1].amount,190);assert.equal(result.accounts[0].balance,9810);
}));
test('Quick entry keeps one bot card, shows exact result, and undo returns to the shared ledger',()=>run(async f=>{
 await f.update('/add');await f.press('− Расход');const card=JSON.parse(f.sqlite.prepare("SELECT payload FROM telegram_drafts WHERE id GLOB 'bf_*' AND consumed=0").get().payload).cardId;
 await f.update('180');let latest=f.last();assert.equal(latest.message_id,card);assert.match(latest.text,/Банк/);assert.match(latest.text,/Еда/);assert.equal(f.snapshot().transactions.length,0);
 await f.press('💬 Комментарий');assert.equal(f.last().message_id,card);await f.update('Кофе');assert.equal(f.last().message_id,card);await f.press('✅ Подтвердить');assert.equal(f.last().message_id,card);assert.match(f.last().text,/Кофе/);assert.match(f.last().text,/9.?820/);assert.equal(f.snapshot().accounts[0].balance,9820);
 await f.press('↩️ Отменить изменение');assert.equal(f.snapshot().accounts[0].balance,9820);await f.press('✅ Подтвердить');assert.equal(f.snapshot().accounts[0].balance,10000);assert.equal(f.snapshot().transactions.length,0);
}));
test('A leading minus changes a new income draft into a positive expense before confirmation',()=>run(async f=>{
 await f.update('/add');await f.press(/Доход/);await f.update('-180,50');
 assert.match(f.last().text,/−180,5/);
 assert.equal(f.snapshot().transactions.length,0);
 await f.press('✅ Подтвердить');
 const data=f.snapshot(),tx=data.transactions[0];
 assert.equal(tx.type,'expense');
 assert.equal(tx.amount,180.5);
 assert.equal(data.accounts[0].balance,9819.5);
}));
test('Paused forms reject silent replacement, resume unchanged, require fresh review after another device, and expire safely',()=>run(async f=>{
 await f.update('/add');await f.press('− Расход');await f.update('287.50');await f.press('💬 Комментарий');await f.update('Покупка');await f.update('/history');
 const active=f.sqlite.prepare("SELECT * FROM telegram_drafts WHERE id GLOB 'bf_*' AND consumed=0").get();assert.equal(JSON.parse(active.payload).paused,true);
 await f.update('/add');assert.match(f.last().text,/незавершённая/);await f.press('▶️ Продолжить запись');assert.match(f.last().text,/287,5/);assert.match(f.last().text,/Покупка/);
 const stale=f.button('✅ Подтвердить');f.sqlite.prepare("UPDATE user_finance_state SET revision=revision+1 WHERE user_id='111'").run();await f.update('',stale);assert.equal(f.snapshot().transactions.length,0);assert.match(f.last().text,/287,5/);
 await f.update('/add');await f.press('Начать заново');assert.match(f.last().text,/Сумма/);assert.equal(f.snapshot().transactions.length,0);
 const row=f.sqlite.prepare("SELECT id FROM telegram_drafts WHERE id GLOB 'bf_*' AND consumed=0").get(),old=f.button('✕ Отмена');f.sqlite.prepare('UPDATE telegram_drafts SET expires_at=0 WHERE id=?').run(row.id);await f.update('',old);assert.match(f.last().text,/закрыта/);assert.ok(f.last().reply_markup.inline_keyboard.flat().some(b=>b.text==='История'));
}));
test('History filters and installment ownership survive confirmations; outcome reads actual remaining schedule',()=>run(async f=>{
 await f.update('/add');await f.press('− Расход');await f.update('100');await f.press('✅ Подтвердить');await f.update('/history');await f.press('Расходы');await f.press(/Еда ·/);await f.press('✏️ Изменить');await f.update('120');await f.press('✅ Подтвердить');await f.press('↩️ Вернуться в раздел');await f.press('⋯ Действия');await f.press('История');
 const viewDraft=f.sqlite.prepare("SELECT payload FROM telegram_drafts WHERE id=?").get(f.button('Все записи').split(':')[2]);assert.equal(JSON.parse(viewDraft.payload).origin.args.type,'expense');
 const d=f.snapshot();d.installments=[{id:'split',name:'Покупка частями',accountId:'bank',currency:'RUB',total:1000,payments:[{id:'p1',date:today,amount:400},{id:'p2',date:'2026-12-01',amount:600}]}];f.sqlite.prepare("UPDATE user_finance_state SET data=? WHERE user_id='111'").run(JSON.stringify(d));
 await f.update('/payments');await f.press('Кредиты и сплит');await f.press(/Покупка частями/);await f.press(/Оплатил/);await f.press(/^Оставить:/);await f.press('✅ Подтвердить');assert.match(f.last().text,/осталось 600/);assert.match(f.last().text,/2026-12-01/);await f.press('↩️ Вернуться в раздел');assert.match(f.last().text,/Покупка частями/);assert.match(f.last().text,/600/);
 const next=f.snapshot();next.goals=[{id:'goal',name:'Подушка',target:3000,currency:'RUB',accountId:'reserve'}];f.sqlite.prepare("UPDATE user_finance_state SET data=? WHERE user_id='111'").run(JSON.stringify(next));await f.update('/goals');await f.press(/Подушка/);await f.press('Отложить на цель');await f.press(/Банк/);await f.update('100');await f.press(/^Оставить:/);await f.press('✅ Подтвердить');assert.match(f.last().text,/2.?100/);assert.match(f.last().text,/3.?000/);assert.equal(f.snapshot().accounts[1].balance,2100);assert.equal(f.snapshot().transfers.length,1);
}));
test('Multiple accounts require an explicit first choice; currency follows a newly selected account',()=>run(async f=>{
 await f.update('/add');await f.press('− Расход');await f.update('10');assert.match(f.last().text,/Откуда оплатили/);assert.equal(f.snapshot().transactions.length,0);await f.press(/Доллар/);assert.match(f.last().text,/USD|\$/);await f.press('✅ Подтвердить');const tx=f.snapshot().transactions[0];assert.equal(tx.currency,'USD');assert.equal(tx.accountId,'usd');assert.equal(f.snapshot().accounts.find(a=>a.id==='usd').balance,90);
},{...seed(),accounts:[...seed().accounts,{id:'usd',name:'Доллар',currency:'USD',balance:100}]}));

test('Reminder buttons settle shared plan, installment and debt, reject stale/foreign targets, preserve free budget',()=>{
 const d=seed();d.settings.nextIncomeDate=new Date(Date.parse(today+'T12:00:00Z')+10*86400000).toISOString().slice(0,10);
 d.recurring=[{id:'rent',name:'ЖКХ',type:'expense',active:true,frequency:'monthly',startDate:today,dueDay:Number(today.slice(-2)),amount:500,currency:'RUB',accountId:'bank',cat:'housing'}];
 d.installments=[{id:'split',name:'Сплит',total:300,currency:'RUB',accountId:'bank',payments:[{id:'payment',date:today,amount:300}]}];
 d.debts=[{id:'mom',person:'Мама',type:'iowe',amount:200,currency:'RUB',dueDate:today,payments:[]}];
 return run(async f=>{
  const free=dashboard(f.snapshot(),today).free;
  f.sqlite.prepare('UPDATE user_finance_state SET data=? WHERE user_id=?').run(JSON.stringify(seed()),'222');
  await f.update('','b:n:p:rent:'+today.slice(0,7),222);assert.match(f.last().text,/Что оплатить сейчас/);assert.equal(f.snapshot('222').transactions.length,0);
  assert.equal(f.snapshot().transactions.length,0);
  await f.update('','b:n:p:missing:once');assert.match(f.last().text,/Что оплатить сейчас/);
  await f.update('','b:n:p:rent:'+today.slice(0,7));await f.press('Нет');await f.press('Оставить: '+today);await f.press('✅ Подтвердить');
  assert.equal(f.snapshot().accounts[0].balance,9500);assert.equal(f.snapshot().transactions[0].recurringId,'rent');assert.equal(dashboard(f.snapshot(),today).free,free);
  await f.update('','b:n:p:rent:'+today.slice(0,7));assert.match(f.last().text,/Что оплатить сейчас/);assert.equal(f.snapshot().transactions.length,1);
  await f.update('','b:n:i:payment');await f.press('Оставить: '+today);await f.press('✅ Подтвердить');assert.equal(f.snapshot().accounts[0].balance,9200);assert.equal(dashboard(f.snapshot(),today).free,free);
  await f.update('','b:n:d:mom');await f.update('200');await f.press(/Банк/);await f.press('Оставить: '+today);await f.press('✅ Подтвердить');
  assert.equal(f.snapshot().accounts[0].balance,9000);assert.equal(debtRemaining(f.snapshot().debts[0],f.snapshot()),0);assert.equal(dashboard(f.snapshot(),today).free,free);
  await f.update('','b:n:i:payment');assert.match(f.last().text,/Что оплатить сейчас/);assert.equal(f.snapshot().transactions.length,3);
 },d);
});

test('Home and module controls persist per user through native confirmation and never change money',()=>run(async f=>{
 const initial=f.snapshot();await f.update('/settings');await f.press('⚙️ Моя главная');await f.press('Минимум');assert.equal(f.snapshot().settings.homeLayout,undefined);await f.press('✅ Подтвердить');assert.deepEqual(f.snapshot().settings.homeLayout.hidden.includes('wishes'),true);assert.equal(f.snapshot('222').settings.homeLayout,undefined);
 await f.update('/settings');await f.press('🧩 Модули');await f.press('✓ Цели накоплений');await f.press('✅ Подтвердить');assert.equal(f.snapshot().settings.modules.goals,false);assert.deepEqual(f.snapshot().accounts,initial.accounts);assert.deepEqual(f.snapshot().transactions,initial.transactions);assert.equal(f.snapshot('222').settings.modules,undefined);
}));

test('Free text selects only missing account, edits shared review, credits income and transfers once without creating an expense',()=>{
 const d=seed();d.settings.modules={lunch:false};d.accounts[1].name='Копилка';d.accounts.push({id:'alpha',name:'Альфа',balance:2000,currency:'RUB'});
 return run(async f=>{
  await f.update('вчера такси 450');assert.match(f.last().text,/Откуда оплатили/);assert.equal(f.snapshot().transactions.length,0);await f.press(/Банк/);assert.match(f.last().text,/такси/);assert.match(f.last().text,/450/);await f.press('💬 Комментарий');await f.update('Такси домой');const confirm=f.button('✅ Подтвердить');await f.update('',confirm);assert.equal(f.snapshot().accounts[0].balance,9550);assert.equal(f.snapshot().transactions[0].cat,'transport');assert.equal(f.snapshot().transactions[0].note,'Такси домой');assert.equal(f.snapshot().transactions[0].date,new Date(Date.parse(today+'T12:00:00Z')-86400000).toISOString().slice(0,10));await f.update('',confirm);assert.equal(f.snapshot().transactions.length,1);
  await f.update('+3000 подработка Альфа');assert.match(f.last().text,/Доход/);assert.equal(f.snapshot().accounts[2].balance,2000);await f.press('✅ Подтвердить');assert.equal(f.snapshot().accounts[2].balance,5000);
  await f.update('перевод 1000 Банк → Копилка');const transfer=f.button('✅ Подтвердить');assert.equal(f.snapshot().transfers.length,0);await f.update('',transfer);assert.equal(f.snapshot().transfers.length,1);assert.equal(f.snapshot().accounts[0].balance,8550);assert.equal(f.snapshot().accounts[1].balance,3000);assert.equal(f.snapshot().transactions.length,2);assert.match(f.last().text,/Банк/);assert.match(f.last().text,/Копилка/);await f.update('',transfer);assert.equal(f.snapshot().transfers.length,1);
  await f.update('2 кофе 180');assert.match(f.last().text,/несколько чисел/);assert.equal(f.snapshot().transactions.length,2);
  await f.update('обед 300');assert.match(f.last().text,/Еда/);await f.press('✅ Подтвердить');assert.equal(f.snapshot().transactions.length,3);assert.equal(f.snapshot().transactions[0].type,'expense');assert.equal(f.snapshot().accounts[0].balance,8250);
 },d);
});

test('Transaction card is compact with sum, dishes and relative day; navigation hides draft buttons',()=>run(async f=>{
 const d=f.snapshot();d.transactions=[{id:'company-lunch',date:today,type:'lunch',cat:'lunch',currency:'RUB',amount:379,note:'Суп, гречка'}];
 f.sqlite.prepare("UPDATE user_finance_state SET data=? WHERE user_id='111'").run(JSON.stringify(d));
 await f.update('/history');await f.press(/Суп, гречка/);
 const card=f.last();assert.match(card.text,/🍽 Обед · 379/);assert.match(card.text,/Сегодня/);assert.match(card.text,/Блюда:\nСуп, гречка/);assert.doesNotMatch(card.text,/с возвратом остатка/);
 assert.equal(card.reply_markup.inline_keyboard.length,2);assert.deepEqual(card.reply_markup.inline_keyboard.map(row=>row.length),[2,2]);
 assert.ok(card.reply_markup.inline_keyboard.flat().some(x=>x.text==='⋯ Действия'));assert.ok(!card.reply_markup.inline_keyboard.flat().some(x=>x.text.startsWith('Удалить')));
 await f.press('⋯ Действия');assert.ok(f.last().reply_markup.inline_keyboard.flat().some(x=>x.text==='Удалить запись'));
 const yesterday=new Date(Date.parse(today+'T12:00:00Z')-86400000).toISOString().slice(0,10);d.transactions[0].date=yesterday;
 assert.match(botView(d,'transaction',{id:'company-lunch'}).lines.join(' '),/Вчера/);
 await f.update('/add');await f.press('− Расход');await f.update('100');
 const id=JSON.parse(f.sqlite.prepare("SELECT payload FROM telegram_drafts WHERE id GLOB 'bf_*' AND consumed=0").get().payload).cardId;
 await f.update('/history');
 assert.ok(f.sent.some(x=>x.method==='editMessageReplyMarkup'&&x.body.message_id===id&&x.body.reply_markup.inline_keyboard.length===0));
}));

test('Budget bot labels, settings, planned income and debt refunds remain human-readable',()=>{
 const d=seed();
 d.settings.nextIncomeDate='';
 d.settings.expenseCheckEnabled=true;d.settings.lunchAskDays=[1,2,5];
 d.recurring=[{id:'income-month',name:'Зарплата',frequency:'monthly',active:true,type:'income',startDate:today,amount:30000,accountId:'bank',currency:'RUB'}];
 d.history=[{id:'hist-1',type:'add_tx',after:{note:'Покупка',amount:180,currency:'RUB'}}];
 d.debts=[{id:'debt-1',type:'my',person:'Друг',amount:500,payments:[{id:'pay-1',amount:200,date:today}],currency:'RUB'}];
 let card=botView(d,'settingGroup',{group:'reminders'});
 assert.ok(card.actions.some(a=>a.label==='Проверка расходов: Включено'));
 assert.ok(botView(d,'settingGroup',{group:'reminders',page:1}).actions.some(a=>a.label.includes('Пн, Вт, Пт')));
 assert.match(botView(d,'activity').actions.find(a=>a.label.includes('Покупка')).label,/Добавление/);
 assert.match(botView(d,'plan',{id:'income-month'}).lines.join(' '),/Ежемесячно/);
 assert.match(botView(d,'dueItem',{id:'income-month',period:today.slice(0,7)}).lines.join(' '),/поступление/i);
 assert.ok(botView(d,'debtHistory',{id:'debt-1'}).actions.some(a=>/200/.test(a.label)));
});
test('Cancel closes old input keyboard and preserves real account balance',()=>run(async f=>{
 await f.update('/add');await f.press('− Расход');await f.update('100');
 const cardId=JSON.parse(f.sqlite.prepare("SELECT payload FROM telegram_drafts WHERE id GLOB 'bf_*' AND consumed=0").get().payload).cardId;
 await f.update('/cancel');
 assert.ok(f.sent.some(x=>x.method==='editMessageReplyMarkup'&&x.body.message_id===cardId&&x.body.reply_markup.inline_keyboard.length===0));
 assert.equal(f.snapshot().accounts[0].balance,10000);
}));


test('Section commands and keyboard navigation release meal correction before new financial input',()=>run(async f=>{
 await f.update('/menu');
 for(const navigation of ['/goals','💰 Бюджет','/app','/analytics']){
  const id=crypto.randomUUID(),payload={tx:{type:'lunch',amount:300,currency:'RUB',date:today,note:'Обед'},parsed:{},promptId:77};
  f.sqlite.prepare("INSERT INTO lunch_chat_drafts(id,user_id,payload,status,field,expires_at) VALUES(?,'111',?,'editing','amount',?)").run(id,JSON.stringify(payload),Date.now()+60000);
  await f.update(navigation);
  assert.equal(f.sqlite.prepare('SELECT status FROM lunch_chat_drafts WHERE id=?').get(id).status,'superseded',navigation);
  await f.update('/add');await f.press('− Расход');await f.update('180');
  assert.match(f.last().text,/Запись операции/);assert.equal(f.snapshot().transactions.length,0);
  await f.update('/cancel');
 }
 assert.equal(f.snapshot().accounts[0].balance,10000);
}));

test('Text cancellation closes both forms without saving or leaving an active meal editor',()=>run(async f=>{
 await f.update('/add');await f.press('− Расход');
 f.sqlite.prepare("INSERT INTO lunch_chat_drafts(id,user_id,payload,status,field,expires_at) VALUES('meal','111',?,'editing','note',?)").run(JSON.stringify({promptId:77}),Date.now()+60000);
 await f.update('Отмена');
 assert.equal(f.sqlite.prepare("SELECT status FROM lunch_chat_drafts WHERE id='meal'").get().status,'cancelled');
 assert.equal(f.sqlite.prepare("SELECT COUNT(*) AS n FROM telegram_drafts WHERE id GLOB 'bf_*' AND consumed=0").get().n,0);
 assert.equal(f.snapshot().transactions.length,0);assert.equal(f.snapshot().accounts[0].balance,10000);
}));

test('Previous-day check opens shared expense form, preserves day on repeats and completes without duplicate messages',()=>run(async f=>{
 const {setDayCheck}=await import('../server/habits.js');
 const day=new Date(Date.parse(today+'T12:00:00Z')-86400000).toISOString().slice(0,10);
 await setDayCheck(f.env,'111',day,'expense','open');
 await f.update('','check:'+day+':pending');
 assert.match(f.last().text,/Сумма/);assert.equal(f.snapshot().transactions.length,0);
 let draft=JSON.parse(f.sqlite.prepare("SELECT payload FROM telegram_drafts WHERE id GLOB 'bf_*' AND consumed=0").get().payload);
 assert.equal(draft.values.date,day);assert.equal(draft.args.checkDay,day);
 await f.update('180');const save=f.button('✅ Подтвердить');assert.equal(f.snapshot().accounts[0].balance,10000);
 await f.update('',save);await f.update('',save);assert.equal(f.snapshot().accounts[0].balance,9820);assert.equal(f.snapshot().transactions.length,1);assert.equal(f.snapshot().transactions[0].date,day);
 await f.update('/add'); // Existing outcome remains available; open the day's overview again.
 await f.update('','check:'+day+':pending');await f.update('20');await f.press('✅ Подтвердить');
 assert.equal(f.snapshot().transactions.length,2);assert.ok(f.snapshot().transactions.every(t=>t.date===day));
 const done=f.button('✅ Всё записал за '+day);await f.update('',done);
 const sends=f.sent.filter(x=>x.method==='sendMessage').length;await f.update('',done);await f.update('','check:'+day+':pending');
 assert.equal(f.sent.filter(x=>x.method==='sendMessage').length,sends);
 assert.equal(f.sqlite.prepare("SELECT status FROM user_day_checks WHERE user_id='111' AND day=? AND kind='expense'").get(day).status,'done');
 assert.equal(f.snapshot().accounts[0].balance,9800);
}));

test('Cancelling a dated expense keeps completion and snooze controls; unrelated forms are preserved',()=>run(async f=>{
 const {setDayCheck}=await import('../server/habits.js');await setDayCheck(f.env,'111',today,'expense','open');
 await f.update('/accounts');await f.press(/Банк/);await f.press('Переименовать');
 await f.update('','check:'+today+':pending');assert.match(f.last().text,/незавершённая/);
 const active=JSON.parse(f.sqlite.prepare("SELECT payload FROM telegram_drafts WHERE id GLOB 'bf_*' AND consumed=0").get().payload);assert.equal(active.op,'rename');
 await f.press('Начать заново');await f.update('/cancel');assert.match(f.last().text,/Расходы за/);f.button('✅ Всё записал');f.button('Напомнить через час');
 assert.equal(f.snapshot().transactions.length,0);assert.equal(f.snapshot().accounts[0].name,'Банк');
}));

test('A previous-day lunch amount keeps the reminder date and never debits personal accounts',()=>run(async f=>{
 const {setDayCheck}=await import('../server/habits.js'),day=new Date(Date.parse(today+'T12:00:00Z')-86400000).toISOString().slice(0,10);
 await setDayCheck(f.env,'111',day,'lunch','open');await f.update('','lunch:'+day+':company');
 assert.match(f.last().text,new RegExp(day));const {promptId}=JSON.parse(f.sqlite.prepare("SELECT payload FROM telegram_drafts WHERE id GLOB 'bf_*' AND consumed=0").get().payload);
 await f.update('379,50',undefined,111,{reply_to_message:{message_id:promptId}});
 const save=f.last().reply_markup.inline_keyboard[0][0].callback_data;await f.update('',save);
 assert.equal(f.snapshot().transactions[0].date,day);assert.equal(f.snapshot().accounts[0].balance,10000);
}));

test('An unfinished meal question cannot capture unrelated purchases or revive after navigation',()=>run(async f=>{
 const {setDayCheck}=await import('../server/habits.js');await setDayCheck(f.env,'111',today,'lunch','open');
 await f.update('','lunch:'+today+':company');await f.update('кофе 180 Банк');
 assert.match(f.last().text,/незавершённая/);await f.press('Начать заново');assert.match(f.last().text,/Запись операции/);await f.press('✅ Подтвердить');
 assert.equal(f.snapshot().transactions[0].type,'expense');assert.equal(f.snapshot().accounts[0].balance,9820);
 assert.equal(f.sqlite.prepare("SELECT status FROM user_day_checks WHERE user_id='111' AND kind='lunch' AND day=?").get(today).status,'open');
 assert.equal(f.snapshot().transactions.length,1);
}));

test('Completing a day while its form opens cannot be overwritten by the delayed pending handler',()=>run(async f=>{
 const {habitCallback,setDayCheck}=await import('../server/habits.js');await setDayCheck(f.env,'111',today,'expense','open');
 let release,entered;const waiting=new Promise(r=>release=r),opened=new Promise(r=>entered=r);
 const api={readState:async()=>({data:f.snapshot()}),telegram:async()=>({}),openExpense:async()=>{entered();await waiting;}};
 const cb=action=>({id:action,data:'check:'+today+':'+action,message:{message_id:1}});
 const pending=habitCallback(f.env,'111',cb('pending'),api);await opened;
 await habitCallback(f.env,'111',cb('done'),api);release();await pending;
 assert.equal(f.sqlite.prepare("SELECT status FROM user_day_checks WHERE user_id='111' AND day=? AND kind='expense'").get(today).status,'done');
 assert.equal(f.snapshot().transactions.length,0);
}));

test('Lunch reminder pauses another active form; text cancellation releases both input owners',()=>run(async f=>{
 const {setDayCheck}=await import('../server/habits.js');
 await f.update('/accounts');await f.press(/Банк/);await f.press('Переименовать');
 await setDayCheck(f.env,'111',today,'lunch','open');await f.update('','lunch:'+today+':company');
 const draft=JSON.parse(f.sqlite.prepare("SELECT payload FROM telegram_drafts WHERE id GLOB 'bf_*' AND consumed=0").get().payload);assert.equal(draft.paused,true);
 assert.match(f.last().text,/незавершённая/);await f.press('Начать заново');await f.update('379');assert.match(f.last().text,/Обед за счёт компании/);assert.equal(f.snapshot().accounts[0].name,'Банк');
 await f.update('/cancel');assert.equal(f.sqlite.prepare("SELECT count(*) n FROM telegram_drafts WHERE id GLOB 'bf_*' AND consumed=0").get().n,0);
 assert.equal(f.sqlite.prepare("SELECT status FROM user_day_checks WHERE user_id='111' AND day=? AND kind='lunch'").get(today).status,'open');
 assert.equal(f.snapshot().transactions.length,0);
}));

test('Bot account reassignment and undo share historical FX valuation with the Mini App ledger',async()=>{
 const {putTransaction}=await import('../src/ledger.js');
 const initial=seed();initial.accounts.push({id:'usd',name:'Доллар',currency:'USD',balance:100});initial.rates.USD=92;
 const d=putTransaction(initial,{type:'expense',cat:'food',amount:10,currency:'USD',accountId:'bank',date:today,note:'Валютная покупка'});d.rates.USD=120;
 await run(async f=>{
  await f.update('/history');await f.press(/Валютная покупка/);await f.press('✏️ Изменить');await f.update('10');await f.press('💳 Счёт');await f.press(/Доллар/);
  assert.equal(f.snapshot().accounts[0].balance,9080);await f.press('✅ Подтвердить');
  assert.equal(f.snapshot().transactions[0].amountRub,920);assert.equal(f.snapshot().accounts[0].balance,10000);assert.equal(f.snapshot().accounts[2].balance,90);
  await f.press('↩️ Отменить изменение');await f.press('✅ Подтвердить');
  assert.equal(f.snapshot().accounts[0].balance,9080);assert.equal(f.snapshot().accounts[2].balance,100);assert.equal(f.snapshot().transactions[0].amountRub,920);
 },d);
});

test('Meal reminders create only shared forms and atomically save both transaction and day answer',()=>run(async f=>{
 const {setDayCheck}=await import('../server/habits.js');await setDayCheck(f.env,'111',today,'lunch','open');
 await f.update('','lunch:'+today+':company');
 assert.equal(f.sqlite.prepare("SELECT count(*) n FROM telegram_drafts WHERE id NOT GLOB 'bf_*' AND id NOT GLOB 'bv_*'").get().n,0);
 assert.equal(f.sqlite.prepare("SELECT status FROM user_day_checks WHERE user_id='111' AND day=? AND kind='lunch'").get(today).status,'open');
 await f.update('379');const confirm=f.button('✅ Подтвердить');
 f.sqlite.exec("CREATE TRIGGER reject_lunch_mark BEFORE UPDATE ON user_day_checks WHEN NEW.status='recorded' BEGIN SELECT RAISE(ABORT,'test failure'); END;");
 await f.update('',confirm);assert.equal(f.snapshot().transactions.length,0);assert.equal(f.snapshot().accounts[0].balance,10000);
 assert.equal(f.sqlite.prepare("SELECT count(*) n FROM user_idempotency WHERE user_id='111'").get().n,0);
 assert.equal(f.sqlite.prepare("SELECT count(*) n FROM telegram_drafts WHERE id GLOB 'bf_*' AND consumed=0").get().n,1);
 f.sqlite.exec('DROP TRIGGER reject_lunch_mark');await f.update('',confirm);await f.update('',confirm);
 assert.equal(f.snapshot().transactions.length,1);assert.equal(f.snapshot().transactions[0]._lunchCheckDay,today);assert.equal(f.snapshot().accounts[0].balance,10000);
 assert.equal(f.sqlite.prepare("SELECT status FROM user_day_checks WHERE user_id='111' AND day=? AND kind='lunch'").get(today).status,'recorded');
 assert.equal(f.sqlite.prepare("SELECT count(*) n FROM user_idempotency WHERE id LIKE 'lunch-day:%'").get().n,0);
}));

test('Own meal shares account editing, exact debit, personal lunch tags and day completion',()=>run(async f=>{
 const {setDayCheck}=await import('../server/habits.js');await setDayCheck(f.env,'111',today,'lunch','open');
 await f.update('','lunch:'+today+':own');await f.update('250');await f.press('💳 Счёт');await f.press(/Наличный резерв/);await f.press('✅ Подтвердить');
 const d=f.snapshot();assert.equal(d.accounts[0].balance,10000);assert.equal(d.accounts[1].balance,1750);assert.equal(d.transactions.length,1);assert.equal(d.transactions[0].type,'expense');assert.ok(d.transactions[0].tags.includes('обед-за-свои'));
 const sent=f.sent.filter(x=>x.method==='sendMessage').length;await f.update('','lunch:'+today+':company');assert.equal(f.sent.filter(x=>x.method==='sendMessage').length,sent);
}));

test('Legacy amount prompts become shared previews with the original day and selected account',()=>run(async f=>{
 const {setDayCheck}=await import('../server/habits.js'),day=new Date(Date.parse(today+'T12:00:00Z')-86400000).toISOString().slice(0,10);
 await setDayCheck(f.env,'111',day,'lunch','amount',{type:'own',accountId:'reserve',promptId:77});
 await f.update('120',undefined,111,{reply_to_message:{message_id:77}});
 const draft=JSON.parse(f.sqlite.prepare("SELECT payload FROM telegram_drafts WHERE id GLOB 'bf_*' AND consumed=0").get().payload);
 assert.equal(draft.args.lunchCheckDay,day);assert.equal(draft.values.accountId,'reserve');assert.equal(draft.values.date,day);assert.equal(f.snapshot().transactions.length,0);
 await f.press('✅ Подтвердить');assert.equal(f.snapshot().accounts[1].balance,1880);assert.equal(f.snapshot().transactions[0].date,day);
}));

test('Legacy save buttons convert once and require current shared review without direct financial writes',()=>run(async f=>{
 const {setDayCheck}=await import('../server/habits.js');await setDayCheck(f.env,'111',today,'lunch','open');
 const id='old-meal',tx={type:'lunch',cat:'lunch',amount:379,date:today,currency:'RUB',note:'Старый обед',_lunchCheckDay:today};
 f.sqlite.prepare('INSERT INTO telegram_drafts(id,owner,payload,expires_at) VALUES(?,?,?,?)').run(id,'111',JSON.stringify(tx),Date.now()+60000);
 await f.update('','save:'+id,222);assert.equal(f.snapshot().transactions.length,0);
 await f.update('','save:'+id);const confirm=f.button('✅ Подтвердить');assert.equal(f.snapshot().transactions.length,0);assert.equal(f.snapshot().accounts[0].balance,10000);
 await f.update('','save:'+id);assert.equal(f.sqlite.prepare("SELECT count(*) n FROM telegram_drafts WHERE id GLOB 'bf_*' AND consumed=0").get().n,1);
 await f.update('',confirm);await f.update('','save:'+id);assert.equal(f.snapshot().transactions.length,1);assert.equal(f.snapshot().transactions[0].note,'Старый обед');
}));

test('A previously saved legacy receipt cannot be converted into another meal',()=>run(async f=>{
 const {setDayCheck}=await import('../server/habits.js');await setDayCheck(f.env,'111',today,'lunch','recorded');
 f.sqlite.prepare('INSERT INTO telegram_drafts(id,owner,payload,expires_at) VALUES(?,?,?,?)').run('paid-old','111',JSON.stringify({type:'lunch',amount:379,currency:'RUB',date:today,_lunchCheckDay:today}),Date.now()+60000);
 f.sqlite.prepare('INSERT INTO user_idempotency(user_id,id,request_hash,result,created_at) VALUES(?,?,?,?,?)').run('111','lunch-day:'+today,'old-hash',JSON.stringify({revision:1}),Date.now());
 await f.update('','save:paid-old');assert.equal(f.sqlite.prepare("SELECT count(*) n FROM telegram_drafts WHERE id GLOB 'bf_*'").get().n,0);assert.equal(f.snapshot().transactions.length,0);
}));

test('Old account-choice buttons preserve their original index when opening the shared meal form',()=>run(async f=>{
 const {setDayCheck}=await import('../server/habits.js');await setDayCheck(f.env,'111',today,'lunch','account',{choices:['reserve','bank']});
 await f.update('','lunch:'+today+':account:0');await f.update('50');await f.press('✅ Подтвердить');
 assert.equal(f.snapshot().accounts[0].balance,10000);assert.equal(f.snapshot().accounts[1].balance,1950);
}));

test('A competing company meal prevents the shared reminder from recording a duplicate',()=>run(async f=>{
 const {setDayCheck}=await import('../server/habits.js');await setDayCheck(f.env,'111',today,'lunch','open');
 await f.update('','lunch:'+today+':company');await f.update('379');const stale=f.button('✅ Подтвердить');
 const d=f.snapshot();d.transactions.push({id:'from-miniapp',type:'lunch',cat:'lunch',currency:'RUB',date:today,amount:300});
 f.sqlite.prepare("UPDATE user_finance_state SET data=?,revision=revision+1 WHERE user_id='111'").run(JSON.stringify(d));
 await f.update('',stale);assert.match(f.last().text,/уже записан/);assert.equal(f.snapshot().transactions.length,1);
 assert.equal(f.snapshot().transactions.length,1);assert.equal(f.snapshot().accounts[0].balance,10000);
}));

test('Deleting a reminder meal allows a fresh answer; old form confirmation remains idempotent',()=>run(async f=>{
 const {setDayCheck}=await import('../server/habits.js');await setDayCheck(f.env,'111',today,'lunch','open');
 await f.update('','lunch:'+today+':own');await f.update('200');const old=f.button('✅ Подтвердить');await f.update('',old);
 await f.press('↩️ Отменить изменение');await f.press('✅ Подтвердить');assert.equal(f.snapshot().transactions.length,0);assert.equal(f.snapshot().accounts[0].balance,10000);
 await f.update('',old);assert.equal(f.snapshot().transactions.length,0);
 await f.update('','lunch:'+today+':own');await f.update('220');await f.press('✅ Подтвердить');
 assert.equal(f.snapshot().transactions.length,1);assert.equal(f.snapshot().accounts[0].balance,9780);
}));

test('A skipped day cannot be saved by an already open reminder form',()=>run(async f=>{
 const {setDayCheck}=await import('../server/habits.js');await setDayCheck(f.env,'111',today,'lunch','open');
 await f.update('','lunch:'+today+':own');await f.update('200');const confirm=f.button('✅ Подтвердить');
 await setDayCheck(f.env,'111',today,'lunch','skipped');await f.update('',confirm);
 assert.match(f.last().text,/уже сохранён или изменён/);assert.equal(f.snapshot().transactions.length,0);assert.equal(f.snapshot().accounts[0].balance,10000);
}));

test('A reminder date cannot silently mark another day; ordinary date editing moves its source marker with the fact',()=>run(async f=>{
 const {setDayCheck}=await import('../server/habits.js'),{putTransaction}=await import('../src/ledger.js');await setDayCheck(f.env,'111',today,'lunch','open');
 await f.update('','lunch:'+today+':own');await f.update('200');await f.press('✏️ Изменить поля');await f.press('Дата');
 const day=new Date(Date.parse(today+'T12:00:00Z')-86400000).toISOString().slice(0,10);await f.update(day);
 assert.match(f.last().text,/Этот вопрос относится/);assert.ok(!f.last().reply_markup.inline_keyboard.flat().some(b=>b.text==='✅ Подтвердить'));assert.equal(f.snapshot().transactions.length,0);
 let d=putTransaction(f.snapshot(),{type:'expense',cat:'food',currency:'RUB',amount:100,date:today,accountId:'bank',_lunchCheckDay:today});d=putTransaction(d,{...d.transactions[0],date:day});
 assert.equal(d.transactions[0]._lunchCheckDay,day);assert.equal(d.accounts[0].balance,9900);
}));

test('Remembered foreign spending cannot preselect a foreign account for a ruble meal reminder',()=>{
 const d=seed();d.accounts.push({id:'usd',name:'Доллар',currency:'USD',balance:100});d.transactions=[{id:'foreign',type:'expense',cat:'food',amount:10,currency:'USD',date:today,accountId:'usd',accountAmount:10,amountRub:920}];
 return run(async f=>{
  const {setDayCheck}=await import('../server/habits.js');await setDayCheck(f.env,'111',today,'lunch','open');await f.update('','lunch:'+today+':own');await f.update('200');
  const form=JSON.parse(f.sqlite.prepare("SELECT payload FROM telegram_drafts WHERE id GLOB 'bf_*' AND consumed=0").get().payload);assert.equal(form.values.accountId,'bank');assert.equal(form.values.currency,'RUB');
  await f.press('✅ Подтвердить');assert.equal(f.snapshot().accounts[0].balance,9800);assert.equal(f.snapshot().accounts[2].balance,100);
 },d);
});

test('Forwarded orders use the common form, allow two genuine orders and deduplicate the same Telegram message',()=>run(async f=>{
 const extra={message_id:700,forward_origin:{type:'hidden_user',date:Math.floor(Date.now()/1000),sender_user_name:'Sender'}},text='Сотрудник (9001)\nСуп 100р\nГорячее 250р';
 await f.update(text,undefined,111,extra);assert.match(f.last().text,/Оплачивает компания/);let save=f.button('✅ Подтвердить');assert.ok(save.startsWith('b:c:'));const p=f.sqlite.prepare("SELECT payload FROM telegram_drafts WHERE owner='111' AND consumed=0 AND id GLOB 'bf_*'").get();assert.ok(JSON.parse(p.payload).args.recognizedLunch);await f.update('',save);await f.update('',save);assert.equal(f.snapshot().transactions.length,1);assert.equal(f.snapshot().accounts[0].balance,10000);
 await f.update(text,undefined,111,extra);assert.match(f.last().text,/уже записан/);assert.equal(f.snapshot().transactions.length,1);
 await f.update(text,undefined,111,{...extra,message_id:701});await f.press('✅ Подтвердить');assert.equal(f.snapshot().transactions.length,2);assert.notEqual(f.snapshot().transactions[0].id,f.snapshot().transactions[1].id);assert.equal(f.sqlite.prepare("SELECT COUNT(*) n FROM user_idempotency WHERE id GLOB 'lunch-chat:*'").get().n,0);
}));
test('Legacy lc save opens the common review and an old successful receipt cannot save again',()=>run(async f=>{
 await f.update('/menu');
 f.sqlite.exec("CREATE TABLE IF NOT EXISTS lunch_chat_drafts(id TEXT PRIMARY KEY,user_id TEXT,payload TEXT,status TEXT,field TEXT DEFAULT '',expires_at INTEGER,lease_until INTEGER DEFAULT 0)");
 const payload={tx:{type:'lunch',cat:'lunch',currency:'RUB',date:today,amount:350,note:'Суп'},parsed:{amount:350,note:'Суп',warning:[]}};
 f.sqlite.prepare("INSERT INTO lunch_chat_drafts(id,user_id,payload,status,expires_at) VALUES('old','111',?,'open',?)").run(JSON.stringify(payload),Date.now()+60000);
 await f.update('','lc:save:old');assert.equal(f.snapshot().transactions.length,0);assert.ok(f.button('✅ Подтвердить').startsWith('b:c:'));await f.press('✅ Подтвердить');assert.equal(f.snapshot().transactions.length,1);await f.update('','lc:save:old');assert.equal(f.snapshot().transactions.length,1);
 f.sqlite.prepare("INSERT INTO lunch_chat_drafts(id,user_id,payload,status,expires_at) VALUES('saved-before','111',?,'open',?)").run(JSON.stringify(payload),Date.now()+60000);f.sqlite.prepare("INSERT INTO user_idempotency(user_id,id,request_hash,result,created_at) VALUES('111','lunch-chat:saved-before','x','{}',?)").run(Date.now());await f.update('','lc:save:saved-before');assert.equal(f.snapshot().transactions.length,1);
}));
test('Recognized correction uses common fields, keeps source day and applies learning only with consent',()=>run(async f=>{
 await f.update('Сотрудник (9001)\nСуп 100р\nВторое 300р',undefined,111,{message_id:850,forward_date:Math.floor(Date.now()/1000)});const stale=f.button('✅ Подтвердить');await f.press('✏️ Изменить поля');await f.press(/Стоимость обеда/);await f.update('300');await f.update('',stale);assert.equal(f.snapshot().transactions.length,0);
 await f.update('/add');await f.press('▶️ Продолжить запись');await f.press('✅ Подтвердить');assert.equal(f.snapshot().transactions[0].amount,300);assert.equal(f.snapshot().transactions[0].date,today);assert.equal(f.sqlite.prepare("SELECT COUNT(*) n FROM lunch_learning WHERE status='pending'").get().n,1);assert.equal(f.snapshot().accounts[0].balance,10000);
}));

test('Lunch amount 380 succeeds with a hyphenated unrelated account and repeated confirm records once',()=>{
 const d=seed();d.settings.modules={lunch:true};d.accounts.push({id:'beta',name:'Бета-счет',balance:500,currency:'RUB'});
 return run(async f=>{
  await f.update('/add');assert.ok(f.last().reply_markup.inline_keyboard.some(row=>row.length===2));await f.press(/Обед компании/);assert.match(f.last().text,/Стоимость обеда/);
  assert.ok(!f.sent.some(x=>x.method==='editMessageReplyMarkup'&&x.body.message_id===f.last().message_id&&x.body.reply_markup.inline_keyboard.length===0));assert.ok(f.last().reply_markup.inline_keyboard.flat().some(b=>b.text==='✕ Отмена'));
  await f.update('380');assert.match(f.last().text,/380/);assert.equal(f.snapshot().transactions.length,0);
  const token=f.button('✅ Подтвердить');await f.update('',token);assert.equal(f.snapshot().transactions.length,1);assert.equal(f.snapshot().transactions[0].type,'lunch');assert.equal(f.snapshot().transactions[0].amount,380);assert.deepEqual(f.snapshot().accounts,d.accounts);
  await f.update('',token);assert.equal(f.snapshot().transactions.length,1);
 },d);
});
test('Compact navigation retains every callback and leaves long account and transaction names alone',()=>{
 const routes=[{label:'Миниаппа',command:'/app'},...['Расход','Доход','Обед компании','Перевод своим','Очень длинное название операции которое не поместится рядом','Ещё'].map(label=>({label}))];
 const buttons=routes.map((r,i)=>[{text:r.label,callback_data:String(i)}]);const rows=compactMenuRows(buttons,routes,'add');assert.deepEqual(rows.flat(),buttons.flat());assert.ok(rows.length<buttons.length);assert.equal(rows[0].length,2);assert.equal(rows.find(row=>row.some(b=>b.text.startsWith('Очень'))).length,1);assert.deepEqual(compactMenuRows(buttons,routes.map((r,i)=>({...r,view:'account',args:{id:String(i)}})),'accounts'),buttons);
});

test('Navigation reuses latest bot screen without promoting the miniapp in every view',()=>run(async f=>{
 await f.update('/accounts');
 const first=JSON.parse(f.sqlite.prepare("SELECT payload FROM telegram_drafts WHERE id GLOB 'bv_*' ORDER BY rowid DESC LIMIT 1").get().payload).cardId;
 assert.ok(first);
 assert.ok(!f.last().reply_markup.inline_keyboard.flat().some(b=>b.web_app));
 await f.update('/history');
 assert.equal(f.sent.at(-1).method,'editMessageText');
 assert.equal(f.last().message_id,first);
 assert.ok(!f.last().reply_markup.inline_keyboard.flat().some(b=>b.web_app));
 await f.update('/more');
 assert.equal(f.sent.at(-1).method,'editMessageText');
 assert.ok(f.last().reply_markup.inline_keyboard.flat().some(b=>b.web_app));
}));


test('All miniapp launch buttons use web_app directly and never a text or callback command',()=>{
 const url='https://budget.test/?source=menu',data=seed();
 const keyboard=botKeyboard(url,data);assert.deepEqual(keyboard.keyboard.map(r=>r.length),[3,3]);assert.ok(!keyboard.keyboard.flat().some(b=>/миниапп|открыть/i.test(b.text)));assert.equal(keyboard.resize_keyboard,true);
 const app=miniAppButton(url);assert.deepEqual(app,{text:'📱 Миниаппа',web_app:{url}});assert.equal(app.callback_data,undefined);
 const extras=extraMenu(url).inline_keyboard.flat(),launch=extras.find(b=>b.web_app);assert.deepEqual(launch,app);assert.ok(!extras.some(b=>b.callback_data==='b:v:app'));
 assert.equal(miniAppButton(undefined),null);assert.ok(!extraMenu().inline_keyboard.flat().some(b=>/Миниаппа/.test(b.text)));assert.throws(()=>miniAppButton('http://budget.test'));
});

test('Start installs Telegram native miniapp menu without another launcher message; stale app callback is repaired in place',()=>run(async f=>{
 await f.update('/menu');const menu=f.sent.find(x=>x.method==='setChatMenuButton');assert.ok(menu);assert.equal(menu.body.chat_id,'111');assert.equal(menu.body.menu_button.type,'web_app');assert.equal(menu.body.menu_button.web_app.url,'https://budget.test/');
 const before=f.sent.filter(x=>['sendMessage','editMessageText','sendPhoto','editMessageMedia'].includes(x.method)).length;
 await f.update('','b:v:app');assert.equal(f.sent.filter(x=>['sendMessage','editMessageText','sendPhoto','editMessageMedia'].includes(x.method)).length,before);
 const repair=f.sent.filter(x=>x.method==='editMessageReplyMarkup').at(-1);assert.ok(repair.body.reply_markup.inline_keyboard.flat().some(b=>b.web_app));assert.deepEqual(f.snapshot(),seed());
}));

test('Main menus and form choices are compact while every callback still selects the correct record',()=>run(async f=>{
 for(const command of ['/budget','/more','/settings','/payments']){
  await f.update(command);const rows=f.last().reply_markup.inline_keyboard;assert.ok(rows.length<=6,command);assert.ok(rows.some(row=>row.length>=2));assert.ok(rows.every(row=>row.length<=3));
 }
 await f.update('/more');await f.press('⋯ Инструменты');await f.press('💾 Копии');assert.match(f.last().text,/Резервные копии/);
 await f.update('/add');await f.press('− Расход');await f.update('125');await f.press('🏷 Категория');assert.ok(f.last().reply_markup.inline_keyboard.some(row=>row.length===2));
 await f.press('Варианты →');await f.press('Техника');assert.match(f.last().text,/Техника/);await f.press('✅ Подтвердить');assert.equal(f.snapshot().transactions[0].cat,'tech');assert.equal(f.snapshot().accounts[0].balance,9875);
}));

test('Release refreshes each users native miniapp menu and keyboard once; repeated announcement does not spam',()=>run(async f=>{
 await f.update('/widget off');
 const calls=[],send=async(env,method,body)=>{calls.push({method,body});};
 const first=await broadcastRelease(f.env,send);assert.equal(first.sent,2);assert.equal(first.failed,0);
 assert.equal(calls.filter(x=>x.method==='setChatMenuButton').length,2);assert.equal(calls.filter(x=>x.method==='sendMessage').length,1);
 const widget=calls.find(x=>x.method==='sendWidget').body;
 assert.equal(widget.chat_id,'222');
 assert.equal(widget.reply_markup,undefined);
 assert.equal(widget.caption,undefined);
 assert.equal(JSON.parse(widget.chat_data).controls[0][0],'Что нового');
 for(const c of calls.filter(x=>x.method==='sendMessage'))assert.deepEqual(c.body.reply_markup.keyboard.map(r=>r.length),[3,3]);
 const before=calls.length,again=await broadcastRelease(f.env,send);assert.equal(again.sent,0);assert.equal(again.alreadySent,2);assert.equal(calls.length,before);
 assert.deepEqual(f.snapshot('222'),seed());
}));

test('Native on-demand plan has no hidden monthly recurrence; explicit scheduling and confirmation debit once',()=>run(async f=>{
 await f.update('/payments');await f.press('По необходимости');await f.press('＋ План');await f.update('Психотерапевт');await f.press('Расход');await f.update('8000');await f.press(/Банк/);await f.press('Здоровье');await f.press('По необходимости');await f.press('Нет');assert.equal(f.snapshot().recurring.length,0);await f.press('✅ Подтвердить');
 let d=f.snapshot();assert.equal(d.accounts[0].balance,10000);assert.deepEqual(d.recurring[0].scheduledDates,[]);assert.equal(d.transactions.length,0);
 await f.update('/payments');await f.press('По необходимости');await f.press(/Психотерапевт/);assert.match(f.last().text,/Дата пока не назначена/);await f.press('Назначить дату');await f.update(today);const schedule=f.button('✅ Подтвердить');await f.update('',schedule);await f.update('',schedule);d=f.snapshot();assert.deepEqual(d.recurring[0].scheduledDates,[today]);assert.equal(d.accounts[0].balance,10000);
 await f.update('/payments');await f.press('Оплатить сейчас');await f.press(/Психотерапевт/);await f.press('Подтвердить / изменить сумму');await f.press('Нет');await f.press(/^Оставить:/);const confirm=f.button('✅ Подтвердить');await f.update('',confirm);await f.update('',confirm);d=f.snapshot();assert.equal(d.accounts[0].balance,2000);assert.equal(d.transactions.length,1);assert.equal(d.transactions[0].recurringPeriod,today);assert.equal(d.recurring[0].active,true);assert.equal(dashboard(d,today).obligations,0);
}));

test('Native calendar opens the exact debt, moves its source once and pays through the shared ledger',()=>run(async f=>{
 const {createDebt}=await import('../src/debt-actions.js'),later=new Date(Date.parse(today+'T12:00Z')+2*86400000).toISOString().slice(0,10),d=createDebt(f.snapshot(),{id:'calendar-debt',person:'Долг из календаря',type:'my',amount:400,dueDate:today});f.sqlite.prepare("UPDATE user_finance_state SET data=? WHERE user_id='111'").run(JSON.stringify(d));
 await f.update('/payments');await f.press('Календарь');await f.press(/Долг из календаря/);assert.match(f.last().text,/Возврат долга/);assert.equal(f.snapshot().accounts[0].balance,10000);await f.press('Перенести дату');await f.update(later);const move=f.button('✅ Подтвердить');await f.update('',move);await f.update('',move);assert.equal(f.snapshot().debts[0].dueDate,later);assert.equal(f.snapshot().accounts[0].balance,10000);
 await f.update('/payments');await f.press('Календарь');await f.press(/Долг из календаря/);await f.press('Записать оплату');await f.update('400');await f.press(/Банк/);await f.press(/^Оставить:/);const pay=f.button('✅ Подтвердить');await f.update('',pay);await f.update('',pay);assert.equal(f.snapshot().transactions.length,1);assert.equal(f.snapshot().accounts[0].balance,9600);assert.equal(f.snapshot().transactions[0].debtId,'calendar-debt');
}));

test('Future expense entered as ordinary text becomes a calendar plan and repeated confirmation never debits',()=>run(async f=>{
 await f.update('завтра кофе 100 Банк');assert.match(f.last().text,/Будущий расход/);const confirm=f.button('✅ Подтвердить');await f.update('',confirm);await f.update('',confirm);const d=f.snapshot();assert.equal(d.accounts[0].balance,10000);assert.equal(d.transactions.length,0);assert.equal(d.recurring.length,1);assert.equal(d.recurring[0].type,'expense');
}));
test('Modern review edits amount and comment directly, invalidates stale confirm and saves once',()=>run(async f=>{
 const d=f.snapshot();d.settings.interfaceVersion=2;f.sqlite.prepare("UPDATE user_finance_state SET data=? WHERE user_id='111'").run(JSON.stringify(d));
 await f.update('Записать');await f.press('↓ Расход');await f.update('180');const stale=f.button('✅ Подтвердить');
 const labels=f.last().reply_markup.inline_keyboard.flat().map(b=>b.text);for(const key of ['Сумма','Счёт','Категория','Дата','Комментарий'])assert(labels.includes(key));assert(f.last().reply_markup.inline_keyboard.every(row=>row.length<=2));
 await f.press('Сумма');await f.update('200');await f.update('',stale);assert.equal(f.snapshot().transactions.length,0);
 await f.update('Записать');await f.press('▶️ Продолжить запись');await f.press('Комментарий');await f.update('Проверка нового бота');const confirm=f.button('✅ Подтвердить');await f.update('',confirm);await f.update('',confirm);assert.equal(f.snapshot().transactions.length,1);assert.equal(f.snapshot().transactions[0].amount,200);assert.equal(f.snapshot().transactions[0].note,'Проверка нового бота');assert.equal(f.snapshot().accounts[0].balance,9800);
}));

test('Bot form confirms a multi-category purchase once and exposes its shares in the original transaction',()=>run(async f=>{
 const data=f.snapshot();
 data.settings.interfaceVersion=2;
 f.sqlite.prepare("UPDATE user_finance_state SET data=? WHERE user_id='111'").run(JSON.stringify(data));
 await f.update('Записать');await f.press('↓ Расход');await f.update('10,01');
 await f.press('Распределить по категориям');await f.update('Еда;50%\nТранспорт;50%');
 assert.match(f.last().text,/Еда · 5,01\s*₽/);
 assert.match(f.last().text,/Транспорт · 5\s*₽/);
 const confirm=f.button('✅ Подтвердить');
 await f.update('',confirm);await f.update('',confirm);
 assert.equal(f.snapshot().transactions.length,1);
 assert.equal(f.snapshot().accounts[0].balance,9989.99);
 assert.deepEqual(f.snapshot().transactions[0].categoryAllocations,[{cat:'food',minor:501},{cat:'transport',minor:500}]);
}));

test('Bot lunch menu creates and resumes a period without changing balances or adding meals',()=>run(async f=>{
 const data=f.snapshot();
 data.settings.modules={...data.settings.modules,lunch:true};
 f.sqlite.prepare("UPDATE user_finance_state SET data=? WHERE user_id='111'").run(JSON.stringify(data));
 await f.update('/lunch');await f.press('Периоды без вопросов');await f.press('Добавить период');
 await f.press('Пауза вопросов');await f.update(today);await f.update(moveDate(today,5));
 assert.match(f.last().text,/Лимит начисляется по графику/);
 await f.press('✅ Подтвердить');await f.press('↩️ Вернуться в раздел');await f.press(/Пауза вопросов ·/);
 await f.press('Завершить сегодня');await f.press('✅ Подтвердить');
 assert.deepEqual(f.snapshot().lunchPeriods,[]);
 assert.deepEqual(f.snapshot().accounts,data.accounts);
 assert.deepEqual(f.snapshot().transactions,data.transactions);
}));
test('Modern grouped settings and analytics navigate through real callbacks without losing expense filters',()=>run(async f=>{
 const d=f.snapshot();d.settings.interfaceVersion=2;d.transactions=[{id:'navigation-expense',type:'expense',cat:'food',date:today,amount:180,currency:'RUB',accountId:'bank',note:'Кофе для проверки'}];f.sqlite.prepare("UPDATE user_finance_state SET data=? WHERE user_id='111'").run(JSON.stringify(d));const before=f.snapshot();
 await f.update('/settings');await f.press('Деньги');await f.press('Категории и учётные курсы');assert.match(f.last().text,/Категории/);await f.update('/settings');await f.press('Данные и доступ');await f.press('Резервные копии');f.button('Скачать полный JSON');await f.update('/analytics');assert(f.last().text.length<1000);await f.press('7 дней');await f.press('По категориям');await f.press(/Еда.*180/);f.button(/Кофе для проверки/);assert(!f.last().reply_markup.inline_keyboard.flat().some(b=>b.text==='Список доходов'));assert.deepEqual(f.snapshot(),before);
}));
test('Modern transfer skips the zero fee step but edits a fee and confirms exactly once',()=>run(async f=>{
 const d=f.snapshot();d.settings.interfaceVersion=2;f.sqlite.prepare("UPDATE user_finance_state SET data=? WHERE user_id='111'").run(JSON.stringify(d));
 await f.update('Записать');await f.press('⇄ Перевод своим');await f.press(/Банк/);await f.press(/Наличный резерв/);await f.update('1000');f.button('✅ Подтвердить');assert.equal(f.snapshot().transfers.length,0);await f.press('✏️ Изменить поля');await f.press('Комиссия');await f.update('10');const confirm=f.button('✅ Подтвердить');await f.update('',confirm);await f.update('',confirm);assert.equal(f.snapshot().transfers.length,1);assert.equal(f.snapshot().accounts[0].balance,8990);assert.equal(f.snapshot().accounts[1].balance,3000);assert.equal(f.snapshot().transactions.filter(t=>t.transferId).length,1);
}));
test('Modern photo navigation, amount entry, confirmation and undo reuse one Telegram message and refresh balances',()=>run(async f=>{
 const d=f.snapshot();d.settings.interfaceVersion=2;d.settings.legacyInterfaceOptIn=false;f.sqlite.prepare("UPDATE user_finance_state SET data=? WHERE user_id='111'").run(JSON.stringify(d));
 const png=new Uint8Array(24);png.set([137,80,78,71,13,10,26,10]);new DataView(png.buffer).setUint32(16,1280);new DataView(png.buffer).setUint32(20,1000);
 const readState=async()=>{const row=f.sqlite.prepare("SELECT revision,data FROM user_finance_state WHERE user_id='111'").get();return {revision:row.revision,data:JSON.parse(row.data),isOwner:true};};
 const api={navigationCommand,readState,capturePicture:async()=>png,telegram:async(e,method,body)=>(await(await fetch('https://api.telegram.org/bot-test/'+method,{method:'POST',body:JSON.stringify(body)})).json()).result,commitAction:(e,u,id,p)=>commitBotAction(e,u,id,p,readState)};
 const update=async(text='',callback)=>botChat(callback?{callback_query:{id:'c',data:callback,message:{message_id:f.last()?.message_id,photo:f.last()?.photo},from:{id:111}}}:{message:{text}},f.env,'111',api);
 const press=label=>update('',f.button(label));
 await update('/budget');const id=f.last().message_id;assert(id);assert.equal(f.sent.filter(x=>x.method==='sendPhoto').length,1);
 await update('/add');assert.equal(Number(f.last().message_id),Number(id));await press('↓ Расход');assert.equal(Number(f.last().message_id),Number(id));assert.equal(f.sent.at(-1).method,'editMessageCaption');
 await update('180');assert.equal(Number(f.last().message_id),Number(id));assert.match(f.last().text,/180/);const confirm=f.button('✅ Подтвердить');await update('',confirm);assert.equal(f.snapshot().transactions.length,1);assert.equal(f.snapshot().accounts[0].balance,9820);assert.equal(Number(f.last().message_id),Number(id));assert.equal(f.sent.filter(x=>x.method==='sendPhoto').length,1);assert.equal(f.sent.filter(x=>x.method==='sendMessage').length,0);
 await press('↩️ Отменить изменение');await press('✅ Подтвердить');assert.equal(f.snapshot().accounts[0].balance,10000);assert.equal(Number(f.last().message_id),Number(id));assert.equal(f.sent.filter(x=>x.method==='sendPhoto').length,1);
}));

test('A failed calendar image after More opens an honest text card without relabeling the old photograph',()=>run(async f=>{
 const d=f.snapshot();d.settings.interfaceVersion=2;const before=f.snapshot(),png=new Uint8Array(24);png.set([137,80,78,71,13,10,26,10]);new DataView(png.buffer).setUint32(16,960);new DataView(png.buffer).setUint32(20,1000);let fail=false,nextId=800;
 const api={readState:async()=>({revision:1,data:d}),capturePicture:async()=>{if(fail)throw Error('render unavailable');return png;},telegram:async(e,method,body)=>{const message_id=body.message_id||++nextId;f.sent.push({method,body:{...body,message_id}});return {message_id};}};
 await showBotView(f.env,'111',api,'more');const old=f.last().message_id,offset=f.sent.length;fail=true;await showBotView(f.env,'111',api,'calendar');const calls=f.sent.slice(offset);assert(!calls.some(c=>c.method==='editMessageCaption'));const current=calls.find(c=>c.method==='sendMessage');assert(current);assert.match(current.body.text,/Календарь/);assert.match(current.body.text,/Снимок недоступен/);assert.notEqual(current.body.message_id,old);assert(calls.some(c=>c.method==='editMessageReplyMarkup'&&c.body.message_id===old&&c.body.reply_markup.inline_keyboard.length===0));assert.deepEqual(f.snapshot(),before);
}));
test('A receipt photo opens on-device recognition for pilot users and asks for text otherwise',()=>run(async f=>{
 await f.update('',undefined,111,{photo:[{file_id:'receipt'}]});
 assert.match(f.last().text,/Фото чеков бот не читает/);
 f.env.RECEIPT_OCR_PILOT='on';
 await f.update('',undefined,111,{photo:[{file_id:'receipt'}]});
 const b=f.last().reply_markup.inline_keyboard.flat()[0];assert.equal(b.web_app.url,'https://budget.test/?receipt=1');
 const before=JSON.stringify(f.snapshot().transactions);
 await f.update('',undefined,111,{photo:[{file_id:'receipt'}],caption:'Кофе 180'});
 assert.equal(JSON.stringify(f.snapshot().transactions),before,'подпись только открывает проверку записи');
 assert.doesNotMatch(f.last().text,/Фото чеков/);
}));
