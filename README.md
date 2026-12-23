# Sunnyvale Wellness Hub (sunny version)

A free, community-run guide to mental health support in Sunnyvale. It gathers help that's scattered across County flyers, school pages and agency websites into one calm, searchable place, organized by **need**, **cost** and **language**.

Plain HTML, CSS and JavaScript. No build step and no server code.

This is the light, sunny version of the site. The night version is the separate `community-website` folder; the listings and text are the same in both, so a change to `js/data.js` in one has to be made in the other too (the `color` and `flower` of each topic belong to this version).

## Pages

| File | What it is |
| --- | --- |
| `index.html` | Home: search, breathing tool, crisis numbers, 8 "Explore all resources" tiles, cost and language pickers, featured Sunnyvale places, stigma-reducing message, "Support for…" groups |
| `resources.html` | The directory. One page handles topics (`?c=school`), subtopics (`&s=talk`), cost (`?cost=sliding`), language spoken (`?lang=zh`), groups (`?for=teens`), search (`?q=stress`) and the saved list (`?saved=1`). `?c=now` is the Get help now page |
| `resource.html` | One resource's own page (`?id=lighthouse`): its description, then location with directions, phone, text, email, hours, website, cost and languages, and other resources in the same group. Clicking any resource card opens it |
| `calm.html` | Breathing exercise, 5-4-3-2-1 grounding, sleep and school-stress tips, talking with family, when to reach out |
| `about.html` | Why the site exists (with sources), how listings are chosen, privacy, and a "suggest a resource" form |
| `js/data.js` | **All listings and settings.** This is the only file most updates need |
| `js/app.js` | Header, footer, language toggle, breathing tool, cards, search and filters |
| `css/style.css` | All styles, including the print layout |
| `js/lake3d.js` | The 3D lake at the bottom of the home page's first screen: water, cursor ripples, camera |
| `js/lake-models.js` | The 3D models it shows (lotus flowers, lily pads, lake floor), built by the scripts in `assets-3d/` |
| `assets-3d/` | Source of those models. The website itself doesn't need this folder |
| `img/` | Sun and lake artwork (hand-drawn SVG, no photos) |

## Updating listings

Open `js/data.js`. Each resource is one block in `RESOURCES`. Copy an existing block and change its fields; the comment at the top explains each one. Important fields:

- `costs`: which cost filters it belongs to: `"free"`, `"sliding"` (price based on income) and/or `"lowincome"` (Medi-Cal, uninsured or lower income).
- `langs`: languages spoken besides English. The language filter matches these words (see `LANG_FILTERS`). Set `interp: true` if they offer interpreters for any language.
- `email`: add one to show it on the resource's own page. **No listing has an email yet** — add real addresses from each organization.

Also:

- Update `SITE.lastReviewed` after a full review.
- Set `SITE.contactEmail` to the real inbox for suggestions. **It is a placeholder right now.**

## Look and feel

A pastel morning theme: a light blue sky and lake with lilac, pink and mint, plus a soft sun, a lotus lake, flowers and thin line art. The colors are the variables at the top of `css/style.css`; the title is dark blue, set on `.eyebrow`, `.hero h1 .l1` and `.hero h1 .l2` in the same file. Big headings use Imbue (tall and condensed), the plum titles use Kalnia, body text Manrope and handwritten notes Ms Madi, all from Google Fonts. Each topic card shows the sun or a different flower (set by `flower` on each category in `js/data.js`, drawn by `bloom()` in `js/app.js`).

Motion, all in the `motion` part of `js/app.js`:

- **Home hero:** the first screen stays pinned while you scroll. The title drifts away, the camera glides out over the lake, the sun grows and moves right, a burst of light streaks passes, and the crisis-lines panel rises over the sky. `app.js` sets `--p` (progress from 0 to 1), `--s` (pixels scrolled) and `--w` (streak strength) on `#hero`; the movements themselves are in the "Home hero" part of `css/style.css`. `--travel` there sets how long the pin lasts.
- **Headings** rise word by word out of a hidden line when they scroll into view. This only happens in English, so Google Translate still gets whole sentences.
- **Topic frames** open from the bottom while the picture inside settles.
- **Parallax:** `data-speed` on an element sets how fast it drifts.
- The small symbol fixed at the right edge turns over when you scroll back up.

