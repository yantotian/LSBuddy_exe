---
name: LexStudious PH
description: Local-first Philippine law study assistant with an editorial, paper-and-ink reading experience.
colors:
  primary: "#121212"
  primary-foreground: "#ffffff"
  secondary: "#8B1E1E"
  secondary-foreground: "#ffffff"
  accent: "#8B1E1E"
  accent-foreground: "#ffffff"
  background: "#fafafa"
  card: "#ffffff"
  card-foreground: "#121212"
  popover: "#ffffff"
  popover-foreground: "#121212"
  secondary-surface: "#ededed"
  secondary-surface-foreground: "#121212"
  muted: "#f2f2f2"
  muted-foreground: "#545454"
  border: "#e6e6e6"
  input: "#e0e0e0"
  ring: "#121212"
  destructive: "#000000"
  destructive-foreground: "#ffffff"
  chart-3: "#666666"
  chart-4: "#adadad"
  chart-5: "#b28d2e"
typography:
  display:
    fontFamily: "PlayfairDisplay, Georgia, Times New Roman, serif"
    fontSize: "3rem"
    fontWeight: 700
    lineHeight: 1.1
    letterSpacing: "-0.02em"
  headline:
    fontFamily: "PlayfairDisplay, Georgia, Times New Roman, serif"
    fontSize: "1.875rem"
    fontWeight: 700
    lineHeight: 1.1
    letterSpacing: "-0.02em"
  title:
    fontFamily: "PlayfairDisplay, Georgia, Times New Roman, serif"
    fontSize: "1.25rem"
    fontWeight: 600
    lineHeight: 1.2
    letterSpacing: "-0.02em"
  body:
    fontFamily: "system-ui, -apple-system, Segoe UI, Roboto, Helvetica, Arial, sans-serif"
    fontSize: "1rem"
    fontWeight: 400
    lineHeight: 1.8
  label:
    fontFamily: "system-ui, -apple-system, Segoe UI, Roboto, Helvetica, Arial, sans-serif"
    fontSize: "0.75rem"
    fontWeight: 500
    lineHeight: 1.4
    letterSpacing: "0.16em"
rounded:
  sm: "8px"
  md: "10px"
  lg: "12px"
  full: "9999px"
spacing:
  xs: "4px"
  sm: "8px"
  md: "16px"
  lg: "24px"
  xl: "32px"
  container: "32px"
components:
  button-primary:
    backgroundColor: "{colors.primary}"
    textColor: "{colors.primary-foreground}"
    rounded: "{rounded.md}"
    padding: "8px 16px"
  button-primary-hover:
    backgroundColor: "{colors.primary}"
    textColor: "{colors.primary-foreground}"
    rounded: "{rounded.md}"
    padding: "8px 16px"
  button-outline:
    backgroundColor: "{colors.background}"
    textColor: "{colors.primary}"
    rounded: "{rounded.md}"
    padding: "8px 16px"
  button-ghost:
    backgroundColor: "transparent"
    textColor: "{colors.muted-foreground}"
    rounded: "{rounded.md}"
    padding: "8px 12px"
  button-secondary:
    backgroundColor: "{colors.secondary-surface}"
    textColor: "{colors.secondary-surface-foreground}"
    rounded: "{rounded.md}"
    padding: "8px 16px"
  card:
    backgroundColor: "{colors.card}"
    textColor: "{colors.card-foreground}"
    rounded: "{rounded.lg}"
    padding: "24px"
  input:
    backgroundColor: "transparent"
    textColor: "{colors.primary}"
    rounded: "{rounded.md}"
    padding: "4px 12px"
  badge:
    backgroundColor: "{colors.primary}"
    textColor: "{colors.primary-foreground}"
    rounded: "{rounded.sm}"
    padding: "2px 10px"
  nav-item-active:
    backgroundColor: "rgba(139, 30, 30, 0.15)"
    textColor: "{colors.primary}"
    rounded: "{rounded.md}"
    padding: "10px 12px"
---

# Design System: LexStudious PH

## Overview

**Creative North Star: "The Paper Desk"**

LexStudious PH reads like a well-kept study desk: near-white paper, ink-black type, and a single deep-red accent used the way a student uses a red pen — sparingly, for emphasis. The interface stays quiet so long-form case text, notes, and citations remain the focus; chrome is thin, dividers are hairlines, and motion is unhurried. Serif display type (Playfair Display) carries headings and titles; body copy uses the system sans-serif for screen legibility. Dark mode keeps the same structure but swaps the paper for near-black and the red accent for matte gold so contrast survives long reading sessions.

