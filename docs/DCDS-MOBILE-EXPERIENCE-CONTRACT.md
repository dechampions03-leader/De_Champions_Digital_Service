# DCDS Protected Mobile Experience Contract

**Status:** Protected baseline  
**Applies to:** DCDS public home page, persistent app shell and signature sound control  
**Change policy:** Do not redesign, remove, disable, reorder or regress these behaviours as part of unrelated upgrades.

These are product-level experience requirements. They must survive future features, framework changes, responsive redesigns, refactors, PWA updates and performance work.

## 1. Two-lane creative showcase motion

- The first showcase lane moves continuously to the **left**.
- The second showcase lane moves continuously to the **right**.
- This behaviour must work on Android and iPhone/iOS Safari.
- Automatic movement uses a shared compositor transform loop, not browser-specific `scrollLeft` wraparound; native horizontal swipe distance is folded back into the transform when the gesture ends.
- A device's reduced-motion preference may slow the motion, but must not silently disable the showcase.
- A lane may pause briefly during a real user swipe/press or while a project viewer is open. It must reliably resume.
- Do not add hover/focus-only pause behaviour that can leave a lane stuck.

## 2. Approved mobile hero-action layout

At phone widths, preserve this exact arrangement and order:

1. **Explore the Courses** — full width.
2. **Airtime & Data** and **Student Portal** — side by side.
3. **Community Connect** — full width.
4. **My Dashboard** — full width.
5. **Affiliate Program** — full width.

Keep the established DCDS purple-and-gold visual language, readable labels and usable touch targets. Desktop layout is outside this mobile-only contract and must not be altered by a mobile fix.

## 3. Signature speaker collision-aware fade

- Keep the speaker control and its existing enable/mute/resume function available.
- Keep its collision-aware behaviour: it fades out when it would cover visible content and fades back in when the space is clear.
- Do not permanently hide it, remove its controller, or disable its fade transition.
- When reduced-motion is enabled, use the approved gentle opacity transition; do not remove the fade.
- Keep the single shared player owned by the persistent app shell.

## 4. Required regression validation

Run:

```bash
python3 scripts/validate_mobile_experience_contract.py
```

The check must pass before protected mobile files are merged. It verifies the two showcase directions, iOS-safe transform-based movement and reduced-motion policy, the exact hero-button layout, and the speaker's collision-aware fade.

The GitHub Actions workflow `DCDS Protected Mobile Experience Contract` runs this validator for pull requests and pushes that touch the protected files.

## 5. Required real-device smoke test

Before publishing a material change to the home page, app shell, showcase or signature sound:

- Check both showcase lanes on an iPhone and an Android phone.
- Check the five hero-action rows at narrow phone width; confirm there is no horizontal white strip or scattered button.
- Scroll across text, cards and the fixed bottom dock; confirm the speaker fades away only when overlapping content and returns when clear.
- Confirm the speaker can still be tapped to enable/mute sound.

Automated source checks do not replace these real-device checks.

## 6. Governance

Do not modify this contract merely to make a failing check green. First determine why the protected behaviour changed and restore it. A deliberate product-owner-approved change must update this document, its automated validator, the workflow and the real-device test expectations together.

**Protected means regression-checked, not immutable:** the repository owner may intentionally approve a future product change, but unrelated maintenance must preserve these behaviours.
