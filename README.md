# Sunnyvale Wellness Hub

A free, community-run guide to mental health support in Sunnyvale. It gathers help that's scattered across County flyers, school pages and agency websites into one calm, searchable place, organized by **need**, **cost** and **language**.

Plain HTML, CSS and JavaScript. No build step and no server code.

## Pages

| File | What it is |
| --- | --- |
| `index.html` | Home: search, breathing tool, crisis numbers, 8 "What's on your mind?" tiles, cost and language pickers, featured Sunnyvale places, stigma-reducing message, "Support for…" groups |
| `resources.html` | The directory. One page handles topics (`?c=school`), subtopics (`&s=talk`), cost (`?cost=sliding`), language spoken (`?lang=zh`), groups (`?for=teens`), search (`?q=stress`) and the saved list (`?saved=1`). `?c=now` is the Get help now page |
| `resource.html` | One resource's own page (`?id=lighthouse`): its description, then location with directions, phone, text, email, hours, website, cost and languages, and other resources in the same group. Clicking any resource card opens it |
| `calm.html` | Breathing exercise, 5-4-3-2-1 grounding, sleep and school-stress tips, talking with family, when to reach out |
| `about.html` | Why the site exists (with sources), how listings are chosen, privacy, and a "suggest a resource" form |
| `js/data.js` | **All listings and settings.** This is the only file most updates need |
| `js/app.js` | Header, footer, language toggle, breathing tool, cards, search and filters |
| `css/style.css` | All styles, including the print layout |
| `img/` | Moon and moonscape artwork (hand-drawn SVG, no photos) |

## Updating listings

Open `js/data.js`. Each resource is one block in `RESOURCES`. Copy an existing block and change its fields; the comment at the top explains each one. Important fields:

- `costs`: which cost filters it belongs to: `"free"`, `"sliding"` (price based on income) and/or `"lowincome"` (Medi-Cal, uninsured or lower income).
- `langs`: languages spoken besides English. The language filter matches these words (see `LANG_FILTERS`). Set `interp: true` if they offer interpreters for any language.
- `email`: add one to show it on the resource's own page. **No listing has an email yet** — add real addresses from each organization.

Also:

- Update `SITE.lastReviewed` after a full review.
- Set `SITE.contactEmail` to the real inbox for suggestions. **It is a placeholder right now.**

## Look and feel

A night-sky theme: deep navy, glowing moons, thin line art and a soft peach accent, modeled on a moon-themed reference site. Big headings use Imbue (tall and condensed), the peach titles use Kalnia, body text Manrope and handwritten notes Ms Madi, all from Google Fonts. Each topic card shows a moon in a different phase (set by `phase` on each category in `js/data.js`) inside a painted night scene (`tileScene` in `app.js`).

Motion, all in the `motion` part of `js/app.js`:

- **Home hero:** the first screen stays pinned while you scroll. The title and rocks drift away, the moon grows and moves right, a burst of light streaks passes, and the crisis-lines panel rises over the sky. `app.js` sets `--p` (progress from 0 to 1), `--s` (pixels scrolled) and `--w` (streak strength) on `#hero`; the movements themselves are in the "Home hero" part of `css/style.css`. `--travel` there sets how long the pin lasts.
- **Headings** rise word by word out of a hidden line when they scroll into view. This only happens in English, so Google Translate still gets whole sentences.
- **Topic frames** open from the bottom while the picture inside settles.
- **Parallax:** `data-speed` on an element sets how fast it drifts; `data-marquee` moves the big text band sideways.
- The small symbol fixed at the right edge turns over when you scroll back up.

After you change `css/style.css`, `js/app.js` or `js/data.js`, raise the `?v=` number on their links in all five HTML pages (`css/style.css` is at `?v=26`, `js/app.js` at `?v=24`, `js/data.js` at `?v=20`, and `js/props3d.js`, linked from `index.html` only, at `?v=26`; a changed 3D model gets a new `?v=` in `SCENE` in `js/props3d.js`). Browsers then fetch the new files instead of reusing old copies they saved.

Visitors whose device is set to reduce motion get a still page: no pinning, no parallax and no entrance animations.

## Motion and interactions

