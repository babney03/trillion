---
name: Trillion
description: An ultraviolet instrument. Porcelain plates, violet-black ink, one deep ultraviolet that glows like lit phosphor.
colors:
  porcelain: "oklch(0.982 0.005 300)"
  plate: "oklch(1 0 0)"
  plate-sunk: "oklch(0.963 0.009 298)"
  rule: "oklch(0.87 0.014 295)"
  rule-soft: "oklch(0.925 0.01 295)"
  ink: "oklch(0.21 0.035 292)"
  ink-2: "oklch(0.4 0.03 292)"
  ink-3: "oklch(0.5 0.025 292)"
  ultraviolet: "oklch(0.47 0.225 293)"
  ultraviolet-deep: "oklch(0.4 0.21 292)"
  ultraviolet-wash: "oklch(0.55 0.2 295 / 0.09)"
  phosphor: "oklch(0.6 0.24 295)"
  up: "oklch(0.52 0.14 158)"
  down: "oklch(0.53 0.2 25)"
  caution: "oklch(0.55 0.13 62)"
typography:
  verdict:
    fontFamily: "Sora Variable, Instrument Sans Variable, system-ui, sans-serif"
    fontSize: "clamp(2.1rem, 4.4vw, 3.6rem)"
    fontWeight: 620
    lineHeight: 1.02
    letterSpacing: "-0.035em"
  h1:
    fontFamily: "Sora Variable, Instrument Sans Variable, system-ui, sans-serif"
    fontSize: "1.625rem"
    fontWeight: 600
    lineHeight: 1.15
    letterSpacing: "-0.03em"
  h2:
    fontFamily: "Sora Variable, Instrument Sans Variable, system-ui, sans-serif"
    fontSize: "1.0625rem"
    fontWeight: 600
    lineHeight: 1.3
    letterSpacing: "-0.015em"
  body:
    fontFamily: "Instrument Sans Variable, system-ui, sans-serif"
    fontSize: "0.9375rem"
    fontWeight: 400
    lineHeight: 1.5
  figures:
    fontFamily: "JetBrains Mono Variable, ui-monospace, monospace"
    fontSize: "inherit"
    fontWeight: 560
    letterSpacing: "-0.02em"
rounded:
  control: "10px"
  plate: "14px"
  hero: "22px"
  pill: "999px"
spacing:
  tight: "6px"
  group: "12px"
  plate-x: "20px"
  plate-y: "18px"
  section: "28px"
components:
  button-primary:
    backgroundColor: "{colors.ultraviolet}"
    textColor: "{colors.plate}"
    rounded: "{rounded.control}"
    padding: "0 16px"
    height: "40px"
  button-primary-hover:
    backgroundColor: "{colors.ultraviolet-deep}"
  button-secondary:
    backgroundColor: "{colors.plate}"
    textColor: "{colors.ink}"
    rounded: "{rounded.control}"
    padding: "0 16px"
    height: "40px"
  button-ghost:
    textColor: "{colors.ink-2}"
    rounded: "{rounded.control}"
    padding: "0 16px"
  chip:
    backgroundColor: "{colors.plate}"
    textColor: "{colors.ink-2}"
    rounded: "{rounded.pill}"
    padding: "0 14px"
    height: "34px"
  plate:
    backgroundColor: "{colors.plate}"
    rounded: "{rounded.plate}"
    padding: "18px 20px"
  input:
    backgroundColor: "{colors.plate}"
    textColor: "{colors.ink}"
    rounded: "{rounded.control}"
    height: "42px"
---

# Design System: Trillion

## Overview

Trillion is a precision instrument under ultraviolet light: a porcelain-white face, ink in violet-black, and one deep ultraviolet that glows. The light has a source: the Trillion avatar on Home, a breathing violet sphere whose halo washes across the plate it sits on. Everything else is quiet and engraved: limits are notched scales, numbers are tabular figures, plates are separated by soft violet-tinted shadow rather than borders.

It serves one trader at a desk or on a phone, in daylight, before and during a session. The first job of every screen is to show the state of the plan; expression lives in the light, the motion and the precision of the details, never in the way of the task.

## Colors

### Primary
- **Ultraviolet** (`ultraviolet`): the one accent. Primary buttons, the current navigation item, gauge notches in use, progress, ticked goals, focus rings. **Phosphor** (`phosphor`) is the same hue as light: used only as glow (shadows, halos, the scroll hairline), never as a fill for text.

### Neutral
- **Porcelain** (`porcelain`) is the page; **Plate** (`plate`) is pure white for every raised surface; **Plate sunk** (`plate-sunk`) for wells (segmented controls, tick rows, forms inside plates).
- **Ink** levels `ink`, `ink-2`, `ink-3` are violet-tinted, never grey. `ink-3` is the floor for readable text.

