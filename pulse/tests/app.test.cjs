const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { JSDOM, VirtualConsole } = require('jsdom');
const root = path.join(__dirname, '..');
async function app(t, saved, mockViewport = false) {
  const errors = [];
  const vc = new VirtualConsole();
  vc.on('jsdomError', error => errors.push(error));
  const dom = new JSDOM(fs.readFileSync(path.join(root, 'index.html'), 'utf8'), { url: 'https://example.com/pulse/', runScripts: 'outside-only', virtualConsole: vc });
  t.after(() => dom.window.close());
  const w = dom.window;
  // Ordinary scenarios start within this month's first salary period.
  // Boundary scenarios below supply explicit dates; do not depend on CI's day.
  const RealDate = w.Date;
  const fixedNow = new Date(); fixedNow.setDate(7); fixedNow.setHours(12,0,0,0);
  w.Date = class extends RealDate {
    constructor(...args) { super(...(args.length ? args : [fixedNow.getTime()])); }
    static now() { return fixedNow.getTime(); }
  };
  Object.defineProperty(w.navigator, 'onLine', { value: false });
  w.scrollTo = () => {};
  if (mockViewport) {
    const viewport = new w.EventTarget(); viewport.height = w.innerHeight; viewport.offsetTop = 0;
    Object.defineProperty(w, 'visualViewport', { value: viewport });
  }
  w.confirm = () => true;
  w.HTMLDialogElement.prototype.showModal = function () { this.open = true; };
  w.HTMLDialogElement.prototype.close = function () { this.open = false; };
  if (saved) w.localStorage.setItem('pulse-finance-v1', saved);
  w.eval(fs.readFileSync(path.join(root, 'loans.js'), 'utf8'));
  w.eval(fs.readFileSync(path.join(root, 'legacy-data.js'), 'utf8'));
  w.eval(fs.readFileSync(path.join(root, 'repayment.js'), 'utf8'));
  w.eval(fs.readFileSync(path.join(root, 'repayment-ui.js'), 'utf8'));
  w.eval(fs.readFileSync(path.join(root, 'app.js'), 'utf8'));
  await new Promise(resolve => w.document.addEventListener('DOMContentLoaded', resolve, { once: true }));
  const $ = id => w.document.getElementById(id);
  const click = selector => w.document.querySelector(selector).click();
  const submit = id => $(id).dispatchEvent(new w.Event('submit', { bubbles: true, cancelable: true }));
  const read = () => JSON.parse(w.localStorage.getItem('pulse-finance-v1'));
  t.after(() => assert.deepEqual(errors.map(e => e.message), []));
  return { w, $, click, submit, read };
}