Language, text size and My list are three icons on the same row as the logo and the ☰ button; the first two open small pop-ups. Every topic, its subtopics (hover a topic, or tap its chevron on a phone) and the search box live in the menu that slides in from the right.

The night sky on every page is drawn on a canvas by `sky()` in `js/app.js`: stars at different depths, unseen waves from the pointer that part and brighten the stars and constellations, an occasional visible ripple ring, a trail of tiny stars behind the pointer, drifting stars, faint constellations, and the odd shooting star. Visitors can draw their own constellation: press on empty sky with a mouse and drag; it is made of straight lines and settles to look like the others (tune it with `DRAW` in `sky()`; it lasts until the page is reloaded). `camera()` gives everything its 3D pan, and `letterShine()` lights the letter under the cursor, in the hero headline and the small line above it, and sends a glint on through the next letters in the direction the cursor was going (tune it with `S`). The ground, bench and street lamp at the bottom of the home hero are one real 3D scene: `assets-3d/ground/ground.glb`, `assets-3d/bench/bench.glb` and `assets-3d/lamp/lamp.glb` (documented in `assets-3d/README.md`). `js/props3d.js` draws them on one see-through WebGL canvas (`.ground-gl` in `css/style.css`) through one camera that moves toward the cursor while looking at the same spot, so near ground, props and far ridges slide past each other. Everything to tune is in `SCENE` at the top of that file: the camera (`eye`, `target`, `fov`, `swing`), how far out each prop stands (`fx`, and `fxNarrow` for phones), its depth (`z`), its turn (`yaw`), how deep its feet sink (`sink`), the lighting (`look`) and the haze (`fog`). The props' height is read from the moon ground, so they always stand on it. Opened straight from the folder (file://), browsers block loading .glb files, so the script loads `ground.glb.js`, `bench.glb.js` and `lamp.glb.js` instead (the same models as text; `python3 assets-3d/source/build.py` refreshes them after a rebuild, or run `assets-3d/source/embed.py`). The SVG ground (`img/dunes-far.svg`, `img/dunes-near.svg`) with the CSS bench and lamp in `index.html` remain as the fallback for browsers without WebGL2 or with Save-Data on. Tune amounts near the top of each function (for example `RIP` for ripple speed and size, or the number of drifting moons in `seed()`). Menu topics, and the phone numbers under "Need to talk to someone right now?", roll, letter by letter, into Instrument Serif italic on hover (`--font-italic` and the `.nt-` rules in `css/style.css`).

The page curtain, cursor ring, hero drift, draggable moon and marquee, sliding menu, card tilt, filter transitions and magnetic buttons live in the "Interaction layer" section of `js/app.js`, with their styles at the end of `css/style.css`. [INTERACTION-AUDIT.md](INTERACTION-AUDIT.md) explains what each one is and why. Everything switches off when a device asks for reduced motion. The pointer-only effects need a mouse or trackpad.

Each HTML page has a one-line `<script>` in its `<head>` (the line mentioning `hub-curtain`) that lets the curtain lift smoothly. Keep it if you add a new page.

## Language toggle

The language icon at the top of every page opens English / Español / 中文 / हिन्दी, which switch the whole site. Everything else uses Google Translate. If you add a language, add it to both `SITE_LANGS` and `I18N`.

## Safety features

- 988 bar and a "Get help now" button on every page.
- Press Esc twice on any page to replace it with a weather site. There is no on-screen Quick exit button, so this only works with a keyboard.
- No sign-up. Saved lists and text size stay in the visitor's own browser.
- Hopeful, safe wording with no details about self-harm.

## Viewing it

Open `index.html` in a browser, or serve the folder with any static host (GitHub Pages, Netlify, etc.).

## Before launch

- Have someone call each listing. Details were gathered in December 2026 from official and directory sources, but hours and eligibility change often. Lighthouse of Hope's address, the County urgent care location, the Bill Wilson Center hours and the CA Peer-Run Warm Line hours had conflicting sources.
- Replace the placeholder `contactEmail`.
- Ask a native speaker to review the hand-written Spanish, Chinese and Hindi lines in `I18N`.
- Keep the independence disclaimer so nobody mistakes this for a City or County site.
