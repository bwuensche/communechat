# Style Audit: MapBlock (GenUI Component)

**Date**: 2026-03-22
**Rating**: B-
**Component**: `apps/web/src/components/ai/ComponentBlocks/MapBlock.tsx` + `MapBlock.module.css`

---

## Overall Assessment

The MapBlock is a solid first pass. The Leaflet overrides show care — zoom controls, attribution, and popups are all reskinned with design system tokens rather than left as Leaflet defaults. The container treatment (border-radius, subtle border, overflow hidden) is clean and matches the card pattern used elsewhere. However, there are two confirmed broken tokens, a missing reduced-motion fallback, a hardcoded color in the SVG marker, and several missed opportunities to make this feel more distinctively Commune rather than "Leaflet with a dark skin."

---

## Design System Violations Found

### Critical (broken at runtime)

1. **MapBlock.module.css:62** `background: var(--color-bg-hover)` — This token does not exist in the design system. It will resolve to nothing, meaning the zoom button hover state is invisible or falls through to whatever Leaflet's default is. Use `var(--color-bg-subtle)` instead, which is the designated hover background token.

2. **MapBlock.module.css:124** `background: var(--color-bg-sunken)` — This token also does not exist in the design system. The skeleton loading state background will be transparent/broken. Use `var(--color-bg-base)` or `var(--color-bg-elevated)` depending on whether the skeleton should feel recessed or surface-level. For a loading placeholder inside a chat message, `var(--color-bg-elevated)` is the better choice since it matches the card/panel convention.

### Moderate

3. **MapBlock.module.css:98** `font-weight: 600` — Should use the design system weight token `var(--font-semibold)` instead of a raw numeric value.

4. **MapBlock.tsx:48** `stroke="#fff"` and **line 49** `fill="#fff"` in the SVG marker — Hardcoded white. While this is inside a data URI SVG (so CSS variables are not directly available), the color choice should be documented. More importantly, the marker fill color comes from `marker.color` which may be an arbitrary hex value from the agent. There is no validation or constraining of this color to the design system palette. Consider providing a default color mapping or fallback to `--color-interactive-default` (the teal accent).

5. **MapBlock.tsx:232** `color: route.color ?? "var(--color-primary-500, #1cadb3)"` — CSS variables inside a JavaScript string passed to Leaflet's `pathOptions` will NOT work. Leaflet renders these as canvas/SVG paths and does not resolve CSS custom properties. This means the fallback `#1cadb3` is always what renders, which is a hardcoded color. The intent is correct but the mechanism is broken.

6. **MapBlock.module.css:56-58** `width: 30px`, `height: 30px`, `line-height: 30px` — Hardcoded pixel values. These should use `var(--space-8)` (32px) which is the nearest spacing scale value, or define these as a local custom property for clarity.

## Accessibility Issues

1. **No `prefers-reduced-motion` handling** — The `mapPulse` keyframe animation on the skeleton (line 135-145) runs indefinitely with scale transforms. Users who have reduced motion preferences will still see continuous animation. Add a `@media (prefers-reduced-motion: reduce)` block that either disables the animation entirely or replaces it with a static reduced opacity state.

2. **MapBlock.tsx:164** `role="img"` with `aria-label="Interactive map"` — This is semantically wrong when the map IS interactive. An interactive element marked as `role="img"` tells assistive technology it is a static image, which means keyboard users and screen readers will skip over all the interactive controls inside it. When `interactive` is true, the container should use a different role (e.g., `role="application"` or `role="region"` with an `aria-label`). Reserve `role="img"` for when `interactive === false`.

3. **Popup close button** — The Leaflet popup close button is restyled (line 88-90) but there is no specification for its focus state. Add a `:focus-visible` override with the standard `outline: 2px solid var(--color-interactive-default); outline-offset: 2px` treatment.

4. **Marker keyboard interaction** — Markers with `clickAction` are interactive but there is no documented keyboard behavior. Leaflet markers are focusable by default, but the custom SVG icons may not have adequate focus indicators against the map tiles.

## Design Consistency

### What works well