function add(a, title, amount, date) {
  a.click('[data-open-expense]'); a.$('expenseTitle').value=title; a.$('expenseAmount').value=amount;
  if(date) a.$('expenseDate').value=date;
  a.submit('expenseForm');
}
function budget(a, amount) {a.$('openBudgetButton').click();a.$('budgetInput').value=amount;a.submit('budgetForm');}
function money(a,id) {return a.$(id).textContent.replace(/\u00a0/g,' ');}
test('budget subtracts every plan including legacy paid and partially paid items, but excludes cancelled and other months',async t=>{
 const month=new Date().toISOString().slice(0,7);
 const a=await app(t,JSON.stringify({settings:{periodBudgets:{[month+'-07']:20000}},expenses:[
 {id:'a',title:'План',amount:5000,date:month+'-07'},
 {id:'b',title:'Оплачено раньше',amount:3000,date:month+'-08',status:'paid'},
 {id:'c',title:'Частичная',amount:2000,date:month+'-09',payments:[{id:'p',amount:500,date:month+'-09'}]},
 {id:'d',title:'Отменённая',amount:1000,date:month+'-10',cancelled:true},
 {id:'e',title:'Другой месяц',amount:1000,date:'2020-01-01'}]}));
 a.click('[data-period="early"]');
 assert.equal(money(a,'availableAmount'),'10 000 ₽');
 assert.equal(a.$('upcomingList').querySelectorAll('[data-expense-id]').length,3);
 a.$('openBudgetButton').click();assert.equal(money(a,'budgetPlannedAmount'),'10 000 ₽');assert.equal(money(a,'budgetRemainingAmount'),'10 000 ₽');
});
test('only the plan and profile screens remain, with no analytics, payment controls or extra navigation',async t=>{
 const a=await app(t);
 assert.deepEqual([...a.w.document.querySelectorAll('[data-screen]')].map(x=>x.dataset.screen),['overview','savings','settings']);
 assert.equal(a.w.document.querySelector('[data-nav="analytics"]'),null);
 assert.equal(a.$('expensePaid'),null);assert.equal(a.$('overviewCalendar'),null);
 assert.equal(a.$('plannedHistoryButton'),null);assert.equal(a.$('plannedPaymentDialog'),null);
 a.$('profileButton').click();assert.equal(a.w.document.querySelector('.screen.active').dataset.screen,'settings');
 a.click('[data-screen="settings"] [data-nav="overview"]');
 assert.equal(a.w.document.querySelector('.screen.active').dataset.screen,'overview');
});
test('create edit delete undo and reload keep the budget in step',async t=>{
 const a=await app(t);budget(a,'10000');add(a,'Аренда','2500.25');
 assert.equal(money(a,'availableAmount'),'7 499,75 ₽');
 a.click('[data-expense-id]');a.$('expenseAmount').value='3000.50';a.submit('expenseForm');
 assert.equal(money(a,'availableAmount'),'6 999,5 ₽');
 const b=await app(t,a.w.localStorage.getItem('pulse-finance-v1'));
 assert.equal(money(b,'availableAmount'),'6 999,5 ₽');
 b.click('[data-expense-id]');b.$('deleteExpenseButton').click();assert.equal(money(b,'availableAmount'),'10 000 ₽');
 b.click('#toast button');assert.equal(money(b,'availableAmount'),'6 999,5 ₽');
});
test('overspending stays negative and editing a legacy paid plan preserves its payment history',async t=>{
 const month=new Date().toISOString().slice(0,7);
 const a=await app(t,JSON.stringify({settings:{periodBudgets:{[month+'-07']:100}},expenses:[{id:'p',title:'Старая',amount:200,date:month+'-07',status:'paid'}]}));
 a.click('[data-period="early"]');
 assert.equal(money(a,'availableAmount'),'-100 ₽');assert.match(a.$('budgetAlert').textContent,/100/);
 a.click('[data-expense-id]');a.$('expenseAmount').value='50';a.submit('expenseForm');
 assert.equal(a.$('expenseDialog').open,false);assert.equal(money(a,'availableAmount'),'50 ₽');
 assert.equal(a.read().expenses[0].payments[0].amount,200);
});
test('month budgets remain independent and switching years works',async t=>{
 const a=await app(t);const initial=a.$('overviewMonthLabel').textContent;
 budget(a,'1000');add(a,'Этот месяц','100');a.$('overviewNextMonth').click();budget(a,'500');add(a,'Следующий','200');
 assert.equal(money(a,'availableAmount'),'300 ₽');a.$('overviewPrevMonth').click();assert.equal(money(a,'availableAmount'),'900 ₽');
 assert.equal(a.$('overviewMonthLabel').textContent,initial);assert.match(a.$('upcomingList').textContent,/Этот месяц/);assert.doesNotMatch(a.$('upcomingList').textContent,/Следующий/);
});
test('invalid amounts and dates do not create entries, user titles render as text',async t=>{
 const a=await app(t);budget(a,'100');
 a.click('[data-open-expense]');a.$('expenseTitle').value='Трата';a.$('expenseAmount').value='-5';a.submit('expenseForm');assert.ok(a.$('expenseAmountError').textContent);
 a.$('expenseAmount').value='10';a.$('expenseDate').value='';a.submit('expenseForm');assert.equal(a.read().expenses.length,0);
 a.$('expenseDate').value=new Date().toISOString().slice(0,10);a.$('expenseTitle').value='<img src=x onerror=alert(1)>';a.submit('expenseForm');
 assert.equal(a.$('upcomingList').querySelector('img'),null);assert.match(a.$('upcomingList').textContent,/<img/);
});
test('failed storage retains the draft without partial changes',async t=>{
 const a=await app(t);budget(a,'1000');
 a.click('[data-open-expense]');a.$('expenseTitle').value='Трата';a.$('expenseAmount').value='100';
 const original=a.w.Storage.prototype.setItem;a.w.Storage.prototype.setItem=()=>{throw Error('QuotaExceededError');};
 a.submit('expenseForm');assert.equal(a.$('expenseDialog').open,true);assert.equal(a.read().expenses.length,0);
 a.w.Storage.prototype.setItem=original;a.submit('expenseForm');assert.equal(a.read().expenses.length,1);assert.equal(money(a,'availableAmount'),'900 ₽');
});
test('obsolete collections survive saves and reload without affecting the budget',async t=>{
 const a=await app(t,JSON.stringify({settings:{defaultBudget:1000},unplannedExpenses:[{id:'u',amount:900,date:'2026-10-01'}],loans:[{id:'l',title:'Кредит',balance:5000,payment:500,firstDate:'2026-10-01'}],mandatoryPayments:[{id:'m',title:'Шаблон',amount:300,day:1}]}));
 budget(a,'2000');add(a,'План','500');const data=a.read();assert.equal(data.unplannedExpenses[0].id,'u');assert.equal(data.loans[0].id,'l');assert.equal(data.mandatoryPayments[0].id,'m');
 const b=await app(t,JSON.stringify(data));assert.equal(money(b,'availableAmount'),'1 500 ₽');
});
test('new users start with an empty budget, and categories can still be created in the expense form',async t=>{
 const a=await app(t);assert.equal(money(a,'budgetAmount'),'0 ₽');
 a.click('[data-open-expense]');a.$('plannedCreateCategory').click();a.$('categoryName').value='Семья';a.click('[data-category-emoji="✈️"]');a.submit('categoryForm');
 a.$('expenseTitle').value='Поездка';a.$('expenseAmount').value='100';a.submit('expenseForm');assert.match(a.$('upcomingList').textContent,/Семья/);
});
test('all plans remain editable in the single list with long names and no payment buttons',async t=>{
 const a=await app(t);budget(a,'10000');for(let i=0;i<12;i++)add(a,'Очень длинное название запланированной покупки '+i,'100');
 assert.equal(a.$('upcomingList').querySelectorAll('[data-expense-id]').length,12);
 assert.equal(a.$('upcomingList').querySelector('[data-pay-expense],[data-complete-expense]'),null);
 assert.equal(money(a,'availableAmount'),'8 800 ₽');
});

