# Style Audit: F053 Server & Platform Settings UI

**Date**: 2026-03-22
**Scope**: LimitsTab, ServerSettings modal integration, PlatformSettingsPage, ScreenShareModal quality filtering, AdminLayout nav, VoiceControls settings fetch
**Reviewer**: Frontend Design Agent

---

## Executive Summary

The F053 implementation is structurally sound and follows existing patterns well. The LimitsTab mirrors the AgentsTab structure closely, and the PlatformSettingsPage fits the admin dashboard aesthetic. However, there are **21 findings** across accessibility, usability, design consistency, and interaction design that should be addressed before the feature is considered production-ready.

**Severity breakdown**: 2 Critical, 5 High, 8 Medium, 4 Low, 2 Cosmetic

---

## 1. Accessibility Issues

### A1. [CRITICAL] Modal lacks ARIA dialog semantics

**File**: `ServerSettings.tsx:114`
**Issue**: The settings modal is a plain `<div>` with no `role="dialog"`, no `aria-modal="true"`, and no `aria-labelledby` pointing to the title. Screen readers will not announce this as a dialog.
**Recommendation**: The modal `<div className={styles.modal}>` must have:

- `role="dialog"`
- `aria-modal="true"`
- `aria-labelledby="server-settings-title"` (and add `id="server-settings-title"` to the `<h2>`)

### A2. [CRITICAL] No focus trap in ServerSettings modal

**File**: `ServerSettings.tsx`
**Issue**: Users can Tab out of the modal into the background content. There is no focus trap implementation, no Escape key handler, and no focus management on open/close. This is a WCAG 2.1 Level A failure (2.1.2 No Keyboard Trap is about not trapping, but 2.4.3 Focus Order requires logical focus management for modals).
**Recommendation**:

- Trap focus within the modal (cycle first/last focusable elements)
- Add `onKeyDown` handler for Escape to call `handleClose`
- On open, focus the first interactive element (the "Overview" tab)
- On close, return focus to the element that triggered the modal

### A3. [HIGH] ScreenShareModal missing dialog ARIA attributes

**File**: `ScreenShareModal.tsx:74`
**Issue**: Same as A1 -- the modal `<div>` has no `role="dialog"`, `aria-modal`, or `aria-labelledby`. The close button does have `aria-label="Close"`, which is good.
**Recommendation**: Add `role="dialog"`, `aria-modal="true"`, `aria-labelledby` to `.modal` div.

### A4. [HIGH] No Escape key handling on ScreenShareModal

**File**: `ScreenShareModal.tsx`
**Issue**: Users cannot press Escape to dismiss the modal. Only the backdrop click and explicit Cancel/Close button work.
**Recommendation**: Add `onKeyDown` handler on the backdrop or modal that calls `onClose` on Escape.

### A5. [HIGH] Success/error messages not announced to screen readers

**File**: `LimitsTab.tsx:145-148`, `PlatformSettingsPage.tsx:133-136`
**Issue**: Neither the success message nor error message divs have `role="alert"` or `aria-live="polite"`. Screen reader users will not know their save succeeded or failed.
**Recommendation**:

- Error messages: add `role="alert"` (implicitly `aria-live="assertive"`)
- Success messages: add `role="status"` (implicitly `aria-live="polite"`)

### A6. [MEDIUM] Quality option buttons lack selection state for screen readers

**File**: `ScreenShareModal.tsx:98-109`
**Issue**: The quality option buttons use a CSS class (`qualitySelected`) for visual selection but have no `aria-pressed` or `aria-selected` attribute. Screen reader users cannot tell which option is selected.
**Recommendation**: Add `aria-pressed={quality === option.value}` to each quality option button. Alternatively, use radio buttons with a `<fieldset>` and `<legend>`, which is semantically more appropriate for a single-select option group.

### A7. [MEDIUM] Checkbox toggle not using proper toggle semantics

