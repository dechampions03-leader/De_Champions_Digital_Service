#!/usr/bin/env python3
"""Guard the three approved DCDS mobile experience behaviours.

This is a regression contract, not a visual redesign. It deliberately checks
that future edits preserve the iPhone/Android showcase motion, the exact mobile
hero-action layout, and the collision-aware speaker fade.
"""
from __future__ import annotations

import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]


def read(relative_path: str) -> str:
    path = ROOT / relative_path
    if not path.is_file():
        raise AssertionError(f"Required protected file is missing: {relative_path}")
    return path.read_text(encoding="utf-8")


def require(condition: bool, message: str) -> None:
    if not condition:
        raise AssertionError(message)


def extract_element_script(html: str, element_id: str) -> str:
    opening = f'<script id="{element_id}">'
    start = html.find(opening)
    require(start >= 0, f"Missing inline script: {element_id}")
    start += len(opening)
    end = html.find("</script>", start)
    require(end >= 0, f"Unclosed inline script: {element_id}")
    return html[start:end]


def validate_showcase_motion() -> None:
    html = read("index.html")
    script = extract_element_script(html, "dcds-showcase-two-lane-marquee")

    require(
        re.search(
            r'laneDefinitions\s*=\s*\[\s*'
            r'\{\s*direction\s*:\s*"left"',
            script,
        ) is not None,
        "Showcase lane 1 must keep moving LEFT.",
    )
    require(
        re.search(
            r'\{\s*direction\s*:\s*"right"',
            script,
        ) is not None,
        "Showcase lane 2 must keep moving RIGHT.",
    )
    require(
        "prefersReducedMotion?0.006:0.014" in script,
        "Reduced-motion users must get slower showcase motion, not a disabled marquee.",
    )
    require(
        "if(!document.hidden&&!viewerOpen&&elapsed>0)" in script,
        "Showcase animation must continue when the page is visible and the viewer is closed.",
    )
    require(
        "!reducedMotion" not in script and "!prefersReducedMotion" not in script,
        "Do not gate the animation loop off for iOS Reduce Motion settings.",
    )
    require(
        "requestAnimationFrame(animate)" in script,
        "Showcase animation frame loop must remain active.",
    )
    require(
        'track.style.transform="translate3d("+lane._dcdsOffset+"px,0,0)"' in script,
        "Automatic showcase motion must use the iOS-safe compositor transform.",
    )
    require(
        "const period=Number(lane._dcdsPeriod||0)" in script
        and "applyTrackOffset(lane)" in script,
        "Both showcase lanes must animate through the shared transform loop.",
    )
    animation_start = script.find("function animate(now)")
    animation_end = script.find("window.requestAnimationFrame(animate)", animation_start)
    animation_body = script[animation_start:animation_end]
    require(
        animation_start >= 0 and "lane.scrollLeft" not in animation_body,
        "Automatic marquee motion must not rely on iOS scrollLeft wrapping.",
    )
    print("PASS: showcase has opposite-direction transform lanes and iOS-safe reduced-motion pacing")


def validate_mobile_hero_layout() -> None:
    css = read("assets/dcds-mobile-fit.css")
    required_areas = r'"courses courses"\s*"airtime portal"\s*"community community"\s*"affiliate affiliate"'
    require(
        re.search(r"grid-template-areas\s*:\s*" + required_areas, css) is not None,
        "Mobile hero buttons must retain the approved five-row layout: "
        "Courses full width; Airtime + Student Portal; Community; Dashboard; Affiliate.",
    )

    for area in ("courses", "airtime", "portal", "community", "affiliate"):
        require(
            f"grid-area: {area} !important" in css,
            f"Mobile hero button is missing its protected grid area: {area}.",
        )

    for selector in (
        'a[href="#courses"]',
        'a[href="airtime-data.html"]',
        "#heroLogin",
        ".hero-dashboard-stack",
        'a[href="affiliate-dashboard.html"]',
    ):
        require(
            selector in css,
            f"Protected mobile hero selector is missing: {selector}.",
        )

    home_html = read("index.html")
    require(
        'class="button hero-community-link"' in home_html
        and 'class="button button-light hero-dashboard-link"' in home_html,
        "Community Connect and My Dashboard must remain grouped in the full-width mobile stack.",
    )
    require(
        ".hero-dashboard-stack > .button" in css,
        "Community and Dashboard stack children must remain full width.",
    )

    print("PASS: mobile hero actions retain the approved full-width/two-column order")


