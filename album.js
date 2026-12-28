/* An album from a photo diary: the photos by year, one at a time, and on a map. It gets the album's list and a way to read its bytes, and needs nothing else,
   so the same code runs on the web page (door.js) and in an album that was saved as one file. */
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'], WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const TOUCH = matchMedia('(pointer: coarse)').matches, WIDE = matchMedia('(min-width: 900px)'), STILL = matchMedia('(prefers-reduced-motion: reduce)');
const PENCIL = '#e8402f', BIKE = '#e9c46a', GAP = 7, END = 11, EDGES = 46;
export const esc = s => String(s ?? '').replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
export const plural = (n, one, many = one + 's') => `${n.toLocaleString('en-US')} ${n === 1 ? one : many}`;
export const megabytes = b => b >= 995e6 ? `${(b / 1e9).toFixed(1)} GB` : `${Math.max(1, Math.round(b / 1e6))} MB`;
const clock = s => { const h = Math.floor(s / 3600), m = Math.floor(s / 60) % 60; return `${h % 12 || 12}:${String(m).padStart(2, '0')}${h < 12 ? 'am' : 'pm'}`; };
const longDate = d => d.m ? `${WEEKDAYS[new Date(d.y, d.m - 1, d.d).getDay()]}, ${MONTHS[d.m - 1]} ${d.d}, ${d.y}` : `${d.y}`;
const shortDate = d => d.m ? `${MONTHS[d.m - 1].slice(0, 3)} ${d.d}` : '';
const placeName = p => p.label && p.area && p.label !== p.area ? `${p.label}, ${p.area}` : p.label || p.area;
const metres = (a, b) => Math.hypot((a[0] - b[0]) * 111320, (a[1] - b[1]) * 111320 * Math.cos(a[0] * Math.PI / 180));

/** The list as photos that know their day and place, and where their pictures are in the album. start: where the first picture begins. */
export function unfold(list, start) {
  const photos = [], tiles = new Map(), names = list.names.map(name => ({ name, photos: [] }));
  for (const [date, rides, rows] of list.days) {
    const [y, m, d] = date.split('-').map(Number), day = { date, y, m, d, rides };
    for (const [s, lat, lng, spot, r, who, small, large, guess] of rows) {
      const [label, area] = list.spots[spot] || ['', ''], p = { i: photos.length, day, s, at: lat === null ? null : [lat / 1e5, lng / 1e5], label, area, r: r / 100, who: who.map(n => names[n]), guess: !!guess, small: [0, small], large: large ? [0, large] : null };
      p.who.forEach(w => w.photos.push(p));
      photos.push(p);
    }
  }
  let at = start;
  for (const size of ['small', 'large']) for (const p of photos) if (p[size]) { p[size][0] = at; at += p[size][1]; }
  for (const [name, size] of list.map) { tiles.set(name, [at, size]); at += size; }
  return { photos, tiles, names, end: at };
}

/** Cut photos into strips of nearly the same height that fill the width. */
function strips(photos, width, H) {
  const inner = width - 2 * END, need = p => p.r * H + GAP, total = photos.reduce((n, p) => n + need(p), 0), count = Math.max(1, Math.ceil(total / inner - .2)), goal = total / count, rows = [[]];
  let sum = 0;
  for (const p of photos) {
    if (rows.length < count && rows.at(-1).length && sum + need(p) / 2 > goal * rows.length) rows.push([]);
    rows.at(-1).push(p);
    sum += need(p);
  }
  return rows.map(some => { const h = (inner - GAP * (some.length - 1)) / some.reduce((n, p) => n + p.r, 0); return { some, h: Math.floor(Math.min(h, count === 1 && total < inner * .86 ? H : H * 1.4)) }; });
}

