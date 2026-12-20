"""Temporary loopback-only pages for exercising the real IndexedDB/XHR storage adapter."""
import argparse
import pathlib
import sys
import tempfile
import threading
import contextlib

HERE=pathlib.Path(__file__).resolve().parent
sys.path.insert(0,str(HERE.parent))
from server import make_server


def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--private',type=int,default=19744)
    parser.add_argument('--browser',type=int,default=19743)
    args=parser.parse_args()
    with contextlib.ExitStack() as stack:
        folder=pathlib.Path(stack.enter_context(tempfile.TemporaryDirectory()))
        check=folder/'check.html'
        editor=folder/'upload-check.html'
        editor.write_text((HERE.parent/'public/index.html').read_text().replace('</body>',
            '<script type="module" src="/browser-uploads.js"></script></body>'))
        motion=folder/'motion-check.html'
        motion.write_text((HERE.parent/'public/index.html').read_text().replace('</body>',
            '<script type="module" src="/browser-motion.js"></script></body>'))
        check.write_text("""<!doctype html><html lang="en"><meta charset="utf-8">
        <title>Boundless storage tests</title><body><h1>Storage adapter check</h1>
        <p>This is an isolated developer instance. The browser tests create a sample workspace on this test origin.</p>
        <button id="start">Run checks</button><pre id="report"></pre><div id="toast"></div>
        <script type="module" src="/browser-storage.js"></script></body></html>""")
        for mode,port in [('private',args.private),('browser',args.browser)]:
            service=stack.enter_context(make_server(mode,port,folder/'data'))
            service.web.update({'/check.html':check,'/browser-storage.js':HERE/'browser-storage.js'})
            service.web.update({'/upload-check.html':editor,'/browser-uploads.js':HERE/'browser-uploads.js'})
            service.web.update({'/motion-check.html':motion,'/browser-motion.js':HERE/'browser-motion.js'})
            runner=threading.Thread(target=service.serve_forever,daemon=True)
            runner.start()
            stack.callback(service.shutdown)
            print(mode, 'http://127.0.0.1:%d/check.html'%port,flush=True)
            print('Motion','http://127.0.0.1:%d/motion-check.html'%port,flush=True)
            print('Editor','http://127.0.0.1:%d/upload-check.html#/jot'%port,flush=True)
        try:
            threading.Event().wait()
        except KeyboardInterrupt:
            pass


if __name__=='__main__':
    main()
