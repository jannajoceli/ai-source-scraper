/* AI Source Scraper v1.8 — console BUFFERED build (paste once, scan many, download once)
   ---------------------------------------------------------------------------------
   Same engine and OUTPUT SCHEMA as the v1.3 extension & userscript. It does NOT scan
   or download on paste. It installs a small API and accumulates every scan in a
   buffer (persisted to localStorage, so an accidental reload doesn't lose the round).

   USAGE (run/pause/run/pause -> one merged file):
     1. Paste this whole block ONCE into DevTools Console (Mac: Option+Cmd+J). Nothing downloads.
     2. Open the Sources / Activity panel for a response, then run ONE of:
            aiSourceScraper.scan('medium_p0_cold')
            grab('medium_p0_cold')                    // neutral short name
        The string you pass = file_id. Convention: {topic}_{prompt_id}_{thread_state}
        (date + platform are auto-captured). Send the next prompt, open its panel,
        run scan('medium_m1_warm'), and so on. Each call APPENDS.
        Optional 2nd arg = per-scan free-text note: scan('medium_m1_warm', 'panel slow')
     3. RESEARCH VARIABLES (new in 1.3 — both written into every row):
            grab.mode('longitudinal')      // default — same prompt tracked across time
            grab.mode('comparative')      // compare outputs across research conditions
            grab.promptCondition('isolated')    // question asked in a chat with no follow-ups
            grab.promptCondition('initial')     // first question of a chat with planned follow-ups
            grab.promptCondition('follow_up')   // subsequent question in that same chat
        If promptCondition is not set, it is inferred from the label's thread_state:
        warm -> follow_up, cold/absent -> isolated. thread_state itself stays the
        legacy two-way cold/warm code (isolated/initial -> cold, follow_up -> warm).
     4. FIELDWORK OBSERVATIONS (new in 1.3): grab.notes('what you observed…')
        Session-scoped; exported as a companion .txt with a citation block and the
        same filename stamp as the CSV/JSON.
     5. Download:  grab.csv()   grab.json()   grab.txt()   grab.all()
     6. Start the next thread fresh:  grab.clear()
   Handy: grab.status() prints the buffer summary; grab.buffer is the raw array.
   Works on claude.ai, gemini.google.com, chatgpt.com / chat.openai.com,
   perplexity.ai, chat.mistral.ai and chat.deepseek.com. Columns citation_status and
   search_query (new in 1.8) are filled where the platform shows them.
   Gemini redirect-wrapped citations (vertexaisearch grounding-api-redirect) are
   detected: unwrapped when the destination is embedded, otherwise preserved in a
   redirect_url column. Zero network requests, always.                              */

