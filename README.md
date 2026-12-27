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
A one-page contractor site. Each client is one `site.json` (colours, services,
towns, questions, hours); the build turns it into a single HTML file.
`clients/demo-plumber/` is a made-up sample company. This repository is public,
so keep real client details and prospect lists out of it.

```bash
node templates/home-services/build.mjs clients/demo-plumber/site.json
```

The page lands in `clients/<name>/dist/index.html` (not committed). For a real
client set `"demo": false`, the site `url`, and `form.action` to the address
that receives quote requests; the build refuses a live site without one. Add
only real customer reviews to `reviews`. The cutaway house in `house.svg` suits
plumbing and heating; other trades need their own drawing.

## Notes

- No Canva or Higgsfield access from the build environment. Backgrounds are
  generated in CSS instead. Exports from either tool can still be dropped in
  via `--bg-hero-image` / `--bg-section-image` / `--bg-cta-image`.
- No imagery is generated here — client photos go into the marked slots.
- Forms have no backend; until an endpoint is set they tell the visitor nothing was sent.
