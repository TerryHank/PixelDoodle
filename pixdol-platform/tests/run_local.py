"""Start a disposable loopback-only test server. Never reuses the operator's database."""
import os,pathlib,tempfile,time,requests,subprocess,sys
root=pathlib.Path(__file__).resolve().parent.parent
jar=root/'backend/yudao-module-pixdol/target/pixdol-run.jar'
port=18622
url=f'http://127.0.0.1:{port}'
os.chdir(root)
with tempfile.TemporaryDirectory(dir=os.environ.get('PIXDOL_TEST_TMP')) as tmp:
    env={**os.environ,'PIXDOL_DEMO':'true','DB_URL':'jdbc:h2:mem:accept;MODE=MySQL;DATABASE_TO_LOWER=TRUE;DB_CLOSE_DELAY=-1',
        'PORT':str(port),'BIND_ADDRESS':'127.0.0.1','ART_ROOT':tmp,'START_WINDOW_SECONDS':'5','PUBLIC_URL':url,'ADMIN_PASSWORD':'PixDol-demo',
        'MQTT_URL':'','S3_ENDPOINT':'','TD_URL':'','REDIS_ENABLED':'false'}
    with open(root/'.local/testserver.log','w',encoding='utf8') as log:
        app=subprocess.Popen([os.environ.get('PIXDOL_JAVA', 'java'),'-Xmx384m','-jar',str(jar)],env=env,stdout=log,stderr=log)
        try:
            for _ in range(100):
                time.sleep(1)
                if app.poll() is not None:raise RuntimeError('Test server failed. See .local/testserver.log')
                try:
                    if requests.get(url+'/admin-api/pixdol/info',timeout=1).json()['demo']:break
                except requests.RequestException: pass
            else:raise TimeoutError('Local start timed out')
            time.sleep(1)
            subprocess.run([sys.executable,'-u','tests/acceptance.py','--timeout-test','--url',url],check=True)
        finally:
            app.terminate()
            app.wait(timeout=30)
