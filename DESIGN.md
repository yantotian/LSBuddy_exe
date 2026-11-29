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

<!-- impeccable:design-map -->
Name: LexStudious PH
Colors: primary #121212, primary-foreground #ffffff, secondary #8B1E1E, secondary-foreground #ffffff, accent #8B1E1E, accent-foreground #ffffff, background #fafafa, card #ffffff, card-foreground #121212, popover #ffffff (+13 more in the frontmatter)
Fonts: PlayfairDisplay (display, headline, title); system-ui (body, label)
Spacing: xs 4px, sm 8px, md 16px, lg 24px, xl 32px, container 32px
Radius: sm 8px, md 10px, lg 12px, full 9999px
North Star: "The Paper Desk"
Rules:
- The One Voice Rule. The oxblood accent is used on ≤10% of any given screen.
- The Dark Shift Rule. In dark mode the paper becomes `#0f0f0f`, text `#f5f5f5`, and the accent becomes matte gold (`#8e7025`) for readability; structure and spacing do not change.
- The Serif-For-Structure Rule. Playfair Display is reserved for headings, titles, and editorial moments (drop caps, pull quotes).
- The Flat-By-Default Rule. Surfaces are flat at rest.
Elevation:
- Resting card: 0 1px 3px hsl(0 0% 0% / 0.06)
- Raised card: 0 10px 30px hsl(0 0% 0% / 0.10)
- Dark resting: 0 1px 3px hsl(0 0% 0% / 0.5)
- Dark raised: 0 10px 30px hsl(0 0% 0% / 0.6)
Don't:
- Don't introduce a second accent color or gradient fills.
- Don't scatter shadows across resting surfaces.
- Don't set long-form body copy in Playfair Display.
- Don't use fully rounded pills except avatars.
- Don't replace the hairline divider language with heavy borders.
- Don't change spacing rhythm per page; use the 4px scale consistently.
Do:
- Do use oxblood only for emphasis, active states, and editorial moments; keep it under 10% of any screen.
- Do keep surfaces flat at rest and let shadows appear only on hover/focus.
- Do use Playfair Display for headings and the system sans for body and controls.
- Do preserve the masthead double rule as the page-header separator.
- Do respect `prefers-reduced-motion` by disabling entrance animations and transitions.
- Do meet WCAG 2.1 AA: visible focus rings, keyboard operability, 4.5:1 text contrast.
Full: .impeccable/design-full.md (read a section when you need its detail)