### Signal
- **Up** green and **Down** red for P&L and losses only. **Caution** amber for waits, news holds and "soon" tags: caution is never violet, so the accent never means danger.

### Named Rules
- **One light source.** Violet glow belongs to things that are live or chosen (the avatar, the active tab, a used notch, a primary action). A glow on anything idle is noise.
- **Plan colors are fixed.** Green = clear, amber = wait or hold, red = stop or loss, violet = Trillion itself.

## Typography

- **Sora** is the display voice: page titles, section titles, goal names, the Home verdict, the wordmark (tracked 0.24em, capitals).
- **Instrument Sans** is the working text.
- **JetBrains Mono** is for figures only: prices, P&L, counts, times. Units and words next to a figure stay in the sans.

### Hierarchy
Verdict (Home only) → h1 page title → h2 section/plate title → body → small (0.8125rem) → tiny (0.75rem) for provenance.

## Layout

Four sections: Home, Markets (Prices, News, Trends), My trading (Journal, Plan, Stats, Goals), Lab (Paper bot, Backtests), plus Settings. Desktop: a white rail at 236px, section tree with the current screen marked by a glowing dot; a sub-tab strip with a glowing underline sits above each multi-screen section. Phone: four-item bottom bar, the same sub-tab strip under the top bar. Pages cap at 1320px. Home is a hero plate (avatar + verdict + gauges + primary action), the voice bar, then a 7:5 two-column grid that stacks below 1100px.

## Elevation & Depth

Plates are lifted by a two-layer violet-tinted shadow (`--shadow`), the hero by a deeper one (`--shadow-lift`). Elevation is declared once: plates carry no border. Lists and tables inside a plate run flush to its edges with hairline rules, never as a nested box. Glows are separate from depth: an offset, blurred violet shadow under primary buttons; soft halos around live indicators.

## Shapes

Controls 10px, plates 14px, the Home hero 22px, chips and tags as pills. Gauge notches 4px.

## Components

### Buttons
Primary is ultraviolet with a soft violet under-glow that strengthens on hover. Secondary is a white plate with a rule border. Ghost is text-only and gains a sunk background on hover.

### Chips
White pills with a rule border; hover turns the label ultraviolet with a faint glow. Used for quick questions and small navigation.

### Plates
White, 14px, shadow-lifted, 18–20px padding. Never nested.

### Inputs
White, rule border; focus swaps to an ultraviolet border with a 4px phosphor ring.

### Navigation
Rail sections with an icon; the current section is washed ultraviolet and its icon glows. Sub-screens: the rail tree on desktop and the underline strip everywhere.

### The avatar (signature)
A canvas sphere of deep ultraviolet with a lavender highlight that turns toward the pointer, aperture rings that open on the in-breath and close on the out-breath, engraved bezel ticks. About 13 breaths a minute at rest, quicker when listening or speaking; an arc sweeps the ticks while thinking. A small CSS version breathes behind the T mark in the wordmark. Reduced motion draws one still frame.

### Gauges and scales
Plan limits are rows of notches (one per trade or loss); used notches fill ultraviolet (losses fill red). Goal progress is a glowing line over an engraved 0–100 scale you tap to set.

### Daily ticks
Rows in a sunk well; the box fills ultraviolet and the check draws itself.

### The radar
A scatter people can use. Quiet lavender dots; ultraviolet only for what is chosen or held; a dashed violet wash marks the zone that matters. State never rests on colour alone: held dots carry a ring, blocked ones a cross. The nearest dot takes the tap, names sit on their own layer and never cover a dot, and every token is also in a plain list. Fresh data glides the dots to their new places and sends one pass of light across the plot.

### Price track
A held trade as a line from stop to target, a tick where it was bought and a glowing point where price is now, filled green or red between them. Always captioned with the three figures.

## Motion

- **Changing screens** is the one authored moment: the page resolves out of a violet blur in 560ms.
- **Scrolling**: sections rise out of a slight blur as they enter; the Home avatar recedes as you scroll past it; a phosphor hairline at the top fills with page progress. All scroll motion is CSS scroll-timeline and skipped where unsupported or under reduced motion; content is never hidden without it.
- Ease: `cubic-bezier(0.16, 1, 0.3, 1)`.

## Do's and Don'ts

### Do:
- Lead every screen with the state of the plan or the thing being decided.
- Use violet glow only for live or chosen things.
- Keep figures in mono and their words in sans.

### Don't:
- Don't nest plates, or put a border on a shadowed plate.
- Don't use violet for warnings; caution is amber, stop is red.
- Don't use gradient text, decorative glass, or kicker labels above headings.