**File**: `LimitsTab.tsx:155-160`
**Issue**: The checkbox `<input type="checkbox">` is styled as a toggle switch via CSS (`accent-color` and fixed dimensions), but semantically it is a checkbox. This is acceptable but could be confusing when `role="switch"` is more appropriate for on/off toggles.
**Recommendation**: Add `role="switch"` and `aria-checked={screenShareEnabled}` to the checkbox inputs used as toggles, or leave as checkboxes if the toggle visual is purely cosmetic. Either way, the wrapping `<label>` correctly associates the text, which is good.

### A8. [MEDIUM] Number input lacks focus-visible indicator

**File**: `ServerSettings.module.css:425-428`
**Issue**: The `.numberInput:focus` removes the outline but only sets `border-color`. There is no `:focus-visible` rule with a visible ring, unlike `.selectInput` which correctly has `:focus-visible` with a `box-shadow`. This is inconsistent and harms keyboard navigation visibility.
**Recommendation**: Add to CSS:

```css
.numberInput:focus-visible {
  outline: 2px solid var(--color-interactive-default);
  outline-offset: 2px;
}
```

### A9. [LOW] Admin sidebar nav items are buttons but look like links

**File**: `AdminLayout.tsx:42-51`
**Issue**: The nav items use `<button>` elements for navigation, which is correct for click handling but semantically less appropriate than `<a>` or `<NavLink>` for route navigation. Screen readers announce these as "button" rather than "link", which may confuse users expecting navigation behavior.
**Recommendation**: Consider using React Router's `<NavLink>` or `<Link>` components instead of `<button>` for route-based navigation. This provides correct semantic meaning and also enables right-click "Open in new tab" behavior.

---

## 2. Usability Issues

### U1. [HIGH] No way to reset/cancel changes on LimitsTab

**File**: `LimitsTab.tsx`
**Issue**: The LimitsTab has a "Save Settings" button that only appears when there are changes, but there is no "Cancel" or "Reset" button to revert unsaved changes. If a user modifies a toggle and then switches to another tab and back, their unsaved state persists in local state. The only way to discard changes is to close and reopen the entire modal.
**Recommendation**: Either add a "Reset" or "Discard" action next to the save button, or re-fetch/reset form state when switching away from and back to the Limits tab. The AgentsTab has the same pattern (save only, no cancel), so this is a systemic issue -- but worth addressing for both.

### U2. [HIGH] Loading state is visually weak

**File**: `LimitsTab.tsx:136-141`
**Issue**: The loading state is just a `<p>` with the text "Loading..." styled as an `emptyHint` (small, muted text). This is very easy to miss and provides no visual indication that data is being fetched. Compare with `PlatformSettingsPage.tsx:124-129` which uses a proper spinner animation -- this is inconsistent.
**Recommendation**: Use a spinner or skeleton loading state consistent with PlatformSettingsPage. The design system provides `skeletonPulse` and `spinner` keyframe animations that should be used here.

### U3. [MEDIUM] Save button appears/disappears abruptly

**File**: `LimitsTab.tsx:230-239`
**Issue**: The save button is conditionally rendered (`{hasChanges && ...}`), meaning it pops in and out of the DOM without any transition. This causes layout shift and can be jarring. The PlatformSettingsPage always shows the button but disables it, which is a better pattern.
**Recommendation**: Always render the save button but disable it when there are no changes (matching PlatformSettingsPage). Use `disabled={saving || !hasChanges}` and keep the button permanently visible to avoid layout shift.

### U4. [MEDIUM] No description or help text for "Maximum quality" setting

**File**: `LimitsTab.tsx:167-171`
**Issue**: The label "Maximum quality" is terse. Users may not understand what this caps or how it interacts with user preferences. Compare with PlatformSettingsPage which has a descriptive paragraph: "Set the platform-wide maximum screen share quality. Servers cannot exceed this limit."
**Recommendation**: Add a brief description under each section heading or under each field explaining the effect. For example: "Users in this server will not be able to screen share above this quality level."

### U5. [MEDIUM] Relationship between platform and server settings not shown