**Key Characteristics:**
- Paper-white base (`#fafafa`) with ink-black text (`#121212`); a single oxblood accent (`#8B1E1E`) used on ≤10% of any screen.
- Playfair Display for all headings; system sans-serif for body and UI labels; monospace for metadata and keyboard hints.
- 12px base corner radius (8px small controls, 10px inputs, 12px cards) — soft rectangles, never pills except avatars.
- Flat surfaces at rest; elevation appears only on interaction (hover/focus) via two shadows.
- Restrained motion: 400ms card lift, 700ms fade-and-rise entrance, 900ms image zoom; all disabled under `prefers-reduced-motion`.
- WCAG 2.1 AA target: keyboard navigation, visible focus rings, reduced-motion respect, 4.5:1 text contrast.

## Colors

The palette is deliberately two-tone: ink and paper, with one red accent for emphasis and state.

### Primary
- **Ink Black** (`#121212`): primary buttons, logo block, focus rings, chart-1. The dominant interactive color; reads as ink on paper.

### Secondary
- **Oxblood Red** (`#8B1E1E`): active navigation icons, selected states, selection highlight, drop caps, pull-quote rules, `::selection`. Used on ≤10% of any screen; its rarity is the point.

### Neutral
- **Paper White** (`#fafafa`): page background in light mode.
- **Card White** (`#ffffff`): cards, popovers, sidebar sheets.
- **Soft Gray** (`#ededed`): secondary button fills and hover surfaces.
- **Mist Gray** (`#f2f2f2`): muted backgrounds and skeleton fills.
- **Graphite** (`#545454`): muted/secondary text and metadata.
- **Hairline** (`#e6e6e6`): borders, dividers, input outlines.
- **Input Line** (`#e0e0e0`): form control borders.
- **Ash** (`#666666`): chart-3 / tertiary data.
- **Pewter** (`#adadad`): chart-4 / disabled-adjacent data.
- **Gilt** (`#b28d2e`): chart-5 / highlight data.

### Named Rules
**The One Voice Rule.** The oxblood accent is used on ≤10% of any given screen. Its rarity is the point; if a screen feels red, it is wrong.

**The Dark Shift Rule.** In dark mode the paper becomes `#0f0f0f`, text `#f5f5f5`, and the accent becomes matte gold (`#8e7025`) for readability; structure and spacing do not change.

## Typography

**Display Font:** Playfair Display (with Georgia, Times New Roman, serif fallback)
**Body Font:** system-ui, -apple-system, Segoe UI, Roboto, Helvetica, Arial, sans-serif
**Label/Mono Font:** ui-monospace, SFMono-Regular, Menlo, Consolas, monospace

**Character:** Editorial and unhurried — a serif with strong contrast for headings, a neutral sans for sustained reading and dense UI, monospace reserved for metadata, shortcuts, and codes. Headings are bold with tight tracking; body runs at 1.8 line-height for comprehension.

### Hierarchy
- **Display** (700, 3rem / clamp, 1.1): hero and page titles; Playfair Display.
- **Headline** (700, 1.875rem, 1.1): section headings; Playfair Display.
- **Title** (600, 1.25rem, 1.2): card and dialog titles; Playfair Display.
- **Body** (400, 1rem, 1.8): default reading text; system sans; keep line length 65–75ch where possible.
- **Label** (500, 0.75rem, 0.16em tracking, uppercase): metadata, eyebrow labels, keyboard hints; system sans/mono.

### Named Rules
**The Serif-For-Structure Rule.** Playfair Display is reserved for headings, titles, and editorial moments (drop caps, pull quotes). Body copy, labels, and controls use the system sans; never set long-form body in the serif.

## Layout

The layout is a two-pane app shell: sticky header (3.5rem) over a desktop sidebar (15rem) plus a fluid main column, collapsing to a sheet drawer below `md`. Container max-width 1400px with 2rem padding; main content padding scales 1rem → 1.5rem → 2rem across `sm`/`lg`. Spacing runs on a 4px base (Tailwind default scale). Touch targets are at least 44px (`min-h-11`) on coarse pointers. Safe-area insets are respected on mobile. Dense data tables and forms use `md`/`lg` spacing; reading views use `xl` and generous line-height.

## Elevation & Depth

