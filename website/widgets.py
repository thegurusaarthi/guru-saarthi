"""Interactive sections for the marketing pages. Plain HTML; behaviour lives in site.js."""

import json


# ---------------------------------------------------------------- earn (teachers, schools)

def earn_block(kind: str) -> str:
    """Invites partners to ask about commission, without showing any rate."""
    if kind == "school":
        title = "Your school or college can earn with Flairbary"
        text = ("When parents take a paid plan, your school or college can earn a commission. "
                "For commissions, please contact us.")
        role, who = "school", "Your school"
    else:
        title = "Earn on every parent who takes a plan"
        text = ("Your class earns a commission on every parent who takes a paid plan through your link. "
                "For commissions, please contact us.")
        role, who = "tuition", "Your class"
    dots = "".join(
        f'<button class="pdot" type="button" aria-pressed="false" aria-label="Parent {i + 1}">'
        f'<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="8" r="4.2"/><path d="M4 21c0-4.4 3.6-7.5 8-7.5s8 3.1 8 7.5"/></svg></button>'
        for i in range(10))
    return f"""<div class="earn reveal" id="earn">
  <div class="earn-text"><h2>{title}</h2><p class="lead">{text}</p>
    <a class="btn sun" href="contact.html?role={role}&amp;topic=commission">For commissions, please contact us</a></div>
  <div class="earn-play">
    <p class="earn-hint">Tap the parents who take a plan</p>
    <div class="pdots">{dots}</div>
    <div class="jar" aria-live="polite"><div class="jar-fill"></div><span class="jar-label">{who}</span>
      <span class="jar-count"><b id="earn-n">0</b> parents on a plan</span></div>
  </div>
</div>"""


# ---------------------------------------------------------------- teachers: time back

def time_calc() -> str:
    return """<div class="calc reveal" id="calc">
  <div class="calc-in">
    <h2>Your evenings, back</h2>
    <p class="lead">Move the sliders to match your classes.</p>
    <label class="slide">Students you teach <b id="c-students-v">40</b>
      <input type="range" id="c-students" min="10" max="200" step="5" value="40"></label>
    <label class="slide">Tests a month <b id="c-tests-v">4</b>
      <input type="range" id="c-tests" min="1" max="12" step="1" value="4"></label>
    <p class="note">An estimate: about 3 minutes to check a 20-mark copy by hand, and about 30 seconds to scan it and look at
    anything flagged.</p>
  </div>
  <div class="calc-out" aria-live="polite">
    <p class="muted" style="margin:0"><span id="c-copies">160</span> copies a month</p>
    <div class="big"><span id="c-hours">7</span><small> hours</small></div>
    <p style="margin:0 0 14px">back every month</p>
    <div class="moons" id="c-moons" aria-hidden="true"></div>
    <p class="muted" style="margin:10px 0 0">That is about <b id="c-evenings">3</b> free evenings of 2 hours each.</p>
  </div>
</div>"""


# ---------------------------------------------------------------- teachers: scan a class

def scan_block() -> str:
    return """<div class="fblock reveal" id="scan"><div><h2>Scan a whole class in minutes</h2>
      <p class="lead">Send “scan” on WhatsApp and open the link on your phone. Put the phone on a stand, or rest it on a steel glass,
      and turn the pages. Each page is captured by itself, and copies are sorted by the name and roll number students write on the
      front page.</p>
      <ul class="ticks"><li>No captions and no typing roll numbers, so pages cannot be mixed up by a wrong caption</li>
      <li>An open booklet is captured two pages at a time</li><li>Blurred or dark pages are caught on the spot</li>
      <li>Forward the link to a helper; it only scans this test</li>
      <li>Anything unsure waits for you on one page: one tap places it</li>
      <li>Already have photos or a PDF? Choose them instead</li></ul></div>
      <div class="fart water scan-demo" id="scan-demo" aria-label="Scanning demo: pages turned under a phone">
        <div class="sd-stage">
          <div class="sd-phone" aria-hidden="true"><i></i></div><div class="sd-beam" aria-hidden="true"></div>
          <div class="sd-page" id="sd-page"><span class="sd-head" id="sd-head"></span><i></i><i></i><i></i><i></i><i></i><i></i><i></i></div>
          <div class="sd-turn" id="sd-turn" aria-hidden="true"></div>
          <div class="sd-bubble" id="sd-bubble" aria-live="polite"></div>
        </div>
        <div class="sd-ctrl"><button type="button" class="btn sun" id="sd-go">Turn the page</button>
          <span id="sd-count">Page 1 · Copy 1</span></div>
      </div></div>"""