**File**: `LimitsTab.tsx`, `PlatformSettingsPage.tsx`
**Issue**: When a platform admin sets a cap (e.g., max 1080p30), a server owner on the Limits tab has no visibility into the platform limit. They could set their server to "No limit" thinking there's no restriction, when in fact the platform still caps it. The two settings pages exist in isolation.
**Recommendation**: On the LimitsTab, display the effective platform limit as context. For example: "Platform maximum: 1080p 30fps" shown as a muted note near the quality selector. This helps server owners understand the constraint hierarchy.

### U6. [MEDIUM] File size input allows non-integer values via keyboard

**File**: `LimitsTab.tsx:218-224`, `PlatformSettingsPage.tsx:186-196`
**Issue**: While `step={1}` prevents spinner increment from producing decimals, users can still type "10.5" or "abc" via keyboard. The `onChange` handler uses `Number(e.target.value)` which handles NaN poorly (returns `NaN`, clamped to `1` via `Math.max`). However, an intermediate empty string state is lost because `Math.max(1, NaN)` returns `NaN` in some engines.
**Recommendation**: Validate on blur rather than on every keystroke, or use `parseInt` instead of `Number` and handle the empty-string case explicitly to allow the user to clear the field while typing.

### U7. [LOW] "Settings saved." message is very brief

