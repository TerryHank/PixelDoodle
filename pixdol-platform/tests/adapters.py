"""Offline MQTT broker + S3 protocol test double + Redis test server."""
import asyncio, threading, queue, tempfile, os, time, pathlib, subprocess, requests, json
from amqtt.broker import Broker
import paho.mqtt.client as mqtt
import boto3
from moto.server import ThreadedMotoServer
from fakeredis import TcpFakeServer
import redis
ready=threading.Event()
finish=threading.Event()
async def broker():
    b=Broker({'listeners':{'default':{'type':'tcp','bind':'127.0.0.1:21883'}},'plugins':{'amqtt.plugins.authentication.AnonymousAuthPlugin':{'allow_anonymous':True}}})
    await b.start()
    ready.set()
    while not finish.is_set():await asyncio.sleep(.2)
    await b.shutdown()
thread=threading.Thread(target=lambda:asyncio.run(broker()),daemon=True)
thread.start()
assert ready.wait(10)
server=ThreadedMotoServer(ip_address='127.0.0.1',port=21901,verbose=False)
server.start()
endpoint='http://127.0.0.1:21901'
s3=boto3.client('s3',region_name='us-east-1',endpoint_url=endpoint,aws_access_key_id='localkey',aws_secret_access_key='localsecret')
s3.create_bucket(Bucket='pixdol')
cache=TcpFakeServer(('127.0.0.1',26379),server_type='redis')
cache.daemon_threads=True
threading.Thread(target=cache.serve_forever,daemon=True).start()
url='http://127.0.0.1:18624'
def post(path,body,token=''):
    res=requests.post(url+path,json=body,headers={'Authorization':'Bearer '+token},timeout=10)
    assert res.ok,(res.status_code,res.text[:200])
    if res.content:return res.json()
with tempfile.TemporaryDirectory(dir=os.environ.get('PIXDOL_TEST_TMP')) as td,open('.local/adapter-service.log','w') as logfile:
    env={**os.environ,'PORT':'18624','PIXDOL_DEMO':'true','DB_URL':'jdbc:h2:mem:adapters;MODE=MySQL;DATABASE_TO_LOWER=TRUE;DB_CLOSE_DELAY=-1','BIND_ADDRESS':'127.0.0.1','ADMIN_PASSWORD':'PixDol-demo','PUBLIC_URL':url,'MQTT_URL':'tcp://127.0.0.1:21883','S3_ENDPOINT':endpoint,'S3_KEY':'localkey','S3_SECRET':'localsecret','S3_BUCKET':'pixdol','ART_ROOT':td,'REDIS_ENABLED':'true','SPRING_DATA_REDIS_HOST':'127.0.0.1','SPRING_DATA_REDIS_PORT':'26379'}
    import shutil
    jar=shutil.copyfile('backend/yudao-module-pixdol/target/pixdol-run.jar',pathlib.Path(td)/'qa.jar')
    proc=subprocess.Popen([os.environ.get('PIXDOL_JAVA', 'java'),'-Xmx384m','-jar',str(jar)],env=env,stdout=logfile,stderr=logfile)
    try:
        for _ in range(90):
            time.sleep(1)
            assert proc.poll() is None
            try:
                if requests.get(url+'/admin-api/pixdol/info').json()['demo']:break
            except requests.RequestException:pass
        time.sleep(2)
        prefix='/admin-api/pixdol'
        token=post(prefix+'/login',dict(login='admin',password='PixDol-demo'))['token']
        def admin(path,b):return post(prefix+path,b,token)
        s=admin('/stores',dict(login='board-a',name='测试',price=500,password='demo'))['id']
        admin('/profit-rules',dict(store_id=s,collector='HQ',hq_bp=7000,shop_bp=3000))
        d=admin('/devices/bind',dict(store_id=s,serials='BOARD-A'))[0]
        messages=queue.Queue()
        client=mqtt.Client(mqtt.CallbackAPIVersion.VERSION2)
        client.on_message=lambda c,u,m:messages.put((m.topic,json.loads(m.payload)))
        client.connect('127.0.0.1',21883)
        topic='/sys/pixdol/BOARD-A/thing/'
        client.subscribe(topic+'service/invoke',qos=1)
        client.subscribe(topic+'event/post_reply',qos=1)
        client.loop_start()
        def receive(kind):
            for _ in range(8):
                name,body=messages.get(timeout=12)
                if name==topic+kind:return body
            raise AssertionError('missing '+kind)
        def event(kind,**kw):
            body=dict(secret=d['secret'],event=kind,**kw)
            client.publish(topic+'event/post',json.dumps(body),qos=1).wait_for_publish(5)
            return receive('event/post_reply')
        assert event('HEARTBEAT',state='LOCK')['desired']=='LOCK'
        key=os.urandom(32).hex()
        o=post('/app-api/pixdol/orders',dict(channel='WX',scene='FIXED',key=key,code=d['url'].split('/')[-1]))['id']
        admin('/orders/'+o+'/simulate-payment',{})
        cmd=receive('service/invoke')['params']
        assert cmd['action_name']=='UNLOCK'
        event('ACK',command=cmd['id'])
        assert event('START',order=o)['desired']=='RUNNING'
        assert event('END',order=o)['desired']=='LOCK'
        print('MQTT PASS')
        client.disconnect()
        client.loop_stop()
        path=url+'/app-api/pixdol/artworks/'
        headers={'X-Order-Key':key}
        blob=b'{"color":"#FF3366","width":3}'
        result=requests.post(path+'w1',headers=headers,data=dict(order=o,title='check',progress=60,baseVersion=0),files={'file':('test.json',blob)}).json()
        file=s+'/'+result['id']+'.bin'
        assert s3.get_object(Bucket='pixdol',Key=file)['Body'].read()==blob
        local=pathlib.Path(td)/file
        local.unlink()
        assert requests.get(path+result['id'],headers=headers,params={'order':o}).content==blob
        assert local.read_bytes()==blob
        print('S3 UPLOAD & RESTORE PASS')
        rc=redis.Redis(host='127.0.0.1',port=26379,socket_timeout=3)
        for _ in range(15):
            if rc.get('pixdol:'+s+':device:BOARD-A'):break
            time.sleep(1)
        assert rc.get('pixdol:'+s+':device:BOARD-A')
        rc.close()
        print('REDIS PASS')
    finally:
        proc.terminate();proc.wait(timeout=30)
        finish.set()
        server.stop()
        cache.shutdown()
        cache.server_close()
        thread.join(timeout=10)
        print('ADAPTER SERVICES CLOSED')
