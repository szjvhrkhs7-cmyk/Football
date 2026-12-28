"""Optional end-to-end QA: python -m pip install playwright; playwright install chromium.
Set CHROMIUM_EXECUTABLE for a preinstalled Chromium. No cloud requests or real user data.
Run: python tests/browser-qa.py (from any directory)."""
from playwright.sync_api import sync_playwright
from http.server import ThreadingHTTPServer, SimpleHTTPRequestHandler
from threading import Thread
from pathlib import Path
import datetime, functools, json, os, tempfile

ROOT = Path(__file__).resolve().parents[1]
class Handler(SimpleHTTPRequestHandler):
    def log_message(self, *_): pass

server = ThreadingHTTPServer(('127.0.0.1', 0), functools.partial(Handler, directory=str(ROOT)))
Thread(target=server.serve_forever, daemon=True).start()
url = f'http://127.0.0.1:{server.server_port}/'
today = datetime.date.today()
start = today.replace(day=7 if 7 <= today.day < 22 else 22) if today.day >= 7 else (today.replace(day=1)-datetime.timedelta(days=1)).replace(day=22)
seed = {
    'settings': {'periodBudgets': {start.isoformat(): 55000}, 'categories': [
        {'id': f'c{i}', 'name': f'Категория очень длинная {i}', 'emoji': '✨'} for i in range(9)]},
    'expenses': [{'id': f'e{i}', 'title': 'Длинное название расхода на продукты и бытовую технику '+str(i),
        'date': start.isoformat(), 'amount': 1234.56*(i+1), 'categoryId': f'c{i}',
        'sectionId': ['credit','home','other'][i%3], 'completed': i%3==0} for i in range(9)]
}
sizes = [(280,650),(320,620),(360,800),(412,915),(500,800),(660,820),
         (700,820),(768,900),(900,465),(1200,900)]
out = Path(tempfile.mkdtemp(prefix='pulse-browser-qa-'))

def check_layout(page, width, height):
    page.set_viewport_size({'width':width,'height':height})
    page.wait_for_timeout(120)
    problems = page.evaluate('''() => {
      const bad=[], width=document.documentElement.clientWidth;
      if(document.documentElement.scrollWidth>width+1)bad.push('document horizontally overflows');
      const dock=document.querySelector('#pulseNavigation'), dr=dock.getBoundingClientRect();
      let previous=dr.left;
      for(const b of dock.querySelectorAll('button')){
        const r=b.getBoundingClientRect();
        if(r.left<previous-1||r.right>dr.right+1||r.top<dr.top-1||r.bottom>dr.bottom+1||b.scrollWidth>b.clientWidth+1) bad.push('dock overlaps or clips');
        previous=r.right;
      }
      for(const e of document.querySelectorAll('.p3-overview-grid section,.glance-card,.month,#profileButton,.brand,.settings-card')){
        const r=e.getBoundingClientRect();
        if(r.width>0&&(r.left<-1||r.right>width+1||e.scrollWidth>e.clientWidth+1))bad.push(e.id||e.className);
      }
      return bad;
    }''')
    assert not problems, (width,height,problems)

def check_overview_flow(page):
    problems = page.evaluate('''() => {
      const problems=[];
      for(const section of document.querySelectorAll('.p3-overview-grid section')) {
        if(getComputedStyle(section).position==='sticky') problems.push('sticky: '+section.className);
      }
      if(innerWidth>=700) for(const col of document.querySelectorAll('.p3-left,.p3-right')) {
        let bottom=-Infinity;
        for(const card of col.children){
          if(getComputedStyle(card).display==='none')continue;
          const box=card.getBoundingClientRect();
          if(box.top<bottom-1)problems.push('overlap: '+card.className);
          bottom=box.bottom;
        }
      }
      return problems;
    }''')
    assert not problems, problems