const section = (a, id) => a.w.document.querySelector(`[data-expense-section="${id}"]`);
test('three open sections migrate legacy categories and total only active plans in the selected month', async t => {
 const month=new Date().toISOString().slice(0,7);
 const a=await app(t,JSON.stringify({settings:{defaultBudget:10000,periodBudgets:{[month+'-07']:10000},categories:[
  {id:'home',name:'Квартира'},{id:'custom-loan',name:'Кредиты'},{id:'food',name:'Продукты'}]},expenses:[
  {id:'rent',title:'Аренда',categoryId:'home',amount:1000.25,date:month+'-07'},
  {id:'loan',title:'Платёж',categoryId:'custom-loan',amount:2000.50,date:month+'-08'},
  {id:'food',title:'Еда',categoryId:'food',amount:300,date:month+'-09'},
  {id:'explicit',title:'Переопределение',categoryId:'home',sectionId:'other',amount:400,date:month+'-10'},
  {id:'invalid',title:'Неизвестный раздел',categoryId:'food',sectionId:'<script>',amount:50,date:month+'-11'},
  {id:'cancelled',title:'Отменено',categoryId:'home',cancelled:true,amount:9000,date:month+'-07'},
  {id:'old',title:'Прошлый месяц',categoryId:'home',amount:9000,date:'2020-01-01'}]}));
 a.click('[data-period="early"]');
 assert.deepEqual([...a.w.document.querySelectorAll('[data-expense-section]')].map(e=>e.dataset.expenseSection),['home','credit','other']);
 assert.equal(section(a,'home').querySelectorAll('[data-expense-id]').length,1);
 assert.equal(section(a,'credit').querySelectorAll('[data-expense-id]').length,1);
 assert.equal(section(a,'other').querySelectorAll('[data-expense-id]').length,3);
 assert.equal(section(a,'home').querySelector('[data-section-total]').textContent.replace(/\u00a0/g,' '),'1 000,25 ₽');
 assert.equal(section(a,'credit').querySelector('[data-section-total]').textContent.replace(/\u00a0/g,' '),'2 000,5 ₽');
 assert.equal(money(a,'availableAmount'),'6 249,25 ₽');
 a.$('overviewNextMonth').click();
 assert.equal(a.w.document.querySelectorAll('[data-expense-section]').length,3);
 assert.equal(a.w.document.querySelectorAll('[data-add-section]').length,3);
 assert.equal(a.w.document.querySelectorAll('[data-expense-id]').length,0);
});
test('each section adds independently, and moving an expense preserves category, payments and budget after reload', async t => {
 const month=new Date().toISOString().slice(0,7);
 const a=await app(t,JSON.stringify({settings:{defaultBudget:10000,periodBudgets:{[month+'-07']:10000}},expenses:[
  {id:'legacy',title:'Старый план',categoryId:'food',amount:100,date:month+'-07',payments:[{id:'p',amount:20,date:month+'-07'}]}]}));
 a.click('[data-period="early"]');
 for(const id of ['home','credit','other']) {
  a.click(`[data-add-section="${id}"]`);
  assert.equal(a.w.document.querySelector('input[name="expenseSection"]:checked').value,id);
  a.$('expenseTitle').value='Новая '+id;a.$('expenseAmount').value='250.25';
  a.$('categoryPicker').value='food';a.$('categoryPicker').dispatchEvent(new a.w.Event('change'));
  a.submit('expenseForm');assert.match(section(a,id).textContent,new RegExp('Новая '+id));
 }
 a.click('[data-expense-id="legacy"]');a.click('input[name="expenseSection"][value="home"]');a.submit('expenseForm');
 assert.match(section(a,'home').textContent,/Старый план/);
 const migrated=a.read().expenses.find(e=>e.id==='legacy');
 assert.equal(migrated.sectionId,'home');assert.equal(migrated.categoryId,'food');assert.equal(migrated.payments[0].amount,20);
 const b=await app(t,JSON.stringify(a.read()));
 b.click('[data-period="early"]');
 assert.equal(b.w.document.querySelectorAll('[data-expense-id]').length,4);
 assert.equal(section(b,'home').querySelectorAll('[data-expense-id]').length,2);
 assert.equal(money(b,'availableAmount'),'9 149,25 ₽');
 b.click('[data-expense-id="legacy"]');b.$('deleteExpenseButton').click();b.click('#toast button');
 assert.match(section(b,'home').textContent,/Старый план/);
});
test('pinch zoom does not trigger keyboard layout, while keyboard resizing still does', async t => {
 const a=await app(t,null,true);
 a.w.visualViewport.scale=2;a.w.visualViewport.height=a.w.innerHeight/2;
 a.w.visualViewport.dispatchEvent(new a.w.Event('resize'));
 assert.equal(a.w.document.documentElement.classList.contains('keyboard-open'),false);
 a.w.visualViewport.scale=1;a.w.visualViewport.dispatchEvent(new a.w.Event('resize'));
 assert.equal(a.w.document.documentElement.classList.contains('keyboard-open'),true);
});
test('keyboard layout clears after zooming and dismissal, and still handles opening while zoomed', async t => {
 const a=await app(t,null,true), viewport=a.w.visualViewport, root=a.w.document.documentElement;
 viewport.scale=1;viewport.height=450;viewport.dispatchEvent(new a.w.Event('resize'));
 assert.equal(root.classList.contains('keyboard-open'),true);
 viewport.scale=2;viewport.height=225;viewport.dispatchEvent(new a.w.Event('resize'));
 viewport.height=a.w.innerHeight/2;viewport.offsetTop=120;viewport.dispatchEvent(new a.w.Event('resize'));
 assert.equal(root.classList.contains('keyboard-open'),false);
 assert.equal(root.style.getPropertyValue('--keyboard-inset'),'0px');
 a.click('[data-open-expense]');a.$('expenseTitle').focus();
 let scrolled=0;a.w.requestAnimationFrame=fn=>fn();a.$('expenseTitle').scrollIntoView=()=>{scrolled++;};
 viewport.height=225;viewport.dispatchEvent(new a.w.Event('resize'));
 assert.equal(root.classList.contains('keyboard-open'),true);
 assert.equal(root.style.getPropertyValue('--keyboard-inset'),`${a.w.innerHeight-450}px`);
 assert.equal(scrolled,0);
});


