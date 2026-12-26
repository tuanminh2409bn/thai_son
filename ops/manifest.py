from pathlib import Path
from hashlib import sha256
files={Path(n) for n in ['firebase.json','firestore.rules','model.mjs','TIEP_TUC.md','mobile/lib/photo_editor.dart','mobile/test/editor_test.dart']}
for line in Path('../r2-01/SHA256').read_text().splitlines():
    name=line[66:]
    if name.startswith('mobile/'):
        files.add(Path(name))
for d in ['ops','public','proof','preview','cloud','logs']:
    for file in Path(d).rglob('*'):
        if any(n in file.parts for n in ['node_modules','.firebase','__pycache__']) or file.name.startswith('.') or file.name in ('emulator','secret','red','firebase-debug.log'):continue
        if file.is_file():files.add(file)
assert all(f.is_file() for f in files)
Path('SHA256').write_text(''.join(f'{sha256(f.read_bytes()).hexdigest()}  {f}\n' for f in sorted(files)))
print(len(files))