try:
 with sync_playwright() as pw:
    executable = os.getenv('CHROMIUM_EXECUTABLE')
    browser = pw.chromium.launch(executable_path=executable, headless=True, args=['--no-sandbox','--disable-dev-shm-usage','--disable-gpu','--disable-background-networking'])
    context=browser.new_context(viewport={'width':360,'height':800}, device_scale_factor=1, locale='ru-RU', service_workers='allow', is_mobile=True, has_touch=True, accept_downloads=True, reduced_motion='reduce')
    context.route('**/*', lambda route: route.continue_() if route.request.url.startswith(url) else route.abort())
    context.add_init_script("if (!localStorage.getItem('pulse-finance-v1')) localStorage.setItem('pulse-finance-v1',"+json.dumps(json.dumps(seed,ensure_ascii=False))+");")
    page=context.new_page()
    errors=[]
    page.on('pageerror', lambda e: errors.append(str(e)))
    page.on('dialog', lambda d: d.accept())
    page.goto(url)
    page.locator('#trendChart button').first.wait_for()
    page.wait_for_function('navigator.serviceWorker.controller !== null', timeout=15000)
    assert page.evaluate("caches.keys().then(keys=>keys.some(k=>k==='pulse-v3.1.3'))")
    assert page.locator('#categoryBreakdown .p3-category').count()==9
    for theme in ['dark','light']:
      page.locator('#pulseNavigation [data-nav=settings]').click()
      page.locator('[data-theme-choice='+theme+']').click()
      for w,h in sizes:
        check_layout(page,w,h)
        # Last setting is accessible above the floating dock.
        page.evaluate('window.scrollTo(0,document.documentElement.scrollHeight)')
        page.wait_for_timeout(80)
        assert page.locator('#exportButton').is_visible()
      page.locator('#pulseNavigation [data-nav=overview]').click()
      # The over-budget amount must remain clearly legible on the pale green hero in both themes.
      color=page.locator('#availableAmount').evaluate('(e)=>getComputedStyle(e).color')
      assert color=='rgb(138, 44, 32)', (theme,color)
      selected=page.locator('#selectedPeriodRange').inner_text()
      for w,h in sizes:
        check_layout(page,w,h)
        assert page.locator('#selectedPeriodRange').inner_text()==selected
        check_overview_flow(page)
        page.evaluate('window.scrollTo(0,document.documentElement.scrollHeight)')
        page.wait_for_timeout(100)
        check_overview_flow(page)
        assert page.evaluate("document.querySelector('.p3-categories').getBoundingClientRect().bottom <= document.querySelector('#pulseNavigation').getBoundingClientRect().top + 2")
        if w in (360,768,1200):
          page.evaluate('window.scrollTo(0,0)')
          page.screenshot(path=str(out/f'{theme}-{w}.png'))
      print(theme,'overview and settings:',len(sizes),'sizes passed',flush=True)
    # Draft survives fold/unfold, orientation and short visual area.
    page.set_viewport_size({'width':320,'height':650})
    page.locator('#addExpenseButton').click()
    page.locator('#expenseTitle').fill('QA — офлайн расход')
    page.locator('#expenseAmount').fill('123,45')
    for w,h in [(768,900),(900,465),(280,500),(412,915)]:
      page.set_viewport_size({'width':w,'height':h})
      assert page.locator('#expenseDialog').is_visible()
      assert page.locator('#expenseTitle').input_value()=='QA — офлайн расход'
      assert page.locator('#expenseAmount').input_value()=='123,45'
      assert page.locator('#saveExpenseButton').is_enabled()
    page.locator('#plannedCreateCategory').click()
    page.locator('#categoryName').fill('')
    page.locator('#categoryForm button[type=submit]').click()
    assert page.locator('#categoryError').is_visible()
    page.locator('#categoryName').fill('QA категория')
    page.locator('#categoryForm button[type=submit]').click()
    page.locator('#categoryDialog').wait_for(state='hidden')
    assert page.locator('#expenseTitle').input_value()=='QA — офлайн расход'
    context.set_offline(True)
    page.locator('#saveExpenseButton').click()
    page.locator('#expenseDialog').wait_for(state='hidden')
    page.reload()
    page.locator('#trendChart button').first.wait_for()
    assert page.evaluate("JSON.parse(localStorage.getItem('pulse-finance-v1')).expenses.some(e=>e.title==='QA — офлайн расход'&&e.amount===123.45)")
    page.locator('#toggleHistory').click()
    page.locator('#historyQuery').fill('123,45')
    item=page.locator('#historyList [data-history-id]').first
    assert 'QA — офлайн расход' in item.inner_text()
    item.click()
    page.locator('#expenseAmount').fill('321,09')
    page.locator('#saveExpenseButton').click()
    page.locator('#expenseDialog').wait_for(state='hidden')
    page.locator('#historyQuery').fill('321.09')
    item.click()
    page.locator('#deleteExpenseButton').click()
    page.locator('#expenseDialog').wait_for(state='hidden')
    page.locator('#toast button').click()
    assert page.evaluate("JSON.parse(localStorage.getItem('pulse-finance-v1')).expenses.some(e=>e.title==='QA — офлайн расход'&&e.amount===321.09)")
    page.locator('#openBudgetButton').click()
    page.locator('#budgetInput').fill('50000,25')
    page.locator('#budgetInputLate').fill('60000,50')
    page.locator('#saveBudgetButton').click()
    page.locator('#budgetDialog').wait_for(state='hidden')
    page.locator('#pulseNavigation [data-nav=settings]').click()
    with page.expect_download() as dl:
      page.locator('#exportButton').click()
    backup=out/'synthetic-backup.json'
    dl.value.save_as(backup)
    data=json.loads(backup.read_text())
    assert len(data['expenses'])==10
    assert 50000.25 in data['settings']['periodBudgets'].values()
    assert 60000.5 in data['settings']['periodBudgets'].values()
    page.locator('#importFile').set_input_files(str(backup))
    page.wait_for_function("document.querySelector('#toast').textContent.includes('Данные восстановлены')")
    context.set_offline(False)
    page.reload()
    page.locator('#trendChart button').first.wait_for()
    assert page.evaluate("JSON.parse(localStorage.getItem('pulse-finance-v1')).expenses.length===10")
    assert not errors,errors
    print('Fold draft + nested modal validation + offline create/reload/edit/delete/undo + budgets + export/import passed; no JS exceptions.',flush=True)
    print('Screenshots and synthetic backup:',out,flush=True)
    browser.close()
finally:
 server.shutdown()
