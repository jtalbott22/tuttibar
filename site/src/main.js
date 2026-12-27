const $ = (s, r = document) => r.querySelector(s), $$ = (s, r = document) => [...r.querySelectorAll(s)];
const REPO = 'https://github.com/jtalbott22/tuttibar', RAW = `${REPO}/raw/main/models/`;
const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;

const FILAMENT = [
  ['Red', '#d42a2a', '#fff'], ['Orange', '#f0761f', '#17150d'], ['Blue', '#1f57c3', '#fff'],
  ['Green', '#1c7a47', '#fff'], ['Black', '#232326', '#fff'], ['White', '#efece4', '#17150d'],
];
// weights are of finished parts, from the original product listings
const PARTS = {
  'tt-bar': { name: 'TT-Bar', grams: 217, size: '231 × 177 mm' },
  'lc-tt-bar': { name: 'lc-tt-bar', grams: 192, size: '231 × 137 mm' },
  'tt-boom': { name: 'TT-Boom', grams: 124, size: '173 × 144 mm' },
  'lc-tt-boom': { name: 'lc-tt-boom', grams: 98, size: '143 × 103 mm' },
};
const HEIGHTS = { round: [2, 10, 18], aero: [2, 8, 18] };

let stage = null, color = FILAMENT[0];

/* ---- filament picker: tints the part and the page ---- */
function setColor(name) {
  color = FILAMENT.find((f) => f[0] === name);
  document.documentElement.style.setProperty('--fil', color[1]);
  document.documentElement.style.setProperty('--on-fil', color[2]);
  $$('[data-spools] input').forEach((i) => { i.checked = i.value === name; });
  stage?.setColor(color[1]); update();
}
$$('[data-spools]').forEach((f, n) => {
  const row = document.createElement('div');
  row.innerHTML = FILAMENT.map(([name, hex]) => `<label title="${name}"><input type="radio" name="fil${n}" value="${name}" aria-label="${name}"><i style="--c:${hex}"></i></label>`).join('');
  f.append(row); row.addEventListener('change', (e) => setColor(e.target.value));
});

/* ---- size picker ---- */
const form = $('#config');
function update() {
  const d = Object.fromEntries(new FormData(form)), id = `${d.stem === 'long' ? 'tt' : 'lc-tt'}-${d.front}`, p = PARTS[id], hs = HEIGHTS[d.tube], h = hs[+d.h];
  $$('#heights span').forEach((s, i) => { s.textContent = `${hs[i]} mm`; });
  const stand = `slipstand-${d.tube === 'aero' ? 'aero' : 'bar'}-${h}mm.stl`;
  $('#r-name').textContent = p.name;
  $('#r-spec').innerHTML = [['Weight', `${p.grams} g`], ['On the bed', p.size], ['Spacers', `3 × ${h} mm`]].map(([a, b]) => `<div><dt>${a}</dt><dd>${b}</dd></div>`).join('');
  $('#r-stl').href = `${RAW}${id}.stl`; $('#r-stand').href = RAW + stand;
  const mail = `mailto:info@tuttibar.com?subject=${encodeURIComponent(`Make me one: ${p.name}`)}&body=${encodeURIComponent(
    `Hi Joshua,\n\nI'd like the ${p.name} in ${color[0].toLowerCase()}, with ${h} mm spacers for ${d.tube} handlebars.\n\nMy bike: \nWhere to ship it: \n`)}`;
  $('#r-mail').href = $('#mail').href = mail;
  stage?.setConfig({ long: d.stem === 'long', boom: d.front === 'boom', aero: d.tube === 'aero', h: +d.h });
}
form.addEventListener('change', (e) => { if (!e.target.closest('[data-spools]')) update(); });
form.addEventListener('submit', (e) => e.preventDefault());

$('#files').innerHTML = [
  ['TT-Bar', 'Extra bar, long stem', RAW + 'tt-bar.stl'], ['lc-tt-bar', 'Extra bar, short stem', RAW + 'lc-tt-bar.stl'],
  ['TT-Boom', 'Speaker cradle, long stem', RAW + 'tt-boom.stl'], ['lc-tt-boom', 'Speaker cradle, short stem', RAW + 'lc-tt-boom.stl'],
  ['Slip Stands', 'Spacers, round and aero', `${REPO}/tree/main/models`], ['Fusion source', 'Editable .f3d files', `${REPO}/tree/main/source`],
].map(([n, t, u]) => `<li><a href="${u}"><b>${n}</b><span>${t}</span></a></li>`).join('');

setColor('Red');

/* ---- scroll drives the stage ---- */
const stageEl = $('#stage'), beats = $$('[data-beat]'), top = $('.top'), build = $('#build');
const copies = beats.filter((b) => b !== build).map((b) => $('.copy', b));
function onScroll() {
  const vh = innerHeight, y = scrollY;
  let s = 0;
  beats.forEach((b, i) => {
    if (i === 0) return;
    // each change of scene plays while the next section slides into view
    const start = b.offsetTop - vh * 0.95; s += Math.min(1, Math.max(0, (y - start) / (vh * 0.9)));
  });
  stage?.setScroll(s);
  // text fades as it leaves, before it can slide under the header
  copies.forEach((c) => { const t = c.getBoundingClientRect().top; c.style.opacity = t < 0 ? Math.max(0, 1 + t / (vh * 0.22)) : 1; c.style.visibility = c.style.opacity === '0' ? 'hidden' : ''; });
  const end = stageEl.offsetTop + stageEl.offsetHeight;
  stage?.setVisible(y < end);
  top.classList.toggle('plate', y > build.offsetTop - vh * 0.1);
  top.classList.toggle('solid', y > end - 60);
}
addEventListener('scroll', onScroll, { passive: true }); addEventListener('resize', onScroll);

$('#replay').addEventListener('click', () => { scrollTo({ top: 0 }); stage?.reprint(); });

/* ---- drag to turn, only in the size picker ---- */
let from = null;
build.addEventListener('pointerdown', (e) => { if (!e.target.closest('.panel') || e.target === form) from = [e.clientX, e.clientY]; });
addEventListener('pointermove', (e) => { if (!from) return; stage?.drag(e.clientX - from[0], e.pointerType === 'touch' ? 0 : e.clientY - from[1]); from = [e.clientX, e.clientY]; });
for (const ev of ['pointerup', 'pointercancel']) addEventListener(ev, () => { from = null; });
new IntersectionObserver(([e]) => { if (!e.isIntersecting) stage?.resetDrag(); }).observe(build);

/* ---- ride clip plays only while on screen ---- */
const clip = $('video');
if (reduced) clip.controls = true;
else new IntersectionObserver(([e]) => { if (e.isIntersecting) clip.play().catch(() => {}); else clip.pause(); }, { threshold: 0.2 }).observe(clip);

try {
  const { createStage } = await import('./scene.js');
  stage = await createStage($('#gl'), $$('.pin'), { reduced });
  if (import.meta.env.DEV || location.hash === '#debug') window.stage = stage;
  stage.setColor(color[1]); update(); onScroll();
} catch (err) {
  console.warn('3D view unavailable, showing a still instead.', err);
  $('.fallback').hidden = false; $('#gl').hidden = true;
}
