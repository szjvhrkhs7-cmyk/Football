const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { JSDOM, VirtualConsole } = require('jsdom');
const root = path.join(__dirname, '..');
const source = name => fs.readFileSync(path.join(root, name), 'utf8');
const seed = {
  settings: { periodBudgets: {'2026-12-22':65000,'2026-12-07':40000}, categories:[{id:'food',name:'Продукты',emoji:'🛒'},{id:'home',name:'Квартира',emoji:'🏠'}] },
  expenses: [
    {id:'oct7',title:'Октябрь',date:'2026-10-07',amount:1000,categoryId:'food',completed:true},
    {id:'oct22',title:'Октябрь 22',date:'2026-11-06',amount:2500,categoryId:'food'},
    {id:'nov7',title:'Ноябрь',date:'2026-11-07',amount:3000,categoryId:'food'},
    {id:'nov22',title:'Ноябрь 22',date:'2026-12-06',amount:4000,categoryId:'food'},
    {id:'dec7',title:'Декабрь 7',date:'2026-12-07',amount:6000,categoryId:'food'},
    {id:'dec21',title:'21 декабря',date:'2026-12-21',amount:500,categoryId:'food'},
    {id:'dec22',title:'Квартира',date:'2026-12-22',amount:19000,categoryId:'home',completed:false},
    {id:'dec26',title:'Продукты 26',date:'2026-12-26',amount:2890,categoryId:'food',completed:true},
    {id:'jan6',title:'Покупка',date:'2027-01-06',amount:10630,categoryId:'food'},
    {id:'jan7',title:'Январь',date:'2027-01-07',amount:1000,categoryId:'food'},
    {id:'cancelled',title:'Отменённая',date:'2026-12-24',amount:500000,categoryId:'food',cancelled:true}
  ],
  savings:{total:1234,categories:[]}
};
async function setup(t, data = seed, date = '2026-12-26') {
  const virtualConsole = new VirtualConsole();const errors=[];
  virtualConsole.on('jsdomError', e=>errors.push(e.message));
  const dom = new JSDOM(source('index.html'),{url:'https://example.com/Football/pulse/',runScripts:'outside-only',virtualConsole});
  const w=dom.window, d=w.document;const Date0=w.Date, now=new Date0(date+'T12:00:00').getTime();
  w.Date=class extends Date0 {constructor(...a){super(...(a.length?a:[now]));}static now(){return now}};
  Object.defineProperty(w.navigator,'onLine',{value:false});w.scrollTo=()=>{};w.confirm=()=>true;
  w.HTMLDialogElement.prototype.showModal=function(){this.open=true};w.HTMLDialogElement.prototype.close=function(){this.open=false;this.dispatchEvent(new w.Event('close'))};
  w.localStorage.setItem('pulse-finance-v1',JSON.stringify(data));
  for(const name of ['loans.js','legacy-data.js','repayment.js','app.js']) {
    const code=source(name);
    w.eval(name==='app.js' ? code.replace(/\}\)\(\);\s*$/, 'window.__qa = {applyRemoteState, normalizeState, activateCloudAccount, deactivateCloudAccount, getState:()=>state}; })();') : code);
  }
  await new Promise(resolve=>d.addEventListener('DOMContentLoaded',resolve,{once:true}));
  t.after(()=>{assert.deepEqual(errors,[]);w.close()});
  return {w,d,$:id=>d.getElementById(id),click:sel=>d.querySelector(sel).click(),submit:id=>d.getElementById(id).dispatchEvent(new w.Event('submit',{bubbles:true,cancelable:true})),read:()=>JSON.parse(w.localStorage.getItem('pulse-finance-v1'))};
}
const txt=e=>e.textContent.replace(/[\u00a0\u202f]/g,' ');
test('3.0 opens the active period, preserves existing available-budget calculation, and shows all six buckets',async t=>{
  const a=await setup(t);
  assert.equal(txt(a.$('availableAmount')),'32 480 ₽');
  assert.equal(txt(a.$('availableLabel')),'Свободно до 7 января');
  assert.match(txt(a.$('dailyAllowance')),/2 706 ₽/);
  const bars=[...a.d.querySelectorAll('[data-trend-date]')];
  assert.deepEqual(bars.map(x=>x.dataset.trendDate),['2026-10-07','2026-10-22','2026-11-07','2026-11-22','2026-12-07','2026-12-22']);
  assert.ok(bars[5].classList.contains('current'));assert.match(bars[1].getAttribute('aria-label'),/2.500/);
  assert.match(bars[4].getAttribute('aria-label'),/6.500/);
  assert.match(bars[5].getAttribute('aria-label'),/32.520/);
  assert.equal(txt(a.$('mandatoryTotal')),'19 000 ₽');assert.equal(txt(a.$('savingsTotal')),'1 234 ₽');
  assert.equal(a.$('upcomingList').querySelectorAll('[data-expense-id]').length,3);
  assert.equal(a.read().expenses.length,seed.expenses.length);
});
test('chart selection, year boundary and current/future styles are correct',async t=>{
  const a=await setup(t,seed,'2027-01-06');a.click('[data-trend-date="2026-10-22"]');
  assert.match(txt(a.$('selectedPeriodRange')),/22 октября — 6 ноября/);
  assert.ok(a.d.querySelector('[data-trend-date="2026-12-22"]').classList.contains('current'));
  assert.equal(a.d.querySelector('[data-trend-date="2026-10-22"]').getAttribute('aria-pressed'),'true');
  const b=await setup(t,seed,'2027-01-07');
  assert.deepEqual([...b.d.querySelectorAll('[data-trend-date]')].map(e=>e.dataset.trendDate),['2026-11-07','2026-11-22','2026-12-07','2026-12-22','2027-01-07','2027-01-22']);
  assert.ok(b.d.querySelector('[data-trend-date="2027-01-22"]').classList.contains('future'));
});
test('simplified navigation, inline history search/filters/edit, local theme and budget dialog preserve data',async t=>{
  const a=await setup(t);
  a.click('#toggleHistory');
  assert.equal(a.d.querySelector('.screen.active').dataset.screen,'overview');
  assert.equal(a.$('inlineHistory').hidden,false);assert.equal(a.$('recentOperations').hidden,true);
  a.$('historyQuery').value='Продукты 26';a.$('historyQuery').dispatchEvent(new a.w.Event('input'));
  assert.equal(a.$('historyList').querySelectorAll('[data-history-id]').length,1);
  a.click('[data-history-filter="planned"]');assert.equal(a.$('historyList').querySelectorAll('[data-history-id]').length,0);
  a.click('[data-history-filter="done"]');a.click('#historyList [data-history-id="dec26"]');
  assert.equal(a.$('expenseDialog').open,true);a.$('expenseAmount').value='3000';a.submit('expenseForm');
  assert.equal(a.read().expenses.find(e=>e.id==='dec26').amount,3000);
  a.click('#openBudgetButton');assert.equal(a.$('budgetDialog').open,true);
  assert.equal(a.$('budgetInput').value,'40000');assert.equal(a.$('budgetInputLate').value,'65000');a.$('budgetDialog').close();
  a.click('#pulseNavigation [data-nav="settings"]');a.click('[data-theme-choice="light"]');
  assert.equal(a.d.documentElement.dataset.theme,'light');assert.equal(a.w.localStorage.getItem('pulse-ui-theme'),'light');
  a.click('#pulseNavigation [data-nav="overview"]');assert.equal(txt(a.$('availableAmount')),'32 370 ₽');
  assert.equal(a.read().savings.total,1234);
});
test('operation done indicators, creation, historical deletion and undo preserve ledger and budget',async t=>{
 const a=await setup(t);a.click('[data-toggle-completed="dec22"]');assert.match(txt(a.$('allocationDone')),/21 890/);
 assert.equal(a.read().expenses.find(x=>x.id==='dec22').completed,true);
 a.click('#pulseNavigation .dock-add');a.$('expenseTitle').value='Тест';a.$('expenseAmount').value='100';a.$('expenseDate').value='2026-12-26';a.submit('expenseForm');
 assert.equal(a.read().expenses.length,12);assert.equal(txt(a.$('availableAmount')),'32 380 ₽');
 a.click('#toggleHistory');a.$('historyQuery').value='Октябрь';a.$('historyQuery').dispatchEvent(new a.w.Event('input'));a.click('#historyList [data-history-id="oct7"]');a.$('deleteExpenseButton').click();
 assert.ok(!a.read().expenses.some(x=>x.id==='oct7'));a.click('#toast button');assert.ok(a.read().expenses.some(x=>x.id==='oct7'));
});
test('PWA name, installed icons, versioned shell and original Supabase storage contract',()=>{
 const manifest=JSON.parse(source('manifest.webmanifest'));
 assert.equal(manifest.short_name,'Pulse 3.1');assert.equal(manifest.start_url,'./');assert.equal(manifest.scope,'./');assert.match(source('index.html'),/<title>Pulse 3\.1 /);
 const assets=source('sw.js').match(/const APP_SHELL = \[([^\]]+)\]/)[1].match(/'[^']+'/g).map(s=>s.slice(1,-1));
 for(const asset of assets)assert.ok(fs.existsSync(path.join(root,asset.split('?')[0])),asset);
 for(const icon of manifest.icons.filter(i=>i.type==='image/png')){const b=fs.readFileSync(path.join(root,icon.src));assert.equal(b.readUInt32BE(16)+'x'+b.readUInt32BE(20),icon.sizes);assert.equal(b[25],2);}
 assert.ok(assets.includes('./pulse3.css?v=3.1.3'));assert.ok(assets.includes('./app.js?v=3.1.3'));
 assert.match(source('app.js'),/const STORAGE_KEY = 'pulse-finance-v1'/);
 assert.match(source('app.js'),/const CLOUD_TABLE = 'pulse_finance_state'/);
});