export class Album {
  /** list: what is in the album (js/pack.js writes it). read(from, size): bytes of it. tools: addresses of the map's code, and what the page can do with the album: ways to keep it, and what to say about that */
  constructor(root, list, start, read, tools) {
    Object.assign(this, { root, list, read, tools, ...unfold(list, start), who: null, urls: new Map(), view: 'photos' });
    this.years = [...new Set(this.photos.map(p => p.day.y))].sort((a, b) => b - a);
    const [last, first] = [this.years[0], this.years.at(-1)];
    root.innerHTML = `<header id="bar"><div><h1>${esc(list.title)}</h1><p>${plural(this.photos.length, 'photo')}, ${first === last ? first : `${first} to ${last}`}</p></div>
        ${this.photos.some(p => p.at) ? '<span class="switch" role="group" aria-label="View"><button data-view="photos" aria-pressed="true">Photos</button><button data-view="map" aria-pressed="false">Map</button></span>' : ''}
        <button id="keepopen">Save</button></header>
      <nav id="jump" aria-label="Years">${this.years.map(y => `<a href="#y${y}" data-year="${y}">${y}</a>`).join('')}</nav>
      ${this.names.length ? `<p id="names"><button data-who="" aria-pressed="true">Everyone</button>${this.names.map((w, i) => `<button data-who="${i}" aria-pressed="false">${esc(w.name)} <b>${w.photos.length}</b></button>`).join('')}</p>` : ''}
      <main id="sheet"></main><section id="mapbox" aria-label="Map"><div id="map"></div><a class="credit" href="https://openfreemap.org" target="_blank" rel="noreferrer">OpenFreeMap © OpenMapTiles, data from OpenStreetMap</a></section>
      <dialog id="viewer" aria-label="Photo"><div class="stage"><button class="turn back" aria-label="Previous photo">‹</button><img alt=""><button class="turn on" aria-label="Next photo">›</button></div>
        <footer><div class="caption"></div><p class="acts"><button data-do="map">On the map</button><button data-do="save">Save photo</button><button data-do="close">Close</button></p></footer></dialog>
      <dialog id="keep" aria-labelledby="keeptitle"></dialog>`;
    this.$ = s => root.querySelector(s);
    root.classList.toggle('mapped', this.photos.some(p => p.at));
    this.lazy = new IntersectionObserver(seen => seen.forEach(({ isIntersecting, target }) => { if (isIntersecting) { this.lazy.unobserve(target); this.picture(this.photos[target.dataset.i], 'small').then(url => { target.src = url; }, () => this.lazy.observe(target)); } }), { rootMargin: '900px 0px' });
    root.addEventListener('click', e => this.click(e));
    this.$('#viewer').addEventListener('keydown', e => { const step = { ArrowLeft: -1, ArrowUp: -1, ArrowRight: 1, ArrowDown: 1 }[e.key]; if (step) { e.preventDefault(); this.turn(step); } });
    let x = null;
    this.$('#viewer').addEventListener('touchstart', e => { x = e.touches.length === 1 && !(visualViewport.scale > 1.05) ? e.touches[0].clientX : null; }, { passive: true });
    this.$('#viewer').addEventListener('touchend', e => { const d = x === null ? 0 : e.changedTouches[0].clientX - x; if (Math.abs(d) > 50) this.turn(d < 0 ? 1 : -1); }, { passive: true });
    let wide = 0;
    new ResizeObserver(() => requestAnimationFrame(() => { const now = this.$('#sheet').clientWidth; if (now && now !== wide) { wide = now; this.draw(); } })).observe(this.$('#sheet'));
    WIDE.addEventListener('change', () => this.look(this.view));
    let waiting;
    addEventListener('scroll', () => { waiting ||= requestAnimationFrame(() => { waiting = null; this.mark(); }); }, { passive: true });
    this.look('photos');
  }

  /** The photos in the order of the sheet: the newest year first, and each year from January on. */
  get shown() { const some = this.who ? this.who.photos : this.photos; return this.years.flatMap(y => some.filter(p => p.day.y === y)); }

  /** A picture as an address that the page can show. */
  async picture(p, size) {
    const kind = p[size] ? size : 'small', key = `${kind} ${p.i}`, old = this.urls.get(key);
    if (old) { if (kind === 'large') { this.urls.delete(key); this.urls.set(key, old); } return old; }
    const url = this.read(...p[kind]).then(b => URL.createObjectURL(new Blob([b], { type: 'image/avif' })));
    this.urls.set(key, url);
    url.catch(() => this.urls.delete(key));
    const large = [...this.urls.keys()].filter(k => k.startsWith('large'));
    if (large.length > 16) { const [first] = large; this.urls.get(first).then(URL.revokeObjectURL, () => {}); this.urls.delete(first); }
    return url;
  }

