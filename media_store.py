"""Content-addressed attachments and verified, independent notebook snapshots."""
import contextlib
import gzip
import hashlib
import json
import os
import re
import shutil
import sqlite3

CHUNK = 512 * 1024
EXTENSIONS = {
    'image/png':'png', 'image/jpeg':'jpg', 'image/webp':'webp', 'image/gif':'gif',
    'image/avif':'avif', 'image/heic':'heic', 'image/svg+xml':'svg', 'image/bmp':'bmp',
    'video/mp4':'mp4', 'video/webm':'webm', 'video/ogg':'ogv', 'video/quicktime':'mov',
    'video/x-matroska':'mkv', 'video/x-msvideo':'avi', 'video/mpeg':'mpeg',
    'audio/mpeg':'mp3', 'audio/wav':'wav', 'audio/ogg':'ogg', 'audio/mp4':'m4a',
    'audio/aac':'aac', 'audio/flac':'flac', 'audio/webm':'webm',
    'application/pdf':'pdf', 'application/zip':'zip', 'text/plain':'txt',
    'text/csv':'csv', 'text/markdown':'md', 'application/json':'json',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document':'docx',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet':'xlsx',
    'application/vnd.openxmlformats-officedocument.presentationml.presentation':'pptx',
}
FOLDERS = ('images', 'videos', 'files', 'uploads', 'backups')


def prepare(root):
    for name in FOLDERS:
        folder = root / name
        if folder.is_symlink():
            raise ValueError('Unexpected linked storage directory')
        folder.mkdir(mode=0o700, exist_ok=True)


def relative(key, mime):
    category = {'image':'images', 'video':'videos'}.get(mime.partition('/')[0], 'files')
    return category + '/' + key + '.' + EXTENSIONS.get(mime, 'bin')


def location(root, key, path):
    if not re.fullmatch('[a-f0-9]{64}', key) or not isinstance(path, str) or not re.fullmatch(
            r'(images|videos|files)/' + key + r'\.[a-z0-9]{1,12}', path):
        raise ValueError('Invalid attachment path')
    file = root / path
    if file.parent.is_symlink() or file.is_symlink():
        raise ValueError('Unexpected linked attachment')
    return file


def sync_dir(folder):
    if os.name == 'posix':
        fd = os.open(folder, os.O_RDONLY)
        try:
            os.fsync(fd)
        finally:
            os.close(fd)


def checksum(file):
    digest = hashlib.sha256()
    with file.open('rb') as stream:
        for block in iter(lambda: stream.read(CHUNK), b''):
            digest.update(block)
    return digest.hexdigest()


def verify(file, key, size):
    if not file.is_file() or file.stat().st_size != size or checksum(file) != key:
        raise ValueError('Attachment checksum or size mismatch')


def install(source, dest, key, size):
    """Link only completed, fsynced uploads. An interrupted commit can be retried."""
    if source.stat().st_size != size:
        raise ValueError('Unexpected upload size')
    try:
        os.link(source, dest)
    except FileExistsError:
        verify(dest, key, size)
    sync_dir(dest.parent)


def references(data):
    if isinstance(data, dict):
        if isinstance(data.get('asset'), str):
            yield data
        for child in data.values():
            yield from references(child)
    elif isinstance(data, list):
        for child in data:
            yield from references(child)


def copy_parts(source, target):
    if source.is_symlink():
        raise ValueError('Unexpected linked upload directory')
    count = 0
    for path in source.glob('*.part'):
        if path.is_symlink() or not path.is_file() or not re.fullmatch(r'[a-f0-9]{64}\.part', path.name):
            raise ValueError('Invalid partial upload')
        dest = target / path.name
        before = path.stat()
        shutil.copy2(path, dest)
        if checksum(path) != checksum(dest) or before.st_mtime_ns != path.stat().st_mtime_ns:
            raise ValueError('Upload changed while copying. Retry when idle.')
        count += 1
    return count


