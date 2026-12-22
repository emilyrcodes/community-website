/* Sunnyvale Wellness Hub — page logic
   Builds the shared header and footer, the home page, the breathing tool and
   the searchable directory from the data in data.js. No build step needed. */
(function () {
  "use strict";

  /* ---------- Helpers ---------- */
  const $ = (s, el = document) => el.querySelector(s);
  const $$ = (s, el = document) => Array.from(el.querySelectorAll(s));
  const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const params = new URLSearchParams(location.search);
  const REDUCE = !!(window.matchMedia && matchMedia("(prefers-reduced-motion: reduce)").matches);
  if (!REDUCE) document.documentElement.classList.add("motion-ok");
  // Mouse or trackpad (pointer effects only run with one of these).
  const FINE = !REDUCE && !!(window.matchMedia && matchMedia("(hover: hover) and (pointer: fine)").matches);
  if (FINE) document.documentElement.classList.add("fine");
  // Extra wait (ms) for opening animations while the page curtain lifts.
  const ENTER = document.documentElement.classList.contains("curtain-in") ? 450 : 0;
  const lerp = (a, b, t) => a + (b - a) * t;
  // One shared animation loop. Each job returns true while it still needs frames,
  // so the loop sleeps whenever nothing is moving.
  const loop = (function () {
    const jobs = new Set(); let raf = 0;
    function frame() {
      raf = 0;
      jobs.forEach((fn) => { if (!fn()) jobs.delete(fn); });
      if (jobs.size) raf = requestAnimationFrame(frame);
    }
    return { add(fn) { jobs.add(fn); if (!raf) raf = requestAnimationFrame(frame); } };
  })();
  const catById = Object.fromEntries(CATEGORIES.map((c) => [c.id, c]));
  const audById = Object.fromEntries(AUDIENCES.map((a) => [a.id, a]));
  const resById = Object.fromEntries(RESOURCES.map((r) => [r.id, r]));
  const costById = Object.fromEntries(COSTS.map((c) => [c.id, c]));
  const langById = Object.fromEntries(LANG_FILTERS.map((l) => [l.id, l]));

  const store = {
    get(k, d) { try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } },
    set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* storage blocked: feature just won't persist */ } }
  };

  const ICONS = {
    lifebuoy: '<circle cx="12" cy="12" r="10"/><circle cx="12" cy="12" r="4"/><path d="m4.9 4.9 4.3 4.3M14.8 14.8l4.3 4.3M14.8 9.2l4.3-4.3M4.9 19.1l4.3-4.3"/>',
    chat: '<path d="M21 12a8 8 0 0 1-11.6 7.1L4 20.5l1.4-4.6A8 8 0 1 1 21 12z"/><path d="M8.5 12h.01M12 12h.01M15.5 12h.01"/>',
    book: '<path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20V3H6.5A2.5 2.5 0 0 0 4 5.5z"/><path d="M4 19.5A2.5 2.5 0 0 0 6.5 22H20v-5"/>',
    briefcase: '<rect x="2.5" y="7" width="19" height="13" rx="2"/><path d="M8 7V5a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2M2.5 13h19"/>',
    home: '<path d="m3 10 9-7 9 7v10a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z"/>',
    globe: '<circle cx="12" cy="12" r="10"/><path d="M2 12h20M12 2a15 15 0 0 1 0 20M12 2a15 15 0 0 0 0 20"/>',
    people: '<circle cx="9" cy="8" r="3.2"/><path d="M3 20v-1.5A4.5 4.5 0 0 1 7.5 14h3a4.5 4.5 0 0 1 4.5 4.5V20"/><circle cx="17" cy="9" r="2.5"/><path d="M17 14a4 4 0 0 1 4 4v2"/>',
    leaf: '<path d="M11 20A7 7 0 0 1 9.8 6.1C15.5 5 17 4.5 19 2c1 2 2 4.2 2 8 0 5.5-4.8 10-10 10z"/><path d="M2 21c0-3 1.9-5.4 5.1-6"/>',
    wind: '<path d="M12.8 19.6A2 2 0 1 0 14 16H2M17.5 8a2.5 2.5 0 1 1 2 4H2M9.8 4.4A2 2 0 1 1 11 8H2"/>',
    lock: '<rect x="4" y="11" width="16" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/>',
    dollar: '<path d="M12 2v20M17 6H9.5a3.5 3.5 0 0 0 0 7h5a3.5 3.5 0 0 1 0 7H6"/>',
    heart: '<path d="M19 14c1.5-1.5 3-3.2 3-5.5A5.5 5.5 0 0 0 16.5 3c-1.8 0-3 .5-4.5 2-1.5-1.5-2.7-2-4.5-2A5.5 5.5 0 0 0 2 8.5c0 2.3 1.5 4 3 5.5l7 7z"/>',
    senior: '<circle cx="11" cy="4" r="2"/><path d="M11 7.5V13l-3 8M11 13l3 3v5M11 9l4 2"/><path d="M17 11v10"/><path d="M17 11c0-1.2 1.6-1.2 1.6 0"/>',
    family: '<circle cx="7" cy="5" r="2.2"/><circle cx="17" cy="5" r="2.2"/><circle cx="12" cy="11" r="1.8"/><path d="M4 21v-7a3 3 0 0 1 3-3 3 3 0 0 1 3 3M20 21v-7a3 3 0 0 0-3-3 3 3 0 0 0-3 3M10 21v-4a2 2 0 0 1 4 0v4"/>',
    teen: '<circle cx="12" cy="6" r="3"/><path d="M6 21v-3a6 6 0 0 1 12 0v3"/><path d="M9 3.6C10 2 14 2 15 3.6"/>',
    search: '<circle cx="11" cy="11" r="7"/><path d="m20 20-4-4"/>',
    phone: '<path d="M22 16.9v3a2 2 0 0 1-2.2 2 19.8 19.8 0 0 1-8.6-3.1 19.5 19.5 0 0 1-6-6A19.8 19.8 0 0 1 2.1 4.2 2 2 0 0 1 4.1 2h3a2 2 0 0 1 2 1.7c.1.9.4 1.8.7 2.7a2 2 0 0 1-.5 2.1L8 9.8a16 16 0 0 0 6 6l1.3-1.3a2 2 0 0 1 2.1-.4c.9.3 1.8.6 2.7.7a2 2 0 0 1 1.7 2z"/>',
    pin: '<path d="M20 10c0 6-8 12-8 12s-8-6-8-12a8 8 0 0 1 16 0z"/><circle cx="12" cy="10" r="3"/>',
    clock: '<circle cx="12" cy="12" r="10"/><path d="M12 6v6l4 2"/>',
    bookmark: '<path d="m19 21-7-4-7 4V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z"/>',
    printer: '<path d="M6 9V2h12v7M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2"/><rect x="6" y="14" width="12" height="8"/>',
    x: '<path d="M18 6 6 18M6 6l12 12"/>',
    menu: '<path d="M4 6h16M4 12h16M4 18h16"/>',
    chevron: '<path d="m6 9 6 6 6-6"/>',
    textsize: '<path d="M2.5 19 8 5l5.5 14M4.6 14.2h6.8"/><path d="M14 19l3.5-9 3.5 9M15.2 16h4.6"/>',
    message: '<path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/>',
    share: '<circle cx="18" cy="5" r="3"/><circle cx="6" cy="12" r="3"/><circle cx="18" cy="19" r="3"/><path d="m8.6 13.5 6.8 4M15.4 6.5l-6.8 4"/>',
    info: '<circle cx="12" cy="12" r="10"/><path d="M12 16v-4M12 8h.01"/>',
    exit: '<path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4M16 17l5-5-5-5M21 12H9"/>',
    translate: '<path d="m5 8 6 6M4 14l6-6 2-3M2 5h12M7 2h1M22 22l-5-10-5 10M14 18h6"/>',
    mail: '<rect x="2.5" y="5" width="19" height="14" rx="2"/><path d="m3 6 9 7 9-7"/>',
    arrow: '<path d="M5 12h14M13 6l6 6-6 6"/>'
  };
  const icon = (name, cls = "icon") => `<svg class="${cls}" viewBox="0 0 24 24" aria-hidden="true" focusable="false">${ICONS[name] || ""}</svg>`;

  // A small sun: disc and twelve rays.
  const LOGO = `<svg class="brand-mark" viewBox="0 0 48 48" aria-hidden="true"><g fill="#F2A0A8">${Array.from({ length: 12 }, (_, i) => `<path d="M24 ${i % 2 ? 4.5 : 1.5}l2.3 ${i % 2 ? 7 : 10}h-4.6z" transform="rotate(${i * 30} 24 24)"/>`).join("")}</g><circle cx="24" cy="24" r="10.6" fill="#FFE0B0"/><circle cx="21.6" cy="21.4" r="5.4" fill="#FFE08A" opacity=".75"/></svg>`;
  const BRAND = `<span class="brand-name"><span class="brand-small">Sunnyvale</span><span class="brand-big">Wellness Hub</span></span>`;

  /* ---------- Sun and flower art, line decorations ---------- */
  // One flower seen from above, built from rings of petals: `flower` on each
  // category in js/data.js picks which. Ring: [petals, length, half-width, shape,
  // tip colour, base colour, outline, turn (in petals)].
  const FLOWERS = {
    daisy: { rings: [[18, 45, 5.6, "round", "#FFFFFF", "#F4EDFF", "#B9AEDD", 0], [18, 40, 5, "round", "#FFFFFF", "#ECE6FB", "#C6BCE6", 0.5]], heart: [11, "#FFF0C2", "#F6C9A0"] },
    sunflower: { rings: [[20, 47, 6, "point", "#FFE2B0", "#FBC7B4", "#E4A48F", 0], [20, 41, 5.6, "point", "#FFEDC8", "#FCD6BE", "#E9B39C", 0.5]], heart: [17, "#C9A2C4", "#94709F"], seeds: "#F3D6E6" },
    marigold: { rings: [[16, 46, 9, "frill", "#FFC4B4", "#F79FA8", "#DD7F8E", 0], [15, 37, 8.6, "frill", "#FFD0C0", "#F9AEB2", "#E28D99", 0.5], [12, 28, 8, "frill", "#FFDCCD", "#FBBDBD", "#E79CA4", 0.2], [9, 19, 7, "frill", "#FFE8DC", "#FCCDC9", "#EBABB0", 0.6]], heart: [6, "#FFF1E4", "#FBCFC2"] },
    cosmos: { rings: [[8, 46, 15, "notch", "#C3AEF4", "#EDE5FE", "#957CD6", 0]], heart: [8.5, "#FFF0C2", "#F6C9A0"], veins: "#9A82DA" },
    bluebell: { rings: [[5, 45, 20, "round", "#9CC8F6", "#E3F0FE", "#6C9FD8", 0]], heart: [8, "#FFF3C8", "#F8CFA6"], star: "#FFFFFF", veins: "#78A8DE" },
    blossom: { rings: [[5, 46, 20, "notch", "#F9B5CF", "#FFEFF5", "#DE82A6", 0]], heart: [5, "#FFEBC4", "#F3B79E"], stamens: "#D9759D" },
    lotus: { rings: [[10, 47, 9.5, "point", "#F59DC0", "#FFEAF2", "#D9749C", 0], [10, 40, 9, "point", "#F7AECB", "#FFF3F8", "#DE84A8", 0.5], [8, 30, 8, "point", "#FBC6DA", "#FFF9FC", "#E49AB8", 0.2]], heart: [9, "#D9F0C8", "#A9D8A6"], seeds: "#7DB584" }
  };
  let flowerN = 0;
  function bloom(kind, cls = "tile-bloom") {
    if (kind === "sun") return `<svg class="${cls}" viewBox="0 0 100 100" aria-hidden="true" focusable="false"><image href="img/sun-rays.svg" width="100" height="100"/><image href="img/sun.svg" x="25" y="25" width="50" height="50"/></svg>`;
    const f = FLOWERS[kind] || FLOWERS.daisy, id = "fl" + (++flowerN);
    const SHAPE = {
      round: (l, w) => `M0 -4C${-w * 0.55} ${-l * 0.35} ${-w * 1.25} ${-l} 0 ${-l}C${w * 1.25} ${-l} ${w * 0.55} ${-l * 0.35} 0 -4Z`,
      point: (l, w) => `M0 -3C${-w} ${-l * 0.3} ${-w * 1.05} ${-l * 0.72} 0 ${-l}C${w * 1.05} ${-l * 0.72} ${w} ${-l * 0.3} 0 -3Z`,
      notch: (l, w) => `M0 -3C${-w * 0.8} ${-l * 0.35} ${-w * 1.3} ${-l * 0.98} ${-w * 0.3} ${-l}Q0 ${-l * 0.98} 0 ${-l * 0.9}Q0 ${-l * 0.98} ${w * 0.3} ${-l}C${w * 1.3} ${-l * 0.98} ${w * 0.8} ${-l * 0.35} 0 -3Z`,
      frill: (l, w) => `M0 -3C${-w * 0.6} ${-l * 0.4} ${-w * 1.1} ${-l * 0.8} ${-w * 0.75} ${-l * 0.93}Q${-w * 0.4} ${-l * 1.02} ${-w * 0.2} ${-l * 0.95}Q0 ${-l * 1.05} ${w * 0.2} ${-l * 0.95}Q${w * 0.4} ${-l * 1.02} ${w * 0.75} ${-l * 0.93}C${w * 1.1} ${-l * 0.8} ${w * 0.6} ${-l * 0.4} 0 -3Z`
    };
    const fix = (d) => d.replace(/-?\d+\.\d+/g, (n) => (+n).toFixed(1));
    const defs = f.rings.map(([, l, , , tip, base], r) => `<radialGradient id="${id}r${r}" gradientUnits="userSpaceOnUse" cx="0" cy="0" r="${l}"><stop offset=".18" stop-color="${base}"/><stop offset=".85" stop-color="${tip}"/></radialGradient>`).join("") +
      `<radialGradient id="${id}h" cx=".4" cy=".36" r=".7"><stop offset="0" stop-color="${f.heart[1]}"/><stop offset="1" stop-color="${f.heart[2]}"/></radialGradient>`;
    const around = (n, turn, draw) => Array.from({ length: n }, (_, i) => `<g transform="rotate(${((i + turn) * 360 / n).toFixed(1)})">${draw(i)}</g>`).join("");
    const petals = f.rings.map(([n, l, w, shape, , , line, turn], r) => around(n, turn, () =>
      `<path d="${fix(SHAPE[shape](l, w))}" fill="url(#${id}r${r})" stroke="${line}" stroke-width=".45" stroke-opacity=".7"/>` +
      (f.veins ? [-0.3, 0, 0.3].map((k) => `<path d="M${(k * w * 0.4).toFixed(1)} ${-l * 0.26}Q${(k * w * 0.9).toFixed(1)} ${(-l * 0.5).toFixed(1)} ${(k * w * 1.1).toFixed(1)} ${(-l * 0.78).toFixed(1)}" fill="none" stroke="${f.veins}" stroke-width=".5" stroke-opacity=".45"/>`).join("") : ""))).join("");
    const R = f.heart[0];
    const extra = (f.star ? around(5, 0.5, () => `<path d="M0 0L-3.2 -10L0 -15L3.2 -10Z" fill="${f.star}" opacity=".9"/>`) : "") +
      (f.stamens ? around(14, 0, (i) => `<path d="M0 -3V${i % 2 ? -15 : -19}" stroke="${f.stamens}" stroke-width=".6"/><circle cy="${i % 2 ? -15 : -19}" r="1.3" fill="#F6B23C"/>`) : "");
    const seeds = f.seeds ? Array.from({ length: 34 }, (_, i) => { const a = i * 2.39996, d = R * 0.9 * Math.sqrt((i + 0.5) / 34); return `<circle cx="${(Math.cos(a) * d).toFixed(1)}" cy="${(Math.sin(a) * d).toFixed(1)}" r="${(R / 22).toFixed(2)}" fill="${f.seeds}"/>`; }).join("") : "";
    return `<svg class="${cls}" viewBox="0 0 100 100" aria-hidden="true" focusable="false"><defs>${defs}</defs><g transform="translate(50 50)">${petals}${extra}<circle r="${R}" fill="url(#${id}h)"/>${seeds}</g></svg>`;
  }
  function starPath(cx, cy, outer, inner, n) {
    let d = "";
    for (let i = 0; i < n * 2; i++) {
      const r = i % 2 ? inner : outer, a = (Math.PI * i) / n - Math.PI / 2;
      d += (i ? "L" : "M") + (cx + r * Math.cos(a)).toFixed(1) + " " + (cy + r * Math.sin(a)).toFixed(1);
    }
    return d + "Z";
  }
  const DECOR = {
    // A line-drawn cloud with a little sun peeping over it.
    cloud: `<svg viewBox="0 0 140 90" fill="none" stroke="currentColor" stroke-width="1.1" stroke-linecap="round" stroke-linejoin="round"><path d="M78 26a15 15 0 0 1 28 8M92 8v-6M107 14l4-4M114 28l6-2M77 14l-4-4"/><path d="M28 78a17 17 0 0 1-1-34 22 22 0 0 1 41-9 18 18 0 0 1 29 10 16.5 16.5 0 0 1 3 33zM12 86h54M76 86h20"/></svg>`,
    orbit: `<svg viewBox="0 0 400 400" fill="none"><circle cx="200" cy="200" r="198" stroke="currentColor" stroke-width=".7"/><circle cx="200" cy="200" r="150" stroke="currentColor" stroke-width=".5" stroke-opacity=".5"/><path d="${starPath(340, 60, 15, 4, 12)}" fill="#F6B3C4"/><circle cx="340" cy="60" r="8" fill="#FFE3C4"/></svg>`,
    // A small sun over ripples.
    ornament: `<svg viewBox="0 0 40 120" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linecap="round">${Array.from({ length: 8 }, (_, i) => `<path d="M20 9V${i % 2 ? 5 : 2}" transform="rotate(${i * 45} 20 20)"/>`).join("")}<circle cx="20" cy="20" r="6.5"/><path d="M20 42V88M6 97q3.5-4 7 0t7 0 7 0 7 0M10 106q2.5-3 5 0t5 0 5 0 5 0M15 114q2.5-3 5 0t5 0"/></svg>`
  };
  const MARQUEE = "You're not alone ✿ It's okay to ask for help ✿ ";
  const SCENE = `<div class="ph-scene" aria-hidden="true"><img class="ph-sun" src="img/sun-full.svg" alt="" data-hero=".22"><span class="deco cloud" data-deco="cloud" data-hero=".1"></span></div>`;

  /* ---------- Language toggle ----------
     The key safety words (the 988 bar and "Get help now") are translated by
     hand below so they are always right. Everything else is translated by
     Google Translate, which reads the googtrans cookie. */
  const SITE_LANGS = [
    { code: "en", label: "English", html: "en" },
    { code: "es", label: "Español", html: "es" },
    { code: "zh-CN", label: "中文", html: "zh-Hans" },
    { code: "hi", label: "हिन्दी", html: "hi" }
  ];
  const I18N = {
    en: { exit: "Quick exit" },
    es: { exit: "Salida rápida" },
    "zh-CN": { exit: "快速离开" },
    hi: { exit: "जल्दी बाहर निकलें" }
  };
  function currentLang() {
    const m = document.cookie.match(/(?:^|;\s*)googtrans=\/en\/([^;]+)/);
    const code = m ? decodeURIComponent(m[1]) : "en";
    return I18N[code] ? code : "en";
  }
  const LANG = currentLang();
  const T = I18N[LANG];
  function setLang(code) {
    const past = "expires=Thu, 01 Jan 1970 00:00:00 GMT; path=/";
    document.cookie = "googtrans=; " + past;
    if (location.hostname.includes(".")) document.cookie = "googtrans=; domain=." + location.hostname + "; " + past;
    if (code !== "en") document.cookie = "googtrans=/en/" + code + "; path=/";
    location.reload();
  }
  function loadTranslate() {
    if (LANG === "en") return;
    document.documentElement.lang = SITE_LANGS.find((l) => l.code === LANG).html;
    window.googleTranslateElementInit = function () {
      try { new google.translate.TranslateElement({ pageLanguage: "en", includedLanguages: "es,zh-CN,hi", autoDisplay: false }, "google_translate_element"); }
      catch (e) { /* translation unavailable */ }
    };
    const s = document.createElement("script");
    s.src = "https://translate.google.com/translate_a/element.js?cb=googleTranslateElementInit";
    s.async = true;
    const failed = () => toast("Translation couldn't load right now. Key help lines are still shown in your language.");
    s.onerror = failed;
    document.body.appendChild(s);
    setTimeout(() => { if (!/translated/.test(document.documentElement.className)) failed(); }, 9000);
  }

  /* ---------- Resource helpers ---------- */
  const catsOf = (r) => r.cats.map((x) => { const [c, s] = x.split("/"); return { c, s }; });
  const inCat = (r, c, s) => catsOf(r).some((x) => x.c === c && (!s || x.s === s));
  const subName = (c, s) => { const cat = catById[c]; const sub = cat && cat.subs.find((x) => x.id === s); return sub ? sub.name : ""; };
  const countIn = (c) => RESOURCES.filter((r) => inCat(r, c)).length;
  const telHref = (p) => "tel:" + p.replace(/[^\d+]/g, "");
  const mapHref = (r) => "https://www.google.com/maps/search/?api=1&query=" + encodeURIComponent(r.name + ", " + r.address);
  const isExternal = (u) => /^https?:/i.test(u);
  const host = (u) => { try { return new URL(u).hostname.replace(/^www\./, ""); } catch (e) { return u; } };
  const hasCost = (r, id) => (r.costs || []).includes(id);
  const speaks = (r, id) => {
    const f = langById[id];
    return !!r.interp || (r.langs || []).some((l) => f.match.some((m) => l.toLowerCase().includes(m.toLowerCase())));
  };

  /* ---------- Search ---------- */
  const STOP = new Set(["i", "im", "a", "an", "the", "to", "for", "of", "in", "on", "and", "or", "my", "me", "near", "need", "needs", "help", "with", "get", "find", "where", "can", "is", "how", "do", "some", "sunnyvale", "programs", "program", "services", "service", "feel", "feeling", "really", "so", "very", "am", "been", "want", "someone"]);
  // Each group is a list of alternatives; a resource must match one term from every group.
  const SYN = Object.assign({ "中文": "chinese", "हिन्दी": "hindi", "español": "spanish", "tiếng việt": "vietnamese" },
    Object.fromEntries(Object.entries(SYNONYMS).map(([k, v]) => [k.replace(/['’]/g, ""), v])));
  const SYN_KEYS = Object.keys(SYN).sort((a, b) => b.length - a.length);
  function tokens(q) {
    let text = " " + q.toLowerCase().replace(/['’]/g, "").replace(/[^\p{L}\p{M}\p{N}&+\- ]+/gu, " ") + " ";
    const groups = [];
    SYN_KEYS.forEach((k) => {
      const re = new RegExp("(^|\\s)" + k.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "(?=\\s)", "gu");
      if (re.test(text)) { groups.push([k, SYN[k]]); text = text.replace(re, " "); }
    });
    text.split(/\s+/).filter((t) => t.length > 1 && !STOP.has(t)).forEach((t) => groups.push([t]));
    return groups;
  }
  // Whole-word match that still allows common endings: counselor → counselors, family → families.
  const reCache = {};
  function wordRe(term) {
    if (reCache[term]) return reCache[term];
    const safe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const alts = [safe(term)];
    if (term.endsWith("y")) alts.push(safe(term.slice(0, -1) + "ies"));
    return (reCache[term] = new RegExp("(^|[^a-z0-9])(?:" + alts.join("|") + ")(?:s|es|al|ing|ers?|ed)?(?![a-z0-9])", "u"));
  }
  function haystack(r) {
    if (r._hay) return r._hay;
    const cats = catsOf(r).map((x) => (catById[x.c] ? catById[x.c].name : "") + " " + subName(x.c, x.s) + " " + x.s).join(" ");
    r._hay = [r.name, r.desc, (r.tags || []).join(" "), r.keywords, cats, (r.langs || []).join(" "), r.interp ? "interpreter any language" : "",
      r.address, r.cost, (r.costs || []).map((c) => costById[c].name).join(" "),
      (r.for || []).map((a) => audById[a] ? audById[a].name : "").join(" ")].join(" ").toLowerCase();
    return r._hay;
  }
  function search(list, q) {
    const groups = tokens(q).map((g) => g.filter(Boolean).map(wordRe));
    if (!groups.length) return list;
    const scored = list.map((r) => {
      const hay = haystack(r), name = r.name.toLowerCase();
      let hits = 0, score = 0;
      groups.forEach((g) => {
        if (g.some((re) => re.test(hay))) { hits++; score += g.some((re) => re.test(name)) ? 4 : 1; }
      });
      return { r, hits, score };
    }).filter((x) => x.hits > 0);
    const all = scored.filter((x) => x.hits === groups.length);
    return (all.length ? all : scored).sort((a, b) => b.score - a.score).map((x) => x.r);
  }

  /* ---------- Text size ---------- */
  function applySize(size) {
    document.documentElement.dataset.size = size;
    store.set("hub-size", size);
    $$(".textsize button").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.size === size)));
  }
  applySize(store.get("hub-size", "md"));

  /* ---------- Saved list (kept only on this device) ---------- */
  let saved = new Set(store.get("hub-saved", []).filter((id) => resById[id]));
  function updateSavedUI() {
    $$(".saved-count").forEach((el) => { el.textContent = saved.size; el.hidden = saved.size === 0; });
  }
  function toggleSaved(id, btn) {
    if (saved.has(id)) saved.delete(id); else saved.add(id);
    store.set("hub-saved", Array.from(saved));
    const on = saved.has(id);
    if (btn) { btn.setAttribute("aria-pressed", String(on)); btn.querySelector(".lbl").textContent = on ? "Saved" : "Save"; }
    updateSavedUI();
    toast(on ? "Saved on this device only" : "Removed from your list");
  }

  let toastTimer;
  function toast(msg) {
    let el = $(".toast");
    if (!el) { el = document.createElement("div"); el.className = "toast"; el.setAttribute("role", "status"); document.body.appendChild(el); }
    el.textContent = msg; el.classList.add("show");
    clearTimeout(toastTimer); toastTimer = setTimeout(() => el.classList.remove("show"), 3200);
  }

  /* ---------- Quick exit (every page) ---------- */
  function quickExit() {
    try { document.body.style.visibility = "hidden"; } catch (e) { /* ignore */ }
    location.replace("https://weather.com");
  }
  let lastEsc = 0;
  document.addEventListener("keydown", (e) => {
    if (e.key !== "Escape") return;
    const now = Date.now();
    if (now - lastEsc < 800) quickExit();
    lastEsc = now;
  });

  /* ---------- Shared header ---------- */
  // Italic swap, for the menu topics and the home page's phone numbers. In plain
  // English (no translation running) each label is drawn twice, letter by letter:
  // on hover the upright copy rolls up and out while an italic copy rolls in from
  // below, one letter after another (unseen.co's italic swap). Screen readers get
  // the plain text. When the page is translated, the label stays whole so it can
  // be translated, and hover simply switches it to italic.
  const plainEn = LANG === "en" && !/googtrans=\/en\/[^;]/.test(document.cookie);
  const rollLetters = (t) => [...t].map((ch, k) => ch === " " ? " " : `<span style="--k:${k}">${esc(ch)}</span>`).join("");
  const rollLabel = (t) => `<span class="nt-label" aria-hidden="true"><span class="nt-a">${rollLetters(t)}</span><span class="nt-b">${rollLetters(t)}</span></span>`;
  function rollHotlines() {
    if (!plainEn) return;
    $$(".hotlines a").forEach((a) => {
      const n = $("strong", a), t = n.textContent.trim();
      n.innerHTML = `<span class="sr-only">${esc(t)}</span>${rollLabel(t)}`;
      a.classList.add("is-rolled");
    });
  }
  function renderHeader(activeCat) {
    const num = (i) => String(i + 1).padStart(2, "0");
    const label = (t) => plainEn ? ` aria-label="${esc(t)}">${rollLabel(t)}` : `>${esc(t)}`;
    // Each topic carries its subtopics: with a mouse they appear beside the list
    // when you hover the topic; on touch screens the chevron opens them in place.
    const nav = CATEGORIES.map((c, i) => `
      <li class="nav-item" style="--c:${c.color};--i:${i + 1}">
        <div class="nav-row">
          <a class="nav-top${plainEn ? " is-rolled" : ""}" data-n="${num(i)}" href="resources.html?c=${c.id}"${c.id === activeCat ? ' aria-current="page"' : ""}${label(c.short)}</a>
          <button type="button" class="sub-toggle" aria-expanded="false" aria-controls="subs-${c.id}" aria-label="Show ${esc(c.short)} topics">${icon("chevron")}</button>
        </div>
        <div class="nav-subs" id="subs-${c.id}"><div>
          <p class="nav-subs-h">${esc(c.name)}</p>
          <ul>${c.subs.map((s, j) => `<li style="--j:${j}"><a href="resources.html?c=${c.id}&s=${s.id}">${esc(s.name)}</a></li>`).join("")}
            <li style="--j:${c.subs.length}"><a class="all" href="resources.html?c=${c.id}">All of ${esc(c.short)} <span class="arrow-line" aria-hidden="true"></span></a></li></ul>
        </div></div>
      </li>`).join("") +
      `<li class="nav-item" style="--c:#17706A;--i:${CATEGORIES.length + 1}"><div class="nav-row"><a class="nav-top${plainEn ? " is-rolled" : ""}" data-n="${num(CATEGORIES.length)}" href="calm.html"${document.body.dataset.page === "calm" ? ' aria-current="page"' : ""}${label("Breathe")}</a></div></li>`;
    const langName = (SITE_LANGS.find((l) => l.code === LANG) || SITE_LANGS[0]).label;

    $("#site-header").innerHTML = `
      <a class="skip" href="#main">Skip to main content</a>
      <header class="site-header"><div class="wrap">
        <a class="brand" href="index.html" aria-label="${esc(SITE.name)} home">${LOGO}${BRAND}</a>
        <div class="head-tools">
        <div class="util-pop">
          <button type="button" class="util-icon" aria-expanded="false" aria-controls="pop-lang" aria-label="Language: ${esc(langName)}" title="Language">${icon("translate")}</button>
          <div class="pop" id="pop-lang"><span class="langs notranslate" translate="no" role="group" aria-label="Language">
            ${SITE_LANGS.map((l) => `<button type="button" lang="${l.html}" data-lang="${l.code}" aria-pressed="${l.code === LANG}">${l.label}</button>`).join("")}
          </span></div>
        </div>
        <span id="google_translate_element" hidden></span>
        <div class="util-pop">
          <button type="button" class="util-icon" aria-expanded="false" aria-controls="pop-size" aria-label="Text size" title="Text size">${icon("textsize")}</button>
          <div class="pop" id="pop-size"><span class="textsize" role="group" aria-label="Text size">
            <button type="button" data-size="md" aria-label="Normal text">A</button>
            <button type="button" data-size="lg" aria-label="Larger text">A+</button>
            <button type="button" data-size="xl" aria-label="Largest text">A++</button>
          </span></div>
        </div>
        <a class="util-icon util-list" href="resources.html?saved=1" aria-label="My list" title="My list">${icon("bookmark")}<span class="saved-count" hidden>0</span></a>
        </div>
        <button class="menu-toggle" type="button" aria-expanded="false" aria-controls="mainnav" aria-label="Menu">${icon("menu")}</button>
      </div></header>
      <nav class="mainnav" id="mainnav" aria-label="Menu"><div class="wrap">
        <form class="menu-search searchbox" action="resources.html" role="search">
          <label class="sr-only" for="hq">Search for support</label>
          <input id="hq" name="q" type="search" autocomplete="off">
          <button type="submit" aria-label="Search">${icon("search")}</button>
        </form>
        <ul class="nav-list">${nav}</ul>
      </div></nav>
      <div class="menu-scrim" aria-hidden="true"></div>`;

    $$(".textsize button").forEach((b) => b.addEventListener("click", () => applySize(b.dataset.size)));
    applySize(store.get("hub-size", "md"));
    $$(".langs button").forEach((b) => b.addEventListener("click", () => { if (b.dataset.lang !== LANG) setLang(b.dataset.lang); }));

    // Language and text size: one icon each, opening a small pop-up of choices.
    const pops = $$(".util-pop");
    const closePops = (except) => pops.forEach((w) => {
      if (w === except) return;
      $(".pop", w).classList.remove("open"); $(".util-icon", w).setAttribute("aria-expanded", "false");
    });
    pops.forEach((w) => {
      const btn = $(".util-icon", w), pop = $(".pop", w);
      btn.addEventListener("click", () => {
        const open = !pop.classList.contains("open");
        closePops(w);
        pop.classList.toggle("open", open); btn.setAttribute("aria-expanded", String(open));
        if (open) { const cur = $("[aria-pressed='true']", pop) || $("button", pop); if (cur) cur.focus({ preventScroll: true }); }
      });
    });
    document.addEventListener("click", (e) => { if (!e.target.closest || !e.target.closest(".util-pop")) closePops(); });
    document.addEventListener("keydown", (e) => {
      if (e.key !== "Escape") return;
      const w = pops.find((x) => $(".pop", x).classList.contains("open"));
      if (w) { closePops(); $(".util-icon", w).focus(); }
    });

    // The menu: a panel that slides in from the right with the search box and
    // every topic (see .mainnav in style.css).
    const toggle = $(".menu-toggle"), navEl = $("#mainnav");
    const setMenu = (open, focusBack) => {
      if (navEl.classList.contains("open") === open) return;
      closePops();
      navEl.classList.toggle("open", open);
      document.documentElement.classList.toggle("menu-open", open);
      toggle.setAttribute("aria-expanded", String(open));
      toggle.setAttribute("aria-label", open ? "Close menu" : "Menu");
      toggle.innerHTML = icon(open ? "x" : "menu"); toggle.classList.add("flip");
      // With a mouse, the cursor goes straight to the search box; on touch screens
      // we don't pop the keyboard up, so focus lands on the first topic instead.
      if (open) setTimeout(() => { const f = FINE ? $("#hq") : $(".nav-top", navEl); if (f) f.focus({ preventScroll: true }); }, REDUCE ? 0 : 260);
      else if (focusBack) toggle.focus();
    };
    toggle.addEventListener("click", () => setMenu(!navEl.classList.contains("open"), false));
    // Subtopics. Beside the list (mouse, wide screens): hovering a topic shows its
    // subtopics after a short pause, so brushing past other topics on the way
    // over doesn't switch them. In place (touch or narrow): the chevron toggles.
    const items = $$(".nav-item", navEl);
    const side = window.matchMedia ? matchMedia("(min-width: 900px) and (hover: hover)") : { matches: false };
    const show = (li) => items.forEach((x) => x.classList.toggle("show", x === li && !!$(".nav-subs", x)));
    let hoverT = 0;
    items.forEach((li) => {
      li.addEventListener("mouseenter", () => { if (!side.matches) return; clearTimeout(hoverT); hoverT = setTimeout(() => show(li), 110); });
      li.addEventListener("mouseleave", () => clearTimeout(hoverT));
      li.addEventListener("focusin", () => { if (side.matches) show(li); });
      const btn = $(".sub-toggle", li);
      if (btn) btn.addEventListener("click", () => {
        const open = !li.classList.contains("expanded");
        items.forEach((x) => { x.classList.remove("expanded"); const b = $(".sub-toggle", x); if (b) b.setAttribute("aria-expanded", "false"); });
        li.classList.toggle("expanded", open); btn.setAttribute("aria-expanded", String(open));
      });
    });
    const cur = items.find((li) => $(".nav-top[aria-current]", li));
    if (cur) show(cur);
    $(".menu-scrim").addEventListener("click", () => setMenu(false, true));
    document.addEventListener("keydown", (e) => {
      if (!navEl.classList.contains("open")) return;
      if (e.key === "Escape") { setMenu(false, true); return; }
      if (e.key !== "Tab") return;
      // Keep keyboard focus inside the open menu (search, topics and the close button).
      const items = $$("input, button, a", navEl).filter((el) => el.offsetParent !== null && getComputedStyle(el).visibility !== "hidden");
      const first = items[0], last = items[items.length - 1];
      if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); toggle.focus(); }
      else if (e.shiftKey && document.activeElement === toggle) { e.preventDefault(); last.focus(); }
      else if (e.shiftKey && document.activeElement === first) { e.preventDefault(); toggle.focus(); }
      else if (!e.shiftKey && document.activeElement === toggle) { e.preventDefault(); first.focus(); }
    });
    updateSavedUI();
    loadTranslate();
  }

  /* ---------- Shared footer ---------- */
  function renderFooter() {
    $("#site-footer").innerHTML = `
      <div class="wrap footer-grid">
        <div>
          <a class="brand" href="index.html">${LOGO}${BRAND}</a>
          <p>Free and low-cost mental health support from dozens of agency websites and PDFs, gathered in one searchable place for every Sunnyvale neighbor.</p>
          <p class="footer-988"><strong>In crisis?</strong> Call or text <a href="tel:988">988</a>, any time. If someone is in immediate danger, call <a href="tel:911">911</a>.</p>
        </div>
        <div><h2>What's on your mind</h2><ul>${CATEGORIES.map((c) => `<li><a href="resources.html?c=${c.id}">${esc(c.name)}</a></li>`).join("")}</ul></div>
        <div><h2>Help for…</h2><ul>${AUDIENCES.map((a) => `<li><a href="resources.html?for=${a.id}">${esc(a.name)}</a></li>`).join("")}</ul>
          <h2 style="margin-top:20px">By cost</h2><ul>${COSTS.map((c) => `<li><a href="resources.html?cost=${c.id}">${esc(c.name)}</a></li>`).join("")}</ul></div>
        <div><h2>About</h2><ul>
          <li><a href="calm.html">Breathing exercise & tips</a></li>
          <li><a href="about.html">About this guide</a></li>
          <li><a href="about.html#suggest">Suggest a resource</a></li>
          <li><a href="about.html#suggest">Report outdated info</a></li>
          <li><a href="about.html#privacy">Your privacy</a></li>
        </ul></div>
      </div>
      <div class="footer-bottom">
        <span>© ${new Date().getFullYear()} ${esc(SITE.name)} · Information last reviewed ${esc(SITE.lastReviewed)}. Programs change — please call ahead. This guide shares information, not medical advice.</span>
        <a class="footer-mark brand" href="index.html" aria-label="${esc(SITE.name)} home">${LOGO}</a>
        <span>Independent community project. Not affiliated with the City of Sunnyvale or Santa Clara County.</span>
      </div>`;
  }

  /* ---------- Cards ---------- */
  // Each resource has its own page: resource.html?id=…  (from= keeps the topic it was opened from)
  const detailHref = (r, ctxCat) => `resource.html?id=${encodeURIComponent(r.id)}${ctxCat ? "&from=" + encodeURIComponent(ctxCat) : ""}`;
  // List cards show just the name and short description; everything else is on the resource's own page.
  function card(r, ctxCat) {
    const primary = catsOf(r).find((x) => !ctxCat || x.c === ctxCat) || catsOf(r)[0];
    const cat = catById[primary.c];
    const isSaved = saved.has(r.id);
    return `<li><article class="card" style="--c:${cat.color}" id="r-${r.id}">
      <h3><a class="card-link" href="${detailHref(r, ctxCat)}">${esc(r.name)}</a></h3>
      <p class="desc">${esc(r.desc)}</p>
      <p class="print-only">${esc([r.phone, r.text, r.address, r.hours, r.url && isExternal(r.url) ? host(r.url) : ""].filter(Boolean).join(" · "))}</p>
      <div class="card-actions">
        <button type="button" class="act js-save" data-id="${r.id}" aria-pressed="${isSaved}">${icon("bookmark")}<span class="lbl">${isSaved ? "Saved" : "Save"}</span><span class="sr-only"> ${esc(r.name)}</span></button>
        <button type="button" class="act js-share" data-id="${r.id}">${icon("share")}Share<span class="sr-only"> ${esc(r.name)}</span></button>
      </div>
    </article></li>`;
  }

  function wireCards(root) {
    root.addEventListener("click", (e) => {
      const save = e.target.closest(".js-save");
      if (save) { toggleSaved(save.dataset.id, save); if (state.saved) renderDirectory(); return; }
      const share = e.target.closest(".js-share");
      if (share) shareResource(resById[share.dataset.id]);
    });
  }

  async function shareResource(r) {
    const url = r.url && !isExternal(r.url) ? new URL(r.url, location.href).href : r.url;
    const lines = [r.name, r.phone && "Phone: " + r.phone, r.text, r.email && "Email: " + r.email, r.address, r.hours && "Hours: " + r.hours, url].filter(Boolean);
    const text = lines.join("\n");
    if (navigator.share) {
      try { await navigator.share({ title: r.name, text }); return; } catch (e) { if (e.name === "AbortError") return; }
    }
    try { await navigator.clipboard.writeText(text + "\n— from " + SITE.name); toast("Details copied — paste them in a text or email"); }
    catch (e) { prompt("Copy these details:", text); }
  }

  /* ---------- Breathing tool ---------- */
  const PATTERNS = {
    calm: { name: "Calm · in 4, out 6", steps: [["in", 4], ["out", 6]] },
    box: { name: "Box · 4-4-4-4", steps: [["in", 4], ["hold", 4], ["out", 4], ["hold", 4]] }
  };
  const WORDS = { in: "Breathe in", hold: "Hold", out: "Breathe out" };
  function breathe(root) {
    if (!root) return;
    root.innerHTML = `
      <div class="breathe-stage" aria-hidden="true">
        <div class="breathe-ring"></div>
        <div class="breathe-circle"><span class="breathe-word">Ready when you are</span><span class="breathe-count"></span></div>
      </div>
      <div class="breathe-controls">
        <div class="seg" role="group" aria-label="Breathing pattern">
          ${Object.keys(PATTERNS).map((k, i) => `<button type="button" data-p="${k}" aria-pressed="${i === 0}">${PATTERNS[k].name}</button>`).join("")}
        </div>
        <button type="button" class="btn breathe-start">${icon("wind")}<span>Start</span></button>
      </div>
      <p class="breathe-time" aria-hidden="true"></p>
      <p class="sr-only breathe-live" aria-live="polite"></p>`;
    const circle = $(".breathe-circle", root), word = $(".breathe-word", root), count = $(".breathe-count", root);
    const startBtn = $(".breathe-start", root), timeEl = $(".breathe-time", root), live = $(".breathe-live", root);
    let pattern = "calm", timer = null, running = false, step = 0, left = 0, elapsed = 0;

    function setPhase() {
      const [kind, secs] = PATTERNS[pattern].steps[step];
      left = secs;
      word.textContent = WORDS[kind];
      count.textContent = left;
      live.textContent = WORDS[kind];
      circle.style.transitionDuration = secs + "s";
      if (kind === "in") circle.dataset.state = "in";
      else if (kind === "out") circle.dataset.state = "out";
      root.dataset.phase = kind;
    }
    function tick() {
      elapsed++;
      left--;
      const m = Math.floor(elapsed / 60), s = String(elapsed % 60).padStart(2, "0");
      timeEl.textContent = `${m}:${s}` + (elapsed >= 60 ? " · Nice work. Keep going as long as you like." : "");
      if (left <= 0) { step = (step + 1) % PATTERNS[pattern].steps.length; setPhase(); }
      else count.textContent = left;
    }
    function start() {
      running = true; step = 0; elapsed = 0; timeEl.textContent = "0:00";
      startBtn.querySelector("span").textContent = "Stop";
      root.classList.add("running");
      setPhase();
      timer = setInterval(tick, 1000);
    }
    function stop() {
      running = false; clearInterval(timer);
      startBtn.querySelector("span").textContent = "Start";
      root.classList.remove("running");
      circle.style.transitionDuration = "1.2s"; circle.dataset.state = "";
      root.dataset.phase = "";
      word.textContent = elapsed >= 20 ? "Well done" : "Ready when you are";
      count.textContent = ""; live.textContent = "Stopped";
    }
    startBtn.addEventListener("click", () => (running ? stop() : start()));
    $$(".seg button", root).forEach((b) => b.addEventListener("click", () => {
      pattern = b.dataset.p;
      $$(".seg button", root).forEach((x) => x.setAttribute("aria-pressed", String(x === b)));
      if (running) { clearInterval(timer); start(); }
    }));
    document.addEventListener("visibilitychange", () => { if (document.hidden && running) stop(); });
  }

  /* ---------- Home page ---------- */
  function renderHome() {
    const SHAPES = ["arch", "leaf", "circle", "pill", "pill", "circle", "arch", "leaf"];
    $("#tiles").innerHTML = CATEGORIES.map((c, i) => `
      <li class="tile-item shape-${SHAPES[i % SHAPES.length]}"><a class="tile${c.id === "now" ? " tile-now" : ""}" href="resources.html?c=${c.id}" style="--c:${c.color}">
        <span class="tile-art">${bloom(c.flower).replace("<svg ", `<svg data-speed="${(0.06 + (i % 3) * 0.04).toFixed(2)}" `)}</span>
        <span class="tile-flare" aria-hidden="true"></span>
        <span class="tile-body">
          <h3>${esc(c.name)}</h3>
          <span class="tile-more">${countIn(c.id)} resources <span class="arrow-line" aria-hidden="true"></span></span>
        </span>
      </a></li>`).join("");

    $("#costs").innerHTML = COSTS.map((c) => `
      <li><a class="pick" href="resources.html?cost=${c.id}">${icon("dollar")}<span><strong>${esc(c.name)}</strong></span></a></li>`).join("");
    $("#langs").innerHTML = LANG_FILTERS.map((l) => `
      <li><a class="pick lang-pick" href="resources.html?lang=${l.id}"><span class="native notranslate" translate="no" lang="${l.id === "zh" ? "zh-Hans" : l.id}">${esc(l.name)}</span><span>${esc(l.en)}</span></a></li>`).join("");

    $$(".js-total").forEach((el) => { el.textContent = RESOURCES.length; });
  }

  /* ---------- Directory page ---------- */
  const state = {
    c: params.get("c") || "", s: params.get("s") || "", q: params.get("q") || "",
    aud: params.get("for") || "", cost: params.get("cost") || "", lang: params.get("lang") || "",
    fc: "", saved: params.has("saved"), id: params.get("id") || ""
  };
  if (state.c && !catById[state.c]) state.c = "";
  if (state.aud && !audById[state.aud]) state.aud = "";
  if (state.cost && !costById[state.cost]) state.cost = "";
  if (state.lang && !langById[state.lang]) state.lang = "";

  function syncURL() {
    const p = new URLSearchParams();
    if (state.saved) p.set("saved", "1");
    if (state.c) p.set("c", state.c);
    if (state.s) p.set("s", state.s);
    if (state.aud) p.set("for", state.aud);
    if (state.cost) p.set("cost", state.cost);
    if (state.lang) p.set("lang", state.lang);
    if (state.q) p.set("q", state.q);
    history.replaceState(null, "", "resources.html" + (p.toString() ? "?" + p : ""));
  }

  function renderDirectory() {
    const cat = catById[state.c];
    const aud = audById[state.aud];
    const lng = langById[state.lang];
    const cst = costById[state.cost];
    const mode = state.saved ? "saved" : state.id && resById[state.id] ? "single" : cat ? "cat" : aud ? "aud" : state.q ? "search" : lng ? "lang" : cst ? "cost" : "all";

    // ---- Page heading ----
    let title, lede = "", crumbs = `<a href="index.html">Home</a>`, color = "#7B3A8F", ic = "search";
    if (mode === "saved") { title = "My saved list"; lede = "Saved only on this device — nothing is sent anywhere. Print it or share it with someone you trust."; ic = "bookmark"; }
    else if (mode === "single") { const r = resById[state.id]; const pc = catById[catsOf(r)[0].c]; title = r.name; ({ color, icon: ic } = pc); crumbs += ` › <a href="resources.html?c=${pc.id}">${esc(pc.name)}</a>`; }
    else if (mode === "cat") { title = cat.name; lede = cat.blurb; ({ color, icon: ic } = cat); crumbs += ` › <a href="resources.html?c=${cat.id}">${esc(cat.name)}</a>` + (state.s ? ` › ${esc(subName(cat.id, state.s))}` : ""); }
    else if (mode === "aud") { title = "Support for " + aud.name.toLowerCase(); lede = aud.blurb; ic = aud.icon; crumbs += ` › ${esc(aud.name)}`; }
    else if (mode === "search") { title = `Results for “${state.q}”`; crumbs += " › Search"; }
    else if (mode === "lang") { title = `Help in ${lng.en}`; lede = `Counselors, groups and helplines that speak ${lng.en} (${lng.name}), plus services with free interpreters.`; ic = "globe"; crumbs += ` › ${esc(lng.en)}`; }
    else if (mode === "cost") { title = cst.name + " support"; lede = cst.blurb; ic = "dollar"; crumbs += ` › ${esc(cst.name)}`; }
    else { title = "All resources"; lede = "Every program in this guide. Narrow it down by what you need, cost or language."; crumbs += " › All resources"; }

    document.title = (mode === "search" ? "Search" : title) + " · " + SITE.name;
    const hero = $("#page-hero");
    // Only rebuild the page title when it actually changes, so switching filters
    // doesn't replay its entrance.
    const heroKey = [title, color, ic].join("|");
    if (hero.dataset.key === heroKey) {
      const cr = $(".crumbs", hero);
      if (cr && cr.innerHTML !== crumbs) cr.innerHTML = crumbs;
    } else {
      hero.dataset.key = heroKey;
      hero.style.setProperty("--c", color);
      hero.innerHTML = `${SCENE}<div class="wrap">
        <nav class="crumbs" aria-label="Breadcrumb">${crumbs}</nav>
        <div class="page-title"><span class="tile-icon">${icon(ic)}</span><h1>${esc(title)}</h1></div>
      </div>`;
      decorate(hero);
      motion.refresh();
    }

    // ---- Extras ----
    const extras = $("#extras");
    extras.innerHTML = "";
    if (mode === "cat" && cat.id === "now") {
      extras.innerHTML = `
        <div class="reassure"><p><strong>Reaching out takes courage, and you did it.</strong> Whatever you're going through, there are people ready to listen right now — free, private and without judgment.</p></div>
        <div class="sos-panel">
          <a href="tel:988"><strong>988</strong><span>Call — talk to a counselor, 24/7</span></a>
          <a href="sms:988"><strong>Text 988</strong><span>If talking out loud is hard</span></a>
          <a href="tel:18007040900"><strong>1-800-704-0900</strong><span>Santa Clara County, 24/7, any language</span></a>
          <a href="tel:911" class="sos-911"><strong>911</strong><span>If someone is in immediate danger</span></a>
        </div>
        <div class="dv-note"><p>${icon("lock")}<span><strong>Browsing privately:</strong> If someone might check your phone or computer, use a private or incognito window so nothing is kept in your history. On a keyboard, pressing Esc twice leaves this site right away.</span></p>
        <p>${icon("wind")}<span>Not ready to talk yet? <a href="calm.html">Take a slow breath with our breathing guide</a> — then come back when you're ready.</span></p></div>`;
    } else if (mode === "cat" && cat.note) {
      extras.innerHTML = `<div class="dv-note"><p>${icon("info")}<span>${esc(cat.note)}</span></p></div>`;
    }

    // ---- Filter ----
    let list = RESOURCES.slice();
    if (mode === "saved") list = list.filter((r) => saved.has(r.id));
    if (mode === "single") list = [resById[state.id]];
    if (cat) list = list.filter((r) => inCat(r, cat.id, state.s));
    if (state.aud) list = list.filter((r) => (r.for || []).includes(state.aud));
    if (state.cost && mode !== "saved") list = list.filter((r) => hasCost(r, state.cost));
    if (state.lang && mode !== "saved") list = list.filter((r) => speaks(r, state.lang));
    if (state.q) list = search(list, state.q);
    const beforeTopic = list;
    if (state.fc) list = list.filter((r) => inCat(r, state.fc));

    // ---- Toolbar ----
    const tb = $("#toolbar");
    if (mode === "single") {
      const pc = catsOf(resById[state.id])[0].c;
      tb.innerHTML = `<a class="btn ghost small" href="resources.html?c=${pc}">See everything in ${esc(catById[pc].name)} →</a>`;
    } else if (mode === "saved") {
      tb.innerHTML = "";
    } else {
      let chips = "";
      if (cat) {
        chips = `<button type="button" class="chip" data-s="" aria-pressed="${!state.s}">All</button>` +
          cat.subs.map((s) => `<button type="button" class="chip" data-s="${s.id}" aria-pressed="${state.s === s.id}">${esc(s.name)}</button>`).join("");
      } else {
        const present = CATEGORIES.filter((c) => beforeTopic.some((r) => inCat(r, c.id)) || state.fc === c.id);
        chips = `<button type="button" class="chip" data-fc="" aria-pressed="${!state.fc}">All topics</button>` +
          present.map((c) => `<button type="button" class="chip" data-fc="${c.id}" aria-pressed="${state.fc === c.id}">${esc(c.short)}</button>`).join("");
      }
      tb.innerHTML = `
        <div class="toolbar">
          <form class="searchbox" role="search" id="dir-search">
            <label class="sr-only" for="dq">${cat ? "Search within " + esc(cat.name) : "Search all resources"}</label>
            <input id="dq" type="search" value="${esc(state.q)}" placeholder="${cat ? "Search within " + esc(cat.short) + "…" : "Search, like “anxiety” or “grief”…"}" autocomplete="off">
            <button type="submit" aria-label="Search">${icon("search")}</button>
          </form>
          <label class="select"><span>Language</span>
            <select id="lang-select">
              <option value="">Any language</option>
              ${LANG_FILTERS.map((l) => `<option value="${l.id}"${state.lang === l.id ? " selected" : ""}>${esc(l.name)} · ${esc(l.en)}</option>`).join("")}
            </select></label>
          <label class="select"><span>Who it's for</span>
            <select id="aud-select">
              <option value="">Everyone</option>
              ${AUDIENCES.map((a) => `<option value="${a.id}"${state.aud === a.id ? " selected" : ""}>${esc(a.name)}</option>`).join("")}
            </select></label>
          <label class="select"><span>Cost</span>
            <select id="cost-select">
              <option value="">Any cost</option>
              ${COSTS.map((c) => `<option value="${c.id}"${state.cost === c.id ? " selected" : ""}>${esc(c.name)}</option>`).join("")}
            </select></label>
        </div>
        ${chips ? `<div class="chips subchips" role="group" aria-label="Filter by topic">${chips}</div>` : ""}`;
    }

    // ---- Meta row ----
    const meta = $("#meta");
    const n = list.length;
    const bits = [];
    if (state.aud && mode !== "aud") bits.push("for " + audById[state.aud].name.toLowerCase());
    if (state.lang && mode !== "lang") bits.push("in " + langById[state.lang].en);
    if (state.cost && mode !== "cost") bits.push(costById[state.cost].name.toLowerCase());
    meta.innerHTML = mode === "single" ? "" : `<span role="status">${n} ${n === 1 ? "resource" : "resources"}${bits.length ? " · " + esc(bits.join(" · ")) : ""}</span>
      ${state.lang && mode !== "saved" ? `<span class="meta-note">${icon("translate")}Includes services with free interpreters</span>` : ""}
      <span class="spacer"></span>
      ${n ? `<button type="button" class="act" id="print-btn">${icon("printer")}Print this list</button>` : ""}
      ${mode === "saved" && n ? `<button type="button" class="act" id="clear-saved">${icon("x")}Clear list</button>` : ""}`;

    // ---- Results ----
    const out = $("#results");
    if (!n) {
      out.innerHTML = mode === "saved"
        ? `<div class="empty"><h2>Your list is empty</h2><p>Tap <strong>Save</strong> on any resource to keep it here. It stays only on this device.</p><a class="btn" href="index.html">Browse support</a></div>`
        : `<div class="empty"><h2>Nothing matched those words</h2><p>Try fewer or simpler words, like “stress” or “counseling”, or clear a filter. You can also call <a href="tel:18007040900">1-800-704-0900</a> any time — someone will help you find the right place, in your language.</p><a class="btn" href="resources.html">See all resources</a></div>`;
    } else {
      out.innerHTML = `<ul class="cards">${list.map((r) => card(r, state.c || state.fc)).join("")}</ul>`;
    }
    enterCards(out);
    pill($("#toolbar .subchips"));
    if (typeof motion !== "undefined") motion.refresh();

    // ---- Wire up ----
    const form = $("#dir-search");
    if (form) form.addEventListener("submit", (e) => { e.preventDefault(); state.q = $("#dq").value.trim(); swap(() => $("#results").focus()); });
    const sel = $("#aud-select");
    if (sel) sel.addEventListener("change", () => { state.aud = sel.value; swap(() => $("#aud-select").focus()); });
    const lsel = $("#lang-select");
    if (lsel) lsel.addEventListener("change", () => { state.lang = lsel.value; swap(() => $("#lang-select").focus()); });
    const csel = $("#cost-select");
    if (csel) csel.addEventListener("change", () => { state.cost = csel.value; swap(() => $("#cost-select").focus()); });
    $$("#toolbar .chip").forEach((b) => b.addEventListener("click", () => {
      const key = "s" in b.dataset ? "s" : "fc";
      if (state[key] === b.dataset[key]) return;
      state[key] = b.dataset[key];
      // The highlight pill slides over to the chosen chip straight away…
      $$("#toolbar .chip").forEach((x) => x.setAttribute("aria-pressed", String(x === b)));
      pill($("#toolbar .subchips"), true);
      // …while the old results leave and the new ones arrive.
      swap(() => { const again = $(`#toolbar .chip[data-${key}="${b.dataset[key]}"]`); if (again) again.focus(); });
    }));
    const pb = $("#print-btn");
    if (pb) pb.addEventListener("click", () => window.print());
    const cs = $("#clear-saved");
    if (cs) cs.addEventListener("click", () => { if (confirm("Remove everything from your saved list?")) { saved.clear(); store.set("hub-saved", []); updateSavedUI(); renderDirectory(); } });
  }

  /* ---------- Resource detail page (resource.html?id=…) ---------- */
  function renderResource() {
    const r = resById[params.get("id") || ""];
    const hero = $("#page-hero");
    const root = $("#resource");
    if (!r) {
      document.title = "Resource not found · " + SITE.name;
      hero.innerHTML = `${SCENE}<div class="wrap"><nav class="crumbs" aria-label="Breadcrumb"><a href="index.html">Home</a> › <a href="resources.html">All resources</a></nav><div class="page-title"><h1>We couldn't find that one</h1></div></div>`;
      root.innerHTML = `<div class="empty"><h2>This listing may have moved</h2><p>Try searching all resources, or call <a href="tel:18007040900">1-800-704-0900</a> any time for help finding support.</p><a class="btn" href="resources.html">See all resources</a></div>`;
      decorate(hero);
      return;
    }
    const from = params.get("from");
    const places = catsOf(r);
    const primary = places.find((x) => x.c === from) || places[0];
    const cat = catById[primary.c];
    document.title = r.name + " · " + SITE.name;

    hero.style.setProperty("--c", cat.color);
    hero.innerHTML = `${SCENE}<div class="wrap">
      <nav class="crumbs" aria-label="Breadcrumb"><a href="index.html">Home</a> › <a href="resources.html?c=${cat.id}">${esc(cat.name)}</a> › <a href="resources.html?c=${cat.id}&s=${primary.s}">${esc(subName(cat.id, primary.s))}</a></nav>
      <div class="page-title"><span class="tile-icon">${icon(cat.icon)}</span><h1>${esc(r.name)}</h1></div>
    </div>`;
    decorate(hero);

    // Contact details sit under About, styled the same: a small heading, then the text.
    // The main ones always show, and say plainly when something isn't listed.
    const row = (label, value, missing) => `<h2 class="rd-h">${label}</h2><p class="rd-desc${value ? "" : " rd-missing"}">${value || esc(missing)}</p>`;
    const site = r.url ? (isExternal(r.url)
      ? `<a href="${esc(r.url)}" target="_blank" rel="noopener">${esc(host(r.url))}<span class="sr-only"> (opens in new tab)</span></a>`
      : `<a href="${esc(r.url)}">Open on this site</a>`) : "";
    const langs = ["English"].concat(r.langs || []);
    if (r.interp) langs.push("free interpreters for any language");
    const rows = [
      row("Location", r.address ? `${esc(r.address)}<a class="rd-sub" href="${mapHref(r)}" target="_blank" rel="noopener">Get directions<span class="sr-only"> (opens in new tab)</span></a>` : "", "No walk-in location — reach them by phone or online."),
      row("Phone", r.phone ? `<a href="${telHref(r.phone)}">${esc(r.phone)}</a>` : "", "No phone line listed."),
      r.text ? row("Text", esc(r.text), "") : "",
      row("Email", r.email ? `<a href="mailto:${esc(r.email)}">${esc(r.email)}</a>` : "", "No email listed."),
      row("Hours", r.hours ? esc(r.hours) : "", "Not listed — call to ask."),
      row("Website", site, "No website listed."),
      row("Cost", r.cost ? esc(r.cost) : "", "Call to ask about cost."),
      row("Languages", esc(langs.join(", ")), "")
    ].join("");

    const acts = [];
    if (r.phone) acts.push(`<a class="act primary" href="${telHref(r.phone)}">${icon("phone")}Call</a>`);
    const tm = r.text && r.text.match(/^Text (\S+) to ([\d-]+)/);
    if (tm) acts.push(`<a class="act${acts.length ? "" : " primary"}" href="sms:${tm[2].replace(/-/g, "")}?&body=${encodeURIComponent(tm[1])}">${icon("message")}Text</a>`);
    if (r.email) acts.push(`<a class="act" href="mailto:${esc(r.email)}">${icon("mail")}Email</a>`);
    if (r.address) acts.push(`<a class="act" href="${mapHref(r)}" target="_blank" rel="noopener">${icon("pin")}Directions</a>`);
    if (r.url) acts.push(isExternal(r.url)
      ? `<a class="act${acts.length ? "" : " primary"}" href="${esc(r.url)}" target="_blank" rel="noopener">${icon("globe")}Website</a>`
      : `<a class="act${acts.length ? "" : " primary"}" href="${esc(r.url)}">${icon("arrow")}Open</a>`);
    const isSaved = saved.has(r.id);
    acts.push(`<button type="button" class="act js-save" data-id="${r.id}" aria-pressed="${isSaved}">${icon("bookmark")}<span class="lbl">${isSaved ? "Saved" : "Save"}</span></button>`);
    acts.push(`<button type="button" class="act js-share" data-id="${r.id}">${icon("share")}Share</button>`);
    acts.push(`<button type="button" class="act" id="rd-print">${icon("printer")}Print</button>`);

    // Others in the same group, so people can compare
    const related = RESOURCES.filter((o) => o.id !== r.id && inCat(o, primary.c, primary.s)).slice(0, 4);

    root.innerHTML = `
      <div class="rd-main" style="--c:${cat.color}">
        <h2 class="rd-h">About</h2>
        <p class="rd-desc">${esc(r.desc)}</p>
        ${rows}
        <div class="rd-actions">${acts.join("")}</div>
        <p class="rd-checked">${icon("info")}<span>Details last checked ${esc(SITE.lastReviewed)}. <a href="about.html?fix=${r.id}#suggest">Report something out of date</a></span></p>
      </div>
      ${related.length ? `<section class="rd-related" aria-labelledby="rd-more">
        <h2 class="rd-h" id="rd-more">More in ${esc(subName(primary.c, primary.s))}</h2>
        <ul class="cards">${related.map((o) => card(o, primary.c)).join("")}</ul>
      </section>` : ""}
      <p class="rd-back"><a class="line-link" href="resources.html?c=${cat.id}">Back to ${esc(cat.name)} <span class="arrow-line" aria-hidden="true"></span></a></p>`;

    $("#rd-print").addEventListener("click", () => window.print());
    wireCards(root);
    // The details arrive in order: About, then each detail, then the buttons.
    if (!REDUCE) $$(".rd-main > *", root).forEach((el, i) => { el.classList.add("rd-in"); el.style.setProperty("--i", i >> 1); });
  }

  /* ---------- About page ---------- */
  function renderAbout() {
    const sel = $("#sg-cat");
    if (sel) sel.innerHTML = `<option value="">Choose a topic</option>` + CATEGORIES.map((c) => `<option>${esc(c.name)}</option>`).join("");
    const fix = params.get("fix");
    if (fix && resById[fix]) {
      $("#sg-type").value = "Update to an existing listing";
      $("#sg-name").value = resById[fix].name;
    }
    $$(".js-total").forEach((el) => { el.textContent = RESOURCES.length; });
    const form = $("#suggest-form");
    if (!form) return;
    form.addEventListener("submit", (e) => {
      e.preventDefault();
      const f = new FormData(form);
      const body = [
        "Type: " + f.get("type"), "Name: " + f.get("name"), "Topic: " + (f.get("cat") || "-"),
        "Website or phone: " + (f.get("contact") || "-"), "Languages: " + (f.get("langs") || "-"), "", "Details:", f.get("details") || "-"
      ].join("\n");
      location.href = "mailto:" + SITE.contactEmail + "?subject=" + encodeURIComponent("Wellness Hub: " + f.get("type") + " — " + f.get("name")) + "&body=" + encodeURIComponent(body);
    });
  }


  /* ---------- Directory state changes ----------
     Switching a filter is a little scene change: the highlight pill slides to the
     chosen chip, the old results fade out and the new cards rise in one by one. */
  let swapTimer = 0;
  function swap(after) {
    const out = $("#results");
    const run = () => { syncURL(); renderDirectory(); out.classList.remove("is-leaving"); if (after) after(); };
    if (REDUCE || !out || !out.firstElementChild) { run(); return; }
    out.classList.add("is-leaving");
    clearTimeout(swapTimer); swapTimer = setTimeout(run, 240);
  }
  function enterCards(out) {
    if (REDUCE) return;
    const vh = window.innerHeight;
    $$(".cards > li", out).forEach((li, i) => {
      if (li.getBoundingClientRect().top >= vh * 0.92) return;   // further down: the normal scroll reveal
      li.dataset.mo = "1"; li.classList.add("card-in"); li.style.setProperty("--i", Math.min(i, 8));
    });
  }
  // The sliding pill behind the chosen chip. animate=false just places it.
  let pillRO = null;
  function pill(box, animate) {
    if (!box || REDUCE) return;
    const a = $(".chip[aria-pressed='true']", box);
    let p = $(".chip-pill", box);
    if (!a) { if (p) p.remove(); box.classList.remove("has-pill"); return; }
    if (!p) { p = document.createElement("span"); p.className = "chip-pill"; p.setAttribute("aria-hidden", "true"); box.prepend(p); }
    box.classList.add("has-pill");
    const place = () => {
      const act = $(".chip[aria-pressed='true']", box); if (!act) return;
      p.style.width = act.offsetWidth + "px"; p.style.height = act.offsetHeight + "px";
      p.style.transform = `translate(${act.offsetLeft}px, ${act.offsetTop}px)`;
    };
    p.classList.toggle("moving", !!animate);
    place();
    // Keep it lined up when text size, language or window width changes.
    if ("ResizeObserver" in window) {
      if (pillRO) pillRO.disconnect();
      let first = true;   // the observer reports once straight away; skip that so the slide can play
      pillRO = new ResizeObserver(() => { if (first) { first = false; return; } p.classList.remove("moving"); place(); });
      pillRO.observe(box); pillRO.observe(a);
    }
  }

  /* ---------- Interaction layer ----------
     Pointer, drag and page-transition effects, adapted from the interaction
     audit (INTERACTION-AUDIT.md). All of it is skipped when the visitor has
     asked their device to reduce motion; pointer-only effects also need a mouse
     or trackpad. Pointer offsets use the CSS `translate` property so they never
     fight the scroll-driven `transform`s above. */
  const interact = (function () {
    /* 1. Sunny curtain between pages. It never delays phone, text, email or
          outside links or new tabs. */
    function curtain() {
      document.addEventListener("click", (e) => {
        if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
        const a = e.target.closest && e.target.closest("a[href]");
        if (!a || (a.target && a.target !== "_self") || a.hasAttribute("download")) return;
        let url; try { url = new URL(a.href, location.href); } catch (err) { return; }
        if (!/^(https?|file):$/.test(url.protocol) || url.origin !== location.origin) return;
        if (url.pathname === location.pathname && url.search === location.search) return;   // same page (anchors)
        e.preventDefault();
        const c = document.createElement("div");
        c.className = "curtain"; c.setAttribute("aria-hidden", "true");
        document.body.appendChild(c);
        c.getBoundingClientRect();
        c.classList.add("on");
        try { sessionStorage.setItem("hub-curtain", "1"); } catch (err) { /* fine: next page just won't lift a curtain */ }
        let gone = false;
        const go = () => { if (!gone) { gone = true; location.href = url.href; } };
        c.addEventListener("transitionend", go);
        setTimeout(go, 520);
      });
      // Coming back with the Back button: take the curtain down again.
      window.addEventListener("pageshow", (e) => { if (e.persisted) $$(".curtain").forEach((c) => c.remove()); });
    }

    /* 2. Sunlit ring that trails the pointer. */
    function cursor() {
      const el = document.createElement("div");
      el.className = "cursor"; el.setAttribute("aria-hidden", "true");
      el.innerHTML = '<span class="cursor-ring"></span>';
      document.body.appendChild(el);
      let x = 0, y = 0, tx = 0, ty = 0, seen = false;
      const stateAt = (t) => !t || !t.closest ? ""
        : t.closest("input, textarea, select, [contenteditable='true']") ? "text"
        : t.closest("[data-drag]") ? "drag"
        : t.closest(".card, .tile") ? "card"
        : t.closest("a, button, label, summary, [role='button']") ? "link" : "";
      const setState = (st) => { if (el.dataset.state !== st) el.dataset.state = st; };
      // Scrolling moves things under a still pointer, so look again.
      window.addEventListener("scroll", () => { if (seen) setState(stateAt(document.elementFromPoint(tx, ty))); }, { passive: true });
      const step = () => {
        x = lerp(x, tx, 0.22); y = lerp(y, ty, 0.22);
        el.style.transform = `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0)`;
        return Math.abs(x - tx) + Math.abs(y - ty) > 0.2;
      };
      window.addEventListener("pointermove", (e) => {
        if (e.pointerType !== "mouse") return;
        tx = e.clientX; ty = e.clientY;
        if (!seen) { x = tx; y = ty; seen = true; }
        el.classList.add("on");
        setState(stateAt(e.target));
        loop.add(step);
      }, { passive: true });
      document.addEventListener("mouseout", (e) => { if (!e.relatedTarget) el.classList.remove("on"); });
      window.addEventListener("pointerdown", (e) => { if (e.pointerType === "mouse") el.classList.add("down"); });
      window.addEventListener("pointerup", () => el.classList.remove("down"));
      window.addEventListener("blur", () => el.classList.remove("on", "down"));
    }

    /* 3. The camera. unseen.co renders one Three.js scene and every frame eases
          its camera toward the mouse (lerp) and re-aims it with lookAt(), so
          near things swing further than far things. We do the same with one
          shared camera: the sky canvas and the hero's layers each move by
          their own depth, and the near layers also turn slightly in 3D. With
          no mouse (or a still one) the camera sways slowly on its own. */
    const cam = { x: 0, y: 0, tx: 0, ty: 0, has: false };
    const frames = [];
    let mouseX = -1, mouseY = -1;
    function camera() {
      window.addEventListener("pointermove", (e) => {
        if (e.pointerType !== "mouse") return;
        mouseX = e.clientX; mouseY = e.clientY;
        cam.tx = (e.clientX / window.innerWidth) * 2 - 1; cam.ty = (e.clientY / window.innerHeight) * 2 - 1; cam.has = true;
      }, { passive: true });
      document.addEventListener("mouseout", (e) => { if (!e.relatedTarget) { cam.has = false; mouseX = mouseY = -1; } });
      loop.add(function tick() {
        const now = performance.now();
        const sx = Math.sin(now * 0.00031) * 0.16, sy = Math.cos(now * 0.00023) * 0.1;
        cam.x = lerp(cam.x, (cam.has ? cam.tx : 0) + sx, 0.045);
        cam.y = lerp(cam.y, (cam.has ? cam.ty : 0) + sy, 0.045);
        for (let i = 0; i < frames.length; i++) frames[i](now);
        return true;
      });
    }

    /* Gusts. unseen.co runs a GPU fluid simulation pushed by mouse speed. Here,
       moving the pointer sends unseen waves of air through the sky; daisy
       chains are nudged along as each wave passes. */
    const gusts = [];
    const GUST = { speed: 170, life: 2.6, width: 24 };
    function addGust(x, y, strength) {
      gusts.push({ x, y, t0: performance.now(), s: Math.min(1.2, strength) });
      if (gusts.length > 26) gusts.shift();
    }
    // Sum of every gust's effect at a point: [strength 0…1, dx, dy]
    function gustAt(px, py, now, width) {
      let sum = 0, dx = 0, dy = 0;
      for (let i = 0; i < gusts.length; i++) {
        const r = gusts[i], age = (now - r.t0) / 1000;
        if (age > GUST.life) continue;
        const k = 1 - age / GUST.life, R = 24 + age * GUST.speed;
        const ex = px - r.x, ey = py - r.y, d = Math.hypot(ex, ey) || 1, delta = d - R;
        if (Math.abs(delta) > width * 3) continue;
        const g = Math.exp(-(delta * delta) / (2 * width * width)) * r.s * k * k;
        sum += g; dx += (ex / d) * g; dy += (ey / d) * g;
      }
      return [Math.min(1, sum), dx, dy];
    }

    /* 3a + 4a. Home hero: its layers sit at different depths for the camera,
          and the sun can be grabbed, pulled, and springs back into place. */
    function hero() {
      const stage = $(".hero-stage"); if (!stage) return;
      const sun = $(".sun-rig", stage), top = $("#hero");
      // [layer, how far it swings (px), how much it turns (deg)] — bigger = nearer
      const LAYERS = [[".haze", 18, 0], [".ground", 40, 0], [".hero-copy", -28, 3.6]]
        .map(([sel, k, rot]) => [$(sel, stage), k, rot]).filter((l) => l[0]);
      const SUN_K = 58;
      let dx = 0, dy = 0, vx = 0, vy = 0, held = false, sx = 0, sy = 0, ox = 0, oy = 0;   // sun drag
      frames.push(() => {
        if (stage.getBoundingClientRect().bottom <= 0) return;
        if (!held) { vx = (vx - dx * 0.075) * 0.84; vy = (vy - dy * 0.075) * 0.84; dx += vx; dy += vy; }
        const cx = cam.x, cy = cam.y, mag = Math.min(1.4, Math.hypot(cx, cy));
        if (sun) sun.style.translate = `${(dx - cx * SUN_K).toFixed(2)}px ${(dy - cy * SUN_K * 0.6).toFixed(2)}px`;
        // The lake is a WebGL scene (js/lake3d.js) with its own camera, which follows the
        // cursor and glides forward as you scroll; while it shows, its layer stays put.
        const gl3d = !!(window.Lake3D && window.Lake3D.pose(cx, cy, parseFloat(top.style.getPropertyValue("--p")) || 0));
        LAYERS.forEach(([el, k, rot]) => {
          if (gl3d && el.classList.contains("ground")) { el.style.translate = ""; el.style.rotate = ""; return; }
          el.style.translate = `${(-cx * k).toFixed(2)}px ${(-cy * k * 0.6).toFixed(2)}px`;
          if (rot) el.style.rotate = `${(cy).toFixed(3)} ${(-cx).toFixed(3)} 0 ${(mag * rot).toFixed(3)}deg`;
        });
      });
      if (!sun) return;
      sun.dataset.drag = "";
      sun.addEventListener("pointerdown", (e) => {
        if (e.button !== 0) return;
        held = true; sx = e.clientX; sy = e.clientY; ox = dx; oy = dy; vx = vy = 0;
        sun.classList.add("held");
        try { sun.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ }
        e.preventDefault();
      });
      sun.addEventListener("pointermove", (e) => {
        if (!held) return;
        // A soft rubber band: the further you pull, the harder it resists.
        const rx = e.clientX - sx + ox, ry = e.clientY - sy + oy, dist = Math.hypot(rx, ry) || 1;
        const k = Math.min(1, 220 / (dist + 60));
        dx = rx * k; dy = ry * k;
      });
      const drop = () => { if (!held) return; held = false; sun.classList.remove("held"); };
      sun.addEventListener("pointerup", drop);
      sun.addEventListener("pointercancel", drop);
      sun.addEventListener("lostpointercapture", drop);
    }

    /* 3b. Small page heroes (directory, resource, about, calm): their sun
           and cloud follow the same camera. */
    function pageHeroes() {
      frames.push(() => {
        const ph = $(".page-hero"); if (!ph) return;
        if (ph.getBoundingClientRect().bottom <= 0) return;
        $$("[data-hero]", ph).forEach((el) => {
          const d = parseFloat(el.dataset.hero) * 180;
          el.style.translate = `${(-cam.x * d).toFixed(2)}px ${(-cam.y * d * 0.6).toFixed(2)}px`;
        });
      });
    }

    /* The living sky: a canvas behind every page that takes over from the CSS
       clouds. Clouds drift at different depths (camera and scroll parallax),
       and now and then some birds cross. */
    function sky() {
      const host = $(".sky"); if (!host) return;
      const cv = document.createElement("canvas");
      const ctx = cv.getContext && cv.getContext("2d"); if (!ctx) return;
      cv.className = "sky-canvas"; host.appendChild(cv); host.classList.add("live");
      let W = 0, H = 0, clouds = [], flock = null;
      let nextFlock = performance.now() + 5000, lastX = null, lastY = null;
      const sprite = (w, h, draw) => { const c = document.createElement("canvas"); c.width = w; c.height = h; draw(c.getContext("2d"), w, h); return c; };

      // Four soft clouds, built from overlapping puffs with a flat, faintly shaded base.
      const CLOUDS = [[7, 1.0], [9, 0.8], [6, 1.15], [11, 0.7]].map(([n, tall], v) => sprite(640, 300, (g, w, h) => {
        const rnd = (i) => { const x = Math.sin((v + 1) * 91.7 + i * 47.3) * 43758.5; return x - Math.floor(x); };
        const puff = (x, y, r, a) => {
          const gr = g.createRadialGradient(x, y, 0, x, y, r);
          gr.addColorStop(0, `rgba(255,255,255,${a})`); gr.addColorStop(0.55, `rgba(255,255,255,${a * 0.75})`); gr.addColorStop(1, "rgba(255,255,255,0)");
          g.fillStyle = gr; g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill();
        };
        for (let i = 0; i < n; i++) {
          const k = (i + 0.5) / n, up = Math.sin(k * Math.PI);
          puff(110 + k * 420 + (rnd(i) - 0.5) * 40, 205 - up * 62 * tall * (0.55 + rnd(i + 20) * 0.75), 46 + up * 50 * (0.7 + rnd(i + 40) * 0.5), 0.92);
        }
        for (let i = 0; i < 9; i++) puff(90 + i * 57, 216, 34 + rnd(i + 60) * 16, 0.7);
        g.globalCompositeOperation = "source-atop";
        const sh = g.createLinearGradient(0, h * 0.42, 0, h * 0.86);
        sh.addColorStop(0, "rgba(250,236,248,0)"); sh.addColorStop(1, "rgba(196,190,238,.50)");
        g.fillStyle = sh; g.fillRect(0, 0, w, h);
      }));
      const DAISY = sprite(96, 96, (g) => {
        g.translate(48, 48); g.shadowColor = "rgba(110,90,170,.45)"; g.shadowBlur = 5;
        g.fillStyle = "#FFFFFF";
        for (let i = 0; i < 11; i++) { g.save(); g.rotate(i / 11 * Math.PI * 2); g.beginPath(); g.ellipse(0, -25, 8.4, 17, 0, 0, Math.PI * 2); g.fill(); g.restore(); }
        g.shadowBlur = 0; const c = g.createRadialGradient(-3, -3, 1, 0, 0, 13); c.addColorStop(0, "#FFF0B8"); c.addColorStop(1, "#F8C890");
        g.fillStyle = c; g.beginPath(); g.arc(0, 0, 12, 0, Math.PI * 2); g.fill();
      });

      function seed() {
        const n = Math.max(4, Math.round(W / 230));
        clouds = Array.from({ length: n }, (_, i) => {
          const z = (i * 0.618) % 1;
          return { x: ((i + 0.15 + Math.random() * 0.7) / n) * W, y: H * (0.04 + ((i * 0.37 + Math.random() * 0.12) % 0.56)), z, w: (0.55 + z * 0.75) * Math.min(430, 210 + W * 0.13), v: 2.5 + z * 6, img: CLOUDS[i % CLOUDS.length], a: 0.62 + z * 0.33 };
        }).sort((a, b) => a.z - b.z);
      }
      function size() {
        const D = Math.min(window.devicePixelRatio || 1, 1.75);
        const w0 = W, h0 = H;
        W = window.innerWidth; H = window.innerHeight;
        // daisy chains keep their shape and their place in the sky
        if (w0) drawn.forEach((f) => { const mx = (W - w0) * f.pts[0][0] / w0, my = (H - h0) * f.pts[0][1] / h0; f.pts.forEach((q) => { q[0] += mx; q[1] += my; }); });
        cv.width = Math.round(W * D); cv.height = Math.round(H * D);
        ctx.setTransform(D, 0, 0, D, 0, 0); seed();
      }
      /* Draw your own daisy chain: press on empty sky and drag. Straight green
         stems join the daisies: a stem stretches from the last daisy to the
         pointer, and a new daisy opens where you turn a corner or when the
         stem gets long. Points are kept in sky coordinates, so the chain moves
         with the camera and the scroll like the clouds. Mouse only: a finger scrolls. */
      const DRAW = { z: 0.4, corner: 11, min: 26, long: [62, 104], snap: 26, maxDaisies: 60, maxFigures: 12, settle: 1.6 };
      const drawn = [];      // finished chains (and the one in progress, last)
      let live = null;       // the chain being drawn
      const shiftX = (z) => -cam.x * (10 + z * 78);
      const shiftY = (z) => -(window.scrollY || 0) * (0.02 + z * 0.07) - cam.y * (7 + z * 48);
      const nextLen = () => DRAW.long[0] + Math.random() * (DRAW.long[1] - DRAW.long[0]);
      const gap = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
      // Only bare sky counts: no controls, cards, draggable things, text to select or solid panels.
      function onSky(e) {
        if (e.clientX >= document.documentElement.clientWidth) return false;   // the scrollbar
        const t = e.target; if (!t || !t.closest) return false;
        if (t.closest("a, button, input, textarea, select, label, summary, [role='button'], [role='dialog'], [contenteditable='true'], [data-drag], #site-header")) return false;
        const stage = t.closest(".hero-stage") || (t.closest(".hero") && $(".hero-stage"));
        if (stage) { const b = stage.getBoundingClientRect(); return e.clientY < b.top + b.height * 0.70; }   // above the lake
        if (t.closest("p, h1, h2, h3, h4, h5, h6, li, dt, dd, blockquote, figcaption, table, address")) return false;
        for (let n = t; n && n !== document.body; n = n.parentElement) {
          if (n.classList.contains("page-hero")) continue;   // its tint is see-through
          const c = getComputedStyle(n), a = c.backgroundColor.match(/[\d.]+/g) || [];
          if (c.backgroundImage !== "none" || (a.length === 3 || +a[3] > 0.3)) return false;
        }
        return true;
      }
      function addDaisy(q) {
        live.pts.push([q[0], q[1]]); live.born.push(performance.now());
        if (live.pts.length > 1) live.lines.push([live.pts.length - 2, live.pts.length - 1]);
        live.trail = []; live.len = nextLen();
      }
      function endDraw() {
        if (!live) return;
        const f = live, last = f.pts[f.pts.length - 1];
        document.documentElement.classList.remove("drawing");
        // Ending on one of its own daisies closes the chain; otherwise the last daisy lands here.
        if (f.moved && gap(last, f.tip) > 6) {
          let near = -1, best = DRAW.snap;
          f.pts.forEach((q, i) => { const d = gap(q, f.tip); if (i < f.pts.length - 2 && d < best) { best = d; near = i; } });
          if (near >= 0) f.lines.push([f.pts.length - 1, near]);
          else if (gap(last, f.tip) > 14 || f.pts.length < 2) addDaisy(f.tip);
        }
        live = null; f.done = performance.now();
        if (f.pts.length < 2) { drawn.splice(drawn.indexOf(f), 1); return; }   // just a click
        const keep = drawn.filter((g) => !g.gone);
        if (keep.length > DRAW.maxFigures) keep[0].gone = performance.now();   // the oldest fades away
      }
      window.addEventListener("pointerdown", (e) => {
        if (e.pointerType !== "mouse" || e.button !== 0 || e.shiftKey || e.ctrlKey || e.metaKey || !onSky(e)) return;
        endDraw();
        const q = [e.clientX - shiftX(DRAW.z), e.clientY - shiftY(DRAW.z)];
        live = { z: DRAW.z, pts: [], born: [], lines: [], trail: [], tip: q, sx: e.clientX, sy: e.clientY, cx: e.clientX, cy: e.clientY, ph: Math.random() * 6.3, moved: false, done: 0, gone: 0 };
        addDaisy(q); drawn.push(live);
      });
      window.addEventListener("pointermove", (e) => {
        if (!live || e.pointerType !== "mouse") return;
        if (!(e.buttons & 1)) { endDraw(); return; }   // let go outside the window
        if (!live.moved) {
          if (Math.hypot(e.clientX - live.sx, e.clientY - live.sy) < 7) return;
          live.moved = true; document.documentElement.classList.add("drawing");
        }
        live.cx = e.clientX; live.cy = e.clientY;
        // On the home hero the lake hides the sky, so the stem stops above it.
        const stage = $(".hero-stage"), b = stage && stage.getBoundingClientRect();
        if (b && b.bottom > 0) live.cy = Math.min(live.cy, b.top + b.height * 0.70);
        const q = live.tip = [live.cx - shiftX(live.z), live.cy - shiftY(live.z)];
        if (live.pts.length >= DRAW.maxDaisies) return;
        const a = live.pts[live.pts.length - 1], L = gap(a, q);
        // The point of the path that strays furthest from the straight line is the corner.
        let far = null, off = DRAW.corner;
        live.trail.forEach((t) => {
          const d = L > 1 ? Math.abs((q[0] - a[0]) * (a[1] - t[1]) - (a[0] - t[0]) * (q[1] - a[1])) / L : gap(a, t);
          const o = Math.max(d, gap(a, t) - L);   // the second part catches doubling straight back
          if (o > off && gap(a, t) > DRAW.min) { off = o; far = t; }
        });
        live.trail.push(q);
        if (far) { addDaisy(far); live.trail.push(q); }
        else if (L > live.len) addDaisy(q);
      }, { passive: true });
      window.addEventListener("pointerup", endDraw);
      window.addEventListener("pointercancel", endDraw);
      window.addEventListener("blur", endDraw);
      // Don't select text or drag pictures while drawing.
      ["selectstart", "dragstart"].forEach((n) => document.addEventListener(n, (e) => { if (live) e.preventDefault(); }));

      size();
      let rz = 0; window.addEventListener("resize", () => { clearTimeout(rz); rz = setTimeout(size, 150); });

      // Moving the pointer sends unseen gusts through the daisy chains; a click or
      // tap sends a bigger one.
      window.addEventListener("pointermove", (e) => {
        const x = e.clientX, y = e.clientY;
        if (lastX === null) { lastX = x; lastY = y; return; }
        const d = Math.hypot(x - lastX, y - lastY);
        if (d > 70) { addGust(x, y, 0.35 + Math.min(0.65, d / 260)); lastX = x; lastY = y; }
      }, { passive: true });
      window.addEventListener("pointerdown", (e) => addGust(e.clientX, e.clientY, 1.1), { passive: true });

      // One daisy chain: straight stems with a small leaf on each, then its daisies.
      // Each point is [x, y, how freshly opened or pushed 0…1, size 0…1].
      function chain(P, lines, ph, t, fade) {
        ctx.globalAlpha = fade; ctx.strokeStyle = "#6FB58F"; ctx.fillStyle = "#8CCBA6"; ctx.lineWidth = 1.7; ctx.lineCap = "round";
        ctx.beginPath(); lines.forEach(([a, b]) => { ctx.moveTo(P[a][0], P[a][1]); ctx.lineTo(P[b][0], P[b][1]); }); ctx.stroke();
        lines.forEach(([a, b], i) => {
          const L = Math.hypot(P[b][0] - P[a][0], P[b][1] - P[a][1]); if (L < 34) return;
          ctx.save(); ctx.translate((P[a][0] + P[b][0]) / 2, (P[a][1] + P[b][1]) / 2);
          ctx.rotate(Math.atan2(P[b][1] - P[a][1], P[b][0] - P[a][0]) + (i % 2 ? 0.65 : -0.65));
          ctx.beginPath(); ctx.ellipse(6, 0, 6.5, 2.5, 0, 0, Math.PI * 2); ctx.fill(); ctx.restore();
        });
        P.forEach(([x, y, fresh, grow], k) => {
          const r = (k % 3 === 0 ? 11 : 8.8) * (grow == null ? 1 : grow) * (1 + fresh * 0.25);
          ctx.save(); ctx.translate(x, y); ctx.rotate(k * 1.1 + Math.sin(t * 0.7 + ph + k) * 0.09); ctx.drawImage(DAISY, -r, -r, r * 2, r * 2); ctx.restore();
        });
      }

      frames.push((now) => {
        const dt = Math.min(0.05, (now - (frames.last || now)) / 1000); frames.last = now;
        const y0 = window.scrollY || 0, t = now / 1000;
        const away = Math.max(0, Math.min(1, (y0 - H * 0.6) / H));   // 0 on the first screen … 1 further down
        ctx.clearRect(0, 0, W, H);
        while (gusts.length && (now - gusts[0].t0) / 1000 > GUST.life) gusts.shift();

        // Clouds, far ones first.
        clouds.forEach((c) => {
          c.x += c.v * dt;
          const span = W + c.w * 1.5, hh = c.w * 300 / 640, tall = H + hh * 1.5;
          let x = c.x - cam.x * (12 + c.z * 80), y = c.y - y0 * (0.02 + c.z * 0.07) - cam.y * (7 + c.z * 46);
          x = ((x + c.w) % span + span) % span - c.w; y = ((y + hh) % tall + tall) % tall - hh;
          ctx.globalAlpha = c.a * (1 - away * 0.35);
          ctx.drawImage(c.img, x, y, c.w, hh);
        });

        // Birds now and then: a small loose group, gliding and flapping.
        if (!flock && now > nextFlock) {
          const dir = Math.random() < 0.5 ? 1 : -1;
          flock = { dir, x: dir > 0 ? -60 : W + 60, y: H * (0.10 + Math.random() * 0.22), v: 62 + Math.random() * 26, t0: now,
            birds: Array.from({ length: 3 + ((Math.random() * 3) | 0) }, (_, i) => ({ x: -i * 30 - Math.random() * 14, y: (i % 2 ? 1 : -1) * i * 8 + Math.random() * 8, s: 7 + Math.random() * 4, ph: Math.random() * 6.3 })) };
        }
        if (flock) {
          const fx = flock.x + flock.dir * flock.v * (now - flock.t0) / 1000;
          if (fx < -260 || fx > W + 260) { flock = null; nextFlock = now + 12000 + Math.random() * 14000; }
          else {
            ctx.strokeStyle = "#6E6296"; ctx.lineWidth = 1.5; ctx.lineCap = "round"; ctx.globalAlpha = 0.6 * (1 - away * 0.6);
            flock.birds.forEach((b) => {
              const x = fx + b.x * flock.dir - cam.x * 34, y = flock.y + b.y + Math.sin(t * 0.8 + b.ph) * 5 - cam.y * 20;
              const flap = Math.sin(t * 7 + b.ph) * (0.5 + 0.5 * Math.sin(t * 0.9 + b.ph)) * b.s * 0.55;   // flaps, then glides
              ctx.beginPath(); ctx.moveTo(x - b.s, y - flap); ctx.quadraticCurveTo(x - b.s * 0.45, y - b.s * 0.5 - flap * 0.3, x, y); ctx.quadraticCurveTo(x + b.s * 0.45, y - b.s * 0.5 - flap * 0.3, x + b.s, y - flap); ctx.stroke();
            });
          }
        }

        // The daisy chains the visitor drew.
        for (let i = drawn.length - 1; i >= 0; i--) {
          const f = drawn[i], out = f.gone ? 1 - (now - f.gone) / 1500 : 1;
          if (out <= 0) { drawn.splice(i, 1); continue; }
          const calm = f.done ? Math.min(1, (now - f.done) / 1000 / DRAW.settle) : 0;   // 0 drawing … 1 settled
          const ox = shiftX(f.z), oy = shiftY(f.z);
          const P = f.pts.map(([px, py], k) => {
            let x = ox + px, y = oy + py;
            const [glow, rx, ry] = gustAt(x, y, now, GUST.width);
            if (glow) { x += rx * 10 * calm; y += ry * 10 * calm; }   // daisies hold still while being drawn
            const age = (now - f.born[k]) / 420, open = Math.min(1, age);
            return [x, y, Math.min(1, glow * calm + Math.max(0, 1 - age / 1.7)), 1 - Math.pow(1 - open, 3)];
          });
          let lines = f.lines;
          if (f === live && f.moved) { P.push([f.cx, f.cy, 0, 0.55]); lines = lines.concat([[P.length - 2, P.length - 1]]); }
          chain(P, lines, f.ph, t, 0.95 * out);
        }

        ctx.globalAlpha = 1;
      });
    }

    /* 3b+. Pink flower petals trail behind the pointer (or a dragging finger). They
            leave the path with a little of its speed, then flutter down and fade. */
    function petalTrail() {
      const cv = document.createElement("canvas"), ctx = cv.getContext && cv.getContext("2d"); if (!ctx) return;
      cv.className = "petal-trail"; cv.setAttribute("aria-hidden", "true"); document.body.appendChild(cv);
      // every: px of path between petals; max: most at once; life: seconds; size: px
      const P = { every: 24, max: 70, life: [1.1, 2.1], size: [6, 11.5] };
      const between = ([a, b]) => a + Math.random() * (b - a);
      const ART = [["#F58FBC", "#FFE3EF"], ["#F9A9CB", "#FFF0F6"], ["#EE7FB0", "#FCD3E5"], ["#FBC0D8", "#FFF6FA"]].map(([tip, base], n) => {
        const c = document.createElement("canvas"); c.width = c.height = 72; const g = c.getContext("2d"); g.translate(4, 4);
        const gr = g.createLinearGradient(32, 60, 30, 4); gr.addColorStop(0, base); gr.addColorStop(0.35, base); gr.addColorStop(1, tip);
        g.fillStyle = gr; g.shadowColor = "rgba(168,70,120,.32)"; g.shadowBlur = 3; g.shadowOffsetY = 1;
        g.fill(new Path2D(n % 2 ? "M32 60C12 48 8 20 27 6Q32 11 37 6C56 20 52 48 32 60Z" : "M30 61C10 45 10 16 34 4C54 20 54 46 30 61Z"));
        g.shadowColor = "transparent"; g.strokeStyle = tip; g.globalAlpha = 0.45; g.lineWidth = 1.1;
        g.stroke(new Path2D("M31 56Q32 34 33 16M29 52Q23 38 24 24M34 52Q41 38 41 24"));
        return c;
      });
      let W = 0, H = 0, lx = null, ly = 0, path = 0, last = 0, clean = true; const petals = [];
      const size = () => { const D = Math.min(window.devicePixelRatio || 1, 2); W = window.innerWidth; H = window.innerHeight; cv.width = Math.round(W * D); cv.height = Math.round(H * D); ctx.setTransform(D, 0, 0, D, 0, 0); };
      size(); let rz = 0; window.addEventListener("resize", () => { clearTimeout(rz); rz = setTimeout(size, 150); });
      window.addEventListener("pointerdown", (e) => { if (e.pointerType !== "mouse") lx = null; }, { passive: true });
      document.addEventListener("mouseout", (e) => { if (!e.relatedTarget) lx = null; });
      window.addEventListener("pointermove", (e) => {
        const x = e.clientX, y = e.clientY; if (lx === null) { lx = x; ly = y; return; }
        const dx = x - lx, dy = y - ly, d = Math.hypot(dx, dy); if (!d) return;
        for (let at = P.every - path; at <= d; at += P.every) {
          if (petals.length >= P.max) petals.shift();
          const k = at / d, push = Math.min(70, d * 2.2);
          petals.push({ x: lx + dx * k + (Math.random() - 0.5) * 14, y: ly + dy * k + (Math.random() - 0.5) * 14, vx: dx / d * push * 0.6 + (Math.random() - 0.5) * 34, vy: dy / d * push * 0.4 - 8 + Math.random() * 14,
            s: between(P.size), rot: Math.random() * 6.3, vr: (Math.random() - 0.5) * 3.4, ph: Math.random() * 6.3, spin: 2.2 + Math.random() * 2.6, t0: performance.now(), life: between(P.life) * 1000, img: ART[(Math.random() * ART.length) | 0] });
        }
        path = (path + d) % P.every; lx = x; ly = y;
      }, { passive: true });
      frames.push((now) => {
        const dt = Math.min(0.05, (now - (last || now)) / 1000); last = now;
        if (!petals.length) { if (!clean) { ctx.clearRect(0, 0, W, H); clean = true; } return; }
        ctx.clearRect(0, 0, W, H); clean = false;
        for (let i = petals.length - 1; i >= 0; i--) {
          const p = petals[i], age = (now - p.t0) / p.life; if (age >= 1) { petals.splice(i, 1); continue; }
          const drag = Math.exp(-1.9 * dt); p.vx *= drag; p.vy = p.vy * drag + 62 * dt; p.ph += p.spin * dt; p.rot += p.vr * dt;
          p.x += (p.vx + Math.sin(p.ph) * 20) * dt; p.y += p.vy * dt;
          const s = p.s * Math.min(1, age * 9 + 0.35);
          ctx.globalAlpha = 0.95 * Math.min(1, (1 - age) * 2.2);
          ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.rot + Math.sin(p.ph) * 0.4); ctx.scale(0.35 + 0.65 * Math.abs(Math.cos(p.ph * 0.8)), 1);
          ctx.drawImage(p.img, -s, -s, s * 2, s * 2); ctx.restore();
        }
        ctx.globalAlpha = 1;
      });
    }

    /* 3c. Letter shine on the home hero's two lines of text. The letter under the
           pointer (or finger) lights up, and a glint then runs on through the
           next letters in the direction the pointer was going, fading as it
           goes. The glint is one band of light shared by all the letters: each
           letter shows the part of it that falls on it (.ch::after in the CSS),
           so it slides smoothly from one to the next. Tune it with S.
           English only, so Google Translate still gets whole sentences. */
    function letterShine() {
      const h1 = $(".hero h1.is-split"), copy = $(".hero-copy"); if (!h1 || !copy) return;
      const letters = (w) => {
        const text = w.textContent; w.textContent = "";
        for (const ch of text) { const c = document.createElement("span"); c.className = "ch"; c.dataset.c = c.textContent = ch; w.appendChild(c); }
      };
      $$(".split-w > span", h1).forEach(letters);
      const eb = $(".eyebrow", copy);
      if (eb) {   // the small line: screen readers get the whole sentence, the letters are for show
        const text = eb.textContent.replace(/\s+/g, " ").trim(), show = document.createElement("span"), say = document.createElement("span");
        say.className = "sr-only"; say.textContent = text; show.setAttribute("aria-hidden", "true");
        text.split(" ").forEach((t, i) => {
          if (i) show.append(" ");
          const w = document.createElement("span"); w.className = "word"; w.textContent = t; letters(w); show.append(w);
        });
        eb.textContent = ""; eb.append(say, show);
      }
      // The title in pastels: each line fades from one soft colour to the next, letter by letter.
      const PASTEL = { eyebrow: ["#8C66D6", "#6A7ADF", "#C95C9A"], l1: ["#F07FB2", "#B98AF0"], l2: ["#5CC3A6", "#6FA8F0", "#A08CF0", "#EE86BA"] };
      const hex = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
      const paint = (els, stops) => els.forEach((el, i) => {
        const k = (els.length > 1 ? i / (els.length - 1) : 0) * (stops.length - 1), n = Math.min(stops.length - 2, Math.floor(k)), a = hex(stops[n]), b = hex(stops[n + 1]);
        el.style.color = `rgb(${a.map((v, j) => Math.round(v + (b[j] - v) * (k - n))).join(",")})`;
      });
      paint($$(".l1 .ch", h1), PASTEL.l1); paint($$(".l2 .ch", h1), PASTEL.l2); if (eb) paint($$(".ch", eb), PASTEL.eyebrow);
      // speed: slowest and fastest glint (px/s); life: s until it fades out; every: s between glints
      // while the pointer keeps moving; band: width of the light (share of the letter size);
      // hold: s a touched letter takes to go dark again
      const S = { speed: [560, 1300], life: 1.5, every: 0.45, band: 0.34, hold: 0.45 };
      const chars = $$(".ch", copy).map((el) => ({ el, x: 0, y: 0, w: 0, h: 0, fs: 16, e: 0, lit: false }));

      // Letter boxes relative to the whole text block (summing offsets up to it).
      let measured = false;
      const measure = () => {
        chars.forEach((c) => {
          let x = 0, y = 0, el = c.el;
          while (el && el !== copy) { x += el.offsetLeft; y += el.offsetTop; el = el.offsetParent; }
          c.x = x; c.y = y; c.w = c.el.offsetWidth; c.h = c.el.offsetHeight; c.fs = parseFloat(getComputedStyle(c.el).fontSize);
        });
        measured = true;
      };
      const again = () => { measured = false; };
      window.addEventListener("resize", again);
      if (document.fonts && document.fonts.ready) document.fonts.ready.then(again);
      setTimeout(() => { h1.classList.add("open"); again(); }, 2600 + ENTER);   // the entrance has finished

      let fx = -1, fy = -1, tapped = false;   // finger position
      const finger = (e) => { if (e.pointerType !== "mouse") { fx = e.clientX; fy = e.clientY; } };
      const lift = (e) => { if (e.pointerType !== "mouse") fx = fy = -1; };
      window.addEventListener("pointerdown", (e) => { finger(e); if (e.pointerType !== "mouse") tapped = true; }, { passive: true });
      window.addEventListener("pointermove", (e) => { if (fx >= 0) finger(e); }, { passive: true });
      ["pointerup", "pointercancel"].forEach((n) => window.addEventListener(n, lift));

      const glints = [];
      // Send a glint on from letter c. A nearly level stroke runs straight along its line of text.
      function send(c, x, y, vx, vy, now) {
        const v = Math.hypot(vx, vy); let ux = v ? vx / v : 1, uy = v ? vy / v : 0;
        const level = Math.abs(uy) < 0.36;
        if (level) { ux = ux < 0 ? -1 : 1; uy = 0; y = c.y + c.h / 2; }
        glints.push({ x, y, ux, uy, level, fs: c.fs, v: Math.max(S.speed[0], Math.min(S.speed[1], v * 1.15)), t0: now });
        if (glints.length > 6) glints.shift();
      }
      const at = (x, y) => chars.find((c) => x >= c.x && x < c.x + c.w && y >= c.y && y <= c.y + c.h);

      let has = false, lx = 0, ly = 0, vx = 0, vy = 0, last = 0, path = 0, lastSent = 0, on = null, onX = 0, onY = 0;
      frames.push((now) => {
        const dt = Math.max(0.001, Math.min(0.05, (now - (last || now)) / 1000)); last = now;
        const r = copy.getBoundingClientRect();
        if (r.bottom <= 0 || r.top > window.innerHeight) return;
        if (!measured) measure();
        const px = fx >= 0 ? fx : mouseX, py = fx >= 0 ? fy : mouseY, touched = new Set();
        if (px >= 0) {
          const sc = copy.offsetWidth / (r.width || 1), x = (px - r.left) * sc, y = (py - r.top) * sc;
          if (!has) { lx = x; ly = y; vx = vy = 0; path = 0; on = null; }
          const dx = x - lx, dy = y - ly, far = Math.hypot(dx, dy), was = on;
          vx = lerp(vx, dx / dt, 0.4); vy = lerp(vy, dy / dt, 0.4);
          // A quick pointer skips letters between frames, so check along its path.
          const n = Math.max(1, Math.min(24, Math.ceil(far / 8)));
          on = null;
          for (let s = 1; s <= n; s++) { const c = at(lx + dx * s / n, ly + dy * s / n); if (c) { touched.add(c); on = c; onX = lx + dx * s / n; onY = ly + dy * s / n; } else if (s === n) on = null; }
          if (touched.size || was) path += far;
          // Send the shine on: as the pointer comes onto the letters, now and then while it keeps
          // going, and when it stops or leaves them.
          const v = Math.hypot(vx, vy), from = on || was || [...touched].pop(), since = (now - lastSent) / 1000;
          if (tapped && on) { send(on, x, y, 0, 0, now); lastSent = now; path = 0; }
          else if (from && path > 10 && v > 25) {
            const ending = !on || v < 90;
            if (since > (ending ? 0.36 : S.every)) { send(from, onX, onY, vx, vy, now); lastSent = now; path = 0; }
          }
          tapped = false; lx = x; ly = y; has = true;
        } else { has = false; on = null; tapped = false; }
        while (glints.length && (now - glints[0].t0) / 1000 > S.life) glints.shift();

        chars.forEach((c) => {
          c.e = touched.has(c) ? Math.min(1, Math.max(0.7, c.e + dt / 0.1)) : Math.max(0, c.e - dt / S.hold);
          const cx = c.x + c.w / 2, cy = c.y + c.h / 2, band = Math.max(11, c.fs * S.band);
          // The brightest light on this letter: its own touch, or a passing glint.
          let a = c.e * c.e * (3 - 2 * c.e), ux = 1, uy = 0, pos = touched.has(c) ? lx - cx : 0;
          for (let i = 0; i < glints.length; i++) {
            const g = glints[i], age = (now - g.t0) / 1000; if (age > S.life) continue;
            const ex = cx - g.x, ey = cy - g.y, along = ex * g.ux + ey * g.uy, front = age * g.v;
            if (along < -c.w / 2) continue;                       // never backwards
            const side = Math.abs(ex * g.uy - ey * g.ux), wide = g.level ? g.fs * 0.35 : Math.max(24, g.fs * 0.4) + along * 0.22;
            const reach = band * 1.3 + c.w * 0.5, d = (along - front) / reach;
            const k = 1 - age / S.life, b = Math.exp(-d * d) * Math.exp(-(side * side) / (2 * wide * wide)) * Math.min(1, k * 1.7);
            if (b > a) { a = b; ux = g.ux; uy = g.uy; pos = front - along; }
          }
          if (a > 0.03) {
            // Place the band on this letter: CSS measures a gradient from the box's edge along its angle.
            const pad = c.fs * 0.3, W = c.w + pad * 2, H = c.h + pad * 2, mid = (Math.abs(W * ux) + Math.abs(H * uy)) / 2 + pos;
            const p = (k) => (mid + k * band).toFixed(1) + "px", deg = (Math.atan2(ux, -uy) * 180 / Math.PI).toFixed(1);
            c.el.style.setProperty("--shine", `linear-gradient(${deg}deg, rgba(255,220,240,0) ${p(-2.1)}, rgba(255,214,238,.9) ${p(-1)}, #FFFFFF ${p(-0.3)}, #FFFFFF ${p(0.3)}, rgba(214,226,255,.9) ${p(1)}, rgba(214,226,255,0) ${p(2.1)})`);
            c.el.style.setProperty("--lit", a.toFixed(3));
            if (!c.lit) { c.lit = true; c.el.classList.add("lit"); }
          } else if (c.lit) { c.lit = false; c.el.classList.remove("lit"); c.el.style.removeProperty("--shine"); c.el.style.removeProperty("--lit"); }
        });
      });
    }

    /* 4b. The "You're not alone" marquee can be dragged and keeps gliding. */
    function marquee() {
      const m = $(".marquee"); if (!m) return;
      m.dataset.drag = "";
      let down = false, lastX = 0, v = 0, id = null;
      const glide = () => {
        if (down) return false;
        v *= 0.94; motion.nudge(v);
        return Math.abs(v) > 0.15;
      };
      m.addEventListener("pointerdown", (e) => {
        if (e.button !== 0) return;
        down = true; lastX = e.clientX; v = 0; id = e.pointerId;
        m.classList.add("held");
      });
      m.addEventListener("pointermove", (e) => {
        if (!down || e.pointerId !== id) return;
        const dx = e.clientX - lastX; lastX = e.clientX;
        if (Math.abs(dx) > 0 && !m.hasPointerCapture(id)) { try { m.setPointerCapture(id); } catch (err) { /* ignore */ } }
        v = v * 0.4 + dx * 0.6;
        motion.nudge(dx);
      });
      const up = () => { if (!down) return; down = false; m.classList.remove("held"); loop.add(glide); };
      m.addEventListener("pointerup", up);
      m.addEventListener("pointercancel", up);
      m.addEventListener("lostpointercapture", up);
    }

    /* 7. Cards and flower tiles lean toward the pointer, with a soft light in
          their own topic colour following it. 11. Pill buttons are drawn
          gently toward the pointer. */
    function pointerToys() {
      if (!FINE) return;
      const live = new Map();   // element → state
      const get = (el, kind) => {
        let st = live.get(el);
        if (!st) { st = { kind, x: 0, y: 0, tx: 0, ty: 0, h: 0, th: 0, lx: 50, ly: 50 }; live.set(el, st); }
        return st;
      };
      let current = new Set();
      const step = () => {
        let moving = false;
        live.forEach((st, el) => {
          st.x = lerp(st.x, st.tx, 0.12); st.y = lerp(st.y, st.ty, 0.12); st.h = lerp(st.h, st.th, 0.12);
          const done = Math.abs(st.x - st.tx) + Math.abs(st.y - st.ty) + Math.abs(st.h - st.th) < 0.002;
          if (st.kind === "card") {
            el.style.transform = done && !st.th ? "" : `perspective(900px) rotateX(${(-st.y * 5).toFixed(2)}deg) rotateY(${(st.x * 6).toFixed(2)}deg) translateY(${(-4 * st.h).toFixed(2)}px)`;
            el.style.setProperty("--lx", st.lx.toFixed(1) + "%"); el.style.setProperty("--ly", st.ly.toFixed(1) + "%");
            el.style.setProperty("--glow", st.h.toFixed(3));
          } else if (st.kind === "tile") {
            const art = $(".tile-art", el), bloomEl = $(".tile-bloom", el), flare = $(".tile-flare", el);
            if (art) art.style.transform = done && !st.th ? "" : `perspective(900px) rotateX(${(-st.y * 7).toFixed(2)}deg) rotateY(${(st.x * 8).toFixed(2)}deg)`;
            if (bloomEl) bloomEl.style.translate = `${(st.x * 14).toFixed(2)}px ${(st.y * 14).toFixed(2)}px`;
            if (flare && art) flare.style.translate = `${(st.x * art.offsetWidth * 0.5).toFixed(1)}px ${((st.y + 1) * art.offsetHeight * 0.4).toFixed(1)}px`;
          } else {
            el.style.translate = done && !st.th ? "" : `${(st.x * 7).toFixed(2)}px ${(st.y * 5).toFixed(2)}px`;
          }
          if (done && !st.th) live.delete(el); else moving = true;
        });
        return moving;
      };
      window.addEventListener("pointermove", (e) => {
        if (e.pointerType !== "mouse") return;
        const t = e.target && e.target.closest ? e.target : document.body;
        const found = new Set();
        const cardEl = t.closest(".card"), tileEl = t.closest(".tile"), mag = t.closest(".btn, .menu-toggle, .searchbox button, .footer-mark");
        [[cardEl, "card"], [tileEl, "tile"], [mag, "mag"]].forEach(([el, kind]) => {
          if (!el) return;
          const r = el.getBoundingClientRect(), st = get(el, kind);
          st.tx = ((e.clientX - r.left) / r.width) * 2 - 1; st.ty = ((e.clientY - r.top) / r.height) * 2 - 1;
          st.lx = ((e.clientX - r.left) / r.width) * 100; st.ly = ((e.clientY - r.top) / r.height) * 100;
          st.th = 1; found.add(el);
        });
        current.forEach((el) => { if (!found.has(el)) { const st = live.get(el); if (st) { st.tx = st.ty = 0; st.th = 0; } } });
        current = found;
        loop.add(step);
      }, { passive: true });
      document.addEventListener("mouseout", (e) => {
        if (e.relatedTarget) return;
        current.forEach((el) => { const st = live.get(el); if (st) { st.tx = st.ty = 0; st.th = 0; } });
        current = new Set(); loop.add(step);
      });
    }

    return {
      start() {
        if (REDUCE) return;
        curtain();
        camera();
        sky();
        petalTrail();
        hero();
        letterShine();
        marquee();
        pageHeroes();
        if (FINE) { cursor(); pointerToys(); }
      }
    };
  })();

  /* ---------- Sky, decorations, parallax & scroll reveal ----------
     Parallax is decorative only. Everything is skipped when the visitor has
     asked their device to reduce motion. */
  function decorate(root) {
    $$("[data-deco]", root).forEach((el) => { if (!el.firstChild) el.innerHTML = DECOR[el.dataset.deco] || ""; });
    $$(".marquee-row", root).forEach((r) => { if (!r.firstChild) r.innerHTML = `<span>${esc(MARQUEE)}</span>`.repeat(4); });
  }
  const motion = (function () {
    const reduce = REDUCE;
    let hero = null, stage = null, par = [], rows = [], warm = null, orn = null, ticking = false, io = null, lastY = 0;
    // Marquee: extra offset from dragging it, and each row's repeat width.
    let mq = 0; const rowW = new Map();
    // Card and tile grids lean a little with scroll speed, then settle.
    let grids = [], vel = 0, skew = 0;
    function measureRows() { rows.forEach((r) => rowW.set(r, [r.firstChild ? r.firstChild.offsetWidth : 0, r.offsetWidth])); }
    function skewStep() {
      vel *= 0.82;
      skew = lerp(skew, Math.max(-1.1, Math.min(1.1, -vel * 0.035)), 0.14);
      const still = Math.abs(skew) < 0.004 && Math.abs(vel) < 0.05;
      grids.forEach((g) => { g.style.transform = still ? "" : `skewY(${skew.toFixed(3)}deg)`; });
      return !still;
    }
    const pending = new Set();
    const show = (el) => { el.classList.add("in"); pending.delete(el); if (io) io.unobserve(el); };
    const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

    function measureHeader() {
      const h = $("#site-header"), nav = $("#mainnav");
      if (!h || (nav && nav.classList.contains("open"))) return;
      document.documentElement.style.setProperty("--head-h", h.offsetHeight + "px");
    }
    function collect() {
      hero = $("#hero"); stage = hero && $(".hero-stage", hero);
      par = $$("[data-speed]"); rows = $$("[data-marquee]");
      warm = $(".sky .warm");
      grids = $$(".cards, .tiles");
      measureRows();
    }
    function update() {
      ticking = false;
      const y = window.scrollY || 0, vh = window.innerHeight;
      // The sky turns from light blue to warm cream once you leave the first screen.
      if (warm) warm.style.opacity = (clamp((y - vh * 0.95) / (vh * 0.55), 0, 1) * 0.94).toFixed(3);
      // Pinned hero: the sun grows as you scroll.
      if (hero && stage) {
        const r = hero.getBoundingClientRect(), travel = Math.max(1, hero.offsetHeight - stage.offsetHeight);
        if (r.bottom > -50) {
          const p = clamp(-r.top / travel, 0, 1);
          hero.style.setProperty("--p", p.toFixed(4));
          hero.style.setProperty("--s", (p * travel).toFixed(1));
        }
      }
      par.forEach((el) => {
        const r = el.parentElement.getBoundingClientRect();
        if (r.bottom < -300 || r.top > vh + 300) return;
        const d = r.top + r.height / 2 - vh / 2;
        el.style.transform = `translate3d(0, ${(-d * el.dataset.speed).toFixed(1)}px, 0)`;
      });
      rows.forEach((el) => {
        const r = el.parentElement.getBoundingClientRect();
        if (r.bottom < -200 || r.top > vh + 200) return;
        const d = r.top + r.height / 2 - vh / 2, [w, ow] = rowW.get(el) || [0, el.offsetWidth];
        // Same resting place as before (a quarter of the row to the left), plus any drag.
        // The text repeats every w pixels, so wrapping by w is seamless.
        // Dragging moves every row with your hand; the outline rows trail a little for depth.
        let x = -0.25 * ow + d * 0.5 * el.dataset.marquee + mq * (el.dataset.marquee > 0 ? 1 : 0.6);
        if (w > 0) x = ((x % w) - w) % w;
        el.style.transform = `translate3d(${x.toFixed(1)}px, 0, 0)`;
      });
      // Anything you jumped past (End key, in-page links) is shown at once.
      pending.forEach((el) => { if (el.getBoundingClientRect().top < vh * 0.9) show(el); });
      // The edge ornament turns over when you scroll back up.
      if (orn) {
        if (y > lastY + 3) orn.classList.remove("up");
        else if (y < lastY - 3) orn.classList.add("up");
      }
      if (grids.length && Math.abs(y - lastY) > 0.5) { vel = vel * 0.5 + (y - lastY) * 0.5; loop.add(skewStep); }
      lastY = y;
    }
    function onScroll() { if (!ticking) { ticking = true; requestAnimationFrame(update); } }

    // Wrap each word of a heading so it can rise out of a hidden line.
    function split(el) {
      // Screen readers hear the whole heading once, not word by word.
      el.setAttribute("aria-label", el.textContent.replace(/\s+/g, " ").trim());
      const walk = (node) => {
        Array.from(node.childNodes).forEach((n) => {
          if (n.nodeType === 3) {
            if (!n.textContent.trim()) return;
            const frag = document.createDocumentFragment();
            n.textContent.split(/(\s+)/).forEach((t) => {
              if (!t) return;
              if (/^\s+$/.test(t)) { frag.appendChild(document.createTextNode(t)); return; }
              const w = document.createElement("span"); w.className = "split-w";
              const inner = document.createElement("span"); inner.textContent = t;
              w.appendChild(inner); frag.appendChild(w);
            });
            n.replaceWith(frag);
          } else if (n.nodeType === 1 && !n.matches(".rule, .dash, svg, .split-w")) walk(n);
        });
      };
      walk(el);
      let line = -1, top = null, k = 0;
      $$(".split-w", el).forEach((w) => {
        const t = Math.round(w.getBoundingClientRect().top);
        if (top === null || Math.abs(t - top) > 6) { line++; top = t; k = 0; }
        w.firstChild.style.setProperty("--d", (line * 0.14 + k++ * 0.04).toFixed(2) + "s");
      });
      el.classList.add("is-split");
    }

    const HEADINGS = ".hero h1, .big-title, .deco-title, .page-hero h1, .prose > h2, .split > div > h2, .breathe-card > h2";
    const REVEAL = ".title-block > .title-notes, .tiles > li, .picker-box, .hotlines > li, .cards > li, .calm-grid .breathe-card, .prose > :not(h2), .split > aside, .split > div > :not(h2), .marquee-sun";
    function observe(root) {
      if (!("IntersectionObserver" in window)) return;
      if (!io) io = new IntersectionObserver((entries) => entries.forEach((e) => {
        if (e.isIntersecting) show(e.target);
      }), { rootMargin: "0px 0px -8% 0px", threshold: 0.06 });
      const vh = window.innerHeight;
      // Word-by-word headings (English only, so Google Translate gets whole sentences).
      if (LANG === "en") $$(HEADINGS, root).forEach((el) => {
        if (el.dataset.mo) return; el.dataset.mo = "1";
        split(el);
        if (el.getBoundingClientRect().top < vh) setTimeout(() => el.classList.add("in"), 120 + ENTER);
        else { pending.add(el); io.observe(el); }
      });
      const groups = new Map();
      $$(REVEAL, root).forEach((el) => {
        if (el.dataset.mo) return; el.dataset.mo = "1";
        if (el.getBoundingClientRect().top < vh * 0.92) return;
        const n = groups.get(el.parentElement) || 0; groups.set(el.parentElement, n + 1);
        el.classList.add("reveal");
        el.style.transitionDelay = (Math.min(n, 5) * 0.09).toFixed(2) + "s";
        pending.add(el); io.observe(el);
      });
    }
    return {
      start() {
        const sky = document.createElement("div");
        sky.className = "sky"; sky.setAttribute("aria-hidden", "true");
        sky.innerHTML = '<i class="warm"></i><i class="clouds"></i>';
        document.body.prepend(sky);
        orn = document.createElement("div");
        orn.className = "scroll-orn"; orn.setAttribute("aria-hidden", "true"); orn.innerHTML = DECOR.ornament;
        document.body.appendChild(orn);
        decorate(document);
        measureHeader();
        window.addEventListener("resize", measureHeader);
        if (document.fonts && document.fonts.ready) document.fonts.ready.then(measureHeader);
        if (reduce) return;
        collect(); update(); observe(document);
        window.addEventListener("scroll", onScroll, { passive: true });
        window.addEventListener("resize", () => { measureRows(); onScroll(); });
        if (document.fonts && document.fonts.ready) document.fonts.ready.then(() => { measureRows(); onScroll(); });
      },
      refresh() { if (!reduce) { collect(); update(); observe(document); } },
      // Drag the marquee sideways by dx pixels.
      nudge(dx) { mq += dx; update(); }
    };
  })();

  /* ---------- Boot ---------- */
  const page = document.body.dataset.page;
  if (page === "directory" && state.id && resById[state.id]) { location.replace("resource.html?id=" + encodeURIComponent(state.id)); return; }
  renderHeader(page === "directory" ? state.c : page === "resource" ? (resById[params.get("id")] ? (catById[params.get("from")] && params.get("from")) || catsOf(resById[params.get("id")])[0].c : "") : "");
  renderFooter();
  if (page === "home") renderHome();
  if (page === "directory") { renderDirectory(); wireCards($("#results")); }
  if (page === "resource") renderResource();
  if (page === "about") renderAbout();
  if (page === "calm") breathe($("#breathe"));
  const staticHero = $(".page-hero:not(#page-hero)");
  if (staticHero) staticHero.insertAdjacentHTML("afterbegin", SCENE);
  rollHotlines();
  motion.start();
  interact.start();
})();