  draw() {
    const sheet = this.$('#sheet'), { paddingLeft, paddingRight } = getComputedStyle(sheet), width = Math.min(sheet.clientWidth - parseFloat(paddingLeft) - parseFloat(paddingRight), 1500), H = width < 520 ? 118 : width < 900 ? 150 : 176, some = this.shown, back = scrollY > 40 && this.at;
    sheet.innerHTML = this.years.map(y => {
      const own = some.filter(p => p.day.y === y);
      return own.length ? `<section id="y${y}" data-year="${y}"><h2>${y}</h2>${strips(own, width, H).map(({ some, h }) => `<div class="strip" style="height:${h + EDGES}px">${some.map(p => this.frame(p, h)).join('')}</div>`).join('')}</section>` : '';
    }).join('');
    sheet.querySelectorAll('img[data-i]').forEach(img => this.lazy.observe(img));
    if (back) this.$(`#y${back}`)?.scrollIntoView();          // the window has another width now, so the strips are cut anew
    this.mark();
  }

  frame(p, h) {
    const w = p.r * h, place = placeName(p), date = shortDate(p.day);
    return `<button class="frame" data-photo="${p.i}" style="width:${w.toFixed(1)}px;height:${h}px" aria-label="${esc([longDate(p.day), p.s === null ? '' : clock(p.s), place].filter(Boolean).join(', '))}"><img data-i="${p.i}" alt="" draggable="false"><span class="edge">${date ? `<b>${date}</b>` : ''}${w > 84 ? `<span>${esc(p.label || p.area)}</span>` : ''}</span></button>`;
  }

  /** Which year is on the screen. */
  mark() {
    if (!this.$('#sheet').clientHeight) return;
    const line = this.$('#jump').getBoundingClientRect().bottom + 60, years = [...this.root.querySelectorAll('#sheet section')], now = (years.findLast(s => s.getBoundingClientRect().top <= line) || years[0])?.dataset.year;
    if (now === this.at) return;
    this.at = now;
    this.root.querySelectorAll('#jump a').forEach(a => { if (a.dataset.year === now) { a.setAttribute('aria-current', 'true'); const bar = a.parentElement; if (bar.scrollWidth > bar.clientWidth) bar.scrollTo({ left: a.offsetLeft - bar.clientWidth / 2 + a.offsetWidth / 2 }); } else a.removeAttribute('aria-current'); });
  }

  /** Photos or map. A wide window shows both. */
  look(view) {
    this.view = view;
    this.root.dataset.view = view;
    this.root.querySelectorAll('.switch [data-view]').forEach(b => b.setAttribute('aria-pressed', b.dataset.view === view));
    if (this.root.classList.contains('mapped') && (view === 'map' || WIDE.matches)) this.open().then(() => this.map.resize()).catch(e => { console.warn(e); this.$('#map').innerHTML = '<p class="nomap">The map doesn’t work in this browser. The photos do.</p>'; });
  }

  click(e) {
    const view = e.target.closest('.switch [data-view]'), year = e.target.closest('[data-year][href]'), who = e.target.closest('[data-who]'), photo = e.target.closest('[data-photo]'), act = e.target.closest('[data-do]')?.dataset.do;
    if (view) this.look(view.dataset.view);
    else if (year) { e.preventDefault(); this.$(`#y${year.dataset.year}`)?.scrollIntoView({ behavior: STILL.matches ? 'auto' : 'smooth' }); }
    else if (who) { this.who = this.names[who.dataset.who] || null; this.root.querySelectorAll('[data-who]').forEach(b => b.setAttribute('aria-pressed', b === who)); this.at = null; this.draw(); scrollTo(0, 0); this.place(); }
    else if (photo) this.show(this.shown, this.photos[photo.dataset.photo]);
    else if (e.target.closest('.back')) this.turn(-1);
    else if (e.target.closest('.on')) this.turn(1);
    else if (act === 'close' || e.target.classList.contains('stage') || e.target.nodeName === 'DIALOG') e.target.closest('dialog').close();
    else if (act === 'map') { this.$('#viewer').close(); this.look('map'); this.open().then(() => this.fly(this.photo)); }
    else if (act === 'save') this.savePhoto(e.target);
    else if (e.target.closest('#keepopen')) this.keep();
    else if (act) this.tools.act?.(act, this);
  }

