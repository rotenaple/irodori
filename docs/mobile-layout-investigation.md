# Investigation: mobile layout and scrolling

Screenshots from the device showed the root problem clearly: the mobile layout was a single long
document — settings and group cards first, Apply button after them, and the image workspace last.
Checking a slider's effect on the image meant scrolling several screens down and back up.

Measured before the fix (393×851 viewport): `main` had a page scroll of several thousand pixels;
the image workspace started *below* the group cards and Apply button.

## Changes

- [App.tsx](/root/irodori/App.tsx) — a first attempt pinned a 48vh image above the controls, but that
  left both panes too short to read. Mobile now uses **full-height tabs**: **Edit** shows the control
  panel with its own scroll and pinned Undo/Redo/Apply; **Preview** shows the image workspace with
  its own Apply/Download bar. Each pane gets the whole viewport height, so nothing is a sliver.
  Desktop keeps the original two-column order and sizes.
- [ColorGroupCard.tsx](/root/irodori/components/ColorGroupCard.tsx) — detected-part chips are capped
  at 6 per group with a "Show N more parts" toggle. The screenshots showed 20–25 chips and
  "See All (2490 more)" per card, which dominated the scroll.
- [ControlPanel.tsx](/root/irodori/components/ControlPanel.tsx) — noise/edge/transparency/pixel-art
  sliders are behind a mobile-only **Fine tuning** disclosure (always visible on desktop).
- [ImageWorkspace.tsx](/root/irodori/components/ImageWorkspace.tsx) — the Parts toolbar uses tighter
  spacing and hides the inline hint text on mobile, giving more height to the image. Manual
  correction tools stay collapsed behind **Correct**.

Two follow-up regressions were found and fixed in the same area:

- **Lag** (~700 ms per tab switch): `mobileTab` lived in App state, so every switch re-rendered the
  whole control tree. Tabs are now pure CSS — hidden radios plus sibling selectors in
  [index.css](/root/irodori/index.css) — so switching only changes visibility. Both panes stay
  mounted (verified by node identity in the E2E test). Average switch time fell to ~89 ms.
  Part thumbnails also share one downscaled decoded image instead of each decoding the full source.
- **Broken scrolling**: the CSS-only rewrite dropped the `flex` class from both panes, so the inner
  scroll container grew to 2 384 px instead of fitting the 656 px pane and its content overflowed
  the viewport. Restoring `flex` makes the 656 px container scroll internally (Apply reachable at
  the bottom). The E2E test now asserts `scrollHeight > clientHeight` and that Apply lands inside
  the viewport after scrolling to the bottom.

Measured after the fix on the same viewport:

```text
Edit pane height:    ~750px (full viewport minus header/tabs)
Preview pane height: ~750px
main page scroll:    0px
Apply: visible in both tabs
```

## Test

[tests/e2e/mobile-layout.spec.ts](/root/irodori/tests/e2e/mobile-layout.spec.ts) runs at 393×851 with
touch and asserts both panes exceed 600px, switching tabs works, Apply is reachable in Preview, the
page itself does not scroll, and fine-tuning starts collapsed.