**File**: `LimitsTab.tsx:126`
**Issue**: The success message "Settings saved." auto-dismisses after 3 seconds. For users who are not looking at the screen at the moment of save, they may miss it entirely. It also provides no detail about what was saved.
**Recommendation**: Extend the timeout to 5 seconds (matching PlatformSettingsPage's 4 seconds would also be fine), and consider adding a subtle entry animation (e.g., `fadeIn` or `slideInFromTop`) to draw attention.

---

## 3. Design System Violations

### D1. [MEDIUM] Hardcoded `rgba(28, 173, 179, ...)` values throughout Admin.module.css

**File**: `Admin.module.css:159, 244, 295, 336, 378, 482, 513, 561, 706`
**Issue**: Multiple uses of the hardcoded teal color `rgba(28, 173, 179, ...)` instead of using design tokens with alpha. This is explicitly listed as a forbidden pattern.
**Locations**:

- Line 159: `.statCard` gradient background
- Line 244: `.tableRow:hover` background
- Line 295: `.badge.primary` background
- Line 336: `.formInput:focus` box-shadow
- Line 378: `.button.secondary:hover` background
- Line 482: `.formTextarea:focus` box-shadow
- Line 561: `.spinner` border color
- Line 706: `.formSelect:focus` box-shadow
  **Recommendation**: Use `rgba(var(--color-primary-500-rgb), 0.05)` (or appropriate alpha) for all of these. The design system provides `-rgb` suffixed tokens for this purpose.

### D2. [MEDIUM] Hardcoded `color: white` in Admin buttons

**File**: `Admin.module.css:363, 383`
**Issue**: `.button.primary` and `.button.danger` use `color: white` instead of `var(--color-text-inverse)`.
**Recommendation**: Replace `color: white` with `var(--color-text-inverse)`.

### D3. [LOW] Hardcoded pixel font sizes in Admin.module.css

**File**: `Admin.module.css:62, 84, 123, 177, 189, 229, 253, 259, 320, 329, 354, 435, 452, 454, 580, 698`
**Issue**: Numerous uses of hardcoded `font-size: 12px`, `13px`, `14px`, `18px`, `20px`, `32px` instead of design system typography tokens (`var(--text-xs)`, `var(--text-sm)`, etc.). The ServerSettings.module.css correctly uses tokens throughout -- this is an existing Admin.module.css issue that was not introduced by F053, but the new settings styles added here perpetuate the pattern.
**Recommendation**: Replace all hardcoded font sizes with the appropriate `var(--text-*)` tokens. For reference: 12px ~ `var(--text-xs)`, 13px ~ `var(--text-sm)`, 14px ~ `var(--text-sm)`, 18px ~ `var(--text-lg)`, 20px ~ `var(--text-xl)`, 32px ~ `var(--text-3xl)`.

### D4. [LOW] Hardcoded `font-weight` values in Admin.module.css

**File**: `Admin.module.css:63, 94, 109, 135, 179, 189, 227, 275, 354, 536`
**Issue**: Uses `font-weight: 500`, `600`, `700` instead of `var(--font-medium)`, `var(--font-semibold)`, `var(--font-bold)`.
**Recommendation**: Replace with design system weight tokens.

### D5. [COSMETIC] Hardcoded `z-index: 1000` in ScreenShareModal and Admin modal

**File**: `ScreenShareModal.module.css:6`, `Admin.module.css:409`
**Issue**: Both modals use hardcoded `z-index: 1000`. The ServerSettings modal uses `var(--z-modal)` from the design system. These should be consistent.
**Recommendation**: Replace `z-index: 1000` with `var(--z-modal)` in both files.

### D6. [COSMETIC] Hardcoded overlay color in ScreenShareModal

**File**: `ScreenShareModal.module.css:4`
**Issue**: Uses `background-color: rgba(0, 0, 0, 0.7)` while ServerSettings uses `var(--color-overlay-default)`. Same issue in `Admin.module.css:406`.
**Recommendation**: Use `var(--color-overlay-default)` for consistency.

---

## 4. Interaction Design Issues

### I1. [MEDIUM] VoiceControls fetches settings on every screen share click

**File**: `VoiceControls.tsx:46-58`
**Issue**: Every time the user clicks the screen share button, it makes a fetch request to get server settings before showing the modal. If the user opens/closes the modal multiple times, this creates unnecessary network traffic. There is also no loading indicator while the fetch is in progress -- the modal just appears after the fetch completes, creating a perceptible delay.
**Recommendation**: Either cache the server settings (fetch once and invalidate on WebSocket setting change events) or show the modal immediately with a loading state while the settings are being fetched. The current approach creates a "dead click" feeling where nothing happens for hundreds of milliseconds after clicking.

### I2. [MEDIUM] Screen share disabled state not reflected in LimitsTab quality dropdown

**File**: `LimitsTab.tsx:163-187`
**Issue**: When screen sharing is disabled via the toggle, the quality dropdown is correctly disabled. However, the value in the dropdown is preserved. If a user disables screen sharing and saves, the `maxScreenShareQuality` is still sent in the PATCH body. While the backend likely ignores this, it creates a confusing mental model.
**Recommendation**: When screen sharing is disabled, either visually hide the quality row entirely (with a smooth collapse transition) or display it in a clearly deemphasized way with text like "Screen sharing is disabled for this server."

### I3. [MEDIUM] Tab navigation has no keyboard support

**File**: `ServerSettings.tsx:118-156`
**Issue**: The tab buttons are individually focusable (good), but there is no arrow key navigation between tabs. The WAI-ARIA tabs pattern recommends that Left/Right arrow keys should move focus between tabs, and Enter/Space should activate the focused tab.
**Recommendation**: Implement the ARIA tabs pattern:

- Add `role="tablist"` to the tab container
- Add `role="tab"` to each tab button
- Add `aria-selected="true/false"` to each tab
- Add `role="tabpanel"` and `aria-labelledby` to the content area
- Add arrow key navigation between tabs
- Use `tabIndex={activeTab === tabId ? 0 : -1}` so only the active tab is in the tab order

---

## 5. ScreenShareModal Quality Filtering

### S1. [LOW] Quality options list could feel abruptly short

**File**: `ScreenShareModal.tsx:36-42`
**Issue**: When `maxQuality` is set to `720p30`, only a single option appears in the list. This is functionally correct but visually sparse -- the modal shows a labeled section with just one selectable card. The user might wonder if something is broken.
**Recommendation**: When only one option remains, consider either auto-selecting it and showing a simplified UI ("Quality: 720p 30fps (limited by server)"), or showing all options with the restricted ones grayed out and labeled "Not available" so the user understands what's being capped.

### S2. [LOW] "Quality limited by server settings" note doesn't distinguish server vs platform limits

**File**: `ScreenShareModal.tsx:91-95`
**Issue**: The note says "Quality limited by server settings" but the actual limit could come from the platform level. The user has no way to know if the restriction is from their server owner or from the platform admin.
**Recommendation**: If the effective limit came from the platform (which would require the API to indicate the source), display "Quality limited by platform settings" instead. If the API doesn't expose this distinction, the current generic message is acceptable but could say "Quality capped to [level]" for clarity.

---

## 6. Edge Cases & Error States

### E1. [MEDIUM] No handling for 403/permission-denied on LimitsTab

**File**: `LimitsTab.tsx:55-80`
**Issue**: If the user somehow reaches the Limits tab without being a server owner (e.g., via a stale URL or a permission change while the modal is open), the fetch to `/api/v1/servers/:id/settings` may return 403. The current error handling shows a generic "Failed to load settings" message. It should provide a more specific message.
**Recommendation**: Check the response status code. If 403, show "You don't have permission to view these settings." and optionally navigate back to the Overview tab.

### E2. [MEDIUM] Server deletion while settings modal is open

**File**: `ServerSettings.tsx`
**Issue**: If the server is deleted (e.g., by another admin in a different session) while the modal is open, `currentServer` in the store could become null. The component guards with `if (!isOpen || !currentServer) return null`, which causes the modal to abruptly disappear. This is correct behavior but provides no feedback.
**Recommendation**: This is a general edge case that is acceptable for now. If it becomes a reported issue, consider showing a brief "This server has been deleted" message before auto-closing.

---

## 7. Information Architecture

### IA1. [MEDIUM] "Limits" tab name may lack clarity

**File**: `ServerSettings.tsx:150`
**Issue**: The tab is labeled "Limits" which communicates restriction but not configuration. Users might expect to find rate limits, member caps, or channel limits. The actual content is feature toggles (screen share, file uploads) with quality/size caps.
**Recommendation**: Consider renaming to "Features" or "Media" since the tab currently controls screen sharing and file upload features. "Features" clearly communicates that these are feature-level toggles with associated constraints. "Limits" works if more limit-type settings are planned (channel count limits, message length limits, etc.).

### IA2. [LOW] Admin "Settings" nav position

**File**: `AdminLayout.tsx:25`
**Issue**: "Settings" is the last item in the admin sidebar, which is a standard placement. However, it uses a generic gear emoji icon like all other nav items use emoji icons. This is fine for the current design but will need to be addressed when the admin UI matures.
**Recommendation**: No change needed now. When the admin UI gets a proper icon system, ensure Settings gets a distinct, recognizable icon.

---

## Design Consistency Assessment

### What aligns well with the design system

- **LimitsTab structure**: Correctly mirrors AgentsTab with `sectionHeading`, `settingsSection`, `toggleRow`, `fieldRow`, and `saveButton` classes. The visual rhythm is consistent.
- **PlatformSettingsPage layout**: Uses `settingsCard` pattern with title + description + form, which is clean and readable. The card-based layout provides good visual grouping.
- **Token usage in ServerSettings.module.css**: The F053 additions (`.selectInput`, `.fieldRowDisabled`, `.successMessage`, `.numberInput:disabled`) all correctly use design system tokens for colors, spacing, border-radius, and typography.
- **ScreenShareModal quality cards**: The selection UX with bordered cards and `color-mix` for the selected state is distinctive and consistent with the dark theme.
- **Disabled state opacity**: Both files consistently use `opacity: 0.4-0.5` for disabled states, which provides adequate visual distinction.

### What deviates

- **Admin.module.css is a legacy concern**: The Admin stylesheet predates full design system adoption and contains ~30+ hardcoded values that should be tokenized. F053's additions to this file (`.settingsPage` through `.formSelect`) correctly use tokens, but the surrounding styles do not.
- **ScreenShareModal.module.css overlay**: Uses hardcoded `rgba(0,0,0,0.7)` instead of `var(--color-overlay-default)`.
- **Inconsistent loading patterns**: LimitsTab uses plain text, PlatformSettingsPage uses spinner. These should be unified.

---

## Prioritized Recommendations

### Immediate (before release)

1. **A1 + A2**: Add ARIA dialog semantics and focus trap to ServerSettings modal
2. **A3 + A4**: Add ARIA dialog semantics and Escape key handler to ScreenShareModal
3. **A5**: Add `role="alert"` / `role="status"` to error/success messages

### High Priority (next sprint)

4. **U2**: Replace plain text loading with spinner in LimitsTab
5. **U3**: Always show save button, disable when no changes
6. **I1**: Add loading indicator or cache for VoiceControls settings fetch
7. **A8**: Add `:focus-visible` to `.numberInput`
8. **U4**: Add descriptive help text to LimitsTab settings

### Medium Priority (design debt)

9. **D1**: Replace all hardcoded rgba teal values in Admin.module.css
10. **D2**: Replace `color: white` with `var(--color-text-inverse)`
11. **D5 + D6**: Standardize z-index and overlay color tokens
12. **I3**: Implement proper ARIA tabs pattern
13. **U5**: Show platform limits as context on LimitsTab
14. **IA1**: Evaluate renaming "Limits" tab to "Features" or "Media"

### Low Priority (polish)

15. **D3 + D4**: Tokenize hardcoded font sizes and weights in Admin.module.css
16. **S1**: Improve single-option quality list UX
17. **A6**: Add `aria-pressed` to quality option buttons
18. **U7**: Extend success message timeout and add animation
19. **A9**: Consider `<NavLink>` for admin sidebar navigation

---

## Summary Table

| ID  | Severity | Category      | Summary                                        |
| --- | -------- | ------------- | ---------------------------------------------- |
| A1  | Critical | Accessibility | Modal lacks role="dialog" and ARIA attributes  |
| A2  | Critical | Accessibility | No focus trap or Escape key in settings modal  |
| A3  | High     | Accessibility | ScreenShareModal missing dialog ARIA           |
| A4  | High     | Accessibility | No Escape key handling on ScreenShareModal     |
| A5  | High     | Accessibility | Messages not announced to screen readers       |
| U1  | High     | Usability     | No cancel/reset for unsaved LimitsTab changes  |
| U2  | High     | Usability     | Loading state inconsistent with other pages    |
| A6  | Medium   | Accessibility | Quality buttons lack selection state for SR    |
| A7  | Medium   | Accessibility | Checkbox toggle semantics                      |
| A8  | Medium   | Accessibility | Number input missing focus-visible ring        |
| U3  | Medium   | Usability     | Save button layout shift on appear/disappear   |
| U4  | Medium   | Usability     | No help text for quality/size settings         |
| U5  | Medium   | Usability     | Platform limits not visible to server owners   |
| U6  | Medium   | Usability     | Number input allows non-integer keyboard entry |
| D1  | Medium   | Design System | Hardcoded rgba teal values (9 occurrences)     |
| D2  | Medium   | Design System | Hardcoded `color: white`                       |
| I1  | Medium   | Interaction   | Settings fetched on every screen share click   |
| I2  | Medium   | Interaction   | Quality saved even when screen share disabled  |
| I3  | Medium   | Interaction   | Tab navigation lacks keyboard arrow keys       |
| E1  | Medium   | Edge Case     | No specific handling for 403 on LimitsTab      |
| IA1 | Medium   | Info Arch     | "Limits" tab name may lack clarity             |
| U7  | Low      | Usability     | Success message brief and lacks animation      |
| S1  | Low      | Interaction   | Single quality option feels sparse             |
| S2  | Low      | Interaction   | Limit note doesn't distinguish source          |
| A9  | Low      | Accessibility | Button vs link semantics for admin nav         |
| D3  | Low      | Design System | Hardcoded pixel font sizes in Admin CSS        |
| D4  | Low      | Design System | Hardcoded font-weight values in Admin CSS      |
| IA2 | Low      | Info Arch     | Admin Settings icon is emoji (acceptable now)  |
| D5  | Cosmetic | Design System | Hardcoded z-index: 1000 vs token               |
| D6  | Cosmetic | Design System | Hardcoded overlay rgba vs token                |
| E2  | Cosmetic | Edge Case     | Server deletion while modal open               |
