"""Assemble a reproducible local delivery without runtime data or merchant credentials."""
from pathlib import Path
import os,zipfile,hashlib,sys
root=Path(__file__).resolve().parents[1]
integrated='--integrated' in sys.argv[1:]
target=Path(next((v for v in sys.argv[1:] if v!='--integrated'),root/'outputs'))
target.mkdir(exist_ok=True,parents=True)
dest=target/('PixDol-PixelDoodle-Integrated.zip' if integrated else 'PixDol-Platform-V2.1.zip')
source=root/'backend/yudao-module-pixdol/target/pixdol-run.jar'
assert source.stat().st_size>10_000_000
with zipfile.ZipFile(dest,'w',compression=zipfile.ZIP_DEFLATED,compresslevel=3) as z:
    modules=['backend','admin','deploy','simulator','database','docs','tests']
    if integrated:
        modules += ['studio','PixelDoodle']
    for folder in modules:
        for base,dirs,files in os.walk(root/folder):
            dirs[:]=[d for d in dirs if d not in ('.git','node_modules','target','.rust-anything','__pycache__','secrets','bills','.idea','.vite','.swc','.local','.pytest_cache','.ruff_cache','venv')]
            for name in files:
                if name in ('.env','.flattened-pom.xml') or name.endswith(('.log','.pem','.key','.p12','.db','.pyc')): continue
                p=Path(base)/name
                if name=='lab.json' or name.startswith('.env.priv') or name=='.env.local':continue
                if p.is_symlink():continue
                z.write(p,p.relative_to(root).as_posix())
    for f in ['.dockerignore','.gitignore','build.ps1','start-demo.ps1','README.md']:
        z.write(root/f,f)
    if integrated:
        z.write(root/'PixelDoodle/data/gallery.db','PixelDoodle/data/gallery.db',compress_type=zipfile.ZIP_STORED)
        assert 'PixelDoodle/frontend-taro/dist-store/index.html' in z.namelist()
    # Preserve Rust Anything's previous test counts without shipping its scratch classes.
    baseline=root/'backend/yudao-module-pixdol/rust/usage-rs/.rust-anything/tests.json'
    if baseline.is_file():
        z.write(baseline,baseline.relative_to(root).as_posix())
    z.write(source,source.relative_to(root).as_posix(),compress_type=zipfile.ZIP_STORED)
with zipfile.ZipFile(dest) as z:
    assert z.testzip() is None
    assert 'backend/.mvn/wrapper/maven-wrapper.properties' in z.namelist()
    assert not any('deploy/secrets/' in n or n.startswith('.local/') for n in z.namelist())
    print('archive entries',len(z.namelist()))
with dest.open('rb') as f:
    digest=hashlib.file_digest(f,'sha256').hexdigest()
dest.with_suffix('.zip.sha256').write_text(digest+'  '+dest.name+'\n')
print(dest,dest.stat().st_size,digest)
