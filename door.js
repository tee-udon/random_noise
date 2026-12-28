/* The door to an album: it asks for the four words, fetches the scrambled boxes, opens them on this device and keeps them here. From then on the album
   needs neither the words nor the internet. Nothing is sent anywhere: the page only fetches files that are the same for everybody. */
import { BOX, SEALED, boxKey, fits, read64, readWords, unlock, unseal } from './lock.js';
import { Album, esc, give, megabytes, plural } from './album.js';

const root = document.querySelector('#album'), PREVIEW = 'preview' in document.documentElement.dataset;          // on the Mac of the person who shares it, before it goes online: nothing is kept
const AS = PREVIEW && new URLSearchParams(location.search).get('as');          // the preview can show it as on an iphone, an android phone or a computer
const APPLE = AS ? AS === 'iphone' : /iPhone|iPad|iPod/.test(navigator.userAgent) || /Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1, ANDROID = AS ? AS === 'android' : /Android/.test(navigator.userAgent);
const HOME = navigator.standalone === true || matchMedia('(display-mode: standalone)').matches, INSIDE = /FBAN|FBAV|Instagram|\bLine\/|MicroMessenger|Snapchat|TikTok|BytedanceWebview/i.test(navigator.userAgent);          // INSIDE: opened inside another app
/* Safari clears what a page keeps if you don't visit it for a week, unless it is on the Home Screen or in the Dock. The preview shows what the others see. */
const CLEARS = !PREVIEW && !HOME && (APPLE || /^((?!Chrom|Android|Edg|Firefox).)*Safari/.test(navigator.userAgent));
const SHARE = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 15V3.5M8 7l4-4 4 4M7.5 10.5H5.5v10h13v-10h-2" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/></svg>';
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'], day = s => { const d = new Date(s * 1000); return `${MONTHS[d.getMonth()]} ${d.getDate()}`; }, until = s => `${day(s)}, ${new Date(s * 1000).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' }).replace(/\s/g, ' ')}`;          // with the time: your day may not be the day of the person who sent it
const wait = ms => new Promise(done => setTimeout(done, ms)), $ = s => root.querySelector(s);
const page = html => { root.className = 'door'; root.innerHTML = `<div class="card">${html}</div>`; };
let install = null, album = null, all = null;          // all: what the album is made of, to save it as one file
addEventListener('beforeinstallprompt', e => { e.preventDefault(); install = e; });
addEventListener('appinstalled', () => navigator.storage?.persist?.().catch(() => {}));

/* ---- what is kept on this device ---- */
let shelf;
const open = () => shelf ??= new Promise((ok, no) => {
  const r = indexedDB.open('photo-albums', 1);
  r.onupgradeneeded = () => { r.result.createObjectStore('albums', { keyPath: 'id' }); r.result.createObjectStore('boxes'); };
  r.onsuccess = () => { r.result.onclose = () => { shelf = null; }; ok(r.result); };
  r.onerror = () => no(r.error);
});
async function touch(store, mode, work) {
  for (let turn = 0; ; turn++) {
    try {
      const db = await open();
      return await new Promise((ok, no) => { const t = db.transaction(store, mode), out = work(t.objectStore(store)); t.oncomplete = () => ok(out?.result); t.onerror = t.onabort = () => no(t.error || new Error('Not kept')); });
    } catch (e) { shelf = null; if (turn || e.name === 'QuotaExceededError') throw e; }          // a phone may close it while the page sleeps, so open it once more
  }
}
const inHand = new Map();                       // in the preview, boxes stay in the page only
const kept = {
  albums: () => PREVIEW ? [] : touch('albums', 'readonly', s => s.getAll()),
  save: a => PREVIEW ? null : touch('albums', 'readwrite', s => s.put(a)),
  box: (id, n) => PREVIEW ? inHand.get(n) : touch('boxes', 'readonly', s => s.get([id, n])),
  put: (id, n, data) => PREVIEW ? inHand.set(n, data) : touch('boxes', 'readwrite', s => s.put(data, [id, n])),
  numbers: id => PREVIEW ? [...inHand.keys()] : touch('boxes', 'readonly', s => s.getAllKeys(IDBKeyRange.bound([id, 0], [id, Infinity]))).then(keys => keys.map(k => k[1])),
  async drop(id) { if (PREVIEW) return; await touch('boxes', 'readwrite', s => s.delete(IDBKeyRange.bound([id, 0], [id, Infinity]))); await touch('albums', 'readwrite', s => s.delete(id)); }
};

/** The boxes of an album: from this device, or else from the web. */
class Boxes {
  constructor(about) { Object.assign(this, { about, near: new Map(), coming: new Map(), have: new Set() }); }
  async start() { this.have = new Set(await kept.numbers(this.about.id)); if (this.about.K) this.key = await boxKey(this.about.K); return this; }
  get missing() { return Array.from({ length: this.about.boxes }, (_, n) => n).filter(n => !this.have.has(n)); }

  /** An open box. The last few stay at hand. */
  async box(n) {
    const old = this.near.get(n);
    if (old) { this.near.delete(n); this.near.set(n, old); return old; }
    const box = this.have.has(n) ? Promise.resolve(kept.box(this.about.id, n)).then(b => { if (!b) { this.have.delete(n); throw new Error(`Box ${n} is gone`); } return new Uint8Array(b); }) : this.fetch(n);
    this.near.set(n, box);
    box.catch(() => this.near.delete(n));
    if (this.near.size > 6) this.near.delete(this.near.keys().next().value);
    return box;
  }
  fetch(n) {
    if (!this.coming.has(n)) this.coming.set(n, (async () => {
      const { id, boxes } = this.about, r = await fetch(`a/${id}/${n}.box`, { cache: 'no-store' });          // the page keeps it, so the browser doesn't have to keep it a second time
      if (!r.ok) throw Object.assign(new Error(`Box ${n}: ${r.status}`), { gone: r.status === 404 });
      const data = new Uint8Array(await r.arrayBuffer());
      if (data.length !== SEALED) throw new Error(`Box ${n} came only in part`);
      const box = await unseal(this.key, id, n, boxes, data).catch(() => { throw Object.assign(new Error(`Box ${n} doesn't open`), { broken: true }); });
      await kept.put(id, n, box.buffer);
      this.have.add(n);
      return box;
    })().finally(() => this.coming.delete(n)));
    return this.coming.get(n);
  }
  async read(from, size) {
    const out = new Uint8Array(size);
    for (let done = 0; done < size;) { const n = Math.floor((from + done) / BOX), part = (await this.box(n)).subarray(from + done - n * BOX, Math.min(BOX, from + size - n * BOX)); out.set(part, done); done += part.length; }
    return out;
  }
  /** Fetch all that is missing, three at a time, and go on when the internet comes back. */
  async all(tell) {
    const left = this.missing, work = async () => {
      for (let pause = 1000; left.length;) {
        const n = left.shift();
        try { await this.fetch(n); pause = 1000; tell(this.have.size, ''); } catch (e) {
          if (e.gone || e.broken || e.name === 'QuotaExceededError') throw e;
          left.unshift(n);
          tell(this.have.size, 'Waiting for the internet');
          await wait(pause = Math.min(pause * 1.7, 15e3));
        }
      }
    };
    await Promise.all([work(), work(), work()]);
  }
}