# ---------------------------------------------------------------- scanning video (teachers, schools, how it works)

def scan_video(title: str = "Scanning a class, in 12 seconds") -> str:
    return f"""<section class="demo-band" id="scan-video">
  <div class="wrap">
    <div class="demo-grid">
      <div class="reveal"><h2>{title}</h2>
        <p class="lead">Send “scan” on WhatsApp, turn the pages under your phone, tap Done. The copies sort themselves by the roll
        number written on each one.</p>
        <ol class="demo-steps"><li>Send “scan”</li><li>Turn the pages</li><li>Tap Done</li></ol></div>
      <figure class="demo-video reveal">
        <video src="video/scan-demo.mp4" poster="video/scan-demo.jpg" muted loop playsinline preload="metadata"
          aria-label="Twelve-second demo: a teacher sends scan on WhatsApp, turns the pages of answer copies under a phone on a stand, each page is captured and the roll number is shown, then the sorted list arrives on WhatsApp and one unsure page is fixed with a tap."></video>
        <button type="button" class="vplay" aria-label="Pause the video"><svg viewBox="0 0 24 24" aria-hidden="true"><path class="i-pause" d="M7 5h4v14H7zM13 5h4v14h-4z"/><path class="i-play" d="M8 5l11 7-11 7z"/></svg></button>
      </figure>
    </div>
  </div>
</section>"""


# ---------------------------------------------------------------- parents: plan finder

def plan_finder() -> str:
    def q(label: str, key: str, opts: list[tuple[str, str]]) -> str:
        chips = "".join(f'<button type="button" data-v="{v}" aria-pressed="false">{t}</button>' for v, t in opts)
        return f'<div class="fq"><span>{label}</span><div class="chips" data-q="{key}" role="group" aria-label="{label}">{chips}</div></div>'

    return f"""<div class="finder reveal" id="finder">
  <h3>Help me choose</h3>
  {q("Subjects that need help", "subjects", [("few", "Up to 4"), ("many", "More than 4")])}
  {q("Send school test copies too?", "upload", [("no", "No"), ("yes", "Yes")])}
  {q("How would you like to pay?", "pay", [("month", "Every month"), ("year", "Once a year")])}
  <p class="finder-out" id="finder-out" aria-live="polite">Answer the three questions and the right plan lights up.</p>
</div>"""


# ---------------------------------------------------------------- sample report: Riya's marked copy

def _sheet(marked: bool) -> str:
    def rp(html: str) -> str:
        return html if marked else ""

    tick = '<svg class="rp-tick" viewBox="0 0 40 30" aria-hidden="true"><path d="M3 16 L14 26 L37 3"/></svg>'
    cell = f"""<svg class="cell" viewBox="0 0 270 120" aria-hidden="true">
      <rect x="20" y="14" width="120" height="92" rx="16" class="ink"/><rect x="30" y="24" width="100" height="72" rx="10" class="ink thin"/>
      <circle cx="68" cy="58" r="14" class="ink"/><circle cx="68" cy="58" r="4" class="ink fill"/>
      <ellipse cx="108" cy="74" rx="14" ry="8" class="ink"/><ellipse cx="104" cy="38" rx="9" ry="5" class="ink"/>
      <g class="lbl"><path d="M140 30 H160"/><text x="164" y="34">cell wall</text><path d="M82 58 H160"/><text x="164" y="62">nucleus</text>
      <path d="M122 76 H160"/><text x="164" y="90">vacuole</text><path d="M113 38 Q140 20 160 14"/><text x="164" y="16">chloroplast</text></g>
    </svg>"""
    return f"""<div class="copysheet{" marked" if marked else ""}">
  <div class="cs-head"><span>Riya Patil · Std 7 · Roll 21</span><span>Science · Unit Test 2</span>{rp('<span class="rp-total">18/20</span>')}</div>
  <div class="ans" data-q="1"><p class="qq">Q1. Draw a labelled diagram of a plant cell. <i>[4]</i></p>
    <div class="hw">{cell}</div>{rp(f'<span class="rp-mark">4</span>{tick}')}</div>
  <div class="ans" data-q="2"><p class="qq">Q2. A plant grew from 12 cm to 20 cm in 4 weeks. How much did it grow each week? <i>[5]</i></p>
    <p class="hw">Growth = 20 cm − 12 cm = 8 cm<br>Each week = 8 cm ÷ 4 = 2 cm per week</p>{rp(f'<span class="rp-mark">5</span>{tick}')}</div>
  <div class="ans" data-q="3"><p class="qq">Q3. Define photosynthesis. Name the pigment that traps light. <i>[4]</i></p>
    <p class="hw">Photosynthesis is the process in which green plants make their food from water and carbon
    dioxide{rp('<span class="rp-caret"><b>using sunlight?</b></span>')}. The pigment is {rp('<span class="rp-u">')}the green colour in leaves{rp('</span>')}.</p>
    {rp('<span class="rp-end">name it: chlorophyll</span><span class="rp-mark">2½</span>')}</div>
  <div class="ans" data-q="4"><p class="qq">Q4. Give four adaptations of desert plants, with examples. <i>[7]</i></p>
    <p class="hw">1. Leaves become spines, e.g. cactus.<br>2. Thick waxy stem stores water, e.g. cactus.<br>3. Long roots reach water deep
    down{rp('<span class="rp-caret"><b>example?</b></span>')}.<br>4. Stomata open only at night, e.g. pineapple.</p>
    {rp('<span class="rp-mark">6½</span>')}</div>
</div>"""


