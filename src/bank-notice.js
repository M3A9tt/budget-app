// Пересланное уведомление банка (СМС или пуш) → обычная строка быстрой записи.
// Включается только при явных банковских признаках, поэтому «кофе 180» не затрагивается.
// Результат идёт в parseEntry и, как любая запись, сохраняется только после подтверждения.
const MONEY='(\\d{1,3}(?:[ \\u00a0\\u202f]\\d{3})+|\\d+)(?:[.,](\\d{1,2}))?\\s*(₽|руб(?:лей|ля|ль|\\.)?|р\\.?|RUB|RUR|USD|EUR|\\$|€)';
const MARKER=/(баланс|доступно|остаток)\s*[:\-]?\s*\d|(?:карт[аыу]|сч[её]т|счет)\s*[*•№]?\s*\d{4}|[*•]\s?\d{4}\b|\b(?:СЧ[ЁЕ]Т|MIR|VISA|ECMC|MC)[-\s]?\d{4}\b/iu;
const ACTION=/(покупк[аи]|оплат[аы]|списани[ея]|зачислени[ея]|поступлени[ея]|пополнени[ея]|перевод|возврат|снятие|выдача наличных)/iu;
const INCOME=/(зачислени[ея]|поступлени[ея]|пополнени[ея]|перевод\s+от|возврат|входящий перевод)/iu;
export function bankNotice(text){
 if(typeof text!=='string'||!MARKER.test(text)||!ACTION.test(text))return null;
 let t=text.replace(/\s+/g,' ');
 t=t.replace(new RegExp('(баланс|доступно|остаток)\\s*[:\\-]?\\s*'+MONEY,'giu'),' ');
 t=t.replace(/(баланс|доступно|остаток)\s*[:\-]?\s*[\d\s.,]+/giu,' ');
 const m=new RegExp('(?<![\\p{L}\\p{N}])'+MONEY,'iu').exec(t);
 if(!m)return null;
 const amount=m[1].replace(/[   ]/g,'')+(m[2]?','+m[2]:'');
 const unit=/^(₽|р|руб|RUB|RUR)/iu.test(m[3])?'₽':m[3]==='$'?'USD':m[3]==='€'?'EUR':m[3].toUpperCase();
 const income=INCOME.test(t);
 let rest=t.slice(0,m.index)+' '+t.slice(m.index+m[0].length);
 rest=rest
  .replace(/(?:карт[аыу]|сч[её]т|счет)\s*[*•№]?\s*\d{4}/giu,' ')
  .replace(/\b(?:СЧ[ЁЕ]Т|MIR|VISA|ECMC|MC)[-\s]?\d{4}\b/giu,' ')
  .replace(/[*•]\s?\d{4}\b/gu,' ')
  .replace(/\b\d{1,2}:\d{2}(?::\d{2})?\b/gu,' ')
  .replace(/\b\d{1,2}\.\d{1,2}(?:\.\d{2,4})?\b/gu,' ')
  .replace(ACTION,' ')
  .replace(/(?<!\p{L})(по|от|в|на|через|карта|картой|кэшбэк|кешбэк|успешно|выполнен[аоы]?|одобрен[аоы]?)(?!\p{L})/giu,' ')
  .replace(/\b\d+\b/gu,' ')
  .replace(/[.,;:|«»"()]+/gu,' ')
  .replace(/\s+/g,' ').trim();
 const sbp=/сбп/iu.test(text);
 rest=rest.replace(/(?<!\p{L})сбп(?!\p{L})/giu,' ').replace(/\s+/g,' ').trim();
 return `${income?'+':''}${amount} ${unit} ${rest||(income?'Поступление':'Покупка')}${sbp?' сбп':''}`.replace(/\s+/g,' ').trim();
}
