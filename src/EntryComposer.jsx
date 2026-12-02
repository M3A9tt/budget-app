import AppSelect from './AppSelect.jsx';
import ReceiptReview from './ReceiptReview.jsx';
import {receiptDuplicate} from './receipt-fields.js';
import EntryMoney from './EntryMoney.jsx';
import EntryAllocations from './EntryAllocations.jsx';
import EntryPicker from './EntryPicker.jsx';
import {isPlannedEntry} from './entry-submit.js';
import {expenseAllocationDraft,supportsExpenseAllocation} from './expense-allocations.js';
import {parseMoney,roundMoney} from './ledger.js';
import AccountVisibility from './AccountVisibility.jsx';
import {orderedAccounts,isSavingAccount} from './account-balances.js';
import React,{useEffect,useMemo,useState,useId} from 'react';
import {categoryShortlist,entryDefaults} from './entry-assist.js';
import {unsignedExpenseInput} from './input-intent.js';
import Icon from './mini-icons.jsx';
import {money,todayMoscow,dashboard} from './mini-model.js';
import {entryCheck} from './today-budget.js';
export default function EntryComposer({draft,setDraft,cats,data,busy,onSave,onRepeat,onDelete,onConvert,suggestions=[],personal=false,receiptEnabled=false,receiptFocus=false}){
 const [all,setAll]=useState(false),[categorySearch,setCategorySearch]=useState(''),[allAccounts,setAllAccounts]=useState(false),[details,setDetails]=useState(!personal&&!!draft.id),[zero,setZero]=useState(false);
 const detailsId=useId();
 const [reviewingReceipt,setReviewingReceipt]=useState(false);
 const today=todayMoscow(data.settings.timeZone),shortlist=useMemo(()=>categoryShortlist(data,today,cats,draft.cat),[data,today,cats,draft.cat]);
 const patch=values=>setDraft({...draft,...values});
 const account=data.accounts.find(a=>a.id===draft.accountId),linked=!!(draft.recurringId||draft.installmentPaymentId||draft.debtId||draft.lunchId||draft.installmentRefundId);
 const flexible=!draft.id&&!linked&&['expense','income'].includes(draft.type),planned=flexible&&isPlannedEntry(draft,today);
 const changeAmount=event=>{
  const value=event.target.value;
  const amount=flexible&&!draft._lunchCheckDay?unsignedExpenseInput(value):undefined;
  if(amount!==undefined&&draft.type==='income'){
   patch({type:'expense',cat:entryDefaults(data,'expense',today,cats).cat,amount});
  }else patch({amount:amount??value});
 };
 const canReadReceipt=receiptEnabled&&flexible&&!planned&&!draft.installmentRefundId&&!draft._lunchCheckDay&&draft.type==='expense';
 const allocation=draft._categoryAllocationDraft===undefined
  ?draft.categoryAllocations&&expenseAllocationDraft(draft.categoryAllocations)
  :draft._categoryAllocationDraft;
 const showAllocation=supportsExpenseAllocation(draft)&&(!planned||!!allocation);
 const allocationTotal=roundMoney(parseMoney(draft.amount)+parseMoney(personal&&!draft.id?draft.fee||0:0));
 useEffect(()=>{if(!canReadReceipt)setReviewingReceipt(false);},[canReadReceipt]);
 const possibleReceiptDuplicate=draft._receipt&&receiptDuplicate(data.transactions,draft);
 const checkable=personal&&flexible&&!planned&&draft.type==='expense'&&!draft._lunchCheckDay&&(draft.currency||'RUB')==='RUB'&&!isSavingAccount(account||{});
 const budget=useMemo(()=>checkable?dashboard(data,today):null,[checkable,data,today]);
 const check=checkable?entryCheck(budget,roundMoney(parseMoney(draft.amount)+parseMoney(draft.fee||0)),draft.date||today,today):null;
 const accounts=orderedAccounts(data),everyday=accounts.filter(a=>!isSavingAccount(a)),pool=allAccounts?accounts:everyday,zeroCount=pool.filter(a=>a.balance===0).length,visibleAccounts=accounts.filter(a=>pool.some(x=>x.id===a.id)&&(zero||a.balance!==0)||a.id===draft.accountId);
 const frequencyField=<label className="entry-frequency">Повторение<AppSelect aria-label="Повторение" value={draft.frequency||'once'} onChange={e=>patch({frequency:e.target.value})}>{[['once','Один раз'],['manual','По необходимости'],['monthly','Каждый месяц'],['weekly','Каждую неделю'],['daily','Каждый день']].map(([id,name])=><option key={id} value={id}>{name}</option>)}</AppSelect></label>;
 return <form className={'entry-composer entry-'+draft.type} onSubmit={reviewingReceipt&&canReadReceipt?event=>event.preventDefault():onSave}><fieldset className={canReadReceipt&&reviewingReceipt?"entry-fields receipt-active":"entry-fields"} disabled={busy}>


 {planned&&<p className="payment-hint">{draft.type==='income'?'Запланированный доход не меняет остаток. Когда деньги поступят, отметь это в календаре.':'Расход войдёт в прогноз. Остаток изменится после подтверждения оплаты.'}</p>}
 {draft.lunchId&&<div className="entry-lunch-note"><Icon name="lunch"/> Доплата связана с обедом · {draft.date}</div>}
 {draft.installmentPaymentId&&<div className="entry-lunch-note"><Icon name="calendar"/> {draft.installmentDueDate>today?'Досрочная оплата · по графику '+draft.installmentDueDate:'Платёж по графику'} · можно указать частичную сумму · фактическая дата ниже</div>}
 {draft.recurringId&&<div className={personal?"entry-plan-note":"entry-lunch-note"}><Icon name="calendar" size={16}/>{personal?"Проверь фактическую сумму и дату":"Подтверждение плана · проверь фактические сумму и дату"}</div>}
 {draft.debtId&&<div className="entry-lunch-note"><Icon name="wallet"/> Возврат долга · {data.debts.find(d=>d.id===draft.debtId)?.person}</div>}
 <div className={personal&&draft.type!=='lunch'?"entry-account-field":undefined} data-entry-type={draft.type}> {personal&&draft.type!=='lunch'&&<><EntryPicker colors={account?.colors} label="Счёт" value={account?.name||'Без счёта'} options={[...accounts.map(a=>({id:a.id,name:a.name,colors:a.colors,icon:a.icon||'wallet',emoji:a.emoji||'',detail:money(a.balance,a.currency)+(isSavingAccount(a)?' · накопления':''),selected:a.id===draft.accountId})),{id:'',name:'Без счёта',selected:!draft.accountId}]} disabled={busy} onChange={accountId=>patch({accountId})}/>{account&&account.currency!==draft.currency&&<p className="mini-small">Сумма в {draft.currency}; счёт в {account.currency}. Пересчёт по курсу из настроек.</p>}</>}
</div>{personal?<EntryMoney showTotal amount={draft.amount} unit={draft.currency==='RUB'?'₽':draft.currency} onAmount={changeAmount} fee={draft.fee||""} onFee={draft.type==="expense"&&!planned&&!linked&&!draft.id?e=>patch({fee:e.target.value}):undefined} feeCollapsed autoFocus/>:<div className="entry-amount"><label htmlFor="amount">{personal?'Сумма':planned?'Сумма '+(draft.type==='income'?'дохода':'расхода'):draft.type==='income'?'Получено':draft.type==='lunch'?'Стоимость обеда':'Сколько потратил?'}</label><div><input id="amount" value={draft.amount} onChange={changeAmount} placeholder="0" inputMode="decimal" required autoFocus/><span>{draft.currency==='RUB'?'₽':draft.currency}</span></div></div>}{check&&<p className={'entry-check tone-'+check.tone} role="status"><span>{check.text}</span><b>{money(check.dayLeft!==null&&check.tone!=='out'&&check.tone!=='plan'?Math.abs(check.dayLeft):Math.abs(check.budgetLeft))}</b>{(check.tone==='in'||check.tone==='gold')&&<small>до дохода останется {money(check.budgetLeft)}</small>}</p>}
 {flexible&&<div className="entry-timing" role="group" aria-label="Когда учитывать">{[['actual',personal?'Уже '+(draft.type==='income'?'получено':'оплачено'):'В историю'],['planned',personal?'Запланировать':'В план']].map(([id,label])=><button type="button" key={id} aria-pressed={planned===(id==='planned')} onClick={()=>patch({timing:id,...(id==='actual'&&draft.date>today?{date:today}:{})})}>{label}</button>)}</div>}
 {canReadReceipt&&<ReceiptReview data={data} draft={draft} today={today} onReview={setReviewingReceipt} onApply={patch} focus={receiptFocus}/>}
 {possibleReceiptDuplicate&&!reviewingReceipt&&<p className="mini-warning" role="status">В истории уже есть похожий расход. Проверь запись перед сохранением.</p>}
 {!draft.id&&!linked&&draft.type==='expense'&&suggestions.length>0&&(personal?!draft.amount&&<div className="entry-repeat-chips" role="group" aria-label="Повторить недавнюю покупку"><span><Icon name="repeat" size={14}/>Недавние</span>{suggestions.slice(0,4).map(tx=><button type="button" key={tx.id} disabled={busy} onClick={()=>onRepeat(tx)}><b>{tx.note||cats.find(c=>c.id===tx.cat)?.name||'Покупка'}</b><small>{money(tx.amount,tx.currency)}</small></button>)}</div>:<details className="entry-repeat"><summary aria-label="Повторить недавнюю покупку"><Icon name="repeat" size={14}/>Повторить недавнюю покупку</summary><div>{suggestions.slice(0,4).map(tx=><button type="button" key={tx.id} disabled={busy} onClick={()=>onRepeat(tx)}><b>{tx.note||cats.find(c=>c.id===tx.cat)?.name||'Покупка'}</b><small>{money(tx.amount,tx.currency)}</small></button>)}</div></details>)}

 {!personal&&draft.type==='expense'&&!allocation&&<fieldset className="entry-choice"><legend>На что</legend>{all&&<input className="mini-search category-search" type="search" aria-label="Найти категорию" placeholder="Найти категорию" value={categorySearch} onChange={e=>setCategorySearch(e.target.value)}/>}<div className="category-choices">{(all?cats.filter(c=>c.name.toLocaleLowerCase('ru').includes(categorySearch.trim().toLocaleLowerCase('ru'))):shortlist).map(c=><button type="button" key={c.id} data-track="category_choose" aria-pressed={draft.cat===c.id} style={{'--choice-color':c.color||'#b8dec4'}} onClick={()=>patch({cat:c.id})}><Icon name={c.icon}/><span>{c.name}</span></button>)}</div>{all&&!cats.some(c=>c.name.toLocaleLowerCase('ru').includes(categorySearch.trim().toLocaleLowerCase('ru')))&&<p className="mini-small" role="status">Категорий не найдено</p>}<button type="button" className="mini-text-button" onClick={()=>{setAll(!all);setCategorySearch('');}}>{all?'Свернуть':'Все категории'} <Icon name="down" size={14}/></button></fieldset>}

 {(!personal&&draft.type!=='lunch')?<fieldset className="entry-choice"><legend>{draft.type==='income'?'Куда':'Откуда'}</legend><div className="account-choices">{visibleAccounts.map(a=><button type="button" key={a.id} data-track="account_choose" aria-pressed={a.id===draft.accountId} onClick={()=>patch({accountId:a.id})}><Icon name="wallet" size={17}/><span>{a.name}<small>{money(a.balance,a.currency)}</small></span></button>)}<button type="button" aria-pressed={!draft.accountId} onClick={()=>patch({accountId:''})}>Без счёта</button></div><AccountVisibility zero={zero} setZero={setZero} count={zeroCount}/>{accounts.some(isSavingAccount)||allAccounts?<button type="button" className="mini-text-button" aria-expanded={allAccounts} onClick={()=>setAllAccounts(!allAccounts)}>{allAccounts?'Свернуть счета':'Показать накопления'}</button>:null}{account&&account.currency!==draft.currency&&<p className="mini-small mini-muted">Сумма в {draft.currency}; счёт в {account.currency}. Пересчёт по курсу из настроек.</p>}</fieldset>:draft.type==='lunch'?<div className="entry-lunch-note"><Icon name="lunch"/> Оплачивает компания</div>:null}

 {personal&&!account&&draft.type!=='lunch'&&!planned&&<p className="mini-warning" role="status">Без счёта — только история. Остатки не изменятся.</p>}
 {planned&&!personal&&frequencyField}


{personal&&<div className="entry-context-fields">{personal&&<label className="entry-visible-date">Дата<input type="date" aria-label="Дата" min="1900-01-01" max={flexible?"2100-12-31":today} value={draft.date} onChange={e=>{const date=e.target.value;if(date&&(!/^\d{4}-\d{2}-\d{2}$/.test(date)||date<"1900-01-01"||date>"2100-12-31"))return;patch({date,...(flexible&&date>today?{timing:'planned'}:{})});}} required={!(planned&&draft.frequency==='manual')}/></label>}{personal&&draft.type==='expense'&&!allocation&&<EntryPicker label="Категория" value={cats.find(c=>c.id===draft.cat)?.name||'Выбрать'} options={cats.map(c=>({...c,selected:c.id===draft.cat}))} disabled={busy} onChange={cat=>patch({cat})}/>}</div>}
 {showAllocation&&<EntryAllocations allocation={allocation} amount={allocationTotal} currency={draft.currency||'RUB'} categories={cats.map(cat=>({...cat,selected:cat.id===draft.cat}))} disabled={busy} onChange={next=>patch({_categoryAllocationDraft:next,cat:next?.rows[0]?.cat||allocation?.rows[0]?.cat||draft.cat})}/>}
 <div className={personal?"entry-meta":undefined}><label className="entry-note"><Icon name="message" size={17}/><input aria-label="Комментарий" value={draft.note||''} onChange={e=>patch({note:e.target.value})} placeholder={draft.type==='income'?'Откуда доход? Необязательно':draft.type==='lunch'?'Какие блюда? Необязательно':'Что купил? Необязательно'}/></label></div>
 {onConvert&&!draft.id&&!linked&&draft.type!=='lunch'&&<button type="button" className="mini-text-button entry-convert" onClick={onConvert}><Icon name="repeat" size={18}/>Пересчитать валюту</button>}
 <button type="button" data-track="entry_details" className="entry-detail-toggle" aria-controls={detailsId} aria-expanded={details} onClick={()=>setDetails(!details)}><Icon name="settings" size={18}/>{personal?'Дополнительно':draft.type==='lunch'?'Дата и валюта':'Дата и способ оплаты'}<span>{personal?(planned?({once:'Один раз',manual:'По необходимости',monthly:'Каждый месяц',weekly:'Каждую неделю',daily:'Каждый день'}[draft.frequency||'once']):''):(draft.date===today?'Сегодня':draft.date)}<Icon name={details?'up':'down'} size={15}/></span></button>
 {(details||(!personal&&planned))&&<div id={detailsId} className="mini-form entry-details"><div className="mini-two">{!personal&&<label>Дата<input type="date" max={flexible?undefined:todayMoscow(data.settings.timeZone)} value={draft.date} onChange={e=>patch({date:e.target.value,...(flexible&&e.target.value>today?{timing:'planned'}:{})})} required={!(planned&&draft.frequency==='manual')}/></label>}<label>Валюта<AppSelect aria-label="Валюта" value={draft.currency||'RUB'} onChange={e=>patch({currency:e.target.value})}>{Object.keys(data.rates).map(c=><option key={c}>{c}</option>)}</AppSelect></label></div>{draft.type!=='lunch'&&<label>Способ оплаты<AppSelect aria-label="Способ оплаты" value={draft.paymentMethod||'unknown'} onChange={e=>patch({paymentMethod:e.target.value})}>{[['unknown','Не указан'],['card','Карта'],['sbp','СБП'],['cash','Наличные'],['bank','Перевод']].map(([v,l])=><option key={v} value={v}>{l}</option>)}</AppSelect></label>}{personal&&<>{planned&&frequencyField}{draft.recurringId&&<label className="mini-check"><input type="checkbox" checked={draft.saveRecurringAmount===true} onChange={e=>patch({saveRecurringAmount:e.target.checked})}/>Использовать сумму в следующих повторениях</label>}</>}</div>}
 {draft.recurringId&&draft.type==='income'&&<label className="mini-check"><input type="checkbox" checked={draft.recurringPartial===true} onChange={e=>patch({recurringPartial:e.target.checked})}/>Это часть ожидаемого дохода — остальное ещё жду</label>}
 {!personal&&draft.recurringId&&<label className="mini-check"><input type="checkbox" checked={draft.saveRecurringAmount===true} onChange={e=>patch({saveRecurringAmount:e.target.checked})}/>Использовать сумму в следующих повторениях</label>}
 <div className="entry-submit"><small>{draft.type==='lunch'?'За счёт компании':(draft.type==='income'?'Доход':allocation?'Несколько категорий':cats.find(c=>c.id===draft.cat)?.name||'Расход')+' · '+(account?.name||'Без счёта')}</small><button className="mini-primary" disabled={busy||(canReadReceipt&&reviewingReceipt)}>{busy?'Сохраняем…':planned?'Запланировать':draft.id?'Сохранить изменения':'Записать'+(draft.amount?' · '+draft.amount+' '+(draft.currency==='RUB'?'₽':draft.currency):'')}<Icon name="check" size={19}/></button></div>
 {draft.id&&<div className="entry-edit-actions"><button type="button" className="mini-secondary" disabled={busy} onClick={()=>onRepeat(draft)}><Icon name="repeat" size={17}/> {draft.recurringId||draft.installmentPaymentId?'Следующий платёж':'Повторить'}</button><button type="button" data-track="entry_delete" className="mini-danger-button" disabled={busy} onClick={onDelete}>{linked?(draft.type==='income'?'Отменить поступление':'Отменить оплату'):'Удалить'}</button></div>}
 </fieldset></form>;
}