/** The start of an album says how long its list is. The list says what is in it and where. */
async function listOf(boxes) {
  const head = await boxes.read(0, 4), size = new DataView(head.buffer).getUint32(0), packed = await boxes.read(4, size);
  return { list: await new Response(new Blob([packed]).stream().pipeThrough(new DecompressionStream('gzip'))).json(), start: 4 + size };
}

/* ---- the pages ---- */
const link = () => { const [, id, secret] = location.hash.match(/^#([\w-]{11})\.([\w-]{22})$/) || []; return id ? { id, secret } : null; };

async function start() {
  if (top !== self && !PREVIEW) return page('<h1>Photo album</h1><p>Open this page in a window of its own.</p>');
  const sharp = await Object.assign(new Image(), { src: 'data:image/avif;base64,AAAAIGZ0eXBhdmlmAAAAAGF2aWZtaWYxbWlhZk1BMUIAAAD5bWV0YQAAAAAAAAAvaGRscgAAAAAAAAAAcGljdAAAAAAAAAAAAAAAAFBpY3R1cmVIYW5kbGVyAAAAAA5waXRtAAAAAAABAAAAHmlsb2MAAAAARAAAAQABAAAAAQAAASEAAAATAAAAKGlpbmYAAAAAAAEAAAAaaW5mZQIAAAAAAQAAYXYwMUNvbG9yAAAAAGppcHJwAAAAS2lwY28AAAAUaXNwZQAAAAAAAAAQAAAAEAAAABBwaXhpAAAAAAMICAgAAAAMYXYxQ4EADAAAAAATY29scm5jbHgAAgACAAIAAAAAF2lwbWEAAAAAAAAAAQABBAECgwQAAAAbbWRhdAoGGAz/2wCAMgkfAAAAWAAAQAU=' }).decode().then(() => true, () => false);
  if (!crypto?.subtle || !window.DecompressionStream || !window.indexedDB || !sharp) return page('<h1>Photo album</h1><p>This browser is too old for the album. It works in Safari on iOS 16.4 or later, and in today’s Chrome, Edge and Firefox.</p>');
  if (!PREVIEW && 'serviceWorker' in navigator) navigator.serviceWorker.register('helper.js').catch(e => console.warn(e));
  if (!APPLE && !PREVIEW) document.head.append(Object.assign(document.createElement('link'), { rel: 'manifest', href: 'album.webmanifest' }));          // an iPhone would forget the link's secret with it
  const at = link(), some = await Promise.resolve(kept.albums()).catch(() => []), own = at ? some.find(a => a.id === at.id) : some.length === 1 ? some[0] : null;
  const cleared = own?.done && (await Promise.resolve(kept.numbers(own.id)).catch(() => [])).length < own.boxes;          // then the link can bring back what is missing
  if (own && !(cleared && at)) return enter(own);
  if (!at) return some.length ? several(some) : lost();
  if (APPLE && !HOME) return homeFirst(at);
  ask(at);
}

function lost() {
  page(`<h1>Photo album</h1><p>Somebody shares photos here. To open them you need the link they sent you, all of it, also the part after the #.</p>
    <form><label for="link">The link</label><input id="link" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="https://"><button class="main">Go on</button><p class="say" role="alert"></p></form>`);
  $('form').onsubmit = e => {
    e.preventDefault();
    const part = $('#link').value.trim().match(/#([\w-]{11}\.[\w-]{22})(?![\w-])/);
    if (!part) { $('.say').textContent = 'That isn’t the whole link. It ends with a # and 34 letters and signs.'; return; }
    location.hash = part[1];
  };
}
function several(all) {
  page(`<h1>Your photo albums</h1>${all.map((a, i) => `<p><button class="main" data-i="${i}">${esc(a.title || 'Photo album')}</button></p>`).join('')}<p>To add another one, open its link.</p>`);
  root.querySelectorAll('[data-i]').forEach(b => { b.onclick = () => enter(all[b.dataset.i]); });
}
const inside = () => INSIDE ? `<p class="oops">You opened this inside another app. Open it in ${APPLE ? 'Safari' : 'your browser'} instead, or the album may not stay on your phone. The menu, often •••, has “Open in browser”.</p>` : '';

/** An iPhone may clear what a website keeps, unless the site is on the Home Screen. There it also has a place of its own, so the words are typed there. */
function homeFirst(at) {
  page(`<h1>A photo album for you</h1>${inside()}<p>Put it on your Home Screen first. Then it stays on your iPhone and also opens without internet.</p>
    <ol><li>Tap the Share button ${SHARE}. If you don’t see it, tap <b>•••</b> first.</li><li>Choose <b>Add to Home Screen</b>, then <b>Add</b>.</li><li>Open <b>Photo album</b> from your Home Screen, and type the password there.</li></ol>
    <p class="acts"><button data-do="here">Open it here instead</button></p>`);
  $('[data-do="here"]').onclick = () => ask(at);
}

/** Get the lock, and the time from the web server: the clock of this device may be wrong. */
async function getLock(id) {
  const r = await fetch(`a/${id}/lock.json`, { cache: 'no-store' });
  if (!r.ok) throw Object.assign(new Error(`Lock: ${r.status}`), { gone: r.status === 404 });
  return { lock: await r.json(), now: (Date.parse(r.headers.get('Date')) || Date.now()) / 1000 };
}

async function ask(at) {
  page('<h1>A photo album for you</h1><p>One moment…</p>');
  let lock, now;
  try { ({ lock, now } = await getLock(at.id)); } catch (e) {
    page(e.gone ? '<h1>This album isn’t here any more</h1><p>The person who shared it has taken it down, or its time is over. Ask them to put it online again.</p>' : '<h1>No connection</h1><p>The album can’t be reached right now.</p><p class="acts"><button class="main" data-do="again">Try again</button></p>');
    if (!e.gone) $('[data-do="again"]').onclick = () => ask(at);
    return;
  }
  if (!fits(lock)) return page('<h1>This page is too old</h1><p>The album was made with a newer version. Close this page and open the link again.</p>');
  if (now >= lock.ends) return page('<h1>The password has ended</h1><p>It worked until ' + until(lock.ends) + '. Ask the person who shared the album for a new link and password.</p>');
  page(`<h1>A photo album for you</h1>${inside()}<p>Type the password you were given. It’s four words.</p>
    <form><label for="words">Password</label><input id="words" autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false" enterkeyhint="go"><button class="main">Open the album</button><p class="say" role="alert"></p></form>
    <p class="fine">It takes about ${megabytes(lock.boxes * BOX)} on this device. The password works until ${until(lock.ends)}, but you keep the photos for good. They are opened here on your device, and nothing you type is sent anywhere.</p>`);
  const say = text => { $('.say').textContent = text; }, input = $('#words'), button = $('form button');
  if (PREVIEW && readWords(name).length === 4) input.value = name;          // the diary gives the words to its preview this way
  if (!APPLE) input.focus();
  $('form').onsubmit = async e => {
    e.preventDefault();
    const typed = input.value.normalize('NFKD').replace(/\p{M}/gu, '').match(/[a-z]+/gi) || [], words = readWords(input.value), odd = words.indexOf(null);
    if (odd >= 0) return say(`“${typed[odd]}” isn’t one of the words. Is it spelled right?`);
    if (words.length !== 4) return say(words.length ? `The password has four words, and this ${words.length === 1 ? 'is one' : `is ${words.length}`}.` : 'Type the four words first.');
    button.disabled = true;
    say('Checking…');
    await wait(60);                             // let the page show it first, because this takes a moment on purpose
    const K = await unlock(lock, { id: at.id, secret: read64(at.secret), words });
    if (!K) { button.disabled = false; return say('That isn’t the password. Check the words and their order, and that you have the whole link.'); }
    const about = { id: at.id, boxes: lock.boxes, K, title: '', done: false };
    if (!PREVIEW) navigator.storage?.persist?.().catch(() => {});
    try { await kept.save(about); } catch (problem) { console.warn(problem); return say('This browser doesn’t let the page keep anything. Is this a private window? Open the link in a normal one.'); }
    enter(about);
  };
}

/** Show the album, and fetch what is still missing in the meantime. */
async function enter(about) {
  page('<h1>Opening the album</h1><div class="bar"><i></i></div><p class="say" role="status">One moment…</p>');
  const boxes = await new Boxes(about).start();
  let list, begin;
  try { ({ list, start: begin } = await listOf(boxes)); } catch (e) { return trouble(e, about); }
  if (about.title !== list.title) { about.title = list.title; await Promise.resolve(kept.save(about)).catch(() => {}); }
  document.title = list.title;
  root.className = '';
  all = { about, boxes, list, begin };
  const here = f => new URL(f, location.href).href;
  album = new Album(root, list, begin, (from, size) => boxes.read(from, size), { maplibre: here('maplibre-gl.js'), streets: here('streets.js'), worker: here('maplibre-gl-worker.js'), about: () => keeping(about), more: () => ways(about), act: what => act(what, about) });
  if (boxes.missing.length) fetchRest(about, boxes); else if (!about.done) finish(about);
}

function status(html, part) {
  let box = document.querySelector('#status');
  if (!html) return box?.remove();
  if (!box) { box = document.createElement('div'); box.id = 'status'; box.setAttribute('role', 'status'); document.body.append(box); }
  box.innerHTML = `${part === undefined ? '' : `<div class="bar"><i style="width:${(part * 100).toFixed(1)}%"></i></div>`}<p>${html}</p>`;
  return box;
}

async function fetchRest(about, boxes) {
  const all = about.boxes * BOX, tell = (n, trouble) => status(trouble ? `${trouble}. ${megabytes(n * BOX)} of ${megabytes(all)} are here.` : `${megabytes(n * BOX)} of ${megabytes(all)}. Keep this page open until all photos are here.`, n / about.boxes);
  let awake;
  const hold = async () => { if (!document.hidden) awake = await navigator.wakeLock?.request('screen').catch(() => null); };
  tell(boxes.have.size, '');
  hold();
  document.addEventListener('visibilitychange', hold);
  try { await boxes.all(tell); await finish(about); } catch (e) { trouble(e, about, true); }
  document.removeEventListener('visibilitychange', hold);
  awake?.release().catch(() => {});
}

/** All of it is here. The key has done its work, and this device doesn't need it any more. */
async function finish(about) {
  about.done = true;
  delete about.K;
  await Promise.resolve(kept.save(about)).catch(e => console.warn(e));
  if (!PREVIEW && HOME === false && !APPLE) history.replaceState(null, '', location.pathname);          // the secret doesn't have to stay in the list of visited pages
  const box = status(CLEARS && APPLE ? 'All here, but Safari clears it when you don’t open this page for a week. To keep the album, <b>add the page to your Home Screen</b>, open it there and type the password once more. <button data-do="fine">OK</button>'
    : CLEARS ? 'All here, but Safari clears it when you don’t open this page for a week. So <b>save the album as one file first</b>. Then tell the person who sent it that you have it, so they can take it down. <button data-do="file">Save as one file</button><button data-do="tell">Tell them</button><button data-do="fine">OK</button>'
      : `All here. The album is yours now, also without internet. <b>Tell the person who sent it that you have it</b>, so they can take it down. <button data-do="tell">Tell them</button>${install ? '<button data-do="install">Install the album</button>' : ''}<button data-do="fine">OK</button>`);
  box.onclick = async e => {
    const what = e.target.dataset.do, text = 'I have the photos now. You can take the album down.';
    if (what === 'fine') status('');
    if (what === 'install') { install?.prompt(); install = null; e.target.remove(); }
    if (what === 'file') { e.target.disabled = true; await saveFile(t => { e.target.textContent = t; }); e.target.disabled = false; }
    if (what !== 'tell') return;
    if (navigator.share) { try { await navigator.share({ text }); status(''); } catch { /* they changed their mind */ } }
    else { await navigator.clipboard.writeText(text).then(() => { e.target.textContent = 'Copied, paste it in a message'; }, () => { e.target.textContent = `Write them: ${text}`; }); }
  };
}

function trouble(e, about, open) {
  console.warn(e);
  const words = about.done ? 'This device can’t read the album at the moment, or has cleared a part of it. Close the page and open it again. If that doesn’t help, open the link you were sent once more, or ask the person who shared the album for a new one.' : e.gone ? 'The album was taken down before all photos were here. Ask the person who shared it to put it online again.' : e.broken ? 'A part of the album doesn’t open. Ask the person who shared it to send it again.' : e.name === 'QuotaExceededError' ? `There isn’t enough room on this device. The album needs ${megabytes(about.boxes * BOX)}.` : 'The album can’t be reached right now. Close the page and open it again later.';
  if (open) { const box = status(`${words} <button>OK</button>`); box.querySelector('button').onclick = () => status(''); return; }
  page(`<h1>That didn’t work</h1><p>${words}</p><p class="acts"><button class="main" data-do="again">Try again</button><button data-do="drop">Remove it from this device</button></p>`);
  $('[data-do="again"]').onclick = () => location.reload();
  $('[data-do="drop"]').onclick = e => remove(e.target, about);
}
/** It takes two clicks to remove an album from this device. */
async function remove(button, about) {
  if (!button.dataset.sure) { button.dataset.sure = 1; button.textContent = 'Really remove it? You can’t open it again without the link and a password that works'; return; }
  await kept.drop(about.id);
  history.replaceState(null, '', location.pathname);
  location.reload();
}

/* ---- keeping it ---- */
const keeping = about => PREVIEW ? '<p>This is what your friend sees. In this preview nothing is kept.</p>'
  : !about.done ? '<p>The photos are still on their way.</p>'
  : `<p>The album is on this ${APPLE || ANDROID ? 'phone' : 'computer'}, ${megabytes(about.boxes * BOX)}, and also opens without internet.${CLEARS && APPLE ? ' Safari clears it when you don’t open this page for a week. Add the page to your Home Screen, open it there and type the password once more, or save the pictures.' : CLEARS ? ' Safari clears it when you don’t open this page for a week. Save it as one file to keep it for good.' : !HOME && install ? ' Put it on your Home Screen to find it again.</p><p class="acts"><button data-do="install">Install the album</button>' : ''}</p>`;
const ways = about => `${APPLE || ANDROID ? '' : '<h3>As one file</h3><p>The whole album with its map in one file. It opens in any browser, also without internet. Whoever has the file can see the photos, without a password.</p><p class="acts"><button data-do="file">Save as one file</button></p>'}
  ${PREVIEW ? '' : '<p class="acts"><button data-do="gone">Remove the album from this device</button></p>'}`;

async function act(what, about) {
  const say = text => { const p = $('#keep .say'); if (p) p.textContent = text; };
  if (what === 'install') { install?.prompt(); install = null; }
  if (what === 'file') await saveFile(say);
  if (what === 'gone') await remove($('[data-do="gone"]'), about);
}
async function saveFile(say) {
  say('One moment…');
  try { await give(await oneFile(all.about, all.boxes, all.list, all.begin, n => say(`${n} of ${all.about.boxes} parts ready`))); say('Saved. Open the file with a double click.'); } catch (e) { console.warn(e); say('That didn’t work. Is there enough room on this device?'); }
}

/** The album as one page with everything in it: pictures, map and code. */
async function oneFile(about, boxes, list, begin, tell) {
  const get = async f => { const r = await fetch(f); if (!r.ok) throw new Error(`${f} (${r.status})`); return r.text(); }, safe = t => t.replace(/<\/(script)/gi, '<\\/$1').replace(/<!--/g, '<\\!--');
  const [css, mapCss, ...code] = await Promise.all(['album.css', 'maplibre-gl.css', 'album.js', 'streets.js', 'maplibre-gl.js', 'maplibre-gl-worker.js'].map(get));
  const parts = [`<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover"><meta name="color-scheme" content="dark"><meta name="referrer" content="no-referrer">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline' blob:; style-src 'unsafe-inline'; img-src blob: data:; connect-src blob: data:; worker-src blob: data:; form-action 'none'; base-uri 'none'">
<title>${esc(list.title)}</title><style>${mapCss}\n${css}</style></head><body><div id="album"></div><noscript>This album needs JavaScript.</noscript>
<script type="text/plain" id="list">${JSON.stringify({ list, begin, BOX }).replace(/</g, '\\u003c')}</script>
${['album', 'streets', 'map', 'worker'].map((name, i) => `<script type="text/plain" id="code-${name}">${safe(code[i])}</script>`).join('\n')}\n`];
  for (let n = 0; n < about.boxes; n++) {
    const url = await new Promise((ok, no) => { const r = new FileReader(); r.onload = () => ok(r.result); r.onerror = () => no(r.error); boxes.box(n).then(b => r.readAsDataURL(new Blob([b])), no); });
    parts.push(`<script type="text/plain" id="box-${n}">${url.slice(url.indexOf(',') + 1)}</script>\n`);
    tell(n + 1);
  }
  parts.push(`<script>(${opened})()</script></body></html>\n`);
  return new File(parts, `${list.title.replace(/[\\/:*?"<>|\s]+/g, ' ').trim() || 'Photos'}.html`, { type: 'text/html' });
}
/** What runs in that file. It can't see anything else from here. */
async function opened() {
  const text = id => document.getElementById(id).textContent, code = name => URL.createObjectURL(new Blob([text('code-' + name)], { type: 'text/javascript' })), { list, begin, BOX } = JSON.parse(text('list')), near = new Map();
  const box = n => { if (!near.has(n)) { near.set(n, Uint8Array.from(atob(text('box-' + n)), c => c.charCodeAt(0))); if (near.size > 6) near.delete(near.keys().next().value); } return near.get(n); };
  const read = async (from, size) => { const out = new Uint8Array(size); for (let done = 0; done < size;) { const n = Math.floor((from + done) / BOX), part = box(n).subarray(from + done - n * BOX, Math.min(BOX, from + size - n * BOX)); out.set(part, done); done += part.length; } return out; };
  const { Album } = await import(code('album'));
  new Album(document.getElementById('album'), list, begin, read, { maplibre: code('map'), streets: code('streets'), worker: code('worker') });
}

addEventListener('hashchange', () => location.reload());
start().catch(e => { console.warn(e); page('<h1>That didn’t work</h1><p>Close the page and open the link again.</p>'); });
