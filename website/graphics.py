"""Inline SVG graphics for the Flairbary site. Palette: lagoon aqua, deep sea, sand, mango, examiner's red pen."""

SEA = "#08313f"
LAGOON = "#1cc6d8"
INK = "#077b90"
SHALLOW = "#c9f1f5"
SAND = "#f5ead6"
MANGO = "#ffb21e"
RED = "#de3b3b"

LOGO = f"""<svg viewBox="0 0 32 32" aria-hidden="true"><path d="M16 2C16 2 5 14 5 20.5A11 11 0 0 0 27 20.5C27 14 16 2 16 2Z" fill="{LAGOON}"/>
<path d="M10.5 20l4 4 7.5-9" fill="none" stroke="{SEA}" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/></svg>"""

WAVE = """<svg class="wave-top" viewBox="0 0 1440 60" preserveAspectRatio="none" aria-hidden="true">
<path d="M0 60V30C120 8 240 0 360 14s240 40 360 36 240-38 360-40 240 18 360 30v20Z" fill="currentColor"/></svg>"""

WA_ICON = """<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M12 2a10 10 0 0 0-8.6 15.1L2 22l5-1.3A10 10 0 1 0 12 2Zm0 18.2a8.2 8.2 0 0 1-4.2-1.2l-.3-.2-3 .8.8-2.9-.2-.3A8.2 8.2 0 1 1 12 20.2Zm4.5-6.1c-.2-.1-1.5-.7-1.7-.8s-.4-.1-.6.1-.7.8-.8 1-.3.2-.5.1a6.7 6.7 0 0 1-3.3-2.9c-.2-.4.3-.4.8-1.3.1-.2 0-.3 0-.4l-.8-1.8c-.2-.5-.4-.4-.6-.4h-.5a1 1 0 0 0-.7.3 3 3 0 0 0-.9 2.2 5.2 5.2 0 0 0 1.1 2.8 12 12 0 0 0 4.6 4c1.7.7 2.4.8 3.2.7a2.8 2.8 0 0 0 1.8-1.3 2.3 2.3 0 0 0 .2-1.3c-.1-.1-.2-.2-.4-.3Z"/></svg>"""


def tick(x: int, y: int) -> str:
    return f"""<svg class="tick" style="left:{x}px;top:{y}px" viewBox="0 0 46 40" aria-hidden="true">
<path d="M4 22 L16 34 L42 4" fill="none" stroke="{RED}" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"/></svg>"""


SCORE = f"""<svg class="score" viewBox="0 0 104 104" aria-hidden="true">
<circle cx="52" cy="52" r="44" fill="#fff" stroke="{RED}" stroke-width="4" stroke-dasharray="6 2"/>
<text x="52" y="50" text-anchor="middle" font-size="34" fill="{RED}" font-weight="700">18</text>
<line x1="28" y1="58" x2="76" y2="58" stroke="{RED}" stroke-width="3"/>
<text x="52" y="84" text-anchor="middle" font-size="26" fill="{RED}">20</text></svg>"""

# Journey art ---------------------------------------------------------------

PHOTO = f"""<svg viewBox="0 0 320 280" width="320" aria-hidden="true">
<rect x="70" y="40" width="160" height="210" rx="6" fill="#fffefa" stroke="#cfe6ee" stroke-width="2"/>
<g stroke="#9cc3cf" stroke-width="3" stroke-linecap="round">
<path d="M92 80h110M92 104h90M92 128h116M92 152h70M92 176h104M92 200h80"/></g>
<rect x="150" y="110" width="130" height="150" rx="22" fill="{SEA}" transform="rotate(8 215 185)"/>
<rect x="160" y="122" width="110" height="112" rx="10" fill="{SHALLOW}" transform="rotate(8 215 185)"/>
<circle cx="214" cy="178" r="26" fill="none" stroke="{INK}" stroke-width="5" transform="rotate(8 215 185)"/>
<circle cx="214" cy="178" r="9" fill="{LAGOON}" transform="rotate(8 215 185)"/>
<g class="float-y"><circle cx="270" cy="70" r="20" fill="{MANGO}"/><path d="M262 70l6 6 10-12" stroke="{SEA}" stroke-width="3" fill="none" stroke-linecap="round"/></g>
</svg>"""