NOTES = {
    "1": ("Q1 · 4 of 4", "Correct diagram of the plant cell, with every label. Nothing to fix."),
    "2": ("Q2 · 5 of 5", "Clear steps, and the units are written in every line. Full marks."),
    "3": ("Q3 · 2½ of 4", "‘Sunlight’ is missing from the definition, and the pigment is described instead of named: it is chlorophyll. "
          "Practise tonight: define photosynthesis in one line, and name what a leaf needs to make food."),
    "4": ("Q4 · 6½ of 7", "Four adaptations, but the third has no example. Practise tonight: give two adaptations of desert plants, each with an example."),
}


def marked_copy() -> str:
    first = NOTES["3"]
    return f"""<section class="band-sand" id="marked-copy">
  <div class="wrap grid2" style="align-items:center">
    <div class="reveal">
      <h2>Riya's copy, marked</h2>
      <p class="lead">Drag the red line to the left to bring in the red pen. Tap any answer to see why marks were lost.</p>
      <div class="card qnote" id="qnote" aria-live="polite"><h3>{first[0]}</h3><p>{first[1]}</p></div>
      <script>window.FLAIRBARY_NOTES = {json.dumps(NOTES, ensure_ascii=False)};</script>
    </div>
    <div class="copywipe reveal" id="copywipe" style="--x:100%">
      {_sheet(False)}
      <div class="wipe-layer" aria-hidden="true">{_sheet(True)}</div>
      <span class="wipe-handle" aria-hidden="true"><svg viewBox="0 0 24 24" width="22" height="22"><path d="M9 6l-5 6 5 6M15 6l5 6-5 6" fill="none" stroke="currentColor" stroke-width="2.2"/></svg></span>
      <input class="wipe-range" type="range" min="0" max="100" value="100" aria-label="Show the red-pen marking: move left to mark more of the copy">
    </div>
  </div>
</section>"""


# ---------------------------------------------------------------- how it works: the chat for each step