  /* ---- one photo ---- */
  get photo() { return this.set[this.n]; }
  show(set, p) {
    this.set = set;
    if (!this.$('#viewer').open) this.$('#viewer').showModal();
    this.turn(0, set.indexOf(p));
    this.$('#viewer .on').focus({ preventScroll: true });
  }
  turn(step, from = this.n) {
    const n = from + step, p = this.set[n], img = this.$('.stage img');
    if (!p) return;
    this.n = n;
    img.style.aspectRatio = p.r;
    img.removeAttribute('src');
    img.alt = `Photo from ${[placeName(p), longDate(p.day)].filter(Boolean).join(', ')}`;
    this.picture(p, 'small').then(url => { if (this.photo === p && !img.src) img.src = url; }, () => {});
    this.picture(p, 'large').then(async url => { const sharp = new Image(); sharp.src = url; await sharp.decode(); if (this.photo === p) img.src = url; }).catch(() => {});
    for (const q of [this.set[n + 1], this.set[n - 1]]) if (q) this.picture(q, 'large').catch(() => {});
    const rides = p.day.rides, place = placeName(p);
    this.$('.caption').innerHTML = `<p><b>${longDate(p.day)}${p.s === null ? '' : `, ${clock(p.s)}`}</b> ${esc(place)}${place && p.guess ? ' (a guess)' : ''}</p>${p.who.length ? `<p>With ${esc(p.who.map(w => w.name).join(', '))}</p>` : ''}${rides.length ? `<p class="bike">${rides.slice(0, 3).map(([s, , a, b]) => `${clock(s)} by bike from ${esc(a)} to ${esc(b)}`).join('<br>')}${rides.length > 3 ? `<br>and ${plural(rides.length - 3, 'more ride')}` : ''}</p>` : ''}`;
    this.$('[data-do="map"]').hidden = !p.at;
    this.$('.back').disabled = !n;
    this.$('.on').disabled = n === this.set.length - 1;
  }