READ_TWICE = f"""<svg viewBox="0 0 320 280" width="320" aria-hidden="true">
<rect x="20" y="40" width="130" height="190" rx="6" fill="#fffefa" stroke="#cfe6ee" stroke-width="2"/>
<rect x="170" y="40" width="130" height="190" rx="6" fill="#fffefa" stroke="#cfe6ee" stroke-width="2"/>
<g font-family="Caveat, cursive" font-size="22" fill="#24405a">
<text x="34" y="84">x = 4</text><text x="34" y="120">area = 24</text><text x="34" y="156">photosynthesis</text>
<text x="184" y="84">x = 4</text><text x="184" y="120">area = 24</text><text x="184" y="156">photosynthesis</text></g>
<g fill="{LAGOON}" opacity=".25"><rect x="30" y="66" width="110" height="26" rx="4"/><rect x="180" y="66" width="110" height="26" rx="4"/>
<rect x="30" y="102" width="110" height="26" rx="4"/><rect x="180" y="102" width="110" height="26" rx="4"/></g>
<rect x="30" y="138" width="110" height="26" rx="4" fill="{MANGO}" opacity=".35"/><rect x="180" y="138" width="110" height="26" rx="4" fill="{MANGO}" opacity=".35"/>
<circle cx="160" cy="250" r="22" fill="{SEA}"/><path d="M150 250l7 7 13-14" stroke="{LAGOON}" stroke-width="4" fill="none" stroke-linecap="round"/>
</svg>"""

MARKED = f"""<svg viewBox="0 0 320 280" width="320" class="stroke-draw" aria-hidden="true">
<rect x="60" y="20" width="200" height="246" rx="6" fill="#fffefa" stroke="#cfe6ee" stroke-width="2"/>
<path d="M92 20v246" stroke="{RED}" stroke-opacity=".35" stroke-width="2"/>
<g font-family="Caveat, cursive" font-size="21" fill="#24405a"><text x="100" y="64">Q1. 3x + 2 = 14</text><text x="100" y="92">x = 4</text>
<text x="100" y="140">Q2. Area = l × b</text><text x="100" y="168">= 6 × 4 = 24</text><text x="100" y="214">Q3. Plants make food</text></g>
<path d="M200 74 l10 12 l24 -28" fill="none" stroke="{RED}" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"/>
<path d="M200 152 l10 12 l24 -28" fill="none" stroke="{RED}" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"/>
<path d="M232 204 q14 -14 24 0" fill="none" stroke="{RED}" stroke-width="3" stroke-linecap="round"/>
<text x="196" y="246" font-family="Caveat, cursive" font-size="20" fill="{RED}">½ — add 'sunlight'</text>
</svg>"""

REPORT_ART = f"""<svg viewBox="0 0 320 280" width="320" aria-hidden="true">
<rect x="40" y="18" width="200" height="250" rx="26" fill="{SEA}"/><rect x="52" y="34" width="176" height="218" rx="14" fill="#e7f3f1"/>
<rect x="62" y="48" width="140" height="62" rx="10" fill="#fff"/><rect x="72" y="60" width="90" height="8" rx="4" fill="{SEA}"/>
<rect x="72" y="76" width="118" height="6" rx="3" fill="#9cc3cf"/><rect x="72" y="90" width="100" height="6" rx="3" fill="#9cc3cf"/>
<rect x="62" y="120" width="150" height="40" rx="10" fill="#fff"/><circle cx="80" cy="140" r="10" fill="{INK}"/>
<g fill="{INK}"><rect x="98" y="132" width="3" height="16" rx="1"/><rect x="105" y="128" width="3" height="24" rx="1"/><rect x="112" y="134" width="3" height="12" rx="1"/>
<rect x="119" y="130" width="3" height="20" rx="1"/><rect x="126" y="135" width="3" height="10" rx="1"/><rect x="133" y="129" width="3" height="22" rx="1"/>
<rect x="140" y="133" width="3" height="14" rx="1"/><rect x="147" y="131" width="3" height="18" rx="1"/><rect x="154" y="135" width="3" height="10" rx="1"/></g>
<rect x="62" y="170" width="150" height="70" rx="10" fill="#fff"/>
<polyline points="74,228 100,214 126,218 152,198 178,190 200,178" fill="none" stroke="{LAGOON}" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"/>
<circle cx="200" cy="178" r="5" fill="{MANGO}"/>
<g class="float-y"><rect x="220" y="150" width="86" height="56" rx="8" fill="{MANGO}" transform="rotate(6 263 178)"/>
<text x="230" y="176" font-family="Caveat, cursive" font-size="17" fill="{SEA}" transform="rotate(6 263 178)">Practise:</text>
<text x="230" y="196" font-family="Caveat, cursive" font-size="17" fill="{SEA}" transform="rotate(6 263 178)">fractions</text></g>
</svg>"""

