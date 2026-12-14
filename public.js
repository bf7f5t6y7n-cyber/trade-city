// The public website's copy of Trade City (site.py builds it). There is no server here: the page's questions to /api/
// are answered from files the owner's PC uploads on weekday mornings, and the saved scans play back like live ones.
(() => {
  const real = window.fetch.bind(window), data = 'data/', MIN = 60000, nap = ms => new Promise(r => setTimeout(r, ms));
  const json = x => new Response(JSON.stringify(x), {headers: {'Content-Type': 'application/json'}});
  const file = u => real(data + u + '?v=' + Math.floor(Date.now() / MIN), {cache: 'no-cache'});
  const lines = (list, gap) => { const enc = new TextEncoder(); return new Response(new ReadableStream({async pull(c) { if (!list.length) return c.close(); if (gap) await nap(gap); c.enqueue(enc.encode(JSON.stringify(list.shift()) + '\n')) }}), {headers: {'Content-Type': 'application/x-ndjson'}}) };
  const etDay = d => d.toLocaleDateString('en-US', {timeZone: 'America/New_York', weekday: 'short'});
  // a saved answer more than 40 minutes old is not "scanning now": the PC that uploads it may be off
  const fresh = o => { if (!o || !o.at) return o; if (Date.now() - new Date(o.at) > 40 * MIN && o.window) { o.window = false; if ('signal' in o) o.signal = null }
    if (o.next) { let n = new Date(o.next); while (n < Date.now() || /Sat|Sun/.test(etDay(n))) n = new Date(+n + 1440 * MIN); o.next = n.toISOString() } return o };
  let names = null;
  const list = async () => names ??= await (await file('search.json')).json();
  const find = (q, all) => {
    const raw = q.trim(), s = raw.replace(/\s+futures?$/i, '').replace(/^[$/]/, '').toLowerCase(); if (!s) return [];
    const rank = (e) => { if (e.future) { if (raw.startsWith('$')) return 9; if (e.codes.includes(s) || e.words.includes(s)) return 0;
        if (s.length > 1 && (e.codes.some(c => c.startsWith(s)) || e.words.some(w => w.startsWith(s)))) return 1; return s.length > 3 && e.words.some(w => w.includes(s)) ? 2 : 9 }
      const sym = e.symbol.toLowerCase(), nm = e.name.toLowerCase(); if (sym == s) return 0; if (sym.startsWith(s) || nm.startsWith(s) || nm.includes(' ' + s)) return 1; return s.length > 2 && nm.includes(s) ? 2 : 9 };
    const r = all.map((e, i) => [rank(e), i, e]).filter(x => x[0] < 9).sort((a, b) => a[0] - b[0] || a[1] - b[1]).map(x => x[2]);
    const fut = r.filter(e => e.future).slice(0, 4), st = r.filter(e => !e.future); return fut.concat(st).slice(0, Math.max(6, fut.length)) };
  const shown = e => ({symbol: e.symbol, name: e.name, exchange: e.exchange, kind: e.kind, ask: e.ask});
  window.fetch = async (u, o) => {
    if (typeof u != 'string' || !u.startsWith('/api/')) return real(u, o);
    const url = new URL(u, location.href), p = url.pathname.slice(5), q = url.searchParams.get('q') || '';
    try {
      if (p == 'ping') return json({app: 'trade-city'});
      if (['futures', 'hot'].includes(p)) return json(fresh(await (await file(p + '.json')).json()));
      if (['record', 'tape', 'pine'].includes(p)) return file(p + '.json');
      if (p == 'search') return json(find(q, (await list()).items).map(shown));
      if (p == 'desk') { const t = await (await file(url.searchParams.get('replay') ? 'desk_past.ndjson' : 'desk.ndjson')).text(), ev = t.split('\n').filter(Boolean).map(x => JSON.parse(x));
        if (ev[0]?.start) fresh(ev[0].start); return lines(ev, 0) }
      if (p == 'research') { const all = await list(), up = q.trim().replace(/^\$/, '').toUpperCase(), e = all.items.find(e => !e.future && e.symbol == up && q.trim().startsWith('$')) || all.items.find(e => e.ask == q.trim().toUpperCase()) || find(q, all.items)[0];
        const r = e && await file('research/' + e.ask.toUpperCase().replace(/[^A-Z0-9-]/g, '') + '.ndjson');
        if (!r || !r.ok) return lines([{error: `This website has research for the ${all.stocks} big stocks and ${all.futures} futures it follows, redone every weekday. Try one of those, like NVDA, Apple or NQ.`}], 0);
        return lines((await r.text()).split('\n').filter(Boolean).map(x => JSON.parse(x)), 0) }
    } catch (e) { console.warn('Saved data could not load.', e) }
    return new Response(JSON.stringify({error: 'That could not load. Refresh the page to try again.'}), {status: 503, headers: {'Content-Type': 'application/json'}})
  };

  // a short welcome for first-time visitors
  const hello = async () => {
    try { if (localStorage.getItem('tc-hello')) return } catch (e) {}
    let at = ''; try { const s = await (await file('stamp.json')).json(); at = new Date(s.at).toLocaleString('en-US', {timeZone: 'America/New_York', weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit'}) + ' ET' } catch (e) {}
    const d = document.createElement('dialog'); d.id = 'hello'; d.setAttribute('aria-labelledby', 'hello-t');
    d.innerHTML = `<h2 id="hello-t">Welcome to Trade City</h2><p>A living 3D city that checks the markets every weekday morning. Drag to look around, scroll or pinch to zoom, or take the tour.</p>
<p>Type a big stock or future in the search box to watch the city research it. The newspaper at the top left has the day's trades, and the Day Trade Scanner is at the bottom left.</p>
<p class="fine">A paper-trading project, not financial advice. Prices are free and about 10 minutes late, and these trading rules are not proven to make money.${at ? ' Trades last updated ' + at + '.' : ''}</p>
<div><button class="go" data-go="tour">Take the tour</button><button data-go="look">Look around</button></div>`;
    const st = document.createElement('style');
    st.textContent = `#hello{max-width:min(460px,calc(100vw - 32px));border:1px solid rgba(255,255,255,.22);border-radius:18px;padding:24px 24px 20px;background:rgba(14,18,30,.86);color:#f3f5fa;backdrop-filter:blur(14px);font:16px/1.5 Manrope,system-ui,sans-serif;box-shadow:0 20px 60px rgba(0,0,0,.45)}
#hello::backdrop{background:rgba(0,0,0,.25)}#hello h2{margin:0 0 10px;font:700 28px/1.1 'Chakra Petch',Manrope,sans-serif}#hello p{margin:0 0 10px}#hello .fine{font-size:13px;opacity:.75}
#hello div{display:flex;gap:10px;flex-wrap:wrap;margin-top:16px}#hello button{flex:1;min-height:44px;border-radius:12px;border:1px solid rgba(255,255,255,.3);background:transparent;color:inherit;font:700 16px Manrope,sans-serif;cursor:pointer}
#hello button.go{background:#f3f5fa;color:#10131c;border-color:#f3f5fa}#hello button:focus-visible{outline:3px solid #8fb4ff;outline-offset:2px}`;
    document.head.append(st); document.body.append(d); d.showModal();
    d.addEventListener('click', async e => { const b = e.target.closest('[data-go]'); if (!b) return; d.close(); try { localStorage.setItem('tc-hello', '1') } catch (x) {}
      if (b.dataset.go == 'tour') { for (let i = 0; i < 120; i++) { const t = document.querySelector('#watch'); if (t && !t.closest('[hidden]')) { t.click(); break } await nap(500) } } });
    d.addEventListener('close', () => { try { localStorage.setItem('tc-hello', '1') } catch (x) {} });
  };
  if (document.readyState == 'loading') addEventListener('DOMContentLoaded', hello); else hello();
})();