test('two month periods show expenses separately while the monthly budget stays unchanged', async t => {
  const month=new Date().toISOString().slice(0,7);
  const a=await app(t,JSON.stringify({settings:{periodBudgets:{[month+'-07']:7000,[month+'-22']:8000}},expenses:[
    {id:'early',title:'Первая половина',amount:2000,date:month+'-07',sectionId:'home'},
    {id:'late',title:'Вторая половина',amount:3500,date:month+'-22',sectionId:'credit'}]}));
  a.click('[data-period="late"]');
  const tabs=a.$('expensePeriodTabs');
  assert.equal(tabs.getAttribute('role'),'tablist');
  assert.equal(tabs.querySelectorAll('[role="tab"]').length,2);
  assert.match(tabs.textContent,/7 /); assert.match(tabs.textContent,/22 /);
  assert.equal(money(a,'availableAmount'),'4 500 ₽');
  a.click('[data-period="early"]');
  assert.equal(money(a,'availableAmount'),'5 000 ₽');
  assert.deepEqual([...a.w.document.querySelectorAll('[data-expense-id]')].map(x=>x.dataset.expenseId),['early']);
  assert.equal(a.w.document.querySelector('[data-period="early"]').getAttribute('aria-selected'),'true');
  a.click('[data-period="late"]');
  assert.deepEqual([...a.w.document.querySelectorAll('[data-expense-id]')].map(x=>x.dataset.expenseId),['late']);
  assert.equal(money(a,'availableAmount'),'4 500 ₽');
  a.$('overviewNextMonth').click();
  assert.match(tabs.textContent,/7 /); assert.match(tabs.textContent,/22 /);
  assert.equal(a.w.document.querySelectorAll('[data-expense-id]').length,0);
});

