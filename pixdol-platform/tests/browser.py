from playwright.sync_api import sync_playwright
from pathlib import Path
import sys
base=sys.argv[1] if len(sys.argv)>1 else 'http://127.0.0.1:18621'
out=Path('.local/screens');out.mkdir(exist_ok=True,parents=True)
with sync_playwright() as w:
    b=w.chromium.launch(headless=True)
    page=b.new_page(viewport={'width':1440,'height':960})
    errors=[]
    dashboard_requests=[]
    def watch_dashboard(request):
        path=request.url.split('?',1)[0]
        if path.endswith(('/admin-api/pixdol/reports','/admin-api/pixdol/finance')):
            dashboard_requests.append(request.url)
    page.on('request',watch_dashboard)
    page.on('pageerror',lambda error: errors.append(str(error)))
    page.on('console',lambda msg: print(msg.text[:180]) if msg.type=='error' else None)
    page.on('response',lambda res: print('HTTP',res.status,res.url[:96]) if res.status>=400 else None)
    page.set_default_timeout(18000)
    try:
        page.goto(base,wait_until='networkidle',timeout=90000)
        page.wait_for_selector('input[type=password]')
        page.screenshot(path=out/'login.png')
        page.locator('input[type=password]').fill('PixDol-demo')
        page.locator('button.submit').click()
        page.wait_for_selector('.metric')
        page.get_by_text('实时同步',exact=True).wait_for()
        page.wait_for_function("document.querySelectorAll('canvas').length>=2")
        page.wait_for_timeout(1800)
        assert dashboard_requests and all('/reports?' in url and 'dashboard=1' in url for url in dashboard_requests),dashboard_requests
        print('PASS dashboard data without a separate ledger download')
        page.remove_listener('request', watch_dashboard)
        page.screenshot(path=out/'home.png')
        print('Dashboard', page.locator('.metric').all_inner_texts())
        for i,title in enumerate(['门店管理','设备管理','订单流水','收益账本','分润方案','代理管理','运营报表','撤回记录','预警中心']):
            page.locator('aside button').filter(has_text=title).click()
            page.wait_for_timeout(600)
            if title!='运营报表':
                print(title,page.locator('.toolbar').inner_text())
            if i==0:
                page.get_by_text('售价',exact=True).first.click()
                page.get_by_role('button',name='关闭',exact=True).last.click()
                page.wait_for_timeout(400)
            if i==1:
                page.screenshot(path=out/'devices.png')
                page.get_by_text('贴码',exact=True).first.click()
                page.wait_for_selector('.print img')
                page.get_by_role('button',name='关闭',exact=True).last.click()
            if i==2:
                page.get_by_text('详情',exact=True).first.click()
                page.wait_for_selector('.el-timeline')
                page.get_by_role('button',name='关闭',exact=True).last.click()
            if i==3:
                with page.expect_download() as dl:page.get_by_text('Excel',exact=True).click()
                assert dl.value.path().stat().st_size>1000
        page.get_by_label('退出登录').click()
        page.wait_for_selector('input[type=password]')
        page.locator('input').first.fill('westdemo')
        page.locator('input[type=password]').fill('PixDol-demo')
        page.locator('button.submit').click()
        page.wait_for_selector('.metric')
        assert page.locator('aside').get_by_text('代理管理').count()==0
        page.set_viewport_size({'width':390,'height':844})
        page.wait_for_timeout(600)
        page.screenshot(path=out/'mobile.png',full_page=True)
        assert not errors,errors
        print('BROWSER PASS')
    finally:
        if errors:print('Browser errors',errors[:5])
        page.screenshot(path=out/'last.png')
        b.close()
