// ==UserScript==
// @name         AI Source Scraper (Claude / Gemini / ChatGPT / Perplexity / Mistral / DeepSeek)
// @namespace    janna.dmi26.ai-source-scraper
// @version      1.8
// @description  Capture cited web sources and metadata from Claude, Gemini, ChatGPT, Perplexity, Mistral and DeepSeek for digital methods research. Records capture mode, prompt condition, search condition, prompt framing, citation status and search query; exports CSV + JSON + fieldwork-observations TXT.
// @match        https://claude.ai/*
// @match        https://gemini.google.com/*
// @match        https://chatgpt.com/*
// @match        https://chat.openai.com/*
// @match        https://www.perplexity.ai/*
// @match        https://perplexity.ai/*
// @match        https://chat.mistral.ai/*
// @match        https://chat.deepseek.com/*
// @grant        none
// @run-at       document-idle
// ==/UserScript==

/* AI Source Scraper — extension/userscript engine + panel
   (tool version lives in manifest.json / the userscript @version header)
   ---------------------------------------------------------------------------
   Captures cited web sources from the source/activity panels of Claude,
   Gemini, ChatGPT, Perplexity, Mistral and DeepSeek for digital methods
   research. Exports CSV + JSON +
   an "AI fieldwork observations" .txt companion (shared filename stamp).

   RESEARCH VARIABLES written into every exported row (all independent —
   the same metadata structure is available in both capture modes; the modes
   differ in how the researcher intends to RELATE the captures, not in what
   is collected):

   - capture_mode ("longitudinal" | "comparative"):
     Longitudinal = how does the response, source selection or interface
     develop or change over time or across a conversational sequence?
     Comparative = how does it differ across deliberately varied research
     conditions (different search modes, different prompt framings)?

   - prompt_condition ("isolated" | "initial" | "follow_up"): the
     conversational condition under which the prompt is issued. Isolated =
     no prior conversational context; Initial = opens a session/sequence;
     Follow-up = issued within an ongoing conversation, inheriting context.
     Maps onto the ad-hoc-vs-conversational-query distinction (Radlinski &
     Craswell, 2017; Dalton, Xiong & Callan, 2020). thread_state keeps the
     legacy two-way code for parseId() compatibility: isolated/initial →
     "cold", follow_up → "warm".

   - search_condition ("ai_search" | "agentic_ai_search"): the technical
     condition under which the response was generated.

   - prompt_framing ("underspecified" | "program" | "anti_program" |
     "ambiguous"): how the prompt is positioned epistemically.
     Underspecified = does not strongly orient the model; Program = aligns
     with/supports a position; Anti-program = contests a position;
     Ambiguous = competing orientations the model must negotiate.

   NOTE on versioning: the tool version lives in manifest.json "version".
   "manifest_version": 3 is Chrome's PLATFORM format — never change it and
   never confuse the two.

   Zero network requests. Zero analytics. Buffer + observations persist in
   page localStorage only (local to the user's browser, never transmitted).
   UI is built exclusively with createElement/textContent — no HTML string
   injection anywhere.                                                       */

