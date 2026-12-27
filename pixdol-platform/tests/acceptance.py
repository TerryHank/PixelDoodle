"""Run only on a local test instance with PIXDOL_DEMO=true."""
import argparse, requests, secrets, time, pathlib, json, io, zipfile, concurrent.futures as cf
from urllib.parse import urlparse

p=argparse.ArgumentParser()
p.add_argument('--url',default='http://127.0.0.1:18620')
p.add_argument('--seed',action='store_true')
p.add_argument('--timeout-test',action='store_true')
args=p.parse_args()
base=args.url
assert urlparse(base).hostname in ('127.0.0.1','localhost')
prefix='/admin-api/pixdol'
def call(path,body=None,token=None,method=None,expected=200,**opts):
    headers=opts.pop('headers',{})
    if token:headers['Authorization']='Bearer '+token
    r=requests.request(method or ('POST' if body is not None else 'GET'),base+path,json=body,headers=headers,timeout=30,**opts)
    assert r.status_code==expected,(r.status_code,path,r.text[:500])
    if expected!=200:return
    if 'json' in r.headers.get('content-type',''):return r.json()
    return r.content
def admin(path,body=None,token=None,**opts):
    return call(prefix+path,body,token or hq,**opts)
def login(name):
    return call(prefix+'/login',{'login':name,'password':'PixDol-demo'})['token']
assert call(prefix+'/info')['demo']
hq=login('admin')
suffix='demo' if args.seed else secrets.token_hex(3)
a=admin('/agents',dict(name='华东合作方',wx='WX-T',ali='ALI-T'))['id']
def shop(name,loginId,collector,price,i):
    s=admin('/stores',dict(name=name,login=loginId,password='PixDol-demo',price=price,wx='WX-'+loginId,ali='ALI-'+loginId))['id']
    admin('/profit-rules',dict(store_id=s,hq_bp=2000,shop_bp=7000,agent_bp=1000,agent_id=a,collector=collector))
    devices=admin('/devices/bind',dict(store_id=s,serials=','.join('PD-'+suffix+'-'+str(i*10+n) for n in range(1,5)),deposit=20000))
    return s,login(loginId),devices
s,t,devices=shop('杭州 · 湖滨店','west'+suffix,'STORE',1990,1)
s2,t2,other=shop('上海 · 静安店','east'+suffix,'HQ',2990,2)
assert len(admin('/devices',token=t))==4
admin('/devices?store='+s2,token=t,expected=403)
admin('/stores/'+s2,dict(price=1),t,method='PATCH',expected=403)
admin('/agents',token=t,expected=403)
admin('/stores/'+s,dict(price=1991),t,method='PATCH')
print('PASS tenant isolation & store pricing')
def event(d,kind,expected=200,**fields):
    return call('/device-api/pixdol/'+d['id']+'/events',dict(event=kind,**fields),headers={'X-Device-Key':d['secret']},expected=expected)
def new(d,ch='WX',scene='FIXED'):
    key=secrets.token_hex(32)
    data=dict(code=d['url'].split('/')[-1],channel=ch,scene=scene,key=key)
    order=call('/app-api/pixdol/orders',data)['id']
    assert order==call('/app-api/pixdol/orders',data)['id']
    return order,key
def pay(o):
    admin('/orders/'+o+'/simulate-payment',{})
def status(o):
    return admin('/orders/'+o)['order']
def wait(o,state):
    for i in range(60):
        row=status(o)
        if state in (row['stage'],row['settlement']):return row
        time.sleep(.5)
    raise AssertionError((o,state,row))
for d in devices+other:event(d,'HEARTBEAT')
def shop_report():
    return admin('/reports?dashboard=1', token=t)

assert shop_report()['total'].get('net', 0) == 0
report_url = base + prefix + '/reports?dashboard=1'
initial = requests.get(report_url, headers={'Authorization': 'Bearer ' + t}, timeout=10)
initial.raise_for_status()
conditional = {'Authorization': 'Bearer ' + t, 'If-None-Match': initial.headers['ETag']}
assert requests.get(report_url, headers=conditional, timeout=10).status_code == 304
assert requests.get(report_url + '&store=' + s2, headers=conditional, timeout=10).status_code == 403
assert requests.get(report_url, headers={'If-None-Match': initial.headers['ETag']}, timeout=10).status_code == 401
for i,d in enumerate(devices[:2]+other[:2]):
    for scene in ('FIXED','DYNAMIC'):
        o,key=new(d,['WX','ALI'][i%2],scene)
        assert event(d,'HEARTBEAT')['desired']=='LOCK'
        event(d,'START',400,order=o)
        pay(o);pay(o)
        if i == 0 and scene == 'FIXED':
            assert requests.get(report_url, headers=conditional, timeout=10).status_code == 200
            assert shop_report()['total']['net'] == 1991
        snapshot=event(d,'HEARTBEAT')
        assert snapshot['desired']=='UNLOCK'
        event(d,'ACK',command=snapshot['command']['id'])
        event(d,'START',order=o);event(d,'START',order=o)
        if i == 0 and scene == 'FIXED':
            initial = shop_report()['usage'][-1]['minutes']
            time.sleep(1.2)
            assert shop_report()['usage'][-1]['minutes'] > initial
        event(d,'END',order=o);event(d,'END',order=o)
        assert event(d,'HEARTBEAT')['desired']=='LOCK'
        row=wait(o,'SETTLED')
        if i == 0 and scene == 'FIXED':
            assert shop_report()['total']['SETTLED'] == 1991
            assert admin('/reports?dashboard=1',token=t2)['total'].get('orders',0) == 0
        assert row['amount']==sum(row[k] for k in ('shop_amt','hq_amt','agent_amt'))
        assert row['amount']==(1991 if i<2 else 2990)
        assert len(admin('/finance?order='+o))==1
        admin('/orders/'+o,token=t2 if i<2 else t,expected=400)
