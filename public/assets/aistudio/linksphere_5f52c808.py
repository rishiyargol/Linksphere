"""LinkSphere: collect the links on a web page and group them by website."""
from html import escape
from html.parser import HTMLParser
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import parse_qs, urldefrag, urljoin, urlsplit
from urllib.request import Request, urlopen

PORT = 8000
MAX_BYTES = 2_000_000


class LinkParser(HTMLParser):
    def __init__(self):
        super().__init__()
        self.hrefs = []

    def handle_starttag(self, tag, attrs):
        if tag == "a":
            href = dict(attrs).get("href")
            if href:
                self.hrefs.append(href.strip())


def extract_links(html, base_url):
    """Return unique http/https links, in the order they appear."""
    parser = LinkParser()
    parser.feed(html)
    links = {}
    for href in parser.hrefs:
        try:
            url = urldefrag(urljoin(base_url, href)).url
            if urlsplit(url).scheme in ("http", "https"):
                links[url] = None
        except ValueError:
            continue  # skip badly formed links
    return list(links)


def group_by_site(links):
    """Return {website: sorted links}, with websites in alphabetical order."""
    groups = {}
    for url in links:
        site = urlsplit(url).netloc.lower().removeprefix("www.")
        groups.setdefault(site, []).append(url)
    return {site: sorted(groups[site]) for site in sorted(groups)}


def fetch(url):
    """Download a page. Returns (html, final address after redirects)."""
    if "://" not in url:
        url = "https://" + url
    if urlsplit(url).scheme not in ("http", "https"):
        raise ValueError("Only http and https addresses are supported.")
    request = Request(url, headers={"User-Agent": "LinkSphere/0.1"})
    with urlopen(request, timeout=10) as response:
        charset = response.headers.get_content_charset() or "utf-8"
        data = response.read(MAX_BYTES)
        try:
            html = data.decode(charset, errors="replace")
        except LookupError:
            html = data.decode("utf-8", errors="replace")
        return html, response.geturl()


PAGE = """<!doctype html><meta charset="utf-8"><title>LinkSphere</title>
<meta name="viewport" content="width=device-width, initial-scale=1">
<style>
body{{background:#0b0f1a;color:#e6f1ff;font:16px system-ui;max-width:800px;margin:40px auto;padding:0 16px}}
h1,h2{{color:#4de8ff}} a{{color:#b7c9ff;word-break:break-all}}
input{{width:70%;padding:10px}} button{{padding:10px 18px}}
</style>
<h1>LinkSphere</h1>
<form method="post"><input name="url" value="{url}" placeholder="example.com" required>
<button>Collect links</button></form>
{results}"""


def render(url="", groups=None, error=""):
    if error:
        results = f"<p>Could not read that page: {escape(error)}</p>"
    elif groups is None:
        results = ""
    elif not groups:
        results = "<p>No links found.</p>"
    else:
        parts = [f"<p>{sum(map(len, groups.values()))} links from {len(groups)} websites</p>"]
        for site, links in groups.items():
            items = "".join(
                f'<li><a href="{escape(u)}" rel="noreferrer">{escape(u)}</a></li>' for u in links
            )
            parts.append(f"<h2>{escape(site)} ({len(links)})</h2><ul>{items}</ul>")
        results = "".join(parts)
    return PAGE.format(url=escape(url), results=results)


class Handler(BaseHTTPRequestHandler):
    def send_page(self, body):
        data = body.encode("utf-8", errors="replace")
        self.send_response(200)
        self.send_header("Content-Type", "text/html; charset=utf-8")
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def is_local(self):
        # Refuse requests that reach this server under another name or from another site.
        hosts = (f"127.0.0.1:{self.server.server_port}", f"localhost:{self.server.server_port}")
        origin = self.headers.get("Origin")
        return self.headers.get("Host") in hosts and (
            origin is None or origin.removeprefix("http://") in hosts
        )

    def do_GET(self):
        if not self.is_local():
            return self.send_error(403)
        self.send_page(render())

    def do_POST(self):
        if not self.is_local():
            return self.send_error(403)
        length = min(int(self.headers.get("Content-Length", 0)), 10_000)
        url = parse_qs(self.rfile.read(length).decode()).get("url", [""])[0].strip()
        try:
            html, final_url = fetch(url)
            self.send_page(render(url, group_by_site(extract_links(html, final_url))))
        except Exception as error:  # show the reason in the browser
            self.send_page(render(url, error=str(error)))


if __name__ == "__main__":
    print(f"LinkSphere is running. Open http://127.0.0.1:{PORT}")
    ThreadingHTTPServer(("127.0.0.1", PORT), Handler).serve_forever()