test('completion checkmark dims just its own expense, can be undone, and survives reload', async t => {
  const month=new Date().toISOString().slice(0,7);
  const a=await app(t,JSON.stringify({settings:{defaultBudget:10000},expenses:[
    {id:'a',title:'Одна',amount:1000,date:month+'-07'},
    {id:'b',title:'Другая',amount:1500,date:month+'-08'}]}));
  a.click('[data-period="early"]');
  const value=money(a,'availableAmount');
  const button=a.w.document.querySelector('[data-toggle-completed="a"]');
  assert.equal(button.getAttribute('aria-pressed'),'false');
  button.click();
  assert.equal(a.read().expenses.find(x=>x.id==='a').completed,true);
  assert.equal(a.w.document.querySelector('[data-expense-id="a"]').closest('.expense-row').classList.contains('is-completed'),true);
  assert.equal(a.w.document.querySelector('[data-expense-id="b"]').closest('.expense-row').classList.contains('is-completed'),false);
  assert.equal(a.w.document.querySelector('[data-toggle-completed="a"]').getAttribute('aria-pressed'),'true');
  assert.equal(money(a,'availableAmount'),value);
  const b=await app(t,JSON.stringify(a.read()));
  b.click('[data-period="early"]');
  assert.equal(b.w.document.querySelector('[data-toggle-completed="a"]').getAttribute('aria-pressed'),'true');
  b.click('[data-toggle-completed="a"]');
  assert.equal(b.read().expenses.find(x=>x.id==='a').completed,false);
  b.click('[data-expense-id="a"]');
  assert.equal(b.$('expenseDialog').open,true,'checkmark does not remove edit access');
});

test('adding an expense in either half defaults to its date and opens the corresponding tab', async t => {
  const month=new Date().toISOString().slice(0,7);
  const a=await app(t);
  a.click('[data-period="early"]');
  a.click('[data-add-section="home"]');
  assert.equal(a.$('expenseDate').value,month+'-07');
  a.$('expenseTitle').value='Ранний платеж';a.$('expenseAmount').value='900';a.submit('expenseForm');
  assert.match(a.$('upcomingList').textContent,/Ранний платеж/);
  a.click('[data-period="late"]');
  a.click('[data-add-section="credit"]');
  assert.equal(a.$('expenseDate').value,month+'-22');
  a.$('expenseTitle').value='Поздний платеж';a.$('expenseAmount').value='800';a.submit('expenseForm');
  assert.match(a.$('upcomingList').textContent,/Поздний платеж/);
  assert.doesNotMatch(a.$('upcomingList').textContent,/Ранний платеж/);
  assert.deepEqual(a.read().expenses.map(x=>x.date).sort(),[month+'-07',month+'-22']);
});

test('failed local persistence reverts a completion toggle without changing the budget', async t => {
  const month=new Date().toISOString().slice(0,7);
  const a=await app(t,JSON.stringify({settings:{periodBudgets:{[month+'-07']:3000}},expenses:[
    {id:'r',title:'Аренда',amount:1000,date:month+'-07'}]}));
  a.click('[data-period="early"]');
  const original=a.w.Storage.prototype.setItem;
  a.w.Storage.prototype.setItem=()=>{throw new Error('Storage full');};
  a.click('[data-toggle-completed="r"]');
  assert.equal(a.read().expenses[0].completed,undefined,'stored record remains unchanged');
  assert.equal(a.w.document.querySelector('[data-toggle-completed="r"]').getAttribute('aria-pressed'),'false');
  assert.equal(money(a,'availableAmount'),'2 000 ₽');
  a.w.Storage.prototype.setItem=original;
});