print('PASS 8 payment combinations, unpaid, ACK, start, finish, split, duplicates')
admin('/finance/'+o+'/refund',dict(reason='售后退款'))
wait(o,'REFUNDED')
assert sum(r['total'] for r in admin('/finance?order='+o))==0
print('PASS refund & reversal')
b=devices[2]
orders=[new(b)[0] for _ in range(2)]
with cf.ThreadPoolExecutor(2) as pool:list(pool.map(pay,orders))
active=event(b,'HEARTBEAT')['active']['id']
wait(next(v for v in orders if v!=active),'REFUNDED')
admin('/devices/'+b['id']+'/permission',{'authority':'LOCKED'})
wait(active,'REFUNDED')
admin('/devices/'+b['id']+'/permission',{'authority':'ENABLED'})
print('PASS concurrent payments & permission revocation')
if args.timeout_test:
    old,_=new(b)
    pay(old)
    wait(old,'REFUNDED')
    event(b,'START',400,order=old)
    assert event(b,'HEARTBEAT')['desired']=='LOCK'
    print('PASS unused expiry and late start')
assert shop_report()['health']['faults'] == 0
event(devices[3],'FAULT',fault='测试灯珠异常')
assert shop_report()['health']['faults'] == 1
assert any(x['kind']=='FAULT' for x in admin('/alerts',token=t))
event(devices[3],'RECOVER')
assert shop_report()['health']['faults'] == 0
headers={'X-Order-Key':key}
art='/app-api/pixdol/artworks'
upload=dict(order=o,title='拼豆兔',progress=65,baseVersion=0)
blob=b'{"width":2,"colors":["red","blue"]}'
asset=call(art+'/rabbit',method='POST',headers=headers,data=upload,files={'file':('rabbit.json',blob)})
call(art+'/rabbit',method='POST',headers=headers,data=upload,files={'file':('rabbit.json',blob)},expected=400)
assert call(art+'/'+asset['id']+'?order='+o,headers=headers)==blob
call(art+'?order='+o,headers={'X-Order-Key':'wrong'},expected=403)
assert call(art+'?order='+o,headers=headers)[0]['synced']
print('PASS fault alerts, artwork backup, version conflict & read ACL')
csv=admin('/reports/export?format=csv',token=t)
xlsx=admin('/reports/export?format=xlsx',token=t)
assert s2.encode() not in csv and s.encode() in csv
assert zipfile.is_zipfile(io.BytesIO(xlsx))
summary=admin('/reports',token=t)
assert summary['total']['net']==4*1991
assert summary['total']['net']==sum(summary['total'][k] for k in ['hq','shop','agent','fee'])
print('PASS Excel/CSV & ledger conservation')
for session, store_id in ((t, s), (t2, s2)):
    dashboard = admin('/reports?dashboard=1', token=session)
    regular = admin('/reports', token=session)
    ledger = admin('/finance', token=session)
    assert all(dashboard[key] == value for key, value in regular.items())
    assert sum(dashboard['channels'].values()) == regular['total']['orders']
    assert len(dashboard['recent']) == min(5, len(ledger))
    assert all(row['order_id'] in {item['order_id'] for item in ledger} for row in dashboard['recent'])
    assert all('trade_no' not in row and 'agent_id' not in row for row in dashboard['recent'])
    assert {point['id'] for point in dashboard['entries']} == {line['id'] for line in ledger}
    foreign_store = s2 if store_id == s else s
    admin('/reports?dashboard=1&store=' + foreign_store, token=session, expected=403)
print('PASS scoped dashboard, chart values, channel totals and cross-store access')
if args.seed:
    pathlib.Path('.local/boards.json').write_text(json.dumps(devices+other,ensure_ascii=False),encoding='utf8')
else:
    admin('/stores/'+s,dict(state='CLOSED'),method='PATCH')
    admin('/stores',token=t,expected=401)
    print('PASS closed account session invalidation')
print('ACCEPTANCE OK')