  /* ---- the map ---- */
  /** Make the map, the first time it's needed. */
  open() {
    return this.opened ??= (async () => {
      const lib = this.lib = await import(this.tools.maplibre), { streets } = await import(this.tools.streets);
      if (this.tools.worker) lib.setWorkerUrl(this.tools.worker);
      lib.addProtocol('album', async ({ url }) => {
        const spot = this.tiles.get(url.slice(8));
        if (!spot) throw new lib.AJAXError(404, 'Not in this album', url, new Blob());
        return { data: await new Response(new Blob([await this.read(...spot)]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer() };
      });
      const rides = [...new Set(this.photos.map(p => p.day))].flatMap(d => d.rides).map(r => ({ type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: r[4].map(q => [q[1], q[0]]) } }));
      const style = streets('album://{z}/{x}/{y}', { rides: { type: 'geojson', data: { type: 'FeatureCollection', features: rides } } }, [{ id: 'rides', type: 'line', source: 'rides', layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': BIKE, 'line-width': 2.2, 'line-opacity': .75 } }]);
      const map = this.map = new lib.Map({ container: this.$('#map'), style, center: [0, 25], zoom: 1.2, minZoom: .6, maxZoom: 17.5, attributionControl: false, dragRotate: false, pitchWithRotate: false, touchPitch: false, fadeDuration: 150 });
      map.touchZoomRotate.disableRotation();
      map.keyboard.disableRotation();
      map.addControl(new lib.NavigationControl({ showCompass: false }), 'top-right');
      map.on('error', e => { if (e.error?.status !== 404) console.warn(e.error?.message || e); });
      this.prints = new Map();
      map.on('moveend', () => this.place());
      const box = new lib.LngLatBounds(), { clientWidth: w, clientHeight: h } = this.$('#map');
      this.together(360 * (w - 90) / Math.max(h, 512 * 2 ** .6)).forEach(p => box.extend([p.at[1], p.at[0]]));
      map.fitBounds(box, { padding: { top: WIDE.matches ? 60 : 150, bottom: 60, left: 45, right: 45 }, maxZoom: 14, duration: 0 });
      await new Promise(done => map.once('load', done));
      this.place();
    })();
  }

  /** As many photos as fit on the map at once: on a tall screen there isn't room for the whole world. degrees: how wide the map is. */
  together(degrees) {
    const all = this.photos.filter(p => p.at).sort((a, b) => a.at[1] - b.at[1]);
    let best = [0, 0];
    for (let i = 0, j = 0; j < all.length; j++) { while (all[j].at[1] - all[i].at[1] > degrees) i++; if (j - i > best[1] - best[0]) best = [i, j]; }
    return all.slice(best[0], best[1] + 1);
  }

  fly(p) {
    if (!p?.at) return;
    this.found = p;
    const to = { center: [p.at[1], p.at[0]], zoom: Math.max(this.map.getZoom(), 14.6) };
    if (STILL.matches) this.map.jumpTo(to); else this.map.flyTo({ ...to, duration: 1400 });
    this.place();
  }

  /** Put the photos on the map. Those that would cover each other become one stack. */
  place() {
    if (!this.map) return;
    const { clientWidth: w, clientHeight: h } = this.$('#map'), size = w < 620 ? 48 : 56, reach = size + 9, groups = [], left = new Set(this.prints.keys());
    const some = (this.who ? this.who.photos : this.photos).filter(p => p.at);
    for (const p of this.found && some.includes(this.found) ? [this.found, ...some.filter(q => q !== this.found)] : some) {
      const q = this.map.project([p.at[1], p.at[0]]);
      if (q.x < -40 || q.y < -40 || q.x > w + 40 || q.y > h + 40) continue;
      const home = groups.find(g => Math.abs(g.q.x - q.x) < reach && Math.abs(g.q.y - q.y) < reach);
      if (home) home.photos.push(p); else groups.push({ q, lead: p, photos: [p] });
    }
    for (const { lead, photos } of groups) {
      const key = `${lead.i} ${size}`, n = photos.length;
      let print = this.prints.get(key);
      if (!print) {
        const el = document.createElement('button');
        el.className = 'print';
        el.style.width = el.style.height = `${size}px`;
        el.innerHTML = `<span style="rotate:${(lead.i * 7 % 5 - 2) * 1.2}deg"><img alt="" draggable="false"></span><b></b>`;
        this.picture(lead, 'small').then(url => { el.querySelector('img').src = url; }, () => {});
        print = { el, marker: new this.lib.Marker({ element: el }).setLngLat([lead.at[1], lead.at[0]]).addTo(this.map) };
        el.addEventListener('click', e => { e.stopPropagation(); this.show(print.photos, lead); });
        this.prints.set(key, print);
      }
      left.delete(key);
      print.photos = photos.sort((a, b) => a.i - b.i);
      print.el.classList.toggle('pile', n > 1);
      print.el.classList.toggle('found', lead === this.found);
      print.el.querySelector('b').textContent = n > 1 ? n.toLocaleString('en-US') : '';
      print.el.setAttribute('aria-label', [plural(n, 'photo'), placeName(lead)].filter(Boolean).join(', '));
    }
    for (const key of left) { this.prints.get(key).marker.remove(); this.prints.delete(key); }
  }

  /* ---- keeping photos ---- */
  keep() {
    const box = this.$('#keep');
    box.innerHTML = `<h2 id="keeptitle" tabindex="-1" autofocus>Save the photos</h2>${this.tools.about?.(this) || ''}
      <h3>As pictures</h3><p>All ${plural(this.photos.length, 'photo')} as JPEG files with their dates${this.list.exact ? ' and places' : ''}, together in one zip file. For a single photo, open it and choose Save photo.</p>
      <p class="acts"><button class="main" data-do="zip">Save all as pictures</button></p>${this.tools.more?.(this) || ''}
      <p class="say" role="status"></p><p class="acts"><button data-do="close">Close</button></p>`;
    box.querySelector('[data-do="zip"]').onclick = e => { e.stopPropagation(); this.saveAll(e.target); };
    if (!box.open) box.showModal();
  }

  /** A photo as a JPEG, which every phone and program knows, with its date and place written into it. */
  async jpeg(p) {
    const kind = p.large ? 'large' : 'small', img = await createImageBitmap(new Blob([await this.read(...p[kind])], { type: 'image/avif' })), canvas = new OffscreenCanvas(img.width, img.height);
    canvas.getContext('2d').drawImage(img, 0, 0);
    img.close();
    const blob = await canvas.convertToBlob({ type: 'image/jpeg', quality: .92 }), [head, ...rest] = bare(new Uint8Array(await blob.arrayBuffer()));
    const n = String(p.i + 1).padStart(String(this.photos.length).length, '0');
    return new File([head, exif(p), ...rest], `${p.day.date}${p.s === null ? '' : ` ${clock(p.s).replace(':', '.')}`} ${n}.jpg`, { type: 'image/jpeg', ...(p.day.m && { lastModified: new Date(p.day.y, p.day.m - 1, p.day.d, 0, 0, p.s || 0).getTime() }) });
  }

  async savePhoto(button) {
    const text = button.textContent;
    button.disabled = true;
    try { await give(await this.jpeg(this.photo)); button.textContent = 'Saved'; } catch (e) { button.textContent = e.name === 'AbortError' ? text : 'That didn’t work'; if (e.name !== 'AbortError') console.warn(e); }
    button.disabled = false;
    setTimeout(() => { button.textContent = text; }, 2500);
  }

  async saveAll(button) {
    const say = this.$('#keep .say'), files = [];
    button.disabled = true;
    try {
      for (const p of this.photos) { files.push(await this.jpeg(p)); say.textContent = `${files.length} of ${this.photos.length} ready`; }
      const file = new File(await zip(files), `${this.list.title.replace(/[\\/:*?"<>|\s]+/g, ' ').trim() || 'Photos'}.zip`, { type: 'application/zip' });
      say.innerHTML = `<button class="main">Save the file, ${megabytes(file.size)}</button>`;          // a phone only saves right after a tap
      say.firstChild.onclick = async e => { e.stopPropagation(); try { await give(file); say.textContent = 'Saved.'; } catch (problem) { if (problem.name !== 'AbortError') say.textContent = 'That didn’t work. Try it on a computer.'; } };
      if (!TOUCH) say.firstChild.click();
    } catch (e) { say.textContent = 'That didn’t work. Is there enough room on this device?'; console.warn(e); }
    button.disabled = false;
  }
}

/** Hand a file over: to the share sheet of a phone, or as a download. */
export async function give(file) {
  if (TOUCH && navigator.canShare?.({ files: [file] })) return navigator.share({ files: [file] });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(file);
  a.download = file.name;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 60e3);
}

/** The parts of a JPEG, without what the browser wrote about it by itself (Safari does). Each part has a mark and its length, until the picture itself begins. */
function bare(b) {
  const parts = [b.subarray(0, 2)];
  let i = 2;
  while (b[i] === 0xff && b[i + 1] !== 0xda) { const end = i + 2 + (b[i + 2] << 8 | b[i + 3]); if (b[i + 1] !== 0xe1 && b[i + 1] !== 0xed) parts.push(b.subarray(i, end)); i = end; }
  return [...parts, b.subarray(i)];
}

/** The part of a JPEG that says when and where it was taken (Exif): a small table of numbers and texts. */
export function exif(p) {
  const { y, m, d } = p.day, two = n => String(n).padStart(2, '0'), when = m ? `${y}:${two(m)}:${two(d)} ${p.s === null ? '00:00:00' : `${two(Math.floor(p.s / 3600))}:${two(Math.floor(p.s / 60) % 60)}:${two(p.s % 60)}`}\0` : '';
  const text = t => [...t].map(c => c.charCodeAt(0)), long = n => [n & 255, n >> 8 & 255, n >> 16 & 255, n >>> 24], short = n => [n & 255, n >> 8 & 255];
  const parts = v => { const a = Math.abs(v), deg = Math.floor(a), min = Math.floor((a - deg) * 60), sec = Math.round(((a - deg) * 60 - min) * 60 * 1000); return [deg, 1, min, 1, sec, 1000].flatMap(long); };
  /** One table: rows of [tag, type, count, bytes]. Whatever is longer than four bytes goes behind it. */
  const table = (rows, at) => {
    let more = [], out = short(rows.length);
    const after = at + 2 + rows.length * 12 + 4;
    for (const [tag, type, count, value] of rows) { out.push(...short(tag), ...short(type), ...long(count)); if (value.length > 4) { out.push(...long(after + more.length)); more.push(...value, ...(value.length % 2 ? [0] : [])); } else out.push(...value, ...Array(4 - value.length).fill(0)); }
    return [...out, ...long(0), ...more];
  };
  const shot = at => when ? table([[0x9000, 7, 4, text('0232')], [0x9003, 2, when.length, text(when)], [0x9004, 2, when.length, text(when)]], at) : [], taken = shot(0), rows = place => [[0x0112, 3, 1, short(1)], ...(when ? [[0x0132, 2, when.length, text(when)], [0x8769, 4, 1, long(place.exif)]] : []), ...(p.at ? [[0x8825, 4, 1, long(place.gps)]] : [])];
  const first = table(rows({ exif: 0, gps: 0 }), 8).length, at = { exif: 8 + first, gps: 8 + first + taken.length };
  const body = [...table(rows(at), 8), ...shot(at.exif),
    ...(p.at ? table([[1, 2, 2, text(p.at[0] < 0 ? 'S\0' : 'N\0')], [2, 5, 3, parts(p.at[0])], [3, 2, 2, text(p.at[1] < 0 ? 'W\0' : 'E\0')], [4, 5, 3, parts(p.at[1])]], at.gps) : [])];
  if (!when && !p.at) return new Uint8Array();
  const all = [...text('Exif\0\0'), ...text('II'), ...short(42), ...long(8), ...body], size = all.length + 2;
  return new Uint8Array([0xff, 0xe1, size >> 8, size & 255, ...all]);
}

const CRC = Uint32Array.from({ length: 256 }, (_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ n >>> 1 : n >>> 1; return n; });
/** One zip file with these files as they are: pictures can't be squeezed any further. */
export async function zip(files) {
  const out = [], list = [], names = new Set();
  let at = 0;
  for (const f of files) {
    const data = new Uint8Array(await f.arrayBuffer()), name = new TextEncoder().encode(names.has(f.name) ? `${names.size} ${f.name}` : f.name), t = new Date(f.lastModified);
    names.add(f.name);
    let crc = -1;
    for (let i = 0; i < data.length; i++) crc = CRC[(crc ^ data[i]) & 255] ^ crc >>> 8;
    const about = new DataView(new ArrayBuffer(26)), time = t.getHours() << 11 | t.getMinutes() << 5 | t.getSeconds() >> 1, date = Math.max(0, t.getFullYear() - 1980) << 9 | t.getMonth() + 1 << 5 | t.getDate();
    [[0, 20], [2, 0x800], [4, 0], [6, time], [8, date], [22, name.length], [24, 0]].forEach(([i, v]) => about.setUint16(i, v, true));
    [[10, (crc ^ -1) >>> 0], [14, data.length], [18, data.length]].forEach(([i, v]) => about.setUint32(i, v, true));
    out.push(new Uint8Array([80, 75, 3, 4]), about.buffer, name, data);
    const tail = new DataView(new ArrayBuffer(14));
    tail.setUint32(10, at, true);
    list.push(new Uint8Array([80, 75, 1, 2, 20, 0]), about.buffer, tail.buffer, name);
    at += 30 + name.length + data.length;
  }
  const size = list.reduce((n, b) => n + b.byteLength, 0), end = new DataView(new ArrayBuffer(18));
  [[4, files.length], [6, files.length]].forEach(([i, v]) => end.setUint16(i, v, true));
  end.setUint32(8, size, true);
  end.setUint32(12, at, true);
  return [...out, ...list, new Uint8Array([80, 75, 5, 6]), end.buffer];
}