test('legacy paid items are shown as completed without mutating their payment history', async t => {
  const month=new Date().toISOString().slice(0,7);
  const a=await app(t,JSON.stringify({settings:{defaultBudget:5000},expenses:[
    {id:'paid',title:'Уже оплачено',amount:1000,date:month+'-22',status:'paid'}]}));
  a.click('[data-period="late"]');
  assert.equal(a.w.document.querySelector('[data-toggle-completed="paid"]').getAttribute('aria-pressed'),'true');
  assert.equal(a.read().expenses[0].completed,undefined,'loading old data must not rewrite storage until a user change');
  a.click('[data-toggle-completed="paid"]');
  assert.equal(a.read().expenses[0].completed,false);
  assert.equal(a.read().expenses[0].payments[0].amount,1000);
});


test('salary period runs 22 October through 6 November, not the calendar month', async t => {
  const a=await app(t,JSON.stringify({settings:{periodBudgets:{'2026-10-07':5000,'2026-10-22':9000}},expenses:[
    {id:'early',title:'Ранний',amount:1000,date:'2026-10-07'},
    {id:'boundary21',title:'Двадцать первое',amount:200,date:'2026-10-21'},
    {id:'late',title:'Поздний',amount:300,date:'2026-10-22'},
    {id:'next6',title:'Шестое ноября',amount:400,date:'2026-11-06'},
    {id:'next7',title:'Седьмое ноября',amount:500,date:'2026-11-07'}]}));
  if(!a.$('overviewMonthLabel').textContent.includes('10.26')) {
    // Go to October when tests execute in a different month.
    const current=a.$('overviewMonthLabel').textContent;
    let guard=0;
    while(a.$('overviewMonthLabel').textContent!=='10.26'&&guard++<36) {
      a.$(current>'10.26'?'overviewPrevMonth':'overviewNextMonth').click();
    }
  }
  a.click('[data-period="early"]');
  assert.deepEqual([...a.w.document.querySelectorAll('[data-expense-id]')].map(x=>x.dataset.expenseId),['early','boundary21']);
  assert.equal(money(a,'availableAmount'),'3 800 ₽');
  assert.equal(money(a,'budgetAmount'),'5 000 ₽');
  a.click('[data-period="late"]');
  assert.deepEqual([...a.w.document.querySelectorAll('[data-expense-id]')].map(x=>x.dataset.expenseId),['late','next6']);
  assert.equal(money(a,'availableAmount'),'8 300 ₽');
  assert.equal(money(a,'budgetAmount'),'9 000 ₽');
  a.$('overviewNextMonth').click();
  a.click('[data-period="early"]');
  assert.deepEqual([...a.w.document.querySelectorAll('[data-expense-id]')].map(x=>x.dataset.expenseId),['next7']);
});

test('saving budgets for 7th and 22nd periods is independent and leaves legacy monthly budgets intact', async t=>{
  const month=new Date().toISOString().slice(0,7);
  const a=await app(t,JSON.stringify({settings:{budgets:{[month]:45000},defaultBudget:45000}}));
  a.click('[data-period="early"]'); assert.equal(money(a,'budgetAmount'),'0 ₽');
  budget(a,'8000');assert.equal(money(a,'budgetAmount'),'8 000 ₽');
  a.click('[data-period="late"]'); assert.equal(money(a,'budgetAmount'),'0 ₽');
  budget(a,'12000'); assert.equal(money(a,'budgetAmount'),'12 000 ₽');
  a.click('[data-period="early"]'); assert.equal(money(a,'budgetAmount'),'8 000 ₽');
  const saved=a.read();
  assert.equal(saved.settings.periodBudgets[month+'-07'],8000);
  assert.equal(saved.settings.periodBudgets[month+'-22'],12000);
  assert.equal(saved.settings.budgets[month],45000,'original budget is still in backup');
  const b=await app(t,JSON.stringify(saved));
  b.click('[data-period="early"]');assert.equal(money(b,'budgetAmount'),'8 000 ₽');
  b.click('[data-period="late"]');assert.equal(money(b,'budgetAmount'),'12 000 ₽');
});

test('an expense dated on the 6th appears under the previous 22nd, even after editing', async t=>{
  const a=await app(t);
  if(a.$('overviewMonthLabel').textContent!=='10.26') {
    let guard=0;while(a.$('overviewMonthLabel').textContent!=='10.26' && guard++<36) a.$('overviewPrevMonth').click();
  }
  a.click('[data-period="late"]');
  a.click('[data-open-expense]');a.$('expenseTitle').value='Перенос';a.$('expenseAmount').value='300';
  a.$('expenseDate').value='2026-11-06';a.submit('expenseForm');
  assert.equal(a.$('overviewMonthLabel').textContent,'10.26');
  assert.match(a.$('upcomingList').textContent,/Перенос/);
  a.click('[data-expense-id]');a.$('expenseDate').value='2026-11-07';a.submit('expenseForm');
  assert.equal(a.$('overviewMonthLabel').textContent,'11.26');
  assert.equal(a.w.document.querySelector('[data-period="early"]').getAttribute('aria-selected'),'true');
  assert.match(a.$('upcomingList').textContent,/Перенос/);
});