- **Container treatment**: The `border-radius: var(--radius-default)` with `overflow: hidden` and subtle border matches the card pattern used by other GenUI blocks (sections, actions). This feels native.
- **Attribution reskin**: Thoughtful — using `var(--color-bg-elevated)` and `var(--font-body)` makes it blend rather than jar. The teal link color for the OSM attribution link is a nice touch.
- **Popup typography**: Using `var(--font-display)` for popup titles and `var(--font-body)` for descriptions follows the established heading/body hierarchy. The size pairing (--text-sm title / --text-xs description) is appropriately compact for a popup context.
- **Zoom control styling**: Border, shadow, and background tokens all correctly applied. The rounded corners with overflow hidden is polished.
- **Vertical margin**: `margin: var(--space-2) 0` on the container matches other GenUI block margins.

### What deviates

- **Skeleton is too plain**: Compared to other loading states in the app that use `shimmerWave` or `skeletonPulse` (built-in keyframe animations from the design system), this custom `mapPulse` animation is a one-off. It also lacks the horizontal shimmer gradient that gives skeleton states a sense of "content is coming." The centered icon + text approach is fine conceptually, but the execution could use the standard skeleton visual language.
- **No entry animation**: Other GenUI blocks use `fadeIn` or `slideInFromBottom` on mount. The map just appears. Given that the map waits for intersection observer visibility before mounting, a subtle `fadeIn` on the MapContainer would smooth the perceived loading transition.
- **Marker SVG is generic**: The teardrop-with-circle marker shape is the most common map pin in existence. For a design system that values being "distinctive, not generic," this is a missed opportunity. Consider a more geometric or angular pin shape — something with a flat base or a diamond top that echoes the angular design language of the Commune UI. Even small details like using a slightly squared teardrop (matching `--radius-default` which is 0.5rem, not perfectly round) would add character.

## Recommendations

### Priority 1 — Fix broken tokens (must-fix)

- Replace `var(--color-bg-hover)` with `var(--color-bg-subtle)` on zoom hover state
- Replace `var(--color-bg-sunken)` with `var(--color-bg-elevated)` on skeleton background
- Fix the route color fallback — since CSS variables cannot work in Leaflet canvas paths, resolve the token to its computed value in JS, or accept the hardcoded teal as intentional and add a code comment explaining why

### Priority 2 — Accessibility (must-fix)

- Add `@media (prefers-reduced-motion: reduce)` to disable or flatten `mapPulse`
- Make `role` conditional: `role="region"` when interactive, `role="img"` when static
- Add focus-visible styling for popup close button and markers

### Priority 3 — Visual polish (should-fix)

- Replace the custom `mapPulse` animation with the built-in `skeletonPulse` or add a shimmer gradient layer behind the icon for consistency with other loading states
- Add a `fadeIn` entry animation (using the built-in `fadeIn` keyframe, duration `--duration-slow`) when the map mounts after lazy loading
- Replace hardcoded `font-weight: 600` with `var(--font-semibold)`
- Replace hardcoded zoom control dimensions with spacing tokens

### Priority 4 — Distinctive design (nice-to-have)

- **Marker redesign**: Consider a custom pin shape that is more geometric — a rounded rectangle with a downward-pointing notch, or a hexagonal badge. The inner circle could use the marker's color with a contrasting border rather than the current white-fill-on-color approach. This would make Commune maps instantly recognizable vs. any other Leaflet implementation.
- **Dark map tiles**: The default OSM tiles are light-themed, which creates a stark contrast with the dark Commune UI. Consider using a dark tile provider like CartoDB Dark Matter (`https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png`) as the default, with the standard OSM tiles as a fallback or option. This single change would dramatically improve visual cohesion.
- **Popup entrance**: Add a subtle `scaleIn` animation to popup appearance for consistency with tooltip/popover behavior elsewhere in the UI.

---

## Token Reference for Fixes

| Current (broken/wrong)                            | Replacement                                        | Location        |
| ------------------------------------------------- | -------------------------------------------------- | --------------- |
| `var(--color-bg-hover)`                           | `var(--color-bg-subtle)`                           | CSS line 62     |
| `var(--color-bg-sunken)`                          | `var(--color-bg-elevated)`                         | CSS line 124    |
| `font-weight: 600`                                | `font-weight: var(--font-semibold)`                | CSS line 98     |
| `width: 30px` / `height: 30px`                    | `width: var(--space-8)` / `height: var(--space-8)` | CSS lines 56-58 |
| `"var(--color-primary-500, #1cadb3)"` (JS string) | Resolve to hex in JS or hardcode with comment      | TSX line 232    |