After you change `css/style.css`, `js/app.js` or `js/data.js`, raise the `?v=` number on their links in all five HTML pages (`css/style.css` is at `?v=68`, `js/app.js` at `?v=58`, `js/data.js` at `?v=35`; `js/lake3d.js` and `js/lake-models.js`, linked from `index.html` only, are at `?v=8` and `?v=2`). Browsers then fetch the new files instead of reusing old copies they saved.

Visitors whose device is set to reduce motion get a still page: no pinning, no parallax and no entrance animations.

## Motion and interactions

The top bar names every category in small type on the right, level with the logo; hover one for a drop-down of its subcategories (`catBar()` in `js/app.js`, names from `CATEGORIES` in `js/data.js`). On narrower windows the names move to a second row, and phones leave them to the menu.

Language, text size and My list are three icons beside the search box in the ☰ menu; the first two open small pop-ups. Every topic, its subtopics (hover a topic, or tap its chevron on a phone) and the search box live in the menu that slides in from the right.

The sky on every page is drawn on a canvas by `sky()` in `js/app.js`: clouds at different depths and a few birds now and then. Visitors can draw a cloud: press on empty sky with a mouse and drag, and let go to finish it (tune it with `DRAW` in `sky()`; it drifts until the page is reloaded). `camera()` gives everything its 3D pan, and `letterShine()` lights the letter under the cursor, in the hero headline and the small line above it, and sends a glint on through the next letters in the direction the cursor was going (tune it with `S`).

The home title moves, turns and slants with the cursor; `SLANT` in `hero()` in `js/app.js` sets how much it slants.

The lake at the bottom of the home hero is a real 3D scene drawn by `js/lake3d.js` on one see-through WebGL canvas (`.ground-gl` in `css/style.css`), with the models from `js/lake-models.js`. Its camera moves toward the cursor, so near and far lily pads slide past each other. Moving the cursor over the water pushes it like a hand: a small fluid simulation carries the push along and a wave simulation spreads it, so a soft wake follows the cursor, rocks the pads and flowers, and melts away in a couple of seconds. The water mirrors the sky and flowers, the glitter follows the sun (also while you drag it), and a click or tap makes a ring. Everything to tune is in `SCENE` at the top of that file: the camera (`eye`, `target`, `fov`, `swing`, `dolly`), the waves (`waves`), how far open flowers tip toward you (`lean`), the cursor's wake (`ripple`: `push` is strength, `radius` is width, `fade` is how fast it settles, `lift` is how strongly it is shaded) and the lily pads (`pads`: place, depth, size, and the lotus on each). `img/lake.svg` is the fallback for browsers without WebGL2 or with Save-Data on.

Hovering a category under "Explore all resources" slides its flower out of the bubble and its name up into it, larger (`tileNames()` in `js/app.js`). Menu topics, the topics above a list, the phone numbers under "Talk to someone" and the choices under "Find help that fits" roll, letter by letter, into Instrument Serif italic on hover (`--font-italic` and the `.nt-` rules in `css/style.css`).

The page curtain, cursor ring, hero drift, draggable sun, sliding menu, card tilt, filter transitions and magnetic buttons live in the "Interaction layer" section of `js/app.js`, with their styles at the end of `css/style.css`. [INTERACTION-AUDIT.md](INTERACTION-AUDIT.md) explains what each one is and why. Everything switches off when a device asks for reduced motion. The pointer-only effects need a mouse or trackpad.

Each HTML page has a one-line `<script>` in its `<head>` (the line mentioning `hub-curtain`) that lets the curtain lift smoothly. Keep it if you add a new page.

## Language toggle

The language icon in the ☰ menu opens English / Español / 中文 / हिन्दी, which switch the whole site. Everything else uses Google Translate. If you add a language, add it to both `SITE_LANGS` and `I18N`.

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