test('inline history can expand and collapse without changing selected period or losing records', async t=>{
  const a=await setup(t);
  const original=txt(a.$('selectedPeriodRange'));
  assert.equal(a.$('inlineHistory').hidden,true);
  a.click('#toggleHistory');
  assert.equal(a.$('toggleHistory').getAttribute('aria-expanded'),'true');
  assert.equal(a.$('inlineHistory').hidden,false);
  a.click('#toggleHistory');
  assert.equal(a.$('inlineHistory').hidden,true);
  assert.equal(a.$('recentOperations').hidden,false);
  assert.equal(txt(a.$('selectedPeriodRange')),original);
  assert.equal(a.read().expenses.length,seed.expenses.length);
});
test('glass dock has exactly three controls and the cloud shortcut has a visible label',async t=>{
  const a=await setup(t);
  assert.deepEqual([...a.$('pulseNavigation').querySelectorAll('button')].map(e=>e.dataset.nav||'add'),['overview','add','settings']);
  assert.equal(a.$('headerCloudStatus').hidden,false);
  assert.match(a.$('profileButton').getAttribute('aria-label'),/Облачная синхронизация/);
  const css=source('pulse3.css');
  assert.match(css,/#pulseNavigation\{[^}]*grid-template-columns:repeat\(3,minmax\(0,1fr\)\)/);
  assert.match(css,/#pulseNavigation #addExpenseButton\{[^}]*position:relative;inset:auto;transform:none;width:100%;margin:0/);
  assert.ok(!css.includes('margin-top:-17px'),'add control cannot protrude from the dock');
});

test('historical period outside the three-month chart is never mislabelled as the current period',async t=>{
  const a=await setup(t, {...seed,expenses:[...seed.expenses,{id:'old',title:'Сентябрь',date:'2026-09-22',amount:1234,categoryId:'food'}]});
  a.click('#overviewPrevMonth');a.click('#overviewPrevMonth');a.click('#overviewPrevMonth');
  assert.equal(a.d.querySelectorAll('[data-trend-date][aria-pressed="true"]').length,0);
  assert.match(txt(a.$('trendDetail')),/22 сентября/);
  assert.match(txt(a.$('trendDetail')),/1 234 ₽/);
  assert.match(txt(a.$('trendDetail')),/Вне графика/);
});
test('category breakdown accounts for all categories, including more than six',async t=>{
  const categories=Array.from({length:9},(_,i)=>({id:'c'+i,name:'Категория '+i}));
  const expenses=categories.map((c,i)=>({id:'e'+i,title:c.name,date:'2026-12-22',amount:(i+1)*100,categoryId:c.id}));
  const a=await setup(t,{settings:{categories},expenses});
  const rows=a.$('categoryBreakdown').querySelectorAll('.p3-category');
  assert.equal(rows.length,9);
  assert.match(txt(a.$('categoryBreakdown')),/Категория 0/);
});
test('history finds amounts without digit grouping, comma decimals and dates',async t=>{
  const a=await setup(t,{...seed,expenses:[...seed.expenses,{id:'decimal',title:'Чай',amount:1234.56,date:'2026-12-26',categoryId:'food'}]});
  a.click('#toggleHistory');
  for(const [query,id] of [['2890','dec26'],['1234,56','decimal'],['1234.56','decimal'],['26.12.2026','decimal']]){
    a.$('historyQuery').value=query;a.$('historyQuery').dispatchEvent(new a.w.Event('input'));
    assert.ok(a.$('historyList').querySelector('[data-history-id="'+id+'"]'),query);
  }
});
test('category validation is visible inside the modal, including duplicate names',async t=>{
  const a=await setup(t);a.click('#addExpenseButton');a.click('#plannedCreateCategory');
  a.$('categoryName').value='';a.submit('categoryForm');
  assert.match(txt(a.$('categoryError')),/название/);
  a.$('categoryName').value='Продукты';a.submit('categoryForm');
  assert.match(txt(a.$('categoryError')),/существует/);
  assert.equal(a.$('categoryDialog').open,true);
});
test('storage failure keeps expense, budget and category edits unsaved and shows inline errors',async t=>{
  const a=await setup(t), before=a.read();
  a.w.Storage.prototype.setItem=function(){throw new Error('QuotaExceededError')};
  a.click('#addExpenseButton');a.$('expenseTitle').value='Не записывать';a.$('expenseAmount').value='100';a.submit('expenseForm');
  assert.match(txt(a.$('expenseError')),/сохранить/);assert.equal(a.$('expenseDialog').open,true);assert.deepEqual(a.read(),before);
  a.$('expenseDialog').close();a.click('#openBudgetButton');a.$('budgetInput').value='9999';a.submit('budgetForm');
  assert.match(txt(a.$('budgetSaveError')),/сохранить/);assert.equal(a.$('budgetDialog').open,true);assert.deepEqual(a.read(),before);
  a.$('budgetDialog').close();a.click('#addExpenseButton');a.click('#plannedCreateCategory');a.$('categoryName').value='Не записывать';a.submit('categoryForm');
  assert.match(txt(a.$('categoryError')),/сохранить/);assert.deepEqual(a.read(),before);
});
test('remote deletion while editing does not recreate a removed expense',async t=>{
  const a=await setup(t);a.click('#recentOperations [data-history-id="dec26"]');
  const remote=a.w.__qa.normalizeState({...seed,expenses:seed.expenses.filter(e=>e.id!=='dec26')});
  a.w.__qa.applyRemoteState(remote);
  a.$('expenseAmount').value='333';a.submit('expenseForm');
  assert.equal(a.read().expenses.length,seed.expenses.length-1);
  assert.match(txt(a.$('expenseError')),/удалена/);
  assert.equal(a.$('expenseDialog').open,true);
});
test('a remote update to an open expense is not silently overwritten',async t=>{
  const a=await setup(t);a.click('#recentOperations [data-history-id="dec26"]');
  const remote=a.w.__qa.normalizeState({...seed,expenses:seed.expenses.map(e=>e.id==='dec26'?{...e,amount:4444}:e)});
  a.w.__qa.applyRemoteState(remote);
  a.$('expenseAmount').value='333';a.submit('expenseForm');
  assert.equal(a.read().expenses.find(e=>e.id==='dec26').amount,4444);
  assert.match(txt(a.$('expenseError')),/изменена/);
});
test('adding from settings returns to overview and selects the saved period',async t=>{
  const a=await setup(t);a.click('[data-nav="settings"]');a.click('#addExpenseButton');
  a.$('expenseTitle').value='Из настроек';a.$('expenseAmount').value='100';a.submit('expenseForm');
  assert.equal(a.d.querySelector('.screen.active').dataset.screen,'overview');
  assert.ok(a.read().expenses.some(e=>e.title==='Из настроек'));
});
test('category toggle rolls back and remains focused when local storage is full',async t=>{
  const a=await setup(t);a.click('#addExpenseButton');a.click('#plannedCreateCategory');a.$('categoryDialog').close();a.$('expenseDialog').close();
  const button=a.d.querySelector('[data-toggle-category="food"]');
  a.w.Storage.prototype.setItem=function(){throw new Error('QuotaExceededError')};
  button.focus();button.click();
  assert.equal(a.w.__qa.getState().settings.categories.find(c=>c.id==='food').enabled,true);
  assert.equal(a.d.querySelector('[data-toggle-category="food"]').getAttribute('aria-pressed'),'true');
});
test('undo cannot copy an expense into a different cloud account',async t=>{
  const a=await setup(t);a.click('#recentOperations [data-history-id="dec26"]');a.click('#deleteExpenseButton');
  const undo=a.$('toast').querySelector('button');
  a.w.__qa.activateCloudAccount('qa-account-1');a.w.__qa.activateCloudAccount('qa-account-2');
  undo.click();
  assert.equal(a.w.__qa.getState().expenses.length,0);
});

test('legacy malformed categories do not wipe expenses and at least one category is selectable',async t=>{
  const a=await setup(t,{...seed,settings:{...seed.settings,categories:[null,{id:'food',name:'Продукты',enabled:false}]}});
  a.click('#addExpenseButton');
  assert.equal(a.$('categoryPicker').options.length,1);
  assert.equal(a.$('categoryPicker').value,'food');
  assert.equal(a.w.__qa.getState().expenses.length,seed.expenses.length);
});
test('a budget changed remotely during editing is not overwritten',async t=>{
  const a=await setup(t);a.click('#openBudgetButton');a.$('budgetInput').value='1234';
  const remote=a.w.__qa.normalizeState({...seed,settings:{...seed.settings,periodBudgets:{...seed.settings.periodBudgets,'2026-12-07':7777}}});
  a.w.__qa.applyRemoteState(remote);a.submit('budgetForm');
  assert.match(txt(a.$('budgetSaveError')),/изменён/);
  assert.equal(a.read().settings.periodBudgets['2026-12-07'],7777);
});
test('a category disabled remotely while creating an expense requires a new selection',async t=>{
  const a=await setup(t);a.click('#addExpenseButton');a.$('expenseTitle').value='Тест';a.$('expenseAmount').value='123';
  a.w.__qa.applyRemoteState(a.w.__qa.normalizeState({...seed,settings:{...seed.settings,categories:seed.settings.categories.map(c=>({...c,enabled:c.id!=='food'}))}}));
  a.submit('expenseForm');
  assert.match(txt(a.$('expenseError')),/категорию/);
  assert.equal(a.read().expenses.length,seed.expenses.length);
});

test('legacy numeric timestamps do not break rendering or erase transaction records',async t=>{
  const a=await setup(t,{...seed,expenses:seed.expenses.map(e=>({...e,date:'2026-12-22',createdAt:1700000000000}))});
  assert.equal(a.w.__qa.getState().expenses.length,seed.expenses.length);
  assert.equal(a.$('upcomingList').querySelectorAll('[data-expense-id]').length,seed.expenses.length-1);
  a.click('#toggleHistory');assert.equal(a.$('historyList').querySelectorAll('[data-history-id]').length,10);
});

test('soft graphite palette preserves readable text and matches installed PWA chrome', async t=>{
  const a=await setup(t);
  const css=source('pulse3.css');
  const dark=css.slice(css.indexOf('/* Pulse 3.0.5 — neutral Liquid Glass.'),css.indexOf(':root[data-theme=light]{',css.indexOf('/* Pulse 3.0.5 — neutral Liquid Glass.')));
  const palette=Object.fromEntries([...dark.matchAll(/--([\w-]+):(#(?:[\da-f]{6}))(?![\da-f])/gi)].map(m=>[m[1],m[2]]));
  const luminance=hex=>[.2126,.7152,.0722].reduce((v,k,i)=>{
    const x=parseInt(hex.slice(1+i*2,3+i*2),16)/255;
    return v+k*(x<=.04045?x/12.92:((x+.055)/1.055)**2.4);
  },0);
  const contrast=(a,b)=>(Math.max(luminance(a),luminance(b))+.05)/(Math.min(luminance(a),luminance(b))+.05);
  assert.ok(luminance(palette.paper)>luminance('#151a1b'));
  for(const background of ['paper','surface','panel','sheet-bg']){
    assert.ok(contrast(palette.ink,palette[background])>=4.5,background);
    assert.ok(contrast(palette.muted,palette[background])>=4.5,background);
  }
  for(const key of ['paper','surface','panel','sheet-bg','hero','hero-free','sage']){
    const hex=palette[key], rgb=[1,3,5].map(i=>parseInt(hex.slice(i,i+2),16));
    assert.ok(rgb[2]>=rgb[1], key+' must not have a green cast');
  }
  const expenseRGB=[1,3,5].map(i=>parseInt(palette['hero-reserved'].slice(i,i+2),16));
  assert.ok(expenseRGB[0]>expenseRGB[1] && expenseRGB[1]>expenseRGB[2], 'planned expense segment is orange');
  const manifest=JSON.parse(source('manifest.webmanifest'));
  assert.equal(manifest.theme_color,palette.paper);assert.equal(manifest.background_color,palette.paper);
  assert.equal(a.d.querySelector('meta[name="theme-color"]').content,palette.paper);
  a.click('[data-nav="settings"]');a.click('[data-theme-choice="light"]');
  assert.equal(a.d.querySelector('meta[name="theme-color"]').content,'#f1f1f4');
  assert.equal(a.d.querySelector('meta[name="color-scheme"]').content,'light');
});