function total(a, value) { a.$('editSavingsTotal').click(); a.$('savingsTotalInput').value=value; a.submit('savingsTotalForm'); }
function allocation(a, name, value) { a.$('addSavingsCategory').click(); a.$('savingsCategoryName').value=name; a.$('savingsCategoryAmount').value=value; a.submit('savingsCategoryForm'); }
test('savings allocate an existing total, reject overspending and retain all data after reload', async t=>{
 const a=await app(t); a.click('.bottom-nav [data-nav="savings"]');
 assert.equal(a.w.document.querySelector('.screen.active').dataset.screen,'savings');
 assert.deepEqual([...a.w.document.querySelectorAll('.bottom-nav [data-nav]')].map(x=>x.textContent.trim()),['Траты','Накопления']);
 total(a,'120000'); allocation(a,'Подушка','50000');allocation(a,'Отпуск','30000');allocation(a,'Покупки','15000');
 assert.equal(money(a,'savingsAllocated'),'95 000 ₽');assert.equal(money(a,'savingsFree'),'25 000 ₽');
 allocation(a,'Лишнее','26000');assert.ok(a.$('savingsCategoryError').textContent);assert.equal(a.$('savingsCategoryDialog').open,true);
 assert.equal(a.read().savings.categories.length,3);a.$('savingsCategoryDialog').close();
 total(a,'94000');assert.ok(a.$('savingsTotalError').textContent);assert.equal(a.read().savings.total,120000);
 const b=await app(t,JSON.stringify(a.read()));assert.equal(money(b,'savingsFree'),'25 000 ₽');
 b.click('[data-savings-id]');b.$('savingsCategoryAmount').value='40000';b.submit('savingsCategoryForm');
 assert.equal(money(b,'savingsFree'),'35 000 ₽');
 b.click('[data-savings-id]');b.$('deleteSavingsCategory').click();assert.equal(money(b,'savingsFree'),'75 000 ₽');
 const c=await app(t,JSON.stringify(b.read()));assert.equal(money(c,'savingsFree'),'75 000 ₽');
});
test('savings use cents, render user names as text and rollback on storage failure',async t=>{
 const a=await app(t);total(a,'0.30');allocation(a,'<img src=x onerror=alert(1)>','0.10');allocation(a,'Вторая','0.20');
 assert.equal(money(a,'savingsFree'),'0 ₽');assert.equal(a.$('savingsCategories').querySelector('img'),null);
 const original=a.w.Storage.prototype.setItem;a.w.Storage.prototype.setItem=()=>{throw new Error('quota');};
 total(a,'100');assert.ok(a.$('savingsTotalError').textContent);a.w.Storage.prototype.setItem=original;
 assert.equal(a.read().savings.total,0.3);
});

test('repayment monthly totals calculate debt, replace edits, persist and do not duplicate expenses',async t=>{
 const config=require('./repayment-fixture.cjs');const a=await app(t,JSON.stringify({repayment:{config,months:[]}}));a.$('recordRepayment').click();
 a.$('repay-large').value='1000';a.$('repay-small1').value='1000';a.$('repay-small2').value='200';a.submit('repaymentForm');
 assert.match(a.$('repaymentDebt').textContent.replace(/\u00a0/g,' '),/101 820/);
 assert.equal(a.read().expenses.length,0);assert.equal(a.read().repayment.months.length,1);
 a.$('recordRepayment').click();a.$('repay-small1').value='1005';a.submit('repaymentForm');
 assert.equal(a.read().repayment.months.length,1);assert.equal(a.read().repayment.months[0].amounts.small1,1005);
 const b=await app(t,JSON.stringify(a.read()));assert.equal(b.$('repaymentDebt').textContent,a.$('repaymentDebt').textContent);
 b.$('recordRepayment').click();b.$('repay-large').value='-1';b.submit('repaymentForm');assert.ok(b.$('repaymentError').textContent);
 b.$('repay-large').value='1000';b.$('bank-large').value='98000';b.submit('repaymentForm');assert.equal(b.read().repayment.months[0].actualBalances.large,98000);
 b.$('recordRepayment').click();b.$('deleteRepayment').click();assert.match(b.$('repaymentDebt').textContent.replace(/\u00a0/g,' '),/103 000/);
});
test('blank repayment entries cannot invent interest and failed storage preserves prior totals',async t=>{
 const config=require('./repayment-fixture.cjs');const a=await app(t,JSON.stringify({repayment:{config,months:[]}}));a.$('recordRepayment').click();a.submit('repaymentForm');assert.ok(a.$('repaymentError').textContent);assert.equal(a.read().repayment.months.length,0);
 a.$('repay-large').value='1000';a.submit('repaymentForm');const original=a.read();
 a.$('recordRepayment').click();a.$('repay-large').value='2000';const setItem=a.w.Storage.prototype.setItem;a.w.Storage.prototype.setItem=()=>{throw new Error('quota');};a.submit('repaymentForm');a.w.Storage.prototype.setItem=setItem;
 assert.ok(a.$('repaymentError').textContent);assert.equal(a.read().repayment.months[0].amounts.large,original.repayment.months[0].amounts.large);
});