def validate_speaker_fade() -> None:
    shell = read("app-shell.html")
    sound_css = read("assets/dcds-signature-sound.css")
    sound_js = read("assets/dcds-signature-sound.js")

    require(
        "dcds-signature-sound.css" in shell and "dcds-signature-sound.js" in shell,
        "Persistent app shell must continue loading the signature sound CSS and JS.",
    )
    require(
        "function installCollisionAwareVisibility()" in sound_js,
        "Speaker collision-aware visibility controller must remain present.",
    )
    require(
        "button.classList.toggle('dcds-collision-hidden',hidden)" in sound_js,
        "Speaker controller must keep toggling its collision fade class.",
    )
    require(
        "installCollisionAwareVisibility();" in sound_js,
        "Speaker collision-aware visibility controller must be initialized.",
    )
    require(
        "#dcds-signature-sound-control.dcds-collision-hidden" in sound_css,
        "Speaker collision-hidden state must remain styled.",
    )
    require(
        "transition:opacity 3s ease" in sound_css,
        "Speaker must retain its normal fade transition.",
    )
    require(
        "transition:opacity .35s ease" in sound_css,
        "Speaker must retain a gentle fade when reduced-motion is enabled.",
    )
    print("PASS: signature speaker and collision-aware fade remain enabled")


def validate_home_mobile_styles_are_scoped() -> None:
    css = read("assets/dcds-mobile-fit.css")
    home_html = read("index.html")

    require(
        'id="home"' in home_html,
        "The homepage hero anchor #home is missing.",
    )

    unscoped_home_rules = re.findall(
        r"html[.]dcds-shell-(?:mobile|phone|small-phone)\s+"
        r"[.](?:hero(?:-[a-z0-9-]+)?|dcds-ticker-[a-z0-9-]+)",
        css,
        flags=re.IGNORECASE,
    )
    require(
        not unscoped_home_rules,
        "Homepage-only hero/ticker rules must be scoped under #home; found: "
        + ", ".join(unscoped_home_rules[:12]),
    )

    require(
        "html.dcds-shell-phone :where(.hero, .hero-panel)" not in css,
        "A generic phone rule must not override every page's hero padding.",
    )
    require(
        "html.dcds-shell-phone .panel {" not in css,
        "A generic phone rule must not override every page's panel padding.",
    )
    require(
        "html.dcds-shell-mobile #home .hero-buttons" in css
        and "html.dcds-shell-phone #home.hero h1" in css,
        "The homepage's own mobile hero and action layout must remain scoped and present.",
    )
    print("PASS: homepage mobile hero rules are restricted to #home; other pages keep their authored layouts")


def validate_community_workspace_startup_resilience() -> None:
    page = read("student-community.html")
    start = page.find("async function initializeCommunity(){")
    end = page.find("function renderRooms(){", start)
    require(
        start >= 0 and end > start,
        "Student Community workspace initialization function is missing.",
    )
    init = page[start:end]

    require(
        'communityInitStage="Community startup has not begun"' in page,
        "Community startup must record its current stage for actionable recovery.",
    )
    require(
        'access=a.data' in page and 'await initializeCommunity()' in page,
        "The approved access row must be confirmed before workspace initialization.",
    )
    require(
        'from("dcds_community_access")' not in init,
        "Community initialization must reuse the approved access row instead of issuing a duplicate access lookup.",
    )
    require(
        "if(adminCheck.error)throw adminCheck.error" not in init
        and "continuing with current permissions" in init,
        "A failed admin-role lookup must not block an approved student or grant elevated permissions.",
    )
    require(
        "Promise.allSettled(" in init,
        "Optional profile, Lounge, credential and event panels must load independently.",
    )
    require(
        'from("dcds_community_memberships")' in init
        and '.eq("user_id",user.id).eq("status","active")' in init,
        "Student room visibility must remain restricted to the learner's own active memberships.",
    )
    require(
        "Community startup stopped at:" in page,
        "A blocked workspace must identify the startup stage and preserve the retry path.",
    )
    print("PASS: approved Community access survives optional startup failures without weakening room permissions")


def main() -> int:
    checks = (
        validate_showcase_motion,
        validate_mobile_hero_layout,
        validate_speaker_fade,
        validate_home_mobile_styles_are_scoped,
        validate_community_workspace_startup_resilience,
    )
    try:
        for check in checks:
            check()
    except AssertionError as error:
        print(f"FAIL: {error}", file=sys.stderr)
        print(
            "DCDS mobile experience contract violated. Restore the protected "
            "behaviour or intentionally revise this contract with the product owner.",
            file=sys.stderr,
        )
        return 1

    print("All protected DCDS mobile experience checks passed.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
