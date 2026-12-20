"""Optional end-to-end upload check. Uses throwaway loopback ports and a temp directory."""
import contextlib
import hashlib
import http.client
import json
from pathlib import Path
import sys
import tempfile
import threading

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from server import make_server, MAX_FILE


def run(mib=257):
    if MAX_FILE and MAX_FILE < mib*1024*1024:
        raise ValueError('Remove the opt-in file limit before this test')
    with tempfile.TemporaryDirectory() as tmp, make_server('private', 0, Path(tmp)) as app:
        t = threading.Thread(target=app.serve_forever, daemon=True)
        t.start()
        try:
            digest = hashlib.sha256()
            size = 1024 * 1024 * mib
            with contextlib.closing(http.client.HTTPConnection(*app.server_address, timeout=100)) as conn:
                conn.putrequest('POST', '/api/assets')
                conn.putheader('Content-Length', str(size))
                conn.putheader('Content-Type', 'application/octet-stream')
                conn.putheader('X-Boundless', '1')
                conn.endheaders()
                for i in range(mib):
                    chunk = bytes([i % 251]) * (1024 * 1024)
                    digest.update(chunk)
                    conn.send(chunk)
                r = conn.getresponse()
                assert r.status == 201, r.status
                key = json.loads(r.read())['id']
                assert key == digest.hexdigest()
                print('Upload OK:', size, 'bytes')
            with contextlib.closing(http.client.HTTPConnection(*app.server_address, timeout=100)) as conn:
                conn.request('GET', '/api/assets/'+key)
                r = conn.getresponse()
                assert int(r.getheader('Content-Length')) == size
                check = hashlib.sha256()
                while True:
                    part = r.read(1048576)
                    if not part:
                        break
                    check.update(part)
                assert check.digest() == digest.digest()
                print('Download OK: identical SHA-256')
            with contextlib.closing(http.client.HTTPConnection(*app.server_address, timeout=10)) as conn:
                conn.request('GET', '/api/assets/'+key,headers={'Range': 'bytes=%d-%d'%(size-1024, size-1)})
                r = conn.getresponse()
                assert r.status == 206 and r.read() == bytes([(mib-1)%251])*1024
                print('Range OK:', r.getheader('Content-Range'))
        finally:
            app.shutdown();t.join()


if __name__=='__main__':
    run()