SIM = {
    "teacher": [
        [["me", "Hi"], ["bot", "Welcome to Flairbary! Are you a teacher, or a parent or student?"], ["me", "Teacher"],
         ["bot", "Your name, town, boards, standards and subjects, one at a time. It takes two minutes."]],
        [["bot", "All set, Sunita! Share this link with the parents of your class:\nwa.me/…?text=JOIN K7P2"], ["me", "Thank you 🙏"]],
        [["photo", "paper"], ["photo", "key"],
         ["bot", "Marking scheme drafted for 20 marks: Q1 4, Q2 5, Q3 4, Q4 7. Reply “ok” to approve or change any mark."], ["me", "ok"]],
        [["me", "scan"], ["bot", "📷 Scan the copies of Std 7 Science:\nflairbary.in/scan…\nPut the phone on a stand and turn the pages. No captions needed."],
         ["bot", "✅ Std 7 Science: 236 pages sorted into 38 copies. 37 sent for marking.\n⚠️ To check: 1.\nCheck and fix: flairbary.in/review…"]],
        [["bot", "Roll 21: 18/20. Q3 flagged: one word is hard to read. Please confirm."], ["me", "ok 21"], ["bot", "✅ Confirmed."]],
        [["bot", "Riya's report and voice note have gone to her parent. Your correction is remembered for similar answers."]],
    ],
    "parent": [
        [["me", "JOIN K7P2"], ["bot", "Namaste! You are joining Mrs. Sunita Patil's class. Choose your language."], ["me", "मराठी"]],
        [["bot", "May Flairbary check your child's answer copies and send you reports? Yes / No"], ["me", "Yes"],
         ["bot", "Report language and voice-note language can be different. Choose each one."]],
        [["bot", "Your child's roll number and name?"], ["me", "21, Riya Patil"], ["bot", "Board, standard and subjects for reports?"]],
        [["bot", "Riya · Science · Unit Test 2: 18/20. Weak topic: photosynthesis.\nFor the full report and voice note, type “plans”."]],
        [["me", "How do I help Riya remember the definition?"], ["voice", "0:42"],
         ["bot", "Try the “3 things a leaf needs” trick: sunlight, water, carbon dioxide."]],
    ],
    "school": [
        [["bot", "Sunrise School is set up for Std 5 to 10. Staff code: SUN-482"]],
        [["me", "STAFF SUN-482"], ["bot", "Welcome, Mr. Shaikh. Which class are you checking?"], ["me", "class 8A"],
         ["bot", "Now checking 8A. Send the question paper with the caption “paper”, then “scan” to scan the copies."]],
        [["me", "code"], ["bot", "Parent link for 8A:\nwa.me/…?text=JOIN 8A-SUN"]],
        [["me", "report"], ["bot", "Last 30 days: 640 copies, overall 61%, up 3 points. 8A Maths needs attention on fractions (44%)."],
         ["me", "dashboard"], ["bot", "Your private dashboard (valid for 7 days):\nflairbary.in/dashboard…"]],
    ],
}


def sim_phone() -> str:
    return f"""<div class="sim" id="sim">
  <div class="phone sim-phone"><div class="screen"><div class="bar"><i></i>Flairbary<small id="sim-step">Step 1</small></div>
    <div class="sim-chat" id="sim-chat" aria-live="polite"></div></div></div>
  <p class="note sim-hint">Tap a step to see it happen in the chat.</p>
  <script>window.FLAIRBARY_SIM = {json.dumps(SIM, ensure_ascii=False)};</script>
</div>"""


# ---------------------------------------------------------------- trust: the life of one photo

def life_slider() -> str:
    return """<section class="band-sand" id="life">
  <div class="wrap grid2" style="align-items:center">
    <div class="reveal"><h2>The life of one photo</h2>
      <p class="lead">Drag through time to see what happens to a page after a teacher sends it.</p>
      <label class="keep"><input type="checkbox" id="lf-keep"> The parent is on a plan and chose to keep copies for the school year</label>
      <p class="note">Delete your profile at any time, in Settings on the website or by sending “delete” on WhatsApp, and the data goes straight away, except payment records the law requires us to keep (without names).</p></div>
    <div class="life reveal">
      <div class="life-photo" id="lf-photo" aria-hidden="true"><svg viewBox="0 0 120 150"><rect x="6" y="6" width="108" height="138" rx="10" fill="#fff" stroke="#c9f1f5" stroke-width="3"/>
        <g stroke="#9fb4ba" stroke-width="3" stroke-linecap="round"><path d="M22 34h60M22 52h76M22 70h50M22 88h70M22 106h56"/></g>
        <path class="lf-tick" d="M80 112 l8 8 l16 -20" fill="none" stroke="#de3b3b" stroke-width="4" stroke-linecap="round"/></svg></div>
      <div class="life-card" aria-live="polite"><h3 id="lf-title">Sent</h3><p id="lf-text"></p></div>
      <input type="range" id="lf-range" min="0" max="4" step="1" value="0" aria-label="Time after the photo is sent">
      <div class="life-ticks" aria-hidden="true"><span>Sent</span><span>Minutes</span><span>Next day</span><span>Day 30</span><span>Year end</span></div>
    </div>
  </div>
</section>"""