# Door icons ------------------------------------------------------------------

ICON_PARENT = f"""<svg class="icon" viewBox="0 0 84 84" aria-hidden="true"><circle cx="42" cy="42" r="40" fill="{SHALLOW}"/>
<circle cx="32" cy="30" r="9" fill="{SEA}"/><path d="M16 62c0-10 7-17 16-17s16 7 16 17Z" fill="{SEA}"/>
<circle cx="55" cy="38" r="7" fill="{INK}"/><path d="M43 64c0-8 5-13 12-13s12 5 12 13Z" fill="{INK}"/></svg>"""

ICON_TEACHER = f"""<svg class="icon" viewBox="0 0 84 84" aria-hidden="true"><circle cx="42" cy="42" r="40" fill="#ffefc9"/>
<rect x="16" y="22" width="52" height="36" rx="4" fill="{SEA}"/><path d="M24 34h20M24 42h30M24 50h14" stroke="#fff" stroke-width="3" stroke-linecap="round"/>
<path d="M52 46l4 4 8-10" stroke="{RED}" stroke-width="3.5" fill="none" stroke-linecap="round"/><path d="M34 58l-6 10M50 58l6 10" stroke="{SEA}" stroke-width="3"/></svg>"""

ICON_SCHOOL = f"""<svg class="icon" viewBox="0 0 84 84" aria-hidden="true"><circle cx="42" cy="42" r="40" fill="rgba(255,255,255,.12)"/>
<path d="M42 14 66 28H18Z" fill="{LAGOON}"/><rect x="20" y="30" width="44" height="30" fill="#e7f8fa"/>
<g fill="{SEA}"><rect x="26" y="36" width="8" height="8"/><rect x="38" y="36" width="8" height="8"/><rect x="50" y="36" width="8" height="8"/><rect x="38" y="48" width="8" height="12"/></g>
<rect x="14" y="60" width="56" height="5" fill="{MANGO}"/></svg>"""

# Feature icons for the plan drawer (small, 26px) -----------------------------


def fi(body: str) -> str:
    return f'<svg viewBox="0 0 26 26" fill="none" stroke="{INK}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">{body}</svg>'


F_CHECK = fi('<rect x="5" y="3" width="16" height="20" rx="2"/><path d="M9 13l3 3 6-7" stroke="#de3b3b"/>')
F_CLOCK = fi('<circle cx="13" cy="13" r="9"/><path d="M13 8v5l3 2"/>')
F_REPORT = fi('<rect x="4" y="4" width="18" height="18" rx="3"/><path d="M8 10h10M8 14h10M8 18h6"/>')
F_VOICE = fi('<rect x="10" y="3" width="6" height="12" rx="3"/><path d="M6 12a7 7 0 0 0 14 0M13 19v4"/>')
F_CHAT = fi('<path d="M4 6h18v11H11l-5 4v-4H4Z"/><path d="M9 11h8"/>')
F_PRACTICE = fi('<path d="M5 21l3-1 11-11-2-2L6 18Z"/><path d="M15 7l2 2"/>')
F_GRAPH = fi('<path d="M4 21h18"/><path d="M6 17l5-5 4 3 6-7"/>')
F_TARGET = fi('<circle cx="13" cy="13" r="9"/><circle cx="13" cy="13" r="4"/>')
F_BOX = fi('<path d="M4 8l9-4 9 4v10l-9 4-9-4Z"/><path d="M4 8l9 4 9-4M13 12v10"/>')
F_UPLOAD = fi('<path d="M13 17V5M8 10l5-5 5 5"/><path d="M5 17v4h16v-4"/>')
F_GIFT = fi('<rect x="4" y="10" width="18" height="12" rx="2"/><path d="M13 10v12M4 14h18M13 10c-3-6-8-2-4 0M13 10c3-6 8-2 4 0"/>')
F_TWO = fi('<circle cx="9" cy="9" r="3"/><circle cx="17" cy="9" r="3"/><path d="M3 20c0-4 3-6 6-6s6 2 6 6M13 20c0-4 2-6 4-6s5 2 5 6"/>')