def extract(db, key, size, dest):
    with dest.open('xb') as out:
        rows = db.execute('SELECT n,content FROM chunks WHERE id=? ORDER BY n', (key,))
        for expected, (index, block) in enumerate(rows):
            if expected != index or not block:
                raise ValueError('Invalid chunk sequence')
            out.write(block)
        out.flush()
        os.fsync(out.fileno())
    verify(dest, key, size)


def snapshot(database, output, *, parts=False, reserve=0):
    """Copy into a fresh destination. Convert legacy blobs only on this copy."""
    if output.exists() or output.is_symlink() or database.is_symlink() or not database.is_file():
        raise ValueError('Expected an existing source and an unused output path')
    root = output.parent
    if root.resolve() == database.parent.resolve():
        raise ValueError('Use a separate destination directory')
    for name in FOLDERS:
        if (root / name).exists() or (root / name).is_symlink():
            raise ValueError('Destination storage directories must be new')
    prepare(root)
    with contextlib.closing(sqlite3.connect(database.resolve().as_uri()+'?mode=ro', uri=True)) as src:
        tables = {r[0] for r in src.execute("SELECT name FROM sqlite_master WHERE type='table'")}
        if not {'versions', 'assets'}.issubset(tables):
            raise ValueError('Not a Boundless database')
        legacy = 'chunks' in tables
        total = src.execute('SELECT coalesce(sum(size),0) FROM assets').fetchone()[0]
        required = total + database.stat().st_size * (3 if legacy else 1) + reserve
        if parts:
            required += sum(f.stat().st_size for f in (database.parent/'uploads').glob('*.part'))
        if shutil.disk_usage(root).free < required:
            raise OSError('Not enough disk space for a verified snapshot')
        with contextlib.closing(sqlite3.connect(output)) as db:
            src.backup(db)
            if db.execute('PRAGMA integrity_check').fetchall() != [('ok',)]:
                raise ValueError('Invalid SQLite database')
            if legacy:
                if db.execute('SELECT 1 FROM chunks LEFT JOIN assets USING(id) WHERE assets.id IS NULL LIMIT 1').fetchone():
                    raise ValueError('Unindexed legacy chunks')
                db.execute('ALTER TABLE assets ADD COLUMN path TEXT')
            assets = {r[0]:r[1:] for r in db.execute('SELECT id,size,media,path FROM assets')}
            types = {}
            versions = 0
            for content, in db.execute('SELECT content FROM versions ORDER BY rev'):
                versions += 1
                for ref in references(json.loads(gzip.decompress(content))):
                    key = ref['asset']
                    if key not in assets:
                        raise ValueError('Missing attachment referenced by notebook history')
                    if isinstance(ref.get('mime'), str):
                        types[key] = ref['mime']
            if 'completed' in tables and db.execute(
                    'SELECT 1 FROM completed LEFT JOIN assets ON assets.id=completed.asset_id WHERE assets.id IS NULL LIMIT 1').fetchone():
                raise ValueError('Missing completed upload')
            for key, (size, media, path) in assets.items():
                if legacy:
                    mime = types.get(key, media) if media == 'application/octet-stream' else media
                    path = relative(key, mime)
                    dest = location(root, key, path)
                    extract(db, key, size, dest)
                    db.execute('UPDATE assets SET path=? WHERE id=?', (path, key))
                else:
                    dest = location(root, key, path)
                    with location(database.parent, key, path).open('rb') as stream, dest.open('xb') as out:
                        shutil.copyfileobj(stream, out, CHUNK)
                        out.flush()
                        os.fsync(out.fileno())
                    verify(dest, key, size)
            for name in FOLDERS[:3]:
                sync_dir(root / name)
            if legacy:
                db.execute('DROP TABLE chunks')
                db.commit()
                db.execute('VACUUM')
            if db.execute('PRAGMA integrity_check').fetchall() != [('ok',)] or db.execute('PRAGMA foreign_key_check').fetchone():
                raise ValueError('Snapshot integrity check failed')
    partials = copy_parts(database.parent/'uploads', root/'uploads') if parts else 0
    sync_dir(root)
    return dict(versions=versions, files=len(assets), bytes=total, partials=partials, converted=legacy)