(function () {
  'use strict';

  // ===== Platform ==========================================================
  const host = location.hostname;
  const PLATFORM = host.includes('claude.ai') ? 'claude'
    : host.includes('gemini.google') ? 'gemini'
    : (host.includes('chatgpt.com') || host.includes('chat.openai.com')) ? 'chatgpt'
    : (host === 'perplexity.ai' || host.endsWith('.perplexity.ai')) ? 'perplexity'
    : host === 'chat.mistral.ai' ? 'mistral'
    : host === 'chat.deepseek.com' ? 'deepseek'
    : 'unknown';

  // ===== Editable config ===================================================
  const denyHosts = ['claude.ai','gemini.google.com','chatgpt.com','chat.openai.com',
    'accounts.google.com','myaccount.google.com','policies.google.com','support.google.com',
    'help.openai.com','support.anthropic.com','auth.openai.com','cdn.oaistatic.com',
    'files.oaiusercontent.com',
    'perplexity.ai','mistral.ai','deepseek.com',
    // Library "full text" links that Perplexity adds to source cards for
    // signed-in users with an institutional library: not cited sources.
    'libkey.io'];
  const TRACKING_PARAMS = ['fbclid','gclid','gbraid','wbraid','msclkid','dclid','yclid',
    'mc_cid','mc_eid','igshid','_hsenc','_hsmi','vero_id','oly_anon_id','oly_enc_id'];
  // Bump PANEL_VERSION together with manifest.json "version" / userscript @version.
  // Used to replace stale panels injected by older co-installed copies
  // (e.g. an outdated userscript loading before the extension).
  const PANEL_VERSION = '1.8';
  const GITHUB_URL = 'https://github.com/jannajoceli/ai-source-scraper';
  const DOI_URL = 'https://doi.org/10.5281/zenodo.20945556';
  const CITATION_BLOCK =
    'Generated with AI Source Scraper.\n' +
    'Cite: Omena, J. J. (2026). AI Source Scraper [Computer software]. Zenodo. ' + DOI_URL + '\n' +
    'Source: ' + GITHUB_URL + '\n';
  // =========================================================================

  const sleep = ms => new Promise(r => setTimeout(r, ms));

  // ===== URL helpers =======================================================
  const isExt = a => {
    // Never capture the scraper's own panel links (citation footer: Zenodo
    // DOI and GitHub). Fixed in v1.8: earlier versions could sweep them in
    // as if they were cited sources.
    if (a.closest && a.closest('#ai-source-scraper')) return false;
    let u; try { u = new URL(a.href, location.href); } catch (e) { return false; }
    if (!/^https?:$/.test(u.protocol)) return false;
    const hn = u.hostname.replace(/^www\./, '');
    return !denyHosts.some(d => hn === d || hn.endsWith('.' + d));
  };
  const looksHost = l => /^[a-z0-9][a-z0-9.-]*\.[a-z]{2,}$/i.test(l) && !l.includes(' ');
  const reg = hn => { hn = hn.replace(/^www\./, ''); const p = hn.split('.');
    if (p.length <= 2) return hn;
    const t2 = ['co.uk','ac.uk','gov.uk','org.uk','com.au','co.jp','com.br','co.nz','co.za','com.sg'];
    return t2.includes(p.slice(-2).join('.')) ? p.slice(-3).join('.') : p.slice(-2).join('.'); };
  const stripTracking = u => { [...u.searchParams.keys()].forEach(k => {
      if (/^utm_/i.test(k) || TRACKING_PARAMS.includes(k.toLowerCase())) u.searchParams.delete(k); });
    return u; };
  const cleanUrl = url => { try { return stripTracking(new URL(url)).href; } catch (e) { return url; } };
  const keyOf = url => { try { const u = stripTracking(new URL(url)); u.hash = ''; return u.href; } catch (e) { return url; } };

  // Gemini grounding-redirect unwrap — string parsing only, never fetched.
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

  // ===== file_id parsing (same convention as console-buffered build) =======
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

  // ===== Incremental capture (fixes: re-scanning a thread re-emitted every
  // source every time, with no memory of what was already captured) =======
  // DEDUP KEY: clean_url (post redirect-unwrap, tracking-stripped) — see
  // unwrapRedirect() above. If a Gemini redirect is opaque (destination not
  // recoverable from the wrapper), clean_url stays the wrapper itself; two
  // opaque wrappers for what is conceptually the same source will NOT be
  // recognised as duplicates, since the tool never fetches to resolve them
  // (zero network requests is a hard constraint). Documented limitation.
  // THREAD SCOPE: keyed by page_url. Each conversation has a distinct URL
  // on Claude/ChatGPT/Gemini, so this is the automatic "same thread"
  // boundary. Not cleared between scans — only "clear buffer" resets it.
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

  // ===== DOM detection (structure-based; no CSS-class selectors) ===========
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

  // ===== Record extraction =================================================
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
    return { capture_id: meta.captureId, file_id: meta.fileId,
      capture_date: meta.date, capture_timestamp: meta.ts, platform: PLATFORM,
      capture_mode: meta.captureMode,
      topic: meta.parsed.topic, prompt_id: meta.parsed.prompt_id,
      thread_state: meta.threadState, prompt_condition: meta.promptCondition,
      search_condition: meta.searchCondition, prompt_framing: meta.promptFraming,
      page_url: location.href, page_title: document.title,
      session_label: meta.sessionLabel, note: meta.note,
      source_type: lines.length >= 3 ? 'panel' : 'inline',
      citation_status: '', search_query: '',
      url: un.url, clean_url: cleanUrl(un.url), redirect_url: un.redirect_url,
      hostname, domain: reg(hostname),
      title: listTitle || rest[0] || '', description: listTitle ? '' : rest.slice(1).join(' '),
      favicon: img ? img.src : '',
      // Internal flags (removed before export): the link is a whole source
      // card; the link sits inside answer prose; search query shown for it.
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

  const autoScroll = async (sc, map, meta, onTick) => {
    const saved = sc.scrollTop;
    try { sc.scrollTop = 0; } catch (e) {}
    await sleep(120);
    let last = map.size, stable = 0;
    for (let i = 0; i < 400; i++) {
      harvest(sc, map, meta);
      if (map.size !== last) { last = map.size; if (onTick) onTick(map.size); }
      const atBottom = sc.scrollTop + sc.clientHeight >= sc.scrollHeight - 4;
      sc.scrollTop = sc.scrollTop + Math.max(120, Math.floor(sc.clientHeight * 0.8));
      await sleep(170);
      if (atBottom) { stable++; if (stable >= 4) break; } else stable = 0;
    }
    harvest(sc, map, meta);
    try { sc.scrollTop = saved; } catch (e) {}
  };

  // ===== Persistent state (page localStorage — local only, never sent) =====
  const LS_KEY = '__aiSourceScraper_ext_v13';
  let state = { buffer: [], notes: '', sessionLabel: '',
    captureMode: 'longitudinal', promptCondition: 'isolated',
    searchCondition: 'ai_search', promptFraming: 'underspecified',
    threadSeen: {}, rankDrift: [], captureLog: [] };
  try { const saved = localStorage.getItem(LS_KEY);
    if (saved) state = Object.assign(state, JSON.parse(saved)); } catch (e) {}
  const persist = () => { try { localStorage.setItem(LS_KEY, JSON.stringify(state)); } catch (e) {} };

  // isolated/initial → cold (fresh thread), follow_up → warm.
  const THREAD_STATE = { isolated: 'cold', initial: 'cold', follow_up: 'warm' };

  const effectiveFileId = () => {
    const label = (state.sessionLabel || '').trim();
    if (state.captureMode === 'comparative') return label; // no cold/warm append
    const ts = THREAD_STATE[state.promptCondition] || 'cold';
    if (!label) return ts;
    return new RegExp('(^|_)(cold|warm)$', 'i').test(label) ? label : label + '_' + ts;
  };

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

  // ===== Scan ==============================================================
  async function scan(onTick) {
    const ts = new Date().toISOString();
    const meta = {
      captureId: 'cap_' + Date.now(),
      fileId: effectiveFileId(),
      sessionLabel: (state.sessionLabel || '').trim(),
      note: state.notes || '',
      captureMode: state.captureMode === 'comparative' ? 'comparative' : 'longitudinal',
      // Mode-specific variables: prompt_condition is Longitudinal-only,
      // prompt_framing is Comparative-only (empty string when not applicable).
      promptCondition: state.captureMode === 'comparative' ? '' : state.promptCondition,
      threadState: state.captureMode === 'comparative'
        ? (parseId(effectiveFileId()).thread_state || '')
        : (THREAD_STATE[state.promptCondition] || 'cold'),
      searchCondition: state.searchCondition,
      promptFraming: state.captureMode === 'comparative' ? state.promptFraming : '',
      ts, date: ts.slice(0, 10),
      parsed: parseId(effectiveFileId()),
      pageUrl: location.href,
    };
    const map = new Map();
    for (const sc of findContainers()) await autoScroll(sc, map, meta, onTick);
    if (PLATFORM === 'deepseek') {
      for (const t of dsTriggers()) {
        if (await dsOpenPanel(t))
          for (const sc of findContainers()) await autoScroll(sc, map, meta, onTick);
      }
    }
    const harvested = [...map.values()].map((r, i) => ({ rank: i + 1, ...r }));
    annotate(harvested);

    // Incremental capture: only genuinely new sources become rows; already-
    // seen sources are suppressed, with rank changes logged separately.
    const { newRows, driftEvents, repeatedCount } =
      partitionCapture(meta.pageUrl, state.threadSeen, harvested);
    state.buffer = state.buffer.concat(newRows);
    state.rankDrift = state.rankDrift.concat(driftEvents);
    state.captureLog.push({ capture_id: meta.captureId, ts: meta.ts,
      page_url: meta.pageUrl, total_seen: harvested.length,
      new: newRows.length, repeated: repeatedCount, drift: driftEvents.length });
    persist();
    return newRows;
  }

  // ===== Export ============================================================
  const toCSV = rows => { if (!rows.length) return '';
    const cols = Object.keys(rows[0]);
    return [cols.join(',')].concat(rows.map(r =>
      cols.map(c => '"' + String(r[c] == null ? '' : r[c]).replace(/"/g, '""') + '"').join(','))).join('\n'); };
  const stamp = () => new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);

  function download(name, content, mime) {
    try {
      const blob = new Blob([content], { type: mime });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a'); a.href = url; a.download = name;
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1500);
    } catch (e) {
      navigator.clipboard.writeText(content);
      alert('Download blocked by the page. Data copied to clipboard — paste into a file.');
    }
  }

  function summarise(rows) {
    const dom = {};
    rows.forEach(r => { dom[r.domain] = (dom[r.domain] || 0) + 1; });
    const caps = new Set(rows.map(r => r.capture_id)).size;
    const types = {};
    rows.forEach(r => { types[r.source_type] = (types[r.source_type] || 0) + 1; });
    const top = Object.entries(dom).sort((a, b) => b[1] - a[1]).slice(0, 6);
    return { total: rows.length, captures: caps, uniqueDomains: Object.keys(dom).length, top, types };
  }

  function notesTxt(fileStamp) {
    const s = summarise(state.buffer);
    const typeStr = Object.entries(s.types).map(t => t[0] + ': ' + t[1]).join(' · ') || 'none';
    let out = CITATION_BLOCK + '\n'
      + '--- Capture session ---\n'
      + 'Platform: ' + PLATFORM + '\n'
      + 'Exported: ' + new Date().toISOString() + ' (file stamp: ' + fileStamp + ')\n'
      + 'Total rows: ' + s.total + ' across ' + s.captures + ' capture(s) · '
      + s.uniqueDomains + ' unique domains\n'
      + 'Source types: ' + typeStr + '\n';
    if (state.captureLog.length) {
      out += '\n--- Capture log (incremental — new/repeated per scan) ---\n';
      state.captureLog.forEach(c => {
        out += c.ts + '  ' + c.capture_id + '  seen:' + c.total_seen
          + '  new:' + c.new + '  repeated:' + c.repeated + '  drift:' + c.drift + '\n';
      });
    }
    if (state.rankDrift.length) {
      out += '\n--- Rank drift events (already-seen source changed position) ---\n';
      state.rankDrift.forEach(d => {
        out += d.ts + '  ' + d.url + '  rank ' + d.from_rank + ' -> ' + d.to_rank + '\n';
      });
    }
    out += '\n--- AI fieldwork observations ---\n'
      + (state.notes && state.notes.trim() ? state.notes : '(none recorded)') + '\n';
    return out;
  }

  function exportFiles(which) {
    const fs = stamp();
    const base = 'ai-sources_' + PLATFORM + '_' + fs;
    const jobs = [];
    if (which.includes('csv'))  jobs.push([base + '.csv',  toCSV(state.buffer), 'text/csv']);
    if (which.includes('json')) jobs.push([base + '.json', JSON.stringify(state.buffer, null, 2), 'application/json']);
    if (which.includes('txt'))  jobs.push([base + '.txt',  notesTxt(fs), 'text/plain']);
    jobs.forEach((j, i) => setTimeout(() => download(j[0], j[1], j[2]), i * 350));
  }

  // ===== UI (createElement/textContent only — no HTML string injection) ====
  const C = {
    bg: '#1a1638', input: '#221d45', border: '#4f46e5',
    grad: 'linear-gradient(135deg,#4f46e5,#7c3aed)',
    label: '#a89fe0', text: '#eee', summary: '#c9c3ee',
    divider: '#35306b', footer: '#7a72b0', sig: '#b9b3e8', sub: '#2a2555',
  };

  function el(tag, styles, text) {
    const n = document.createElement(tag);
    if (styles) Object.assign(n.style, styles);
    if (text != null) n.textContent = text;
    return n;
  }
  const fieldLabel = t => el('label',
    { fontSize: '10px', color: C.label, display: 'block', marginBottom: '3px' }, t);
  const inputStyle = {
    background: C.input, border: '1px solid ' + C.border, borderRadius: '6px',
    color: C.text, padding: '6px 8px', outline: 'none', width: '100%',
    boxSizing: 'border-box', font: '12px/1.4 -apple-system,Segoe UI,Roboto,sans-serif',
  };
  function selectField(labelText, options, current, onChange) {
    const wrap = el('div');
    wrap.appendChild(fieldLabel(labelText));
    const sel = el('select', inputStyle);
    options.forEach(([value, text]) => {
      const o = el('option', null, text); o.value = value; sel.appendChild(o);
    });
    sel.value = current;
    sel.addEventListener('change', () => onChange(sel.value));
    wrap.appendChild(sel);
    return { wrap, sel };
  }
  function makeMark(size) {
    const NS = 'http://www.w3.org/2000/svg';
    const s = (tag, attrs) => { const n = document.createElementNS(NS, tag);
      Object.entries(attrs).forEach(([k, v]) => n.setAttribute(k, v)); return n; };
    const svg = s('svg', { width: size, height: size, viewBox: '0 0 120 120', 'aria-hidden': 'true' });
    svg.style.flex = '0 0 auto';
    const defs = s('defs', {});
    const g = s('linearGradient', { id: 'ass-pill-tile', x1: '0', y1: '0', x2: '1', y2: '1' });
    g.appendChild(s('stop', { offset: '0', 'stop-color': '#4f46e5' }));
    g.appendChild(s('stop', { offset: '1', 'stop-color': '#7c3aed' }));
    defs.appendChild(g); svg.appendChild(defs);
    svg.appendChild(s('rect', { width: '120', height: '120', rx: '28', fill: 'url(#ass-pill-tile)' }));
    svg.appendChild(s('circle', { cx: '42', cy: '35', r: '5', fill: '#22d3ee' }));
    svg.appendChild(s('circle', { cx: '62', cy: '29', r: '4.5', fill: '#ffffff' }));
    svg.appendChild(s('circle', { cx: '82', cy: '37', r: '5', fill: '#f59e0b' }));
    svg.appendChild(s('path', { d: 'M30 49 H90 L66 71 H54 Z', fill: '#ffffff', 'fill-opacity': '0.16',
      stroke: '#ffffff', 'stroke-opacity': '0.8', 'stroke-width': '3', 'stroke-linejoin': 'round' }));
    [[79, '1'], [93, '0.85'], [107, '0.6']].forEach(([y, o]) =>
      svg.appendChild(s('rect', { x: '34', y: String(y), width: '52', height: '9', rx: '4.5',
        fill: '#ffffff', 'fill-opacity': o })));
    return svg;
  }
  function smallButton(text) {
    return el('button', {
      flex: '1', textAlign: 'center', background: C.sub,
      border: '1px solid ' + C.border, borderRadius: '6px',
      color: C.summary, padding: '6px', cursor: 'pointer', fontSize: '11px',
    }, text);
  }

  function buildUI() {
    const existing = document.getElementById('ai-source-scraper');
    if (existing) {
      // Same version already on the page: nothing to do. Older or unstamped
      // panel (a stale userscript/extension copy): replace it — the newest
      // build must always win, regardless of injection order.
      if (existing.dataset.assVersion === PANEL_VERSION) return;
      existing.remove();
    }
    // Container: holds the minimised pill and the full panel. v1.8: the
    // panel ALWAYS starts minimised (maintainer decision) and opens only
    // when the pill is clicked; the – control shrinks it back to the pill.
    const box = el('div', {
      position: 'fixed', bottom: '16px', right: '16px', zIndex: '2147483647',
      font: '12px/1.4 -apple-system,Segoe UI,Roboto,sans-serif',
    });
    box.id = 'ai-source-scraper';
    box.dataset.assVersion = PANEL_VERSION;

    const pill = el('div', {
      display: 'flex', alignItems: 'center', gap: '8px', cursor: 'pointer',
      background: C.bg, color: '#fff', border: '1px solid ' + C.border,
      borderRadius: '999px', padding: '6px 12px 6px 6px',
      boxShadow: '0 4px 16px rgba(0,0,0,.35)', userSelect: 'none',
    });
    pill.setAttribute('role', 'button');
    pill.setAttribute('tabindex', '0');
    pill.setAttribute('aria-label', 'Open AI Source Scraper');
    pill.appendChild(makeMark(22));
    pill.appendChild(el('span', { fontSize: '12px', fontWeight: '600' }, 'AI Source Scraper'));
    pill.appendChild(el('span', { fontSize: '11px', color: C.sig }, 'v' + PANEL_VERSION));
    pill.appendChild(el('span', { fontSize: '12px', color: C.sig }, '⌃'));
    box.appendChild(pill);

    const panel = el('div', {
      display: 'none', width: '300px',
      background: C.bg, color: C.text, border: '1px solid ' + C.border,
      borderRadius: '10px', boxShadow: '0 6px 24px rgba(0,0,0,.45)', overflow: 'hidden',
    });
    box.appendChild(panel);
    const openPanel = () => { pill.style.display = 'none'; panel.style.display = 'block'; };
    const closePanel = () => { panel.style.display = 'none'; pill.style.display = 'flex'; };
    pill.addEventListener('click', openPanel);
    pill.addEventListener('keydown', e => {
      if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openPanel(); }
    });

    // header
    const head = el('div', { display: 'flex', alignItems: 'center',
      justifyContent: 'space-between', padding: '8px 10px', background: C.grad });
    const title = el('strong', { fontSize: '12px', color: '#fff' },
      'AI Source Scraper · ' + PLATFORM);
    const headRight = el('div', { display: 'flex', alignItems: 'center', gap: '8px' });
    // Visible version label — single source of truth (PANEL_VERSION), so the
    // label can never disagree with the stale-panel replacement logic.
    const verTag = el('span', { fontSize: '10px', color: 'rgba(255,255,255,.8)' },
      'v' + PANEL_VERSION);
    const minBtn = el('span', { cursor: 'pointer', opacity: '.8',
      padding: '0 4px', color: '#fff' }, '–');
    minBtn.setAttribute('role', 'button');
    minBtn.setAttribute('aria-label', 'Minimise AI Source Scraper');
    headRight.appendChild(verTag); headRight.appendChild(minBtn);
    head.appendChild(title); head.appendChild(headRight);
    panel.appendChild(head);

    // body
    const body = el('div', { padding: '10px', display: 'flex',
      flexDirection: 'column', gap: '8px' });
    panel.appendChild(body);

    // --- Capture mode toggle ---
    const modeWrap = el('div');
    modeWrap.appendChild(fieldLabel('Capture mode'));
    const modeRow = el('div', { display: 'flex', gap: '0', background: C.input,
      border: '1px solid ' + C.border, borderRadius: '6px', padding: '2px' });
    const modeBtns = [];
    [['longitudinal', 'Longitudinal'], ['comparative', 'Comparative']].forEach(([value, text]) => {
      const b = el('div', { flex: '1', textAlign: 'center', padding: '5px',
        borderRadius: '5px', cursor: 'pointer' }, text);
      b.dataset.mode = value;
      b.addEventListener('click', () => { state.captureMode = value; persist(); paintMode(); paintFields(); });
      modeBtns.push(b); modeRow.appendChild(b);
    });
    function paintMode() {
      modeBtns.forEach(b => {
        const on = b.dataset.mode === state.captureMode;
        b.style.background = on ? C.grad : 'transparent';
        b.style.color = on ? '#fff' : C.label;
        b.style.fontWeight = on ? '500' : '400';
      });
    }
    modeWrap.appendChild(modeRow);
    body.appendChild(modeWrap);

    // --- Session label ---
    const labelWrap = el('div');
    labelWrap.appendChild(fieldLabel('Session label'));
    const labelInput = el('input', inputStyle);
    labelInput.placeholder = 'e.g. dataviz_p1_agentic';
    labelInput.value = state.sessionLabel || '';
    labelInput.addEventListener('input', () => { state.sessionLabel = labelInput.value; persist(); });
    labelWrap.appendChild(labelInput);

    // --- Prompt condition ---
    const pc = selectField('Prompt condition', [
      ['isolated', 'Isolated (one chat only)'], ['initial', 'Initial (opens a sequence)'], ['follow_up', 'Follow-up (same chat)'],
    ], state.promptCondition, v => { state.promptCondition = v; persist(); });

    // --- Prompt framing (Comparative mode only) ---
    const pf = selectField('Prompt framing', [
      ['underspecified', 'Underspecified'], ['program', 'Program'],
      ['anti_program', 'Anti-program'], ['ambiguous', 'Ambiguous'],
    ], state.promptFraming, v => { state.promptFraming = v; persist(); });

    // --- Search condition (both modes) ---
    const sc = selectField('Search condition', [
      ['ai_search', 'AI search'], ['agentic_ai_search', 'Agentic AI search'],
    ], state.searchCondition, v => { state.searchCondition = v; persist(); });

    // Field order (v1.5): Capture mode → Search condition → mode-specific
    // field → Session label → observations.
    body.appendChild(sc.wrap);
    body.appendChild(pc.wrap);
    body.appendChild(pf.wrap);
    body.appendChild(labelWrap);


    // Mode-specific fields (ESSENTIAL methodological distinction):
    // Longitudinal -> Prompt condition only; Comparative -> Prompt framing only.
    function paintFields() {
      const comparative = state.captureMode === 'comparative';
      pc.wrap.style.display = comparative ? 'none' : 'block';
      pf.wrap.style.display = comparative ? 'block' : 'none';
    }

    // --- AI fieldwork observations ---
    const notesWrap = el('div');
    notesWrap.appendChild(fieldLabel('AI fieldwork observations'));
    const notesArea = el('textarea', Object.assign({}, inputStyle,
      { resize: 'vertical', minHeight: '40px' }));
    notesArea.placeholder = 'Observations, anomalies, context for this capture session…';
    notesArea.value = state.notes || '';
    notesArea.addEventListener('input', () => { state.notes = notesArea.value; persist(); });
    notesWrap.appendChild(notesArea);
    body.appendChild(notesWrap);

    // --- Primary button ---
    const scanBtn = el('button', {
      background: C.grad, border: 'none', borderRadius: '6px', color: '#fff',
      padding: '8px', cursor: 'pointer', fontWeight: '600', width: '100%',
    }, 'Scan and add to session');
    body.appendChild(scanBtn);

    // --- Summary ---
    const summaryEl = el('div', { fontSize: '11px', color: C.summary,
      whiteSpace: 'pre-wrap' });
    body.appendChild(summaryEl);
    let lastCaptureCount = null;
    function render() {
      const s = summarise(state.buffer);
      summaryEl.textContent = !s.total
        ? 'No captures yet this session.'
        : (lastCaptureCount != null ? 'This capture: ' + lastCaptureCount + ' sources\n' : '')
          + 'Buffer total: ' + s.total + ' rows across ' + s.captures + ' capture(s) · '
          + s.uniqueDomains + ' domains'
          + (s.top.length ? '\nTop: ' + s.top.map(t => t[0] + ' (' + t[1] + ')').join(', ') : '');
    }

    scanBtn.addEventListener('click', async () => {
      scanBtn.disabled = true; scanBtn.textContent = 'Scanning…';
      const rows = await scan(n => { scanBtn.textContent = 'Scanning… ' + n; });
      lastCaptureCount = rows.length;
      scanBtn.disabled = false; scanBtn.textContent = 'Scan and add to session';
      render();
    });

    // --- Download all (standalone — restored per maintainer request; do not
    //     nest this inside the disclosure again without explicit sign-off) ---
    const allBtn = el('button', {
      width: '100%', textAlign: 'center', background: C.sub,
      border: '1px solid ' + C.border, borderRadius: '6px',
      color: C.text, padding: '7px', cursor: 'pointer', fontSize: '12px', fontWeight: '600',
    }, 'Download all (CSV + JSON + TXT)');
    allBtn.addEventListener('click', () => exportFiles(['csv', 'json', 'txt']));
    body.appendChild(allBtn);

    // --- Download files separately (collapsed disclosure — individual files only) ---
    const disc = el('div', { border: '1px solid ' + C.divider,
      borderRadius: '6px', overflow: 'hidden' });
    const discHead = el('div', { textAlign: 'center', color: C.label,
      fontSize: '11px', padding: '5px', cursor: 'pointer' },
      'Download files separately ⌄');
    const discBody = el('div', { display: 'none', gap: '6px', padding: '6px' });
    const csvBtn = smallButton('CSV'), jsonBtn = smallButton('JSON'), txtBtn = smallButton('TXT');
    csvBtn.addEventListener('click', () => exportFiles(['csv']));
    jsonBtn.addEventListener('click', () => exportFiles(['json']));
    txtBtn.addEventListener('click', () => exportFiles(['txt']));
    discBody.appendChild(csvBtn); discBody.appendChild(jsonBtn); discBody.appendChild(txtBtn);
    discHead.addEventListener('click', () => {
      const open = discBody.style.display !== 'none';
      discBody.style.display = open ? 'none' : 'flex';
      discHead.textContent = open ? 'Download files separately ⌄' : 'Download files separately ⌃';
    });
    disc.appendChild(discHead); disc.appendChild(discBody);
    body.appendChild(disc);

    // --- Clear buffer ---
    const clearBtn = el('button', {
      background: 'transparent', border: 'none', color: C.label,
      cursor: 'pointer', fontSize: '11px', textDecoration: 'underline',
    }, 'clear buffer');
    clearBtn.addEventListener('click', () => {
      if (state.notes && state.notes.trim()
        && !confirm('Your AI fieldwork observations will be lost with the buffer. Clear anyway?')) return;
      if (state.buffer.length
        && !confirm('Clear ' + state.buffer.length + ' buffered row(s)? This cannot be undone.')) return;
      state.buffer = []; state.notes = ''; notesArea.value = '';
      state.threadSeen = {}; state.rankDrift = []; state.captureLog = [];
      lastCaptureCount = null; persist(); render();
    });
    body.appendChild(clearBtn);

    // --- Citation footer ---
    const foot = el('div', { borderTop: '1px solid ' + C.divider,
      marginTop: '2px', paddingTop: '6px', textAlign: 'center',
      fontSize: '10px', color: C.footer });
    foot.appendChild(document.createTextNode('Using this in research? Please cite it.'));
    foot.appendChild(el('br'));
    const doiA = el('a', { color: C.footer }, 'Zenodo DOI');
    doiA.href = DOI_URL; doiA.target = '_blank'; doiA.rel = 'noopener';
    const ghA = el('a', { color: C.footer }, 'GitHub');
    ghA.href = GITHUB_URL; ghA.target = '_blank'; ghA.rel = 'noopener';
    foot.appendChild(doiA);
    foot.appendChild(document.createTextNode(' · '));
    foot.appendChild(ghA);
    body.appendChild(foot);

    // --- Signature (kept readable; slightly lighter than the footer) ---
    // Signature — maintainer requires this line comfortably readable (10px+).
    body.appendChild(el('div', { textAlign: 'center', fontSize: '10px',
      color: C.sig }, 'Made with ♡ & ✨ by Janna Joceli Omena'));

    minBtn.addEventListener('click', closePanel);

    document.body.appendChild(box);
    paintMode(); paintFields(); render();
  }

  // ===== Console API =======================================================
  window.aiSourceScraper = {
    scan: () => scan(),
    get buffer() { return state.buffer; },
    csv: () => toCSV(state.buffer),
    json: () => JSON.stringify(state.buffer, null, 2),
    clear: () => { state.buffer = []; state.notes = ''; persist(); },
    setLabel: s => { state.sessionLabel = String(s == null ? '' : s); persist(); },
    setMode: m => { if (m === 'longitudinal' || m === 'comparative') { state.captureMode = m; persist(); } },
    setPromptCondition: p => { if (THREAD_STATE[p]) { state.promptCondition = p; persist(); } },
    setSearchCondition: s => { if (s === 'ai_search' || s === 'agentic_ai_search') { state.searchCondition = s; persist(); } },
    setPromptFraming: f => { if (['underspecified','program','anti_program','ambiguous'].includes(f)) { state.promptFraming = f; persist(); } },
    setNotes: n => { state.notes = String(n == null ? '' : n); persist(); },
    exportAll: () => exportFiles(['csv', 'json', 'txt']),
  };

  if (document.body) buildUI();
  else window.addEventListener('DOMContentLoaded', buildUI);
})();