(() => {
  const h = location.hostname;
  const platform = h.includes('claude.ai') ? 'claude'
    : h.includes('gemini.google') ? 'gemini'
    : (h.includes('chatgpt.com') || h.includes('chat.openai.com')) ? 'chatgpt'
    : (h === 'perplexity.ai' || h.endsWith('.perplexity.ai')) ? 'perplexity'
    : h === 'chat.mistral.ai' ? 'mistral'
    : h === 'chat.deepseek.com' ? 'deepseek'
    : 'unknown';
  const PLATFORM = platform; // same name as in the extension, for shared code blocks

  const denyHosts = ['claude.ai','gemini.google.com','chatgpt.com','chat.openai.com',
    'accounts.google.com','myaccount.google.com','policies.google.com','support.google.com',
    'help.openai.com','support.anthropic.com','auth.openai.com','cdn.oaistatic.com',
    'files.oaiusercontent.com',
    'perplexity.ai','mistral.ai','deepseek.com',
    // Library "full text" links that Perplexity adds to source cards for
    // signed-in users with an institutional library: not cited sources.
    'libkey.io'];
  const GITHUB_URL = 'https://github.com/jannajoceli/ai-source-scraper';
  const DOI_URL = 'https://doi.org/10.5281/zenodo.20945556';
  const CITATION_BLOCK =
    'Generated with AI Source Scraper.\n' +
    'Cite: Omena, J. J. (2026). AI Source Scraper [Computer software]. Zenodo. ' + DOI_URL + '\n' +
    'Source: ' + GITHUB_URL + '\n';

  const sleep = ms => new Promise(r => setTimeout(r, ms));

  const isExt = a => {
    // Never capture an AI Source Scraper panel's own links (if the extension
    // or userscript is also open on the page).
    if (a.closest && a.closest('#ai-source-scraper')) return false;
    let u; try { u = new URL(a.href, location.href); } catch (e) { return false; }
    if (!/^https?:$/.test(u.protocol)) return false;
    const host = u.hostname.replace(/^www\./, '');
    return !denyHosts.some(d => host === d || host.endsWith('.' + d));
  };
  const looksHost = l => /^[a-z0-9][a-z0-9.-]*\.[a-z]{2,}$/i.test(l) && !l.includes(' ');
  const reg = host => { host = host.replace(/^www\./, ''); const p = host.split('.');
    if (p.length <= 2) return host;
    const t2 = ['co.uk','ac.uk','gov.uk','org.uk','com.au','co.jp','com.br','co.nz','co.za','com.sg'];
    return t2.includes(p.slice(-2).join('.')) ? p.slice(-3).join('.') : p.slice(-2).join('.'); };
  const TRACKING_PARAMS = ['fbclid','gclid','gbraid','wbraid','msclkid','dclid','yclid',
    'mc_cid','mc_eid','igshid','_hsenc','_hsmi','vero_id','oly_anon_id','oly_enc_id'];
  const stripTracking = u => { [...u.searchParams.keys()].forEach(k => {
      if (/^utm_/i.test(k) || TRACKING_PARAMS.includes(k.toLowerCase())) u.searchParams.delete(k); });
    return u; };
  const cleanUrl = url => { try { return stripTracking(new URL(url)).href; } catch (e) { return url; } };
  const keyOf = url => { try { const u = stripTracking(new URL(url)); u.hash = ''; return u.href; } catch (e) { return url; } };

  // Gemini grounding-redirect unwrap (no network fetch — embedded param only)
  const unwrapRedirect = rawUrl => {
    try {
      const u = new URL(rawUrl);
      if (u.hostname === 'vertexaisearch.cloud.google.com'
          && u.pathname.includes('grounding-api-redirect')) {
        for (const [, v] of u.searchParams) {
          if (/^https?:\/\//i.test(v)) return { url: v, redirect_url: rawUrl };
        }
        return { url: rawUrl, redirect_url: rawUrl };
      }
    } catch (e) {}
    return { url: rawUrl, redirect_url: '' };
  };

  // parse file_id -> topic / prompt_id / thread_state (pattern-based)
  const parseId = id => {
    const parts = String(id || '').split('_').filter(Boolean);
    const platforms = ['claude', 'gemini', 'chatgpt', 'perplexity', 'mistral', 'deepseek'];
    let prompt_id = '', thread_state = ''; const rest = [];
    parts.forEach((p, i) => { const low = p.toLowerCase();
      if (!prompt_id && /^(p0|m\d+)$/i.test(p)) prompt_id = low;
      else if (!thread_state && /^(cold|warm)$/i.test(p)) thread_state = low;
      else if (/^\d{8}$/.test(p)) { /* date token */ }
      else if (i === 0 && platforms.includes(low)) { /* platform token */ }
      else rest.push(p); });
    return { topic: rest.join('_'), prompt_id, thread_state };
  };

  const rowOf = a => { let node = a;
    for (let d = 0; d < 8 && node.parentElement && node.parentElement !== document.body; d++) {
      const p = node.parentElement;
      // A sibling counts if it contains a link, or IS a source-card link
      // itself (DeepSeek lists its result cards as bare sibling links).
      const sib = [...p.children].filter(c => (c.querySelector && c.querySelector('a[href^="http"]'))
        || (c.matches && c.matches('a[href^="http"]') && anchorLines(c) >= 2)).length;
      if (sib >= 3) return node;
      node = p;
    }
    return a.closest('li,article') || a.parentElement || a; };

  const scrollerOf = el => { let n = el;
    while (n && n !== document.body) {
      const s = getComputedStyle(n);
      if (/(auto|scroll|overlay)/.test(s.overflowY) && n.scrollHeight > n.clientHeight + 4) return n;
      n = n.parentElement;
    }
    return document.scrollingElement || document.documentElement; };

  const isSiteLabel = (l, hn) => {
    const t = String(l || '').toLowerCase().replace(/\.+$/, '');
    return t.length >= 2 && t.length <= 40 && !/\s/.test(t) && !!hn
      && hn.toLowerCase().includes(t);
  };
  // Counts lines of real text in a link (a citation chip such as "-\n1"
  // has none, so it is never mistaken for a source card).
  const anchorLines = a => (a.innerText || a.textContent || '').split('\n')
    .map(s => s.trim()).filter(s => /[a-z]{2,}/i.test(s)).length;
  // A link counts as "in prose" when it sits inside an answer paragraph or
  // list item that has substantially more text than the link itself, and the
  // paragraph does not START with the link (a search-result line does: title
  // link first, then site and snippet).
  const inProse = a => {
    const p = a.closest('p, li');
    if (!p) return false;
    const own = (a.innerText || a.textContent || '').replace(/\s+/g, ' ').trim();
    const all = (p.innerText || p.textContent || '').replace(/\s+/g, ' ').trim();
    if (own && all.startsWith(own)) return false;
    return all.length - own.length >= 40 && p.querySelectorAll('a[href^="http"]').length <= 6;
  };
  // Search query shown by the platform next to a list of results
  // (Mistral's "Searched" list: query text followed by "N results").
  const QUERY_RE = /^(.{3,300}?)\s*(\d+)\s+results?$/i;
  const queryFor = a => {
    let n = a;
    for (let d = 0; d < 7 && n && n !== document.body; d++, n = n.parentElement) {
      let s = n.previousElementSibling;
      for (let k = 0; k < 3 && s; k++, s = s.previousElementSibling) {
        const t = (s.innerText || s.textContent || '').replace(/\s+/g, ' ').trim();
        const m = t.match(QUERY_RE);
        if (m) return m[1].trim();
      }
    }
    return '';
  };
  const extract = (card, a, meta) => {
    const raw = new URL(a.href, location.href).href;
    const un = unwrapRedirect(raw);
    const hostname = (() => { try { return new URL(un.url).hostname.replace(/^www\./, ''); }
      catch (e) { return ''; } })();
    const img = card.querySelector('img');
    const lines = (card.innerText || '').split('\n').map(s => s.trim())
      .filter(s => s && !/^\+\d+$/.test(s));
    const hostIdx = lines.findIndex(looksHost);
    let rest = lines.filter((_, i) => i !== hostIdx);
    // Perplexity cards start with a short site label ("appsigmaticai",
    // "direct.mit") that is not a full hostname: drop it so the real title
    // stays the title.
    if (rest.length >= 2 && isSiteLabel(rest[0], hostname)) rest = rest.slice(1);
    // DeepSeek's "Search results" cards read: site name, date, number, title,
    // snippet. Skip everything up to the last date/number line in the first
    // four lines, so the title stays the title.
    if (PLATFORM === 'deepseek' && rest.length >= 3) {
      const isMeta = l => /^\d{4}[\/.-]\d{1,2}[\/.-]\d{1,2}$/.test(l) || /^\d{1,3}$/.test(l);
      const cut = rest.slice(0, 4).map(isMeta).lastIndexOf(true);
      if (cut >= 0 && rest.length > cut + 1) rest = rest.slice(cut + 1);
    }
    // Mistral's "Searched" list: each result link's own text is the clean
    // title (the list is usually collapsed, so the surrounding text comes out
    // glued together). Use the link text and treat the entry as a card, so it
    // wins over an inline chip whose surrounding text is a whole paragraph.
    const prose = inProse(a);
    let listTitle = '';
    if (PLATFORM === 'mistral' && !prose && anchorLines(a) === 1) {
      // Inside the link, title and site name are separate pieces; take the
      // first piece that is not a web address.
      const pieces = [...a.querySelectorAll('*')].filter(e => e.childElementCount === 0)
        .map(e => (e.textContent || '').replace(/\s+/g, ' ').trim()).filter(Boolean);
      listTitle = pieces.find(t => !looksHost(t) && t.toLowerCase() !== hostname.toLowerCase())
        || (a.innerText || a.textContent || '').replace(/\s+/g, ' ').trim();
    }
    return { capture_id: meta.captureId, file_id: meta.fileId, capture_date: meta.date,
      capture_timestamp: meta.ts, platform,
      capture_mode: meta.captureMode,
      topic: meta.parsed.topic, prompt_id: meta.parsed.prompt_id,
      thread_state: meta.threadState, prompt_condition: meta.promptCondition,
      search_condition: meta.searchCondition, prompt_framing: meta.promptFraming,
      page_url: location.href, page_title: document.title,
      session_label: meta.fileId, note: meta.note,
      source_type: lines.length >= 3 ? 'panel' : 'inline',
      citation_status: '', search_query: '',
      url: un.url, clean_url: cleanUrl(un.url), redirect_url: un.redirect_url,
      hostname, domain: reg(hostname),
      title: listTitle || rest[0] || '', description: listTitle ? '' : rest.slice(1).join(' '),
      favicon: img ? img.src : '',
      // Internal flags (removed before export).
      _card: anchorLines(a) >= 2 || !!listTitle, _prose: prose, _query: queryFor(a) };
  };
  // When the same URL is found twice (e.g. in answer text and in a sources
  // panel), keep the source card's title/description, not the paragraph.
  const richer = (a, b) => {
    let w;
    if (a._card !== b._card) w = a._card ? a : b;
    else w = ((b.title + b.description).length > (a.title + a.description).length) ? b : a;
    const o = w === a ? b : a;
    w._prose = w._prose || o._prose;
    w._query = w._query || o._query;
    w._card = w._card || o._card;
    return w;
  };


  const harvest = (root, map, meta) => {
    const anchors = [...root.querySelectorAll('a[href^="http"]')].filter(isExt);
    const cards = new Set(anchors.map(rowOf));
    for (const card of cards) {
      const a = (card.matches && card.matches('a[href^="http"]') && isExt(card))
        ? card : [...card.querySelectorAll('a[href^="http"]')].find(isExt);
      if (!a) continue;
      const rec = extract(card, a, meta);
      const key = keyOf(rec.url);
      map.set(key, map.has(key) ? richer(map.get(key), rec) : rec);
    }
  };

  const findContainers = () => {
    const anchors = [...document.querySelectorAll('a[href^="http"]')].filter(isExt);
    const counts = new Map();
    for (const a of anchors) { const list = rowOf(a).parentElement; if (!list) continue;
      counts.set(list, (counts.get(list) || 0) + 1); }
    const containers = new Set();
    for (const [list, c] of counts) if (c >= 2) containers.add(scrollerOf(list));
    [...document.querySelectorAll('*')].forEach(n => {
      const s = getComputedStyle(n);
      if (/(auto|scroll|overlay)/.test(s.overflowY) && n.scrollHeight > n.clientHeight + 40
        && n.querySelector('a[href^="http"]')) containers.add(n);
    });
    if (!containers.size) containers.add(scrollerOf(document.querySelector('main') || document.body));
    return [...containers];
  };

  const autoScroll = async (sc, map, meta) => {
    const saved = sc.scrollTop;
    try { sc.scrollTop = 0; } catch (e) {}
    await sleep(120);
    let last = map.size, stable = 0;
    for (let i = 0; i < 400; i++) {
      harvest(sc, map, meta);
      if (map.size !== last) { console.log('  collected', map.size); last = map.size; }
      const atBottom = sc.scrollTop + sc.clientHeight >= sc.scrollHeight - 4;
      sc.scrollTop = sc.scrollTop + Math.max(120, Math.floor(sc.clientHeight * 0.8));
      await sleep(170);
      if (atBottom) { stable++; if (stable >= 4) break; } else stable = 0;
    }
    harvest(sc, map, meta);
    try { sc.scrollTop = saved; } catch (e) {}
  };

  // ---- persistent state ----------------------------------------------------
  // ---- Incremental capture (fixes: re-scanning a thread re-emitted every
  // source every time, with no memory of what was already captured) -------
  // DEDUP KEY: clean_url (post redirect-unwrap, tracking-stripped). If a
  // Gemini redirect is opaque, clean_url stays the wrapper itself — two
  // opaque wrappers for the same underlying source won't dedup, since the
  // tool never fetches to resolve them (zero network requests). Documented
  // limitation, not an oversight.
  // THREAD SCOPE: keyed by page_url (the conversation's URL at capture
  // time). Not cleared between scans — only grab.clear() resets it.
  const dedupKeyOf = rec => rec.clean_url || rec.url;
  function partitionCapture(pageUrl, threadSeen, rows) {
    if (!threadSeen[pageUrl]) threadSeen[pageUrl] = {};
    const seen = threadSeen[pageUrl];
    const newRows = [], driftEvents = [];
    let repeatedCount = 0;
    for (const rec of rows) {
      const key = dedupKeyOf(rec);
      const prior = seen[key];
      if (!prior) {
        newRows.push(rec);
        seen[key] = { rank: rec.rank, capture_id: rec.capture_id };
      } else {
        repeatedCount++;
        if (prior.rank !== rec.rank) {
          driftEvents.push({ page_url: pageUrl, url: rec.url, dedup_key: key,
            from_rank: prior.rank, to_rank: rec.rank,
            capture_id: rec.capture_id, ts: rec.capture_timestamp });
        }
        seen[key] = { rank: rec.rank, capture_id: rec.capture_id };
      }
    }
    return { newRows, driftEvents, repeatedCount };
  }

  const LS_KEY = '__aiSourceScraper_buffer_v1';        // buffer (kept from 1.2 — old sessions restore)
  const LS_SETTINGS = '__aiSourceScraper_settings_v13'; // mode / promptCondition / notes
  let buffer = [];
  try { const saved = localStorage.getItem(LS_KEY); if (saved) buffer = JSON.parse(saved) || []; } catch (e) {}
  let threadSeen = {}, rankDrift = [], captureLog = [];
  try { const t = localStorage.getItem(LS_KEY + '_thread'); if (t) threadSeen = JSON.parse(t) || {}; } catch (e) {}
  let settings = { captureMode: 'longitudinal', promptCondition: '', notes: '',
    searchCondition: 'ai_search', promptFraming: 'underspecified' };
  try { const s = localStorage.getItem(LS_SETTINGS); if (s) settings = Object.assign(settings, JSON.parse(s)); } catch (e) {}
  const persist = () => { try {
    localStorage.setItem(LS_KEY, JSON.stringify(buffer));
    localStorage.setItem(LS_KEY + '_thread', JSON.stringify(threadSeen));
    localStorage.setItem(LS_SETTINGS, JSON.stringify(settings));
  } catch (e) {} };

  const summarise = rows => { const dom = {};
    rows.forEach(r => { dom[r.domain] = (dom[r.domain] || 0) + 1; });
    const caps = new Set(rows.map(r => r.capture_id)).size;
    const types = {};
    rows.forEach(r => { types[r.source_type] = (types[r.source_type] || 0) + 1; });
    const top = Object.entries(dom).sort((a, b) => b[1] - a[1]).slice(0, 6)
      .map(t => t[0] + ' (' + t[1] + ')').join(', ');
    return { total: rows.length, uniqueDomains: Object.keys(dom).length, captures: caps, top, types }; };

  const status = () => { const s = summarise(buffer);
    console.log('%cBuffer: ' + s.total + ' rows \u00b7 ' + s.captures + ' captures \u00b7 '
      + s.uniqueDomains + ' domains \u00b7 mode: ' + settings.captureMode
      + (settings.promptCondition ? ' \u00b7 promptCondition: ' + settings.promptCondition : ' \u00b7 promptCondition: (inferred per label)'),
      'font-weight:bold');
    if (s.top) console.log('  top domains: ' + s.top);
    return s; };

  // isolated/initial -> cold (fresh thread), follow_up -> warm. If promptCondition
  // was never set explicitly, infer from the label's thread_state token:
  // warm -> follow_up, otherwise isolated.
  const THREAD_STATE = { isolated: 'cold', initial: 'cold', follow_up: 'warm' };

  // ===== Citation status and search query (v1.8) ===========================
  // citation_status: cited | retrieved_only | '' (platform does not show the
  //   difference — never guessed). search_query: the query the platform shows
  //   it ran for that source; '' if not shown.
  function annotate(rows) {
    for (const r of rows) {
      if (PLATFORM === 'perplexity') {
        // Perplexity's Sources panel mixes cited and uncited sources (tested
        // 16 Dec 2026: 10 listed, 7 cited, 3 never cited). Sources linked in
        // the answer text are certainly cited. Others may be cited only
        // through a "+N" chip, which the page does not reveal without a
        // click (and a click opens the source), so they stay blank: unknown.
        r.citation_status = r._prose ? 'cited' : '';
      } else if (PLATFORM === 'deepseek') {
        // DeepSeek links every citation number in the answer to one page,
        // and its "Search results" panel lists every page it found
        // (tested 16-17 Dec 2026: 12 found, 8 cited, 4 never cited).
        r.citation_status = r._prose ? 'cited' : 'retrieved_only';
      } else if (PLATFORM === 'mistral') {
        // Mistral cites inline; its "Searched" list also holds results the
        // answer never used.
        r.citation_status = r._prose ? 'cited' : 'retrieved_only';
        r.search_query = r._query || '';
      }
      delete r._card; delete r._prose; delete r._query;
    }
  }

  // ===== DeepSeek: open each answer's "N web pages" panel (v1.8) =========
  // DeepSeek only puts its uncited search results on the page while the
  // "Search results" side panel is open, so the scan opens it itself.
  // The button is a toggle: if a click closes the panel, click again.
  // Opening the panel loads nothing from outside; it only shows the list.
  const DS_TRIG = /^\d+\s+web pages?$/i;
  const dsIsTrig = e => DS_TRIG.test((e.innerText || e.textContent || '').trim())
    && !e.closest('#ai-source-scraper');
  const dsTriggers = () => [...document.querySelectorAll('div,span,button')]
    .filter(e => dsIsTrig(e) && !(e.parentElement && dsIsTrig(e.parentElement)));
  const dsCards = () => [...document.querySelectorAll('a[href^="http"]')]
    .filter(a => isExt(a) && anchorLines(a) >= 2).length;
  async function dsOpenPanel(t) {
    // Wait before checking: while the panel closes, its cards stay on the
    // page for a moment and would look like an open panel.
    const waitCards = async () => { await sleep(700); for (let i = 0; i < 12; i++) { if (dsCards()) return true; await sleep(250); } return false; };
    t.click();
    if (await waitCards()) return true;
    t.click();                       // the first click closed an open panel
    return waitCards();
  }

  async function scan(fileId, noteArg) {
    const ts = new Date().toISOString();
    const parsed = parseId(fileId);
    const comparative = settings.captureMode === 'comparative';
    // Comparative captures record no prompt_condition; thread_state then comes
    // from the label alone (no cold/warm inference).
    const promptCondition = comparative ? ''
      : (settings.promptCondition || (parsed.thread_state === 'warm' ? 'follow_up' : 'isolated'));
    const threadState = comparative ? (parsed.thread_state || '')
      : (parsed.thread_state || THREAD_STATE[promptCondition]);
    const meta = { captureId: 'cap_' + Date.now(), fileId: String(fileId == null ? '' : fileId),
      note: String(noteArg == null ? '' : noteArg), ts, date: ts.slice(0, 10),
      parsed, promptCondition, threadState,
      captureMode: settings.captureMode === 'comparative' ? 'comparative' : 'longitudinal',
      searchCondition: settings.searchCondition,
      // Mode-specific: prompt_condition is Longitudinal-only, prompt_framing
      // is Comparative-only (blank in the non-applicable mode).
      promptFraming: settings.captureMode === 'comparative' ? settings.promptFraming : '' };
    console.log('%cScanning \u2014 ' + platform + (meta.fileId ? ' \u00b7 ' + meta.fileId : '')
      + ' \u00b7 ' + meta.captureMode + ' \u00b7 ' + meta.promptCondition, 'font-weight:bold');
    const pageUrl = location.href;
    const map = new Map();
    for (const sc of findContainers()) await autoScroll(sc, map, meta);
    if (PLATFORM === 'deepseek') {
      for (const t of dsTriggers()) {
        if (await dsOpenPanel(t))
          for (const sc of findContainers()) await autoScroll(sc, map, meta);
      }
    }
    const harvested = [...map.values()].map((r, i) => ({ rank: i + 1, ...r }));
    annotate(harvested);

    // Incremental capture: only genuinely new sources (per thread/page_url)
    // become rows; already-seen sources are suppressed, with rank changes
    // logged separately rather than re-emitted as fresh rows.
    const { newRows, driftEvents, repeatedCount } = partitionCapture(pageUrl, threadSeen, harvested);
    buffer = buffer.concat(newRows);
    rankDrift = rankDrift.concat(driftEvents);
    captureLog.push({ capture_id: meta.captureId, ts: meta.ts, page_url: pageUrl,
      total_seen: harvested.length, new: newRows.length, repeated: repeatedCount, drift: driftEvents.length });
    persist();
    console.log('  this capture: ' + harvested.length + ' sources seen · '
      + newRows.length + ' new · ' + repeatedCount + ' repeated · ' + driftEvents.length + ' rank drift');
    status();
    window.__aiSources = newRows;
    return newRows;
  }

  const toCSV = rows => { if (!rows.length) return '';
    const cols = Object.keys(rows[0]);
    return [cols.join(',')].concat(rows.map(r =>
      cols.map(c => '"' + String(r[c] == null ? '' : r[c]).replace(/"/g, '""') + '"').join(','))).join('\n'); };
  const stamp = () => new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
  const dl = (name, content, mime) => { try {
      const b = new Blob([content], { type: mime }); const u = URL.createObjectURL(b);
      const a = document.createElement('a'); a.href = u; a.download = name; a.click();
      setTimeout(() => URL.revokeObjectURL(u), 1500);
    } catch (e) { navigator.clipboard.writeText(content); console.warn('Download blocked \u2014 copied to clipboard.'); } };

  const notesTxt = fs => { const s = summarise(buffer);
    const typeStr = Object.entries(s.types).map(t => t[0] + ': ' + t[1]).join(' \u00b7 ') || 'none';
    let out = CITATION_BLOCK + '\n--- Capture session ---\n'
      + 'Platform: ' + platform + '\n'
      + 'Exported: ' + new Date().toISOString() + ' (file stamp: ' + fs + ')\n'
      + 'Total rows: ' + s.total + ' across ' + s.captures + ' capture(s) \u00b7 '
      + s.uniqueDomains + ' unique domains\n'
      + 'Source types: ' + typeStr + '\n';
    if (captureLog.length) {
      out += '\n--- Capture log (incremental \u2014 new/repeated per scan) ---\n';
      captureLog.forEach(c => { out += c.ts + '  ' + c.capture_id + '  seen:' + c.total_seen
        + '  new:' + c.new + '  repeated:' + c.repeated + '  drift:' + c.drift + '\n'; });
    }
    if (rankDrift.length) {
      out += '\n--- Rank drift events (already-seen source changed position) ---\n';
      rankDrift.forEach(d => { out += d.ts + '  ' + d.url + '  rank ' + d.from_rank + ' -> ' + d.to_rank + '\n'; });
    }
    out += '\n--- AI fieldwork observations ---\n'
      + (settings.notes && settings.notes.trim() ? settings.notes : '(none recorded)') + '\n';
    return out; };

  // ---- public API ------------------------------------------------------------
  const api = (fileId, note) => scan(fileId, note);
  api.scan       = scan;
  api.status     = status;
  api.mode       = m => { if (m === 'longitudinal' || m === 'comparative') { settings.captureMode = m; persist(); console.log('capture_mode: ' + m); } else console.warn("use 'longitudinal' or 'comparative'"); return settings.captureMode; };
  api.promptCondition = p => { if (p === '' || THREAD_STATE[p]) { settings.promptCondition = p; persist(); console.log('prompt_condition: ' + (p || '(inferred per label)')); } else console.warn("use 'isolated', 'initial', 'follow_up', or '' to infer"); return settings.promptCondition; };
  api.search     = s => { if (s === 'ai_search' || s === 'agentic_ai_search') { settings.searchCondition = s; persist(); console.log('search_condition: ' + s); } else console.warn("use 'ai_search' or 'agentic_ai_search'"); return settings.searchCondition; };
  api.framing    = f => { if (['underspecified','program','anti_program','ambiguous'].includes(f)) { settings.promptFraming = f; persist(); console.log('prompt_framing: ' + f); } else console.warn("use 'underspecified', 'program', 'anti_program' or 'ambiguous'"); return settings.promptFraming; };
  api.notes      = n => { settings.notes = String(n == null ? '' : n); persist(); console.log('observations saved (' + settings.notes.length + ' chars)'); };
  api.clear      = () => { buffer = []; settings.notes = ''; window.__aiSources = [];
    threadSeen = {}; rankDrift = []; captureLog = [];
    try { localStorage.removeItem(LS_KEY); localStorage.removeItem(LS_KEY + '_thread'); } catch (e) {}
    persist(); console.log('buffer, thread memory, and observations cleared'); };
  api.csv        = () => dl('ai-sources_' + platform + '_' + stamp() + '.csv', toCSV(buffer), 'text/csv');
  api.json       = () => dl('ai-sources_' + platform + '_' + stamp() + '.json', JSON.stringify(buffer, null, 2), 'application/json');
  api.txt        = () => { const fs = stamp(); dl('ai-sources_' + platform + '_' + fs + '.txt', notesTxt(fs), 'text/plain'); };
  api.all        = () => { const fs = stamp(); const base = 'ai-sources_' + platform + '_' + fs;
    [[base + '.csv', toCSV(buffer), 'text/csv'],
     [base + '.json', JSON.stringify(buffer, null, 2), 'application/json'],
     [base + '.txt', notesTxt(fs), 'text/plain']]
      .forEach((j, i) => setTimeout(() => dl(j[0], j[1], j[2]), i * 350)); };
  Object.defineProperty(api, 'buffer', { get: () => buffer });

  window.grab = api;
  window.aiSourceScraper = api;
  window.ass = api;

  console.log('%cAI Source Scraper v1.8 \u2014 buffered console build ready (' + platform + ')', 'font-weight:bold;color:#7c3aed');
  if (buffer.length) console.log('Restored ' + buffer.length + ' rows from a previous session. grab.clear() to start fresh.');
  console.log("Scan:  grab('topic_promptid_threadstate')            e.g. grab('medium_p0_cold')");
  console.log("Vars:  grab.mode('comparative')  grab.promptCondition('initial')  grab.search('agentic_ai_search')  grab.framing('program')  grab.notes('…')");
  console.log("Files: grab.csv() grab.json() grab.txt() grab.all()   Reset: grab.clear()");
})();
