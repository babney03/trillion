# trillion

Two things live here: website work for local businesses, and **Trillion**, a
trading command centre.

## Trillion (`trillion-app/`)

Live markets, market intel, on-chain trends, a paper-trading bot for gold and
bitcoin, and a backtester, as an installable web app. Paper trading only.
See [`trillion-app/README.md`](trillion-app/README.md).

# Website work for local businesses

## What's in here right now

### `showcase/surface-catalogue.html`
A live capability sheet — twelve code-generated backgrounds and textures, a
demo card that reskins off a single hue value, and the interface parts a
small-business site gets assembled from. Open the file directly in a browser;
it has no build step and no dependencies beyond Google Fonts.

Published copy: https://claude.ai/code/artifact/810b9445-745c-4946-b0f3-c2705dce518e

### `shared/`
The design system behind that page, split for reuse:

| File | What it holds |
| --- | --- |
| `css/tokens.css` | Colour, type scale, spacing, shadows. A site's whole palette derives from three numbers (`--brand-h/s/l`). |
| `css/base.css` | Reset, typography, layout primitives. |
| `css/textures.css` | The background/texture library. Also `.bg-slot`, the hook for dropping in a Canva or Higgsfield export. |
| `css/components.css` | Buttons, nav, cards, reviews, gallery, FAQ, forms, footer, sticky mobile call bar. |
| `js/site.js` | Sticky header, mobile drawer, scroll reveal, call bar, form handling. No dependencies. |

### `templates/home-services/`
A contractor site built around a detailed 3D house. Scrolling opens the front
and follows the water from the street to every room; after that visitors turn
the house themselves, switch day and night, show only the pipes, and pick a
problem that fills in the quote form. Each client is one `site.json` (company
details, colours of the siding, front door and van, van lettering, film text,
services, towns, questions, hours). `clients/demo-plumber/` is a made-up sample
company. This repository is public, so keep real client details and prospect
lists out of it.

```bash
node templates/home-services/build.mjs clients/demo-plumber/site.json
```

The site lands in `clients/<name>/dist/` (not committed): plain files that any
web host can serve. For a real client set `"demo": false`, the site `url`, and
`form.action` to the address that receives quote requests; the build refuses a
live site without one. Add only real customer reviews to `reviews`.

After changing a client's colours or van lettering, redraw the still pictures
and copy them into that client's `dist/assets/`:

```bash
node templates/home-services/model/stills.mjs clients/<name>/dist clients/<name>/dist/assets
```

How the 3D works:

- `site/` is what visitors get: `scene.js` (house, light, water, camera),
  `page.js` (scrolling and controls), `site.css`, and a trimmed `three.js`.
- `assets/` holds the finished model, light images, textures and stills.
- `model/` makes those assets and is only needed to change the house itself.
  `house.py` describes it with the helpers in `kit.py`; Blender works out how
  every lamp, the sky and the sun light each surface; the page then mixes those
  light images live, which is why it can look soft and still run on a phone.

```bash
pip install bpy numpy pillow opencv-python-headless   # Blender as a Python package
python templates/home-services/model/bake.py preview look.png          # quick picture
python templates/home-services/model/bake.py mesh work/
python templates/home-services/model/bake.py light work/ 2048 20       # about ten minutes on four cores
python templates/home-services/model/pack.py work/ templates/home-services/assets
```

Browsers without WebGL 2 get still pictures that change with the scroll, and
people who ask for reduced motion get cuts instead of camera moves.

## Notes

- No Canva or Higgsfield access from the build environment. Backgrounds are
  generated in CSS instead. Exports from either tool can still be dropped in
  via `--bg-hero-image` / `--bg-section-image` / `--bg-cta-image`.
- No imagery is generated here — client photos go into the marked slots.
- Forms have no backend; until an endpoint is set they tell the visitor nothing was sent.
