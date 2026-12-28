"""Marks live Netlify samples as unofficial and keeps them out of search results.
  python3 deploy/label_samples.py [--live] <netlify site name> ...
Without --live it only checks that each page can be edited. Pages already marked are skipped, and
it stops at the first problem. Netlify needs credits left on the account to accept a deploy."""
import json, re, subprocess, sys, time, hashlib, tempfile, os
A = 'https://api.netlify.com/api/v1'; live = '--live' in sys.argv; names = [a for a in sys.argv[1:] if a != '--live']
def curl(*a): return subprocess.run(['curl', '-sS', '-m', '40', *a], capture_output=True).stdout
def api(m, p, body=None, data=None):
    c = ['-X', m, A + p]
    if body is not None: c += ['-H', 'Content-Type: application/json', '--data', json.dumps(body)]
    if data is not None:
        with tempfile.NamedTemporaryFile(delete=False) as f: f.write(data)
        c += ['-H', 'Content-Type: application/octet-stream', '--data-binary', '@' + f.name]
    r = json.loads(curl(*c))
    if data is not None: os.unlink(f.name)
    return r
sha = lambda b: hashlib.sha1(b).hexdigest()

def label(t):
    m = re.search(r'<div class="proposal">Concept proposal for <b>(.*?)</b> · (.*?)</div>', t); c = re.search(r'<meta charset="?utf-8"?\s*/?>', t, re.I)
    if not (m and c and '</footer>' in t): raise ValueError('page is not laid out as expected')
    say = f'Unofficial sample. This is not the official website of {m[1]}.'
    t = t.replace(c[0], c[0] + '\n<meta name="robots" content="noindex, nofollow">', 1).replace('</title>', ' (unofficial sample)</title>', 1)
    t = t.replace(m[0], f'<div class="proposal" style="font-size:.95rem"><strong>{say}</strong><br>Design proposal {m[2]}</div>')
    k = t.rindex('</footer>')
    return t[:k] + f'<p style="max-width:70ch;margin:1.5rem auto 0;padding:0 16px;text-align:center;font-size:.85rem">{say}</p>\n' + t[k:]

def one(n):
    s = api('GET', f'/sites/{n}.netlify.app'); have = {f['path']: f['sha'] for f in api('GET', f"/sites/{s['id']}/files")}
    t = curl(f'https://{n}.netlify.app/').decode()
    if 'name="robots" content="noindex' in t: return 'already done'
    if sha(t.encode()) != have['/index.html']: t = re.sub(r'<!-- This site is hosted on Netlify\..*?-->\n', '', t, count=1, flags=re.S)      # Netlify adds this when serving
    if sha(t.encode()) != have['/index.html'] or set(have) - {'/index.html'}: raise ValueError('live files differ from what this script expects')
    new = {'/index.html': label(t).encode(), '/_headers': b'/*\n  X-Robots-Tag: noindex, nofollow\n'}
    if not live: return 'ready'
    d = api('POST', f"/sites/{s['id']}/deploys", {'files': {k: sha(v) for k, v in new.items()}, 'title': 'Unofficial label, hidden from search'})
    if 'id' not in d: raise ValueError(str(d)[:300])
    for k, v in new.items():
        if sha(v) in d.get('required', []): api('PUT', f"/deploys/{d['id']}/files{k}", data=v)
    for _ in range(25):
        if api('GET', f"/deploys/{d['id']}").get('state') in ('ready', 'error'): break
        time.sleep(1.5)
    time.sleep(1.5); r = curl('-i', f'https://{n}.netlify.app/').decode()
    if not ('x-robots-tag: noindex' in r.lower() and r.count('Unofficial sample. This is not') == 2): raise ValueError('deployed, but the live page does not show the change')
    return 'live and checked'

if __name__ == '__main__':
    for n in names:
        try: print(n, '-', one(n), flush=True)
        except Exception as e: sys.exit(f'{n} - STOPPED: {e}')
