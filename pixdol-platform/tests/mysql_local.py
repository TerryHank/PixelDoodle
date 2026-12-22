"""Isolated MySQL 8 acceptance using an official portable distribution and one-time credentials."""
from pathlib import Path
import os, secrets, subprocess, socket, time, requests, sys
root=Path(__file__).resolve().parent.parent
os.chdir(root)
mysql=Path(os.environ['MYSQL_HOME'])
data=Path(os.environ['PIXDOL_TEST_TMP'])/('mysql-'+secrets.token_hex(4))
data.mkdir()
init=data/'init.sql'
password=secrets.token_hex(24)
dbport=23367
appport=18623
url=f'http://127.0.0.1:{appport}'
def available(port):
    with socket.socket() as s:
        s.settimeout(.5)
        return s.connect_ex(('127.0.0.1',port))==0
assert not available(dbport) and not available(appport)
server=[str(mysql/'bin/mysqld.exe'),'--no-defaults',f'--basedir={mysql.as_posix()}',f'--datadir={data.as_posix()}/database','--innodb-buffer-pool-size=64M','--console']
init.write_text("ALTER USER 'root'@'localhost' IDENTIFIED BY '"+password+"';\nCREATE DATABASE pixdol CHARACTER SET utf8mb4;\nCREATE USER 'pd'@'127.0.0.1' IDENTIFIED BY '"+password+"';\nGRANT ALL ON pixdol.* TO 'pd'@'127.0.0.1';\n")
print('Test directory',data,flush=True)
with open(data/'database.log','w') as log,open(data/'backend.log','w') as output:
    subprocess.run(server+['--initialize-insecure'],stdout=log,stderr=log,check=True)
    db=subprocess.Popen(server+[f'--init-file={init.as_posix()}',f'--port={dbport}','--bind-address=127.0.0.1','--mysqlx=OFF'],stdout=log,stderr=log)
    app=None
    try:
        for _ in range(100):
            if available(dbport):break
            if db.poll()!=None:raise RuntimeError('MySQL init failed')
            time.sleep(.5)
        time.sleep(1)
        init.unlink(missing_ok=True)
        env={**os.environ,'PIXDOL_DEMO':'true','PORT':str(appport),'PUBLIC_URL':url,'DB_USER':'pd','DB_PASSWORD':password,
            'DB_URL':f'jdbc:mysql://127.0.0.1:{dbport}/pixdol?useSSL=false&serverTimezone=Asia/Shanghai&allowPublicKeyRetrieval=true&useUnicode=true&characterEncoding=UTF-8',
            'ART_ROOT':str(data/'art'),'START_WINDOW_SECONDS':'5','ADMIN_PASSWORD':'PixDol-demo','BIND_ADDRESS':'127.0.0.1'}
        def boot():
            proc=subprocess.Popen([os.environ.get('PIXDOL_JAVA', 'java'),'-Xmx384m','-jar','backend/yudao-module-pixdol/target/pixdol-run.jar'],env=env,stdout=output,stderr=output)
            for _ in range(90):
                time.sleep(1)
                if proc.poll() is not None:raise RuntimeError('See backend.log')
                try:
                    if requests.get(url+'/admin-api/pixdol/info',timeout=2).json()['demo']:
                        time.sleep(1);return proc
                except requests.RequestException:pass
            proc.terminate()
            raise TimeoutError()
        app=boot()
        assert 'PixDol' in requests.get(url,timeout=10).text
        subprocess.run([sys.executable,'-u','tests/acceptance.py','--timeout-test','--url',url],check=True)
        first=app.pid
        app.terminate();app.wait(timeout=30)
        assert not available(appport), 'server did not exit'
        app=boot()
        assert first!=app.pid
        print('Restarted',first,'->',app.pid,flush=True)
        credentials={'login':'admin','password':'PixDol-demo'}
        token=requests.post(url+'/admin-api/pixdol/login',json=credentials,timeout=10).json()['token']
        assert len(requests.get(url+'/admin-api/pixdol/orders',headers={'Authorization':'Bearer '+token},timeout=10).json())==11
        print('MYSQL RESTART PASS')
    finally:
        if app and app.poll() is None:app.terminate();app.wait(timeout=30)
        if db.poll() is None:
            subprocess.run([str(mysql/'bin/mysqladmin.exe'),'--no-defaults','--host=127.0.0.1',f'--port={dbport}','--user=root','shutdown'],env={**os.environ,'MYSQL_PWD':password},timeout=40)
            if db.poll() is None:db.terminate()
        init.unlink(missing_ok=True)