Surfaces are flat by default. Depth is communicated by tone (card white on paper white) and appears as shadow only in response to state: cards lift from `shadow-sm` to `shadow-md` on hover with a 3px rise over 400ms; popovers/dialogs use the same vocabulary. Shadows are soft and diffuse, never hard or colored. In dark mode shadow opacity increases (0.5/0.6) to stay visible against the near-black base.

### Shadow Vocabulary
- **Resting card** (`box-shadow: 0 1px 3px hsl(0 0% 0% / 0.06)`): ambient lift for cards at rest.
- **Raised card** (`box-shadow: 0 10px 30px hsl(0 0% 0% / 0.10)`): hover/focus elevation.
- **Dark resting** (`box-shadow: 0 1px 3px hsl(0 0% 0% / 0.5)`): dark-mode ambient lift.
- **Dark raised** (`box-shadow: 0 10px 30px hsl(0 0% 0% / 0.6)`): dark-mode hover elevation.

### Named Rules
**The Flat-By-Default Rule.** Surfaces are flat at rest. Shadows appear only as a response to state (hover, elevation, focus); a screen full of shadows is wrong.

## Shapes

Soft rectangles with a 12px base radius: 8px for small controls (badges, icon buttons), 10px for inputs, 12px for cards, dialogs, and sheets. Borders are 1px hairlines in `Hairline` (`#e6e6e6`) / `#2e2e2e` in dark mode. Avatars are the only circular elements. No heavy outlines, no sharp 0px corners except masthead rules and dividers. The masthead double rule (2px over 1px) is a signature separator for page headers.

## Components

Refined and restrained: quiet surfaces, thin borders, subtle hover lifts, editorial typography.

### Buttons
- **Shape:** 10px radius (`rounded-md`); 36px height default, 32px small, 40px large.
- **Primary:** ink-black fill, white text, `shadow-sm`; hover darkens to 90% opacity.
- **Secondary:** soft-gray fill, ink text; hover 80% opacity.
- **Outline:** paper background, hairline border, ink text; hover shifts to oxblood tint with oxblood text.
- **Ghost:** transparent; hover oxblood tint with oxblood text.
- **Destructive:** black fill, white text; hover 90% opacity (dark mode uses red `#db3333`).
- **Link:** ink text, underline on hover.

### Cards / Containers
- **Corner Style:** 12px radius (`rounded-xl`).
- **Background:** card white / `#171717` in dark mode.
- **Shadow Strategy:** resting `shadow-sm`, raised `shadow-md` on hover with 3px rise (400ms).
- **Border:** 1px hairline.
- **Internal Padding:** 24px (`p-6`), 16px for compact cards.

### Inputs / Fields
- **Style:** transparent background, 1px hairline border, 10px radius, 36px height.
- **Focus:** 1px ring in ink (light) / near-white (dark); no glow.
- **Error / Disabled:** destructive color on error; 50% opacity and no pointer events when disabled.

### Badges
- **Style:** 8px radius, primary fill with white text; secondary/outline variants for neutral states.

### Navigation
- **Style:** vertical list in sidebar; 10px radius items, 4px gap, icon + label.
- **Default:** muted-foreground text on transparent.
- **Hover:** muted background, foreground text.
- **Active:** oxblood tint (`bg-accent/15`), foreground text, semibold, oxblood icon.
- **Mobile:** collapses to a left sheet drawer 18rem wide.

### Signature Elements
- **Masthead rule:** thick-over-thin double rule (2px ink + 1px hairline, 5px tall) separating header from body.
- **Drop cap:** 3.6em Playfair capital in oxblood, floated left.
- **Pull quote:** 3px oxblood left rule, 1.5rem italic Playfair.
- **Meta line:** 0.72rem uppercase, 0.16em tracking, muted-foreground.

## Do's and Don'ts

### Do:
- **Do** use oxblood only for emphasis, active states, and editorial moments; keep it under 10% of any screen.
- **Do** keep surfaces flat at rest and let shadows appear only on hover/focus.
- **Do** use Playfair Display for headings and the system sans for body and controls.
- **Do** preserve the masthead double rule as the page-header separator.
- **Do** respect `prefers-reduced-motion` by disabling entrance animations and transitions.
- **Do** meet WCAG 2.1 AA: visible focus rings, keyboard operability, 4.5:1 text contrast.

### Don't:
- **Don't** introduce a second accent color or gradient fills.
- **Don't** scatter shadows across resting surfaces.
- **Don't** set long-form body copy in Playfair Display.
- **Don't** use fully rounded pills except avatars.
- **Don't** replace the hairline divider language with heavy borders.
- **Don't** change spacing rhythm per page; use the 4px scale consistently.