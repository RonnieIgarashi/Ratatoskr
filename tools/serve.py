"""ローカルで画面を確かめるための配信（client/public/ を http://127.0.0.1:5820/ で出す）。

python -m http.server と同じだが、ブラウザにキャッシュさせない（Cache-Control: no-store）。
ビルドし直した JS が、再読み込みだけで必ず反映されるようにするため。
127.0.0.1 だけで待ち受ける（同じ LAN の他の端末からは見えない）。
使い方：python tools/serve.py [ポート]
"""
import sys
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent / 'client' / 'public'


class NoCache(SimpleHTTPRequestHandler):
    extensions_map = {
        **SimpleHTTPRequestHandler.extensions_map,
        '.webmanifest': 'application/manifest+json',
        '.js': 'text/javascript',
        '.svg': 'image/svg+xml',
    }

    def end_headers(self):
        self.send_header('Cache-Control', 'no-store')
        super().end_headers()

    def log_message(self, *args):
        pass


def main():
    port = int(sys.argv[1]) if len(sys.argv) > 1 else 5820
    server = ThreadingHTTPServer(('127.0.0.1', port), partial(NoCache, directory=str(ROOT)))
    print(f'http://127.0.0.1:{port}/  ({ROOT})')
    server.serve_forever()


if __name__ == '__main__':
    main()