async function importBackup(a, backup) {
  const input = a.$('importFile');
  Object.defineProperty(input, 'files', { configurable: true, value: [{ text: async () => JSON.stringify(backup) }] });
  input.dispatchEvent(new a.w.Event('change'));
  await new Promise(resolve => setImmediate(resolve));
}

test('import rejects unrelated data before confirmation and accepts an empty legacy backup', async t => {
  const a = await app(t);
  add(a, 'Существующая трата', '15');
  const confirmations = [];
  a.w.confirm = message => { confirmations.push(message); return true; };
  await importBackup(a, {});
  await importBackup(a, { settings: { categories: [null] }, expenses: [] });
  assert.equal(confirmations.length, 0);
  assert.equal(a.read().expenses.length, 1);

  await importBackup(a, { settings: { defaultBudget: 0, budgets: {}, categories: [] }, expenses: [] });
  assert.match(confirmations[0], /Трат: 0/);
  assert.equal(a.read().expenses.length, 0);
  assert.match(a.$('toast').textContent, /Данные восстановлены/);
});

test('unsaved import preserves both the displayed and stored data', async t => {
  const a = await app(t);
  add(a, 'Существующая трата', '15');
  const backup = a.read();
  const before = JSON.stringify(backup);
  backup.expenses = [];
  const setItem = a.w.Storage.prototype.setItem;
  try {
    a.w.Storage.prototype.setItem = () => { throw new a.w.DOMException('quota', 'QuotaExceededError'); };
    await importBackup(a, backup);
    assert.match(a.$('toast').textContent, /Не удалось сохранить/);
    a.$('overviewMonthLabel').click();
    assert.match(a.$('upcomingList').textContent, /Существующая трата/);
    assert.equal(JSON.stringify(a.read()), before);
  } finally {
    a.w.Storage.prototype.setItem = setItem;
  }
});

test('expense and budget forms preserve kopecks and reject extra decimal places', async t => {
  const a = await app(t);
  budget(a, '100,25');
  a.$('openBudgetButton').click();
  a.$('budgetInput').value = '1.999';
  a.submit('budgetForm');
  assert.equal(a.$('budgetDialog').open, true);
  assert.match(a.$('budgetError').textContent, /двух знаков/);
  a.$('budgetDialog').close();
  add(a, 'Проверка копеек', '1.999');
  assert.equal(a.$('expenseDialog').open, true);
  assert.equal(a.read().expenses.length, 0);
  a.$('expenseAmount').value = '1,99';
  a.submit('expenseForm');
  assert.equal(a.read().expenses[0].amount, 1.99);
  assert.equal(money(a, 'availableAmount'), '98,26 ₽');
});

test('settings returns to savings and completion restores focus to the same record', async t => {
  const a = await app(t);
  a.click('.bottom-nav [data-nav="savings"]');
  a.$('profileButton').click();
  a.$('settingsBack').click();
  assert.equal(a.w.document.querySelector('.screen.active').dataset.screen, 'savings');

  a.click('.bottom-nav [data-nav="overview"]');
  add(a, 'Существующая трата', '15');
  a.click('[data-section-toggle="other"]');
  const completion = a.w.document.querySelector('[data-toggle-completed]');
  completion.focus();
  completion.click();
  const updated = a.w.document.querySelector('[data-toggle-completed]');
  assert.equal(updated.getAttribute('aria-pressed'), 'true');
  assert.equal(a.w.document.activeElement, updated);
});
