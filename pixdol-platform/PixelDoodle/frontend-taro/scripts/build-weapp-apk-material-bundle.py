import json
import shutil
from pathlib import Path

from PIL import Image

ROOT = Path(__file__).resolve().parents[2]
manifest_path = ROOT / 'data' / 'external-materials' / 'pixdotdot-apk' / 'manifest.json'
source_images = ROOT / 'perler-beads' / 'data' / 'gallery' / 'assets' / 'pixdotdot-apk'
asset_root = ROOT / 'frontend-taro' / 'src' / 'assets' / 'apk-materials'
output = ROOT / 'frontend-taro' / 'src' / 'generated' / 'apk-material-gallery.ts'
# Keep a compact offline safety net for the WeChat 2 MiB source-package limit.
# The complete gallery is served by the online API when available.
bundle_size = 12

manifest = json.loads(manifest_path.read_text(encoding='utf-8'))
all_records = manifest['records']
# 29x29 and 104x74 are display/crop presets backed by the 32x32 and 104x104
# board families in the APK archive.
required_dimensions = {(32, 32), (52, 52), (78, 78), (104, 104)}
records = []
selected_ids = set()
for required in required_dimensions:
    match = next(
        (
            record for record in all_records
            if int((record.get('original') or {}).get('boardWidth', record.get('width', 0))) == required[0]
            and int((record.get('original') or {}).get('boardHeight', record.get('height', 0))) == required[1]
            and record.get('id') not in selected_ids
        ),
        None,
    )
    if match is not None:
        records.append(match)
        selected_ids.add(match.get('id'))
for record in all_records:
    if len(records) >= bundle_size:
        break
    if record.get('id') not in selected_ids:
        records.append(record)
        selected_ids.add(record.get('id'))
if asset_root.exists():
    shutil.rmtree(asset_root)
asset_root.mkdir(parents=True, exist_ok=True)

imports = []
works = []
for index, record in enumerate(records):
    source_id = int(record['sourceId'])
    image_name = f'{source_id}.png'
    source = source_images / f"{record['id']}.png"
    destination = asset_root / image_name
    with Image.open(source) as image:
        image.convert('RGBA').save(destination, format='PNG', optimize=True, compress_level=9)

    import_name = f'material{source_id}'
    imports.append(f"import {import_name} from '@/assets/apk-materials/{image_name}'")
    tags = [str(tag).strip() for tag in record.get('tags', []) if str(tag).strip()]
    original = record.get('original') or {}
    work = {
        'v': 2,
        'access': 'public',
        'id': source_id,
        'title': record['title'],
        'width': int(record['width']),
        'height': int(record['height']),
        'palette': [],
        'keys': [],
        'grid': '',
        'createdAt': record['createdAt'],
        'source': 'pixdotdot-apk',
        'category': 'PixDotDot',
        'tags': tags,
        'original': {
            'appId': original.get('appId', 162),
            'bindTime': original.get('bindTime'),
            'categoryId': original.get('categoryId'),
            'categoryName': original.get('categoryName', 'PixDotDot'),
            'fileId': source_id,
            'format': 'png',
            'label': original.get('label', 'ALL'),
            'sort': original.get('sort', 0),
            'type': original.get('type', '图片'),
            'uploadTime': original.get('uploadTime'),
            'boardWidth': original.get('boardWidth', int(record['width'])),
            'boardHeight': original.get('boardHeight', int(record['height'])),
            'imageWidth': int(record['width']),
            'imageHeight': int(record['height'])
        },
        'imageUrl': import_name
    }
    works.append(work)

json_text = json.dumps({
    'schemaVersion': 2,
    'archiveTotal': len(manifest['records']),
    'bundledTotal': len(works),
    'source': 'PixDotDot APK 云素材接口',
    'sourceReference': '.codex-artifacts/apk-analysis-f691f7fecf294599/整理版',
    'works': works
}, ensure_ascii=False, separators=(',', ':'))
for work in works:
    json_text = json_text.replace(
        f'"imageUrl":"material{work["id"]}"',
        f'"imageUrl":material{work["id"]}'
    )
output.write_text('\n'.join(imports) + f"\n\nexport const APK_MATERIAL_GALLERY = {json_text}\n", encoding='utf-8')
print(json.dumps({
    'bundledTotal': len(works),
    'assetsBytes': sum(path.stat().st_size for path in asset_root.glob('*.png')),
    'outputBytes': output.stat().st_size
}))
