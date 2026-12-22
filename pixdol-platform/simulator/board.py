"""HTTP board reference client. Does not alter physical devices."""
import argparse, json, os, time, requests

def send(base, device, secret, event, **payload):
    r = requests.post(base+'/device-api/pixdol/'+device+'/events',
                      headers={'X-Device-Key':secret},json=dict(event=event,**payload),timeout=10)
    if not r.ok: raise RuntimeError(r.text)
    return r.json()

if __name__ == '__main__':
    p=argparse.ArgumentParser()
    p.add_argument('device')
    p.add_argument('--url',default='http://127.0.0.1:18620')
    p.add_argument('--action',choices=['watch','START','END','FAULT','RECOVER'],default='watch')
    p.add_argument('--fault',default='测试故障')
    args=p.parse_args()
    conn=(args.url,args.device,os.environ['DEVICE_KEY'])
    last=None
    while True:
        snapshot=send(*conn,'HEARTBEAT',state=last or 'LOCK')
        desired=snapshot['desired']
        if snapshot['command']:
            send(*conn,'ACK',command=snapshot['command']['id'])
        if last!=desired:
            print(json.dumps(snapshot,ensure_ascii=False),flush=True)
        last=desired
        if args.action!='watch':
            print(send(*conn,args.action,order=snapshot['active'].get('id',''),fault=args.fault))
            break
        time.sleep(3)
