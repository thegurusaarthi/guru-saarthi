"""The ten marketing pages of flairbary.in, plus the shared layout used by every page."""

import json

from widgets import earn_block, life_slider, marked_copy, plan_finder, scan_block, scan_video, sim_phone, time_calc
from graphics import (F_BOX, F_CHAT, F_CHECK, F_CLOCK, F_GIFT, F_GRAPH, F_PRACTICE, F_REPORT, F_TARGET, F_TWO,
                      F_UPLOAD, F_VOICE, ICON_PARENT, ICON_SCHOOL, ICON_TEACHER, LOGO, MARKED, PHOTO, READ_TWICE,
                      REPORT_ART, SCORE, WA_ICON, WAVE, tick)

NAV = [
    ("how-it-works.html", "How it works"),
    ("parents.html", "Parents"),
    ("teachers.html", "Teachers"),
    ("schools.html", "Schools & colleges"),
    ("sample-report.html", "Sample report"),
    ("faq.html", "FAQ"),
    ("contact.html", "Contact"),
]

FONTS = ('<link rel="preconnect" href="https://fonts.googleapis.com"><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>'
         '<link href="https://fonts.googleapis.com/css2?family=Bricolage+Grotesque:opsz,wght@12..96,500..800&family=Caveat:wght@500;700'
         '&family=Mukta:wght@400;500;600;700&display=swap" rel="stylesheet">')


def layout(B: dict, name: str, title: str, body: str, description: str, script: str = "") -> str:
    cur = ' aria-current="page"'
    nav = "".join(f'<a href="{href}"{cur if href == name else ""}>{label}</a>' for href, label in NAV)
    return f"""<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>{title}</title>
<meta name="description" content="{description}">
<meta name="theme-color" content="#08313f">
<link rel="icon" href="data:image/svg+xml,{LOGO.replace('"', "'").replace("#", "%23").replace(chr(10), "")}">
{FONTS}
<link rel="stylesheet" href="style.css">
</head>
<body>
<a class="skip" href="#main">Skip to content</a>
<header class="site"><div class="wrap">
  <a class="logo" href="index.html" aria-label="Flairbary home">{LOGO}Flairbary</a>
  <button class="menu-btn" aria-expanded="false" aria-controls="nav">Menu</button>
  <nav id="nav" aria-label="Main">{nav}<a href="login.html">Sign in</a><a class="btn" style="padding:10px 18px;font-size:16px;margin-left:6px" href="https://wa.me/{B["wa"]}?text=Hi">Start on WhatsApp</a></nav>
</div></header>
<div id="main">
{body}
</div>
<footer class="site">
<svg class="wave-top" viewBox="0 0 1440 60" preserveAspectRatio="none" aria-hidden="true" style="color:#08313f"><path d="M0 60V30C120 8 240 0 360 14s240 40 360 36 240-38 360-40 240 18 360 30v20Z" fill="currentColor"/></svg>
<div class="wrap">
  <div class="cols">
    <div>
      <a class="logo" href="index.html">{LOGO}Flairbary</a>
      <p>Handwritten answer copies checked on WhatsApp, with reports for parents in the language they choose.</p>
      <p class="devanagari" style="color:#7fe3ee">उत्तरपत्रिका तपासणी, आता WhatsApp वर</p>
    </div>
    <div><h4>For you</h4><a href="parents.html">Parents and students</a><a href="teachers.html">Tuition teachers</a><a href="schools.html">Schools and colleges</a><a href="join.html">Join a class</a></div>
    <div><h4>Flairbary</h4><a href="how-it-works.html">How it works</a><a href="sample-report.html">Sample report</a><a href="trust.html">Accuracy and privacy</a><a href="about.html">About us</a><a href="faq.html">FAQ</a><a href="contact.html">Contact</a></div>
    <div><h4>Policies</h4><a href="terms.html">Terms of Service</a><a href="privacy.html">Privacy Policy</a><a href="refund.html">Refund &amp; Cancellation</a><a href="delivery.html">Service Delivery</a><a href="contact.html#grievance">Grievances</a></div>
  </div>
  <div class="base">© 2026 {B["legal"]} · {B["address"]} · <a style="display:inline" href="mailto:{B["email"]}">{B["email"]}</a> · {B["phone"]}<br>
  All prices in Indian Rupees (INR), inclusive of applicable taxes.</div>
</div>
</footer>
{script}
<script src="site.js" defer></script>
</body>
</html>
"""


def wa(B: dict, text: str) -> str:
    from urllib.parse import quote
    return f"https://wa.me/{B['wa']}?text={quote(text)}"


# ---------------------------------------------------------------- home

def home(B: dict) -> str:
    return f"""
<section class="hero">
  <div class="bubbles" data-bubbles="16"></div>
  <div class="wrap grid2">
    <div>
      <p class="devanagari">उत्तरपत्रिका तपासणी, आता WhatsApp वर</p>
      <h1>Handwritten answer copies, <span class="hand">marked</span> on WhatsApp.</h1>
      <p class="lead">Teachers send photos of handwritten answer copies on WhatsApp. Flairbary marks every answer step by step, and parents
      get a clear report and a voice note in Marathi, Hindi or English.</p>
      <div class="actions">
        <a class="btn" href="{wa(B, "Hi")}">{WA_ICON}Start on WhatsApp</a>
        <a class="btn secondary" href="sample-report.html">See a sample report</a>
      </div>
      <p class="note-line">For Std 5 to 10, Std 11 and 12 (Science, Commerce and Arts) on State Board, CBSE and ICSE, and degree colleges in Maharashtra. No app to install.</p>
    </div>
    <div class="stage" aria-label="An answer copy being marked, with the report arriving on WhatsApp" role="img">
      <div class="rig">
        <div class="layer sheet front">
          <div><span class="q">Q1.</span> 3x + 2 = 14</div>
          <div>3x = 12, so x = 4</div>
          <div>&nbsp;</div>
          <div><span class="q">Q2.</span> Area = l × b</div>
          <div>= 6 × 4 = 24 cm²</div>
          <div>&nbsp;</div>
          <div><span class="q">Q3.</span> Plants make their</div>
          <div>food from water and</div>
          <div>carbon dioxide.</div>
          {tick(250, 40)}{tick(250, 168)}
          <span class="pen-note" style="left:190px;top:330px">½ — add 'sunlight'</span>
          {SCORE}
        </div>
        <div class="layer phone front"><div class="screen">
          <div class="bar"><i></i>Flairbary</div>
          <div class="bubble"><b>Riya · Unit test · 18/20</b><br>Lost marks: Q3 needs 'sunlight'. Practise 3 questions on photosynthesis.</div>
          <div class="bubble"><div class="voice"><span class="play"></span><span class="wave">{"".join(f'<span style="height:{h}px"></span>' for h in [8,14,20,12,18,9,16,22,10,15,7,13])}</span></div></div>
          <div class="bubble me">धन्यवाद! 🙏</div>
        </div></div>
        <div class="layer sticky-note front">Weak topic:<br>photosynthesis</div>
        <div class="layer chip-float front"><span class="dot"></span>Checked in 3 minutes</div>
        <div class="layer back" aria-hidden="true"><div class="r-score">18/20</div><div class="r-title">Riya · Science · Unit Test 2</div>
          <p><strong>18 out of 20</strong>, 3 more than last time.</p><ul><li>Q3: add 'sunlight' and name chlorophyll</li><li>Q4: one more example</li></ul>
          <p class="muted" style="margin:0">Practise tonight: 3 short questions</p></div>
      </div>
      <span class="stage-hint">Drag to turn · tap to flip</span>
    </div>
  </div>
</section>

<section class="journey" aria-label="From photo to report">
  <div class="pin">
    <div class="head"><h2>From a photo to a report</h2><p class="lead">Keep scrolling: this is what happens to every answer copy.</p></div>
    <div class="track">
      <article class="panel"><div class="art">{PHOTO}</div><div class="txt"><div class="step">1</div><h3>The teacher scans the class</h3>
        <p>Phone on a stand, pages turned: every page is captured by itself and sorted by the roll number on the copy. A blurred page is caught on the spot.</p></div></article>
      <article class="panel"><div class="art">{READ_TWICE}</div><div class="txt"><div class="step">2</div><h3>Every page is read twice</h3>
        <p>Two separate readings of the handwriting are compared. Where they disagree, the answer is flagged instead of guessed.</p></div></article>
      <article class="panel"><div class="art">{MARKED}</div><div class="txt"><div class="step">3</div><h3>Marked like an examiner</h3>
        <p>Step marks and half marks, the way board examiners give them. The teacher confirms anything unclear with one tap.</p></div></article>
      <article class="panel"><div class="art">{REPORT_ART}</div><div class="txt"><div class="step">4</div><h3>Parents get the report</h3>
        <p>Where marks were lost, what to practise, a voice note in their language, and progress since the last test.</p></div></article>
    </div>
    <div class="progress" aria-hidden="true"><i></i></div>
  </div>
</section>

<section>
  <div class="wrap">
    <div class="section-head reveal"><h2>Made for the three people around every answer copy</h2></div>
    <div class="grid3">
      <a class="door water reveal" href="parents.html" data-tilt="10">{ICON_PARENT}<h3>Parents and students</h3>
        <p>Know exactly where marks were lost after every test, and what to practise tonight.</p><span class="go">See parent plans</span></a>
      <a class="door sun reveal" href="teachers.html" data-tilt="10">{ICON_TEACHER}<h3>Tuition teachers</h3>
        <p>Get your Sunday evenings back. Send photos, confirm flagged answers, and the reports go out for you.</p><span class="go">See what teachers get</span></a>
      <a class="door deep reveal" href="schools.html" data-tilt="10">{ICON_SCHOOL}<h3>Schools and colleges</h3>
        <p>Unit tests checked for every division, with analysis for teachers and the Principal.</p><span class="go">See school features</span></a>
    </div>
  </div>
</section>

<section class="band-sea">
  <div class="bubbles" data-bubbles="10"></div>
  <svg class="wave-top" viewBox="0 0 1440 60" preserveAspectRatio="none" aria-hidden="true" style="color:#08313f"><path d="M0 60V30C120 8 240 0 360 14s240 40 360 36 240-38 360-40 240 18 360 30v20Z" fill="currentColor"/></svg>
  <div class="wrap grid2">
    <div class="reveal">
      <h2>A report in the language you think in</h2>
      <p class="lead">Parents choose the language of the written report and of the voice note separately. Tap a language to see the same report.</p>
      <div class="tabs" role="tablist" id="lang-tabs" aria-label="Report language">
        <button role="tab" aria-selected="true" data-value="mr">मराठी</button>
        <button role="tab" aria-selected="false" data-value="hi">हिंदी</button>
        <button role="tab" aria-selected="false" data-value="en">English</button>
      </div>
    </div>
    <div class="report-card reveal" data-tilt="4">
      <div class="r-score">18/20</div>
      <div class="r-body" id="report-body"></div>
    </div>
  </div>
</section>

<section>
  <div class="wrap grid2">
    <div class="reveal">
      <h2>Plans for parents start at <span data-cfg=price.s_four>₹169</span> a month</h2>
      <p class="lead">Every copy is checked for every student, free. A plan adds the full report within minutes, voice notes, a study helper,
      a few minutes of practice every evening, a weekly home mini-test and a progress page.</p>
      <div class="actions"><a class="btn" href="parents.html">Compare parent plans</a><a class="btn secondary" href="join.html">Join your child's class</a></div>
    </div>
    <div class="fart water reveal" data-tilt="8">{REPORT_ART}</div>
  </div>
</section>

<section class="tight">
  <div class="wrap">
    <div class="contact-pricing reveal">
      <div><h3>Run a tuition class, school or college?</h3><p>Tell us about your classes and we will send pricing for you.</p></div>
      <a class="btn sun" href="contact.html">Contact for pricing</a>
    </div>
  </div>
</section>
"""


def vnote(lang: str, label: str) -> str:
    """A real voice note player for the sample report (audio files made by .github/workflows/voices.yml)."""
    bars = "".join(f'<span style="height:{h}px"></span>' for h in [8, 14, 20, 12, 18, 9, 16, 22, 10, 15, 7, 13, 19, 11, 17, 8, 14, 21, 9, 12, 16, 10, 18, 7])
    return (f'<div class="vnote" data-src="audio/sample-{lang}.mp3"><button class="vbtn" type="button" aria-label="Play the voice note: {label}">'
            f'<svg viewBox="0 0 24 24" aria-hidden="true"><path class="i-play" d="M8 5v14l11-7z"/><path class="i-pause" d="M7 5h4v14H7zM13 5h4v14h-4z"/></svg></button>'
            f'<span class="wave">{bars}</span><span class="vtime">{label}</span></div>')


REPORTS = {
    "mr": """<div class="r-title">रिया · विज्ञान · घटक चाचणी 2</div>
<p><strong>20 पैकी 18 गुण.</strong> मागील चाचणीपेक्षा 3 गुण जास्त.</p>
<ul><li>प्रश्न 1 आणि 2 पूर्ण बरोबर: आकृती सर्व नावांसह, पायऱ्या स्पष्ट.</li><li>प्रश्न 3: व्याख्येत 'सूर्यप्रकाश' राहिला आणि हरितद्रव्याचे नाव नाही (1½ गुण कमी).</li>
<li>प्रश्न 4: एक उदाहरण कमी (½ गुण).</li><li>आजचा सराव: प्रकाशसंश्लेषणाची व्याख्या, पानाला लागणाऱ्या 3 गोष्टी, वाळवंटी वनस्पतींची 2 अनुकूलने.</li></ul>""" + vnote("mr", "मराठी व्हॉइस नोट"),
    "hi": """<div class="r-title">रिया · विज्ञान · यूनिट टेस्ट 2</div>
<p><strong>20 में से 18 अंक.</strong> पिछली टेस्ट से 3 अंक ज़्यादा.</p>
<ul><li>प्रश्न 1 और 2 पूरी तरह सही: चित्र सभी नामों के साथ, स्टेप साफ़.</li><li>प्रश्न 3: परिभाषा में 'सूर्य का प्रकाश' छूटा और क्लोरोफ़िल का नाम नहीं (1½ अंक कम).</li>
<li>प्रश्न 4: एक उदाहरण कम (½ अंक).</li><li>आज का अभ्यास: प्रकाश संश्लेषण की परिभाषा, पत्ती को चाहिए 3 चीज़ें, रेगिस्तानी पौधों के 2 अनुकूलन.</li></ul>""" + vnote("hi", "हिंदी वॉइस नोट"),
    "en": """<div class="r-title">Riya · Science · Unit Test 2</div>
<p><strong>18 out of 20.</strong> 3 marks more than the last test.</p>
<ul><li>Questions 1 and 2 fully correct: every label on the diagram, every step shown.</li><li>Question 3: 'sunlight' missing from the definition and chlorophyll not named (1½ marks lost).</li>
<li>Question 4: one example short (½ mark).</li><li>Practise tonight: define photosynthesis, the 3 things a leaf needs, 2 adaptations of desert plants.</li></ul>""" + vnote("en", "English voice note"),
}


def home_script() -> str:
    return f"<script>window.FLAIRBARY_REPORTS={json.dumps(REPORTS, ensure_ascii=False)};" \
           "const b=document.getElementById('report-body');if(b)b.innerHTML=window.FLAIRBARY_REPORTS.mr;</script>"


# ---------------------------------------------------------------- how it works

def how(B: dict) -> str:
    return f"""
<section class="hero" style="padding-bottom:40px">
  <div class="bubbles" data-bubbles="10"></div>
  <div class="wrap">
    <h1>How Flairbary works</h1>
    <p class="lead">Everything happens in a WhatsApp chat with Flairbary. Choose who you are to see your side of it.</p>
    <div class="tabs" role="tablist" data-group="who" aria-label="I am a">
      <button role="tab" aria-selected="true" data-value="teacher">I'm a teacher</button>
      <button role="tab" aria-selected="false" data-value="parent">I'm a parent</button>
      <button role="tab" aria-selected="false" data-value="school">I run a school or college</button>
    </div>
  </div>
</section>
{scan_video("For teachers: scanning a class in 12 seconds")}
<section style="padding-top:20px">
  <div class="wrap grid2" style="align-items:start">
    <div>
      <ol class="timeline" data-panel-group="who" data-panel="teacher">
        <li><span class="n">1</span><h3>Say hi on WhatsApp</h3><p>Tell Flairbary your name, town, boards, standards and subjects. It takes two minutes.</p></li>
        <li><span class="n">2</span><h3>Share your parent link</h3><p>Flairbary gives you a link for your class. Parents open it, choose a language and give consent.</p></li>
        <li><span class="n">3</span><h3>Send the question paper</h3><p>Tap Check a test in the menu and send the question paper: photos, a PDF or a Word file, with the subject as the caption (or pick it from the list). Add the answer key if you have one; it stays with that paper. Both appear on your dashboard straight away, where you check and approve the marks Flairbary reads from the paper.</p></li>
        <li><span class="n">4</span><h3>Scan the copies</h3><p>Tap Scan answers and open the link: it belongs to that paper only. Put the phone on a stand and turn the pages: each page is captured by itself and sorted by the name and roll number on the copy. No captions. Anyone helping you can use the link.</p></li>
        <li><span class="n">5</span><h3>Confirm what is flagged</h3><p>A page Flairbary could not place for certain waits on your check-and-fix page: one tap places it, and you swipe from page to page. Answers it is unsure about come to you as one WhatsApp message per test, with a link: each copy opens on your dashboard with the answer beside its marks. Accept, or change a mark, and the next copy opens.</p></li>
        <li><span class="n">6</span><h3>Reports go out for you</h3><p>Parents get their reports. Every correction you make is remembered for similar answers next time.</p></li>
        <li><span class="n">7</span><h3>Keep parents' practice on track</h3><p>Chapters in your checked papers count as taught by themselves. Add others with “taught maths Fractions”, and log a test with “test maths 20 dec Fractions” so parents on a plan get a short revision plan in the 5 days before.</p></li>
      </ol>
      <ol class="timeline" data-panel-group="who" data-panel="parent" hidden>
        <li><span class="n">1</span><h3>Open your teacher's link</h3><p>Or go to <a href="join.html">Join a class</a> and enter the class code.</p></li>
        <li><span class="n">2</span><h3>Choose language and give consent</h3><p>Nothing is checked until you agree. Choose the report and voice-note language separately.</p></li>
        <li><span class="n">3</span><h3>Add your child</h3><p>Roll number, name, board, standard and the subjects you want reports for.</p></li>
        <li><span class="n">4</span><h3>Get marks after every test</h3><p>Free: marks and the weak topic at 6 pm the next day. On a plan: the full report and voice note within minutes of checking.</p></li>
        <li><span class="n">5</span><h3>Ask the study helper</h3><p>On a plan, ask any question about the syllabus or how to help your child, by text or voice note.</p></li>
        <li><span class="n">6</span><h3>Keep practising between tests</h3><p>On a plan, every evening at 9 pm: one question to ask your child, and 3 short practice questions from 3 subjects, only on chapters already taught. Once a week, a 20-minute home mini-test.</p></li>
      </ol>
      <ol class="timeline" data-panel-group="who" data-panel="school" hidden>
        <li><span class="n">1</span><h3>Talk to us</h3><p><a href="contact.html?role=school">Contact us</a> with your standards and divisions. We set up your syllabus and send your staff code.</p></li>
        <li><span class="n">2</span><h3>Teachers join with the staff code</h3><p>Or the Principal adds them on the website. Each teacher chooses 2 subjects for the year and picks the class they are checking, for example “class 8A”.</p></li>
        <li><span class="n">3</span><h3>Parents join their division</h3><p>Each division has its own parent link. Every copy is checked whether or not the parent takes a plan.</p></li>
        <li><span class="n">4</span><h3>Analysis for teachers and the Principal</h3><p>Result sheets for each division and subject, a dashboard, and a weekly analysis for the Principal or Head of Department.</p></li>
      </ol>
    </div>
    <div style="position:sticky;top:110px">
      {sim_phone()}
      <p class="note" style="margin-top:14px">Reports are practice feedback to help students improve. They are not official board or university marks.</p>
    </div>
  </div>
</section>
<section class="band-sand">
  <div class="wrap">
    <div class="section-head reveal"><h2>How long it takes</h2></div>
    <div class="stat-row">
      <div class="card reveal"><h3>Minutes</h3><p>For students whose parents have a plan: marks to the teacher and the full report to the parent.</p></div>
      <div class="card reveal"><h3>Within 24 hours</h3><p>For students without a plan: marks to the teacher, usually much sooner.</p></div>
      <div class="card reveal"><h3>6 pm next day</h3><p>Marks and the weak topic for parents without a plan. Taking a plan sends the full report at once.</p></div>
    </div>
  </div>
</section>
"""


# ---------------------------------------------------------------- parents

FEATURES = [
    dict(icon=F_CHECK, title="Every answer copy checked", plans=["free", "four", "all", "year"],
         what="Every copy your child's teacher sends is marked question by question, with step marks and half marks.",
         helps="Your child gets the same careful checking as everyone in class, test after test, not just in exam season."),
    dict(icon=F_CLOCK, title="Marks and the weak topic", plans=["free", "four", "all", "year"],
         what="Free: total marks and the one topic that needs practice, on WhatsApp at 6 pm the day after the test. Plans: the full report within minutes of checking.",
         helps="You hear about a weak topic while it is still being taught, not months later in the report card."),
    dict(icon=F_REPORT, title="Full report after every test", plans=["four", "all", "year"],
         what="Each question: marks given, where marks were lost and why, in plain words. Sums and long answers that lost marks show the marks step by step, and every lost mark is named by the kind of mistake: a missing unit, a skipped step, a calculation slip, an answer left short. You also get one tip on presentation. The first full report is free for every child.",
         helps="Your child stops repeating the same mistakes, because they can see exactly which step or word cost the marks."),
    dict(icon=F_CHECK, title="Corrections on the copy", plans=["four", "all", "year"],
         what="See the answer pages the way a good teacher hands them back: a tick on full-mark answers, and a red circle with the marks and a short note where marks were lost. The corrected copy is kept as a PDF you can download.",
         helps="Your child sees the mistake on their own handwriting, which sticks far better than a list of marks."),
    dict(icon=F_VOICE, title="Voice note in your language", plans=["four", "all", "year"],
         what="A 1–2 minute voice note with each report, in Marathi, Hindi, English, Gujarati or Urdu, plus up to 3 study-helper voice answers a day.",
         helps="Grandparents and parents who prefer listening can follow along, and children often listen to it themselves before revising."),
    dict(icon=F_PRACTICE, title="Practice every evening", plans=["four", "all", "year"],
         what="At 9 pm: one question to ask your child, with what a good answer contains, and 3 short practice questions from 3 different subjects, only on chapters the class has already done (on Basic, your 4 subjects). Send your child's answers and they are checked; a missed question comes back after 2, 5 and 10 days.",
         helps="A few minutes a day keeps learning going between tests, and you can take part without knowing the subject."),
    dict(icon=F_REPORT, title="Weekly home mini-test", plans=["four", "all", "year"],
         what="Once a week, a 20-minute paper built around your child's own mistakes: questions they got wrong in class tests and in evening practice, then new questions on their weak topics at the right level, from chapters already taught. Your child never gets the same question twice. They write it at home, you send photos, and the report comes back straight away. A new one opens every Sunday.",
         helps="You get results in weeks with no school test, and your child gets a second try at exactly what they got wrong."),
    dict(icon=F_TARGET, title="Revision before tests", plans=["four", "all", "year"],
         what="When the teacher logs a test, each of the 5 evenings before it names one chapter to revise, and practice focuses on that subject. Every Sunday you also see which repeated mistakes were fixed that week.",
         helps="Revision starts in time and goes where your child actually loses marks."),
    dict(icon=F_CHAT, title="Study helper on WhatsApp", plans=["four", "all", "year"],
         what="Ask any question about the syllabus, or how to help your child, by text or voice note. It explains step by step and gives hints instead of handing over answers.",
         helps="Doubts get cleared the same evening, and your child learns the method instead of copying an answer."),
    dict(icon=F_UPLOAD, title="The checked copy, in red pen", plans=["four", "all", "year"],
         what="With every report, a link to your child's own answer sheet checked in red pen: the marks for each answer, the exact line where marks were lost with a short note beside it, and a page explaining each lost mark: what was written, what was needed, and how to write it next time. In English, Marathi or Hindi, the language your child wrote in.",
         helps="Your child sees exactly where and why each mark went, on their own work, and fixes it before the next test."),
    dict(icon=F_GRAPH, title="Live progress page", plans=["four", "all", "year"],
         what="A private page with your child's marks over time, subject by subject, and the topics that keep coming back.",
         helps="You can see whether the extra practice is working, and talk to the teacher with facts, not feelings."),
    dict(icon=F_TARGET, title="Weak-topic tracking", plans=["four", "all", "year"],
         what="Flairbary remembers every weak topic and tells you when it repeats across tests. Your page also adds up the marks lost to each kind of mistake over the last 30 days, with one thing to ask your child to do about the biggest one.",
         helps="Repeated weak topics are where a few focused hours make the biggest difference to the final result."),
    dict(icon=F_UPLOAD, title="Check tests yourself", plans=["four", "all", "year"],
         what="Photograph the question paper, the answer key if you have it, and your child's answer pages on flairbary.in, and they are marked question by question within minutes. Basic: <span data-cfg=tests.basic>4</span> tests a month. Complete and Yearly: <span data-cfg=tests.complete>10</span>. Need more? Add <span data-cfg=tests.addon>20</span> tests a month for <span data-cfg=price.tests_addon>₹49</span>.",
         helps="Works for any test, whether or not the school or tuition class uses Flairbary: tests that come home with just a total now come with a full explanation, including the points a full-mark answer needed."),
    dict(icon=F_PRACTICE, title="Practice papers to print", plans=["four", "all", "year"],
         what="A 20-mark paper in the board's pattern for the subject and chapter you choose: objective questions, short answers and a longer one. Print it, let your child write it, then photograph the answer pages and it is checked like any other test (it counts as one of your monthly tests). Up to 3 a day, and your child never gets the same paper twice. Every new paper's questions and answers are checked by our team before any family gets it.",
         helps="Real exam practice at home whenever you want it, with the same careful checking as a class test."),
    dict(icon=F_BOX, title="Copies kept for the school year", plans=["four", "all", "year"],
         what="Optional: keep every checked copy until the end of the academic year instead of deleting photos after 30 days.",
         helps="Before final exams, your child can revise from their own mistakes of the whole year."),
    dict(icon=F_TWO, title="Second class at half price", plans=["four", "all", "year"],
         what="If your child is in a tuition class and a school or college that both use Flairbary, the second one is half price, adjusted to the days left on your plan.",
         helps="Every test, from tuition and school, in one place at a fair price."),
    dict(icon=F_GIFT, title="Refer and earn <span data-cfg=referral.bonus>₹300</span> credit", plans=["four", "all", "year"],
         what="When <span data-cfg=referral.count>10</span> parents you refer take a plan (after their <span data-cfg=refund.days>7</span>-day refund period), you get <span data-cfg=referral.bonus>₹300</span> credit for your next payments, valid for <span data-cfg=referral.months>5</span> months.",
         helps="Bring your child's classmates along and pay less yourself."),
]



# ---------------------------------------------------------------- lesson plan sample (teachers and schools pages)

LESSON_SAMPLES = {
    "maths": dict(label="Maths", chapter="Fractions with unlike denominators", status="Tested: the class scored 38%",
                  recall="Equivalent fractions (class 72%)", mistake="Your class: added the denominators straight across (17 students)",
                  board="Add 2/3 and 3/4. Show each step.", groups="Needs support: roll 4, 9, 13, 21, 30, 36"),
    "science": dict(label="Science", chapter="Speed and motion", status="Not tested yet",
                    recall="Units of length and time (class 64%)", mistake="Watch for: answers without units",
                    board="A bus covers 120 km in 2 hours. Find its speed.", groups="Groups by Science scores so far"),
    "english": dict(label="English", chapter="Formal letter", status="Tested: the class scored 59%",
                    recall="Paragraph writing (class 70%)", mistake="Your class: left out the date and the closing line (6 students)",
                    board="Write a letter to your Principal asking for a library card.", groups="Needs support: roll 6, 14, 31"),
}


def lesson_art(cls: str = "Std 8") -> str:
    def body(k: str, d: dict) -> str:
        return f"""<div class="lp-demo-body" data-subject="{k}"{"" if k == "maths" else " hidden"}>
  <p class="lp-demo-topic"><b>{d["chapter"]}</b><br><small>{d["status"]}</small></p>
  <div class="lp-demo-time" aria-hidden="true"><span style="flex:5">5</span><span class="hot" style="flex:14">14</span><span style="flex:5">5</span><span style="flex:11">11</span><span style="flex:5">5</span></div>
  <p class="lp-demo-legend">40 minutes: warm-up 5, <b>teach 14</b>, board example 5, activity 11, exit check 5</p>
  <p><strong>Start with:</strong> {d["recall"]}</p>
  <p><strong>{d["mistake"].split(":")[0]}:</strong>{d["mistake"].split(":", 1)[1]}</p>
  <p><strong>On the board:</strong> {d["board"]}</p>
  <p style="margin:0">{d["groups"]}</p></div>"""
    tabs = "".join(
        f'<button type="button" data-subject="{k}" aria-pressed="{"true" if k == "maths" else "false"}">{d["label"]}</button>'
        for k, d in LESSON_SAMPLES.items())
    bodies = "".join(body(k, d) for k, d in LESSON_SAMPLES.items())
    return f"""<div class="report-card lp-demo" style="width:100%;max-width:380px"><div class="r-title">Lesson plan · {cls}</div>
  <div class="lp-demo-tabs" role="group" aria-label="Subject">{tabs}</div>{bodies}
  <p class="note" style="margin:10px 0 0">A sample. Yours uses your own class's checked copies.</p></div>"""


def plans_data(B: dict) -> dict:
    j = f"https://wa.me/{B['wa']}?text=plans"
    free_cta = "join.html"

    def P(name, price, subjects, summary, cta=j):
        return dict(name=name, price=price, subjects=subjects, summary=summary, cta=cta)

    return {
        "school": {
            "free": P("Free", "₹0", "Marks, next evening", "Every copy checked. Marks and the weak topic at 6 pm the next day.", free_cta),
            "four": P("Basic", '<span data-cfg=price.s_four>₹169</span><small> / month</small>', "Any 4 subjects", "The full Flairbary experience for the 4 subjects you choose, and <span data-cfg=tests.basic>4</span> tests a month you check yourself."),
            "all": P("Complete", '<span data-cfg=price.s_all>₹219</span><small> / month</small>', "All 8 subjects", "Everything, for every subject, and <span data-cfg=tests.complete>10</span> tests a month you check yourself."),
            "year": P("Yearly", '<span data-cfg=price.s_yearly>₹1,799</span><small> / year</small>', "All subjects, 12 months", "All subjects for a full year. Saves <span data-cfg=save.s_yearly>₹829</span> compared with paying monthly."),
        },
        "junior": {
            "free": P("Free", "₹0", "Marks, next evening", "Every copy checked. Marks and the weak topic at 6 pm the next day.", free_cta),
            "four": P("Basic", '<span data-cfg=price.s_four>₹169</span><small> / month</small>', "Any 4 subjects of your stream", "The full Flairbary experience for 4 subjects of Science, Commerce or Arts, and <span data-cfg=tests.basic>4</span> tests a month you check yourself."),
            "all": P("Complete", '<span data-cfg=price.s_all>₹219</span><small> / month</small>', "All subjects of your stream", "Everything, for every subject of your stream, and <span data-cfg=tests.complete>10</span> tests a month you check yourself."),
            "year": P("Yearly", '<span data-cfg=price.s_yearly>₹1,799</span><small> / year</small>', "All subjects, 12 months", "All subjects of your stream for a full year. Saves <span data-cfg=save.s_yearly>₹829</span> compared with paying monthly."),
        },
        "degree": {
            "free": P("Free", "₹0", "Marks, next evening", "Every copy checked. Marks and the weak topic at 6 pm the next day.", free_cta),
            "four": P("Basic", '<span data-cfg=price.d_four>₹349</span><small> / month</small>', "Any 4 course subjects", "The full Flairbary experience for the 4 course subjects you choose, and <span data-cfg=tests.basic>4</span> tests a month you check yourself."),
            "all": P("Complete", '<span data-cfg=price.d_all>₹499</span><small> / month</small>', "All course subjects", "Everything, for every subject of your course, and <span data-cfg=tests.complete>10</span> tests a month you check yourself."),
            "year": P("Yearly", '<span data-cfg=price.d_yearly>₹2,599</span><small> / year</small>', "All course subjects, 12 months", "All course subjects for a full year. Saves <span data-cfg=save.d_yearly>₹3,389</span> compared with paying monthly."),
        },
        "features": FEATURES,
    }


def plan_card(key: str, ribbon: str = "", best: bool = False) -> str:
    feats = {
        "free": ["Every copy checked", "Marks and weak topic, next evening", "First full report free"],
        "four": ["Full report within minutes", "Corrections on the copy", 'Check <span data-cfg=tests.basic>4</span> tests a month yourself', "Voice notes and study helper", "Evening practice and practice papers"],
        "all": ["Everything in Basic", "Every subject", 'Check <span data-cfg=tests.complete>10</span> tests a month yourself'],
        "year": ["Everything in Complete", "12 months, one payment", "Biggest saving"],
    }[key]
    rib = f'<span class="ribbon">{ribbon}</span>' if ribbon else ""
    li = "".join(f"<li>{f}</li>" for f in feats)
    return f"""<button class="plan{" best" if best else ""}" data-plan="{key}" data-tilt="7" aria-haspopup="dialog">{rib}
<span class="name"></span><span class="subjects" style="font-size:15px;opacity:.8"></span><span class="price"></span><ul>{li}</ul><span class="more">See how it helps
<svg width="18" height="18" viewBox="0 0 20 20" aria-hidden="true"><path d="M7 4l6 6-6 6" fill="none" stroke="currentColor" stroke-width="2.2"/></svg></span></button>"""


def parents(B: dict) -> str:
    rows = [
        ("Every copy checked", "y", "y", "y", "y"),
        ("Marks and weak topic", "Next evening", "Within minutes", "Within minutes", "Within minutes"),
        ("Full report after every test", "First one", "y", "y", "y"),
        ("Voice notes", "n", "y", "y", "y"),
        ("Study helper on WhatsApp", "n", "y", "y", "y"),
        ("Practice every evening at 9 pm", "n", "4 subjects", "All", "All"),
        ("Weekly home mini-test", "n", "y", "y", "y"),
        ("Revision before logged tests", "n", "y", "y", "y"),
        ("Live progress page", "n", "y", "y", "y"),
        ("Subjects", "n", "Any 4", "All", "All"),
        ("Corrections on the copy", "n", "y", "y", "y"),
        ("Step marks and the kind of each mistake", "n", "y", "y", "y"),
        ("Tests you check yourself", "n", "4 a month", "10 a month", "10 a month"),
        ("Practice papers to print", "n", "y", "y", "y"),
        ('<span data-cfg=tests.addon>20</span> more tests a month (add-on, <span data-cfg=price.tests_addon>₹49</span> a month)', "n", "y", "y", "y"),
        ("Copies kept for the school year", "n", "y", "y", "y"),
    ]

    def cell(v):
        return f'<td class="{v}"><span class="skip">{"Yes" if v == "y" else "No"}</span></td>' if v in ("y", "n") else f"<td>{v}</td>"

    table = "".join(f"<tr><td>{r[0]}</td>{''.join(cell(v) for v in r[1:])}</tr>" for r in rows)
    return f"""
<section class="hero" style="padding-bottom:30px">
  <div class="bubbles" data-bubbles="10"></div>
  <div class="wrap grid2">
    <div>
      <h1>Know where every mark went</h1>
      <p class="lead">Every answer copy is checked for every student. A plan turns those marks into a full report, a voice note, a study helper,
      practice every evening and a weekly home mini-test, so your child keeps improving between tests too.</p>
      <p style="display:flex;gap:12px;flex-wrap:wrap"><a class="btn" href="login.html#parent">Create a parent account</a><a class="btn secondary" href="#plans">See the plans</a></p>
    </div>
    <div class="fart water" data-tilt="8">{REPORT_ART}</div>
  </div>
</section>
<section style="padding-top:20px" id="plans">
  <div class="wrap">
    <div class="switch"><span>My child studies in</span>
      <div class="tabs" role="tablist" id="track-tabs" aria-label="Level">
        <button role="tab" aria-selected="true" data-value="school">Std 5 to 10</button>
        <button role="tab" aria-selected="false" data-value="junior">Std 11 &amp; 12</button>
        <button role="tab" aria-selected="false" data-value="degree">Degree college</button>
      </div></div>
    {plan_finder()}
    <div class="plans">
      {plan_card("free")}{plan_card("four")}{plan_card("all", "Most chosen", True)}{plan_card("year", "Best value")}
    </div>
    <p class="note" style="margin-top:18px">Tap a plan to see each feature in detail and how it helps your child. All prices include taxes. 7-day full refund on your
    first payment of any plan.</p>
  </div>
</section>
<section class="band-sand">
  <div class="wrap">
    <div class="section-head reveal"><h2>Side by side</h2><p class="lead">Move across the table to compare.</p></div>
    <div class="scroll-x reveal"><table class="compare">
      <thead><tr><th>What you get</th><th>Free</th><th>Basic</th><th>Complete</th><th>Yearly</th></tr></thead>
      <tbody>{table}</tbody></table></div>
  </div>
</section>
<section class="band-sand">
  <div class="wrap grid2">
    <div class="reveal"><h2>Your child's school isn't on Flairbary? Check tests yourself</h2>
      <p class="lead">Create an account on the website, add your child, and photograph any test: the question paper, the answer key if you have one,
      and your child's answer pages. Flairbary reads the paper, knows an MCQ from a sum from a long answer, and marks each question the way a board
      examiner would, usually within minutes.</p>
      <p class="lead">Basic: <span data-cfg=tests.basic>4</span> tests a month. Complete and Yearly: <span data-cfg=tests.complete>10</span>. Need more? Add <span data-cfg=tests.addon>20</span> tests a month for <span data-cfg=price.tests_addon>₹49</span> a month. If your child's school or tuition class joins Flairbary later, you can link your
      account to it; we check with the class first, and your plan carries on.</p>
      <a class="btn" href="login.html#parent">Create a parent account</a></div>
    <div class="card reveal" data-tilt="6"><h3>What you send</h3><ol style="margin:0;padding-left:20px;line-height:1.8">
      <li>Photos of the question paper</li><li>The answer key or model answers, if you have them</li><li>Photos of your child's answer pages</li></ol>
      <p class="muted" style="margin-top:12px">You get the marks for every question, what was missing, the topic to practise, and practice questions.</p></div>
  </div>
</section>
<section>
  <div class="wrap grid2">
    <div class="reveal"><h2>Child in a tuition class and a school?</h2>
      <p class="lead">If both use Flairbary, the second one is half price, adjusted to the days left on your plan, and both renew together.
      Without it, copies from the second class are still checked and you still get the marks.</p></div>
    <div class="card reveal" data-tilt="6"><h3>Refer parents, earn <span data-cfg=referral.bonus>₹300</span></h3><p>When <span data-cfg=referral.count>10</span> parents you refer take a plan and their <span data-cfg=refund.days>7</span>-day refund period ends,
      <span data-cfg=referral.bonus>₹300</span> credit is added to your Flairbary account for your next payments. It stays valid for <span data-cfg=referral.months>5</span> months.</p>
      <a class="btn secondary" href="join.html">How parents join</a></div>
  </div>
</section>
<dialog class="drawer" id="plan-drawer" aria-labelledby="d-name">
  <div class="d-head"><button class="close" id="d-close" aria-label="Close">×</button>
    <h2 id="d-name"></h2><div class="price" id="d-price"></div><p id="d-sub" style="margin:6px 0 0;color:#a9d6de"></p></div>
  <div class="d-body"><div id="d-features"></div>
    <div class="actions"><a class="btn" id="d-cta" href="#">{WA_ICON}Choose on WhatsApp</a><a class="btn secondary" href="faq.html">Questions?</a></div></div>
</dialog>
"""


def parents_script(B: dict) -> str:
    return f"<script>window.FLAIRBARY_PLANS={json.dumps(plans_data(B), ensure_ascii=False)};</script>"


# ---------------------------------------------------------------- sample report

def sample(B: dict) -> str:
    return f"""
<section class="hero" style="padding-bottom:30px">
  <div class="bubbles" data-bubbles="10"></div>
  <div class="wrap"><h1>Open a sample report</h1>
    <p class="lead">This is what a parent on a plan receives after a test. Tap through each part.</p>
    <div class="tabs" role="tablist" id="demo-tabs" data-group="demo" aria-label="Part of the report">
      <button role="tab" aria-selected="true" data-value="report">Report</button>
      <button role="tab" aria-selected="false" data-value="voice">Voice note</button>
      <button role="tab" aria-selected="false" data-value="progress">Progress</button>
      <button role="tab" aria-selected="false" data-value="helper">Study helper</button>
    </div></div>
</section>
<section style="padding-top:10px">
  <div class="wrap grid2" style="align-items:start">
    <div class="report-card">
      <div data-panel-group="demo" data-panel="report">
        <div class="r-score">18/20</div>
        <div class="r-title">Riya · Std 7 · Science · Unit Test 2</div>
        <p><strong>18 out of 20.</strong> 3 more than last time.</p>
        <ul><li><strong>Q1 (4/4)</strong> Correct diagram of the plant cell, all labels.</li>
        <li><strong>Q2 (5/5)</strong> Clear steps; units written.</li>
        <li><strong>Q3 (2½/4)</strong> 'Sunlight' missing from the definition of photosynthesis; chlorophyll not named.</li>
        <li><strong>Q4 (6½/7)</strong> One example short in the list of adaptations.</li></ul>
        <p><strong>Practise tonight:</strong> 1. Define photosynthesis in one line. 2. Name what a leaf needs to make food. 3. Give two adaptations of desert plants.</p>
        <p class="muted">Checked by Flairbary, confirmed by Mrs. Kulkarni.</p>
      </div>
      <div data-panel-group="demo" data-panel="voice" hidden>
        <div class="r-title">The voice note for this report</div>
        <p>Every report comes with a voice note like this, in the language the parent chooses. Play the real sample:</p>
        {vnote("mr", "मराठी")}
        {vnote("hi", "हिंदी")}
        {vnote("en", "English")}
        <p class="muted" style="margin-top:12px">It says the same as the written report: 18 out of 20, why marks were lost in questions 3 and 4, and what to practise tonight.</p>
      </div>
      <div data-panel-group="demo" data-panel="progress" hidden>
        <div class="r-title">Riya's Science, this term</div>
        <svg viewBox="0 0 420 220" class="stroke-draw" role="img" aria-label="Marks rising from 55% to 90% over five tests">
          <g stroke="#d6ecef"><line x1="40" y1="30" x2="410" y2="30"/><line x1="40" y1="100" x2="410" y2="100"/><line x1="40" y1="170" x2="410" y2="170"/></g>
          <g font-size="12" fill="#4d6670"><text x="0" y="34">100%</text><text x="6" y="104">60%</text><text x="6" y="174">20%</text>
          <text x="52" y="200">Jun</text><text x="132" y="200">Jul</text><text x="212" y="200">Aug</text><text x="292" y="200">Sep</text><text x="372" y="200">Oct</text></g>
          <path d="M60 117 L140 108 L220 82 L300 64 L380 47" fill="none" stroke="#1cc6d8" stroke-width="5" stroke-linecap="round" stroke-linejoin="round"/>
          <g fill="#ffb21e"><circle cx="60" cy="117" r="6"/><circle cx="140" cy="108" r="6"/><circle cx="220" cy="82" r="6"/><circle cx="300" cy="64" r="6"/><circle cx="380" cy="47" r="7"/></g>
        </svg>
        <p><span class="pill">Photosynthesis ×3</span><span class="pill">Units ×2</span></p>
        <p class="muted">Topics that keep coming back are shown with how often they cost marks.</p>
      </div>
      <div data-panel-group="demo" data-panel="helper" hidden>
        <div class="r-title">Study helper</div>
        <div data-chat style="display:flex;flex-direction:column;background:#e7f3f1;border-radius:14px;padding:6px 0 12px">
          <div class="bubble me">How do I help Riya remember the photosynthesis definition?</div>
          <div class="bubble">Try the "3 things a leaf needs" trick: sunlight, water, carbon dioxide. Ask Riya to say them while touching three fingers, then make the sentence: "Plants make food from water and carbon dioxide using sunlight." 🌿</div>
          <div class="bubble me">Can you solve Q3 for her?</div>
          <div class="bubble">Let's have her try first! Hint: what does the green colour in leaves (chlorophyll) catch? Ask her to write the definition with that word, and send me a photo if she's unsure.</div>
        </div>
      </div>
    </div>
    <div>
      <div class="card" style="margin-bottom:18px"><h3>Written to be acted on</h3><p>Every lost mark has a reason a child can fix, and practice questions on exactly that.</p></div>
      <div class="card" style="margin-bottom:18px"><h3>Checked by the teacher</h3><p>Anything uncertain goes to the teacher before the report is sent.</p></div>
      <div class="card"><h3>Your language</h3><p>Marathi, Hindi, English, Gujarati or Urdu, for the report and the voice note separately.</p>
        <a class="btn" href="parents.html">See parent plans</a></div>
    </div>
  </div>
</section>
{marked_copy()}
"""


# ---------------------------------------------------------------- teachers

def contact_band(title: str, text: str, role: str) -> str:
    return f"""<div class="contact-pricing reveal"><div><h3>{title}</h3><p>{text}</p></div>
<a class="btn sun" href="contact.html?role={role}">Contact for pricing</a></div>"""


def stack_copies() -> str:
    rows = [("Roll 7", "19/20"), ("Roll 12", "14/20"), ("Roll 15", "17/20"), ("Roll 21", "9/20"), ("Roll 24", "16/20"), ("Roll 30", "18/20")]
    lines = ["Q1. x = 4", "Q2. 24 cm²", "Q3. 3/4 = 0.75", "Q4. Area = l × b"]
    return "".join(
        f'<div class="copy" data-i="{i}"><div class="roll">{r}</div>{"<br>".join(lines)}<span class="mk">{m}</span></div>'
        for i, (r, m) in enumerate(rows))


def teachers(B: dict) -> str:
    return f"""
<section class="hero" style="padding-bottom:40px">
  <div class="bubbles" data-bubbles="10"></div>
  <div class="wrap grid2">
    <div><h1>Check 40 copies before your chai gets cold</h1>
      <p class="lead">Scan your class by turning pages under your phone. Flairbary marks every answer with step marks, flags what it is unsure
      about, and sends parents their reports for you.</p>
      <div class="actions"><a class="btn" href="{wa(B, "Hi, I am a teacher")}">{WA_ICON}Start free on WhatsApp</a><a class="btn secondary" href="contact.html?role=tuition">Contact for pricing</a></div>
      <p class="note">Want to see it with your own class first? <a href="contact.html?role=tuition&amp;topic=trial">Ask for a free 7-day trial</a>: you add your question paper, scan the copies and see the marks.</p></div>
    <div><div class="stack" id="stack" role="img" aria-label="A pile of answer copies that fans out and shows each student's marks">{stack_copies()}</div>
      <p class="stack-hint">Move across the pile to fan it out · tap a copy to lift it</p></div>
  </div>
</section>
{scan_video()}
<section style="padding-top:30px">
  <div class="wrap">
    {time_calc()}
    {scan_block()}
    <div class="fblock reveal"><div><h2>Free for every teacher</h2>
      <ul class="ticks"><li>Unlimited copies for students whose parents have a plan</li><li>150 more copies a month for everyone else</li>
      <li>Scan a whole class by turning pages under your phone</li><li>Class result sheet after every test</li>
      <li>Every parent gets the marks, without you typing them</li></ul></div>
      <div class="fart water" data-tilt="8"><svg viewBox="0 0 360 240" width="360" class="stroke-draw" role="img" aria-label="Result sheet with class average and weak questions">
        <rect x="10" y="10" width="340" height="220" rx="16" fill="#fff"/><text x="30" y="46" font-family="Bricolage Grotesque" font-weight="700" font-size="18" fill="#08313f">Std 8 · Maths · 32 copies</text>
        <g font-size="13" fill="#4d6670"><text x="30" y="84">75%+</text><text x="30" y="118">50–74%</text><text x="30" y="152">35–49%</text><text x="30" y="186">below 35%</text></g>
        <g><rect x="100" y="72" width="140" height="16" rx="8" fill="#1cc6d8"/><rect x="100" y="106" width="200" height="16" rx="8" fill="#1cc6d8"/>
        <rect x="100" y="140" width="60" height="16" rx="8" fill="#ffb21e"/><rect x="100" y="174" width="56" height="16" rx="8" fill="#de3b3b"/></g>
        <path d="M262 186 l8 8 l18 -20" fill="none" stroke="#de3b3b" stroke-width="3" stroke-linecap="round"/></svg></div></div>
    <div class="fblock reveal"><div><h2>Every batch kept apart</h2>
      <p class="lead">Teach Std 8 in the morning, Std 8 again in the evening and Std 9 after that? Make a batch for each. Every batch has its
      own roll list, papers, results, lesson plans and parents' link, and you switch between them in one tap.</p>
      <ul class="ticks"><li>Roll numbers only need to be unique within a batch</li><li>Each batch's parents join with their own link</li>
      <li>On WhatsApp, send “class Std 9” to switch</li></ul></div>
      <div class="fart water" style="display:block"><div class="report-card" style="width:100%;max-width:360px"><div class="r-title">Patil Classes</div>
        <p style="margin:0 0 6px"><b>Std 8 Morning</b> · 32 students</p><p style="margin:0 0 6px"><b>Std 8 Evening</b> · 28 students</p><p style="margin:0"><b>Std 9</b> · 35 students</p></div></div></div>
    <div class="fblock reveal"><div><h2>Teacher Pro</h2>
      <ul class="ticks"><li>Up to 1,000 copies a month for students without a plan</li><li>Your own logo on every parent's report</li>
      <li>Subject-wise result sheet with detailed analysis and what to re-teach</li><li>Private dashboard with charts and suggestions, and its link by email every Monday</li></ul></div>
      <div class="fart sand" data-tilt="8"><div class="report-card" style="width:100%;max-width:360px"><div class="r-title">Bright Minds Classes</div>
        <p class="muted" style="margin:0">Your logo here, on every report</p><hr style="border:0;border-top:1px solid #d6ecef">
        <p style="margin:0"><strong>Re-teach next class:</strong><br>1. Fractions with unlike denominators (Q4, 31%).<br>2. Units in answers (lost in 11 copies).</p></div></div></div>
    <div class="fblock reveal"><div><h2>Lesson planner</h2>
      <p class="lead">An add-on for Teacher Pro. Choose the chapter you will teach next, tested or not, and get a plan for the period.
      Once a chapter has been tested, the plan is built around what your own students got wrong.</p>
      <ul class="ticks"><li>Pick any chapter from the syllabus list, or type your own</li>
      <li>What to revise first, with your class's score on those earlier topics</li>
      <li>Steps to teach it, a board example and questions to ask the class</li>
      <li>The mistakes to watch for: your own students' mistakes once the chapter is tested</li>
      <li>Groups by score with roll numbers, an activity and homework</li>
      <li>Periods of 30 to 60 minutes; print it, save it as a PDF or open it on your phone</li></ul>
      <p class="note">Send “lesson maths Fractions” on WhatsApp for a plan at any time.</p></div>
      <div class="fart sand" style="display:block">{lesson_art()}</div></div>
    <div class="fblock reveal"><div><h2>Paper Maker</h2>
      <p class="lead">An add-on for Teacher Pro. Choose the standard, subject, total marks, topics, questions from each topic and how hard they
      should be. Edit any question with a click; the answer key is made for you, and copies are checked against it straight away.</p>
      <ul class="ticks"><li>30 new question papers a month</li><li>Questions written fresh for you, never copied from another class</li><li>Marathi, Hindi or English medium</li><li>Figures drawn to scale: triangles, graphs, circuits, lens diagrams, labelled diagrams and outline maps, or your own picture</li><li>One figure or passage with several questions, (a), (b), (c), like board papers</li></ul></div>
      <div class="fart water" id="pm-demo" style="display:block">
        <p style="margin:0 0 8px;font-weight:700">Try it: Std 7 Maths, fractions</p>
        <div class="row" style="display:flex;gap:16px;flex-wrap:wrap;align-items:center">
          <label>Total marks <b id="pm-marks-v">20</b><br><input id="pm-marks" type="range" min="10" max="30" step="5" value="20"></label>
          <label>Difficulty<br><select id="pm-diff" style="font:inherit;padding:6px 10px;border-radius:10px;border:2px solid #d6ecef"><option value="easy">Easy</option><option value="medium" selected>Medium</option><option value="hard">Hard</option></select></label>
        </div>
        <ol id="pm-out" style="margin:14px 0 0;padding-left:22px;line-height:1.5"></ol>
        <p class="note" style="margin:10px 0 0">A taste of the real thing, with sample questions.</p>
      </div></div>
    {earn_block("tuition")}
    {contact_band("Pricing for your class", "Tell us how many students and subjects you teach and we will send pricing for Teacher Pro, Paper Maker and the Lesson planner.", "tuition")}
  </div>
</section>
"""


# ---------------------------------------------------------------- schools

def schools(B: dict) -> str:
    divisions = [
        ("8A · Maths", 44, "#ffb21e", "Fractions with unlike denominators: 31%. 14 students below 35%.", "One extra fractions period for 8A this week."),
        ("8A · Science", 66, "#1cc6d8", "Units missing in 11 copies; diagrams strong.", "A five-minute units drill before the next test."),
        ("8B · Maths", 71, "#1cc6d8", "Fractions: 82%, the best in Std 8.", "Share 8B's fractions worksheet with 8A."),
        ("8B · English", 79, "#1cc6d8", "Grammar strong. Letter format cost marks in 6 copies.", "Show one model letter in class."),
        ("9A · Geography", 38, "#de3b3b", "Map work: 29%. 19 students below 35%.", "Practise map labelling on outline maps, then re-test."),
    ]
    bars = "".join(
        f'<button type="button" class="bar-row" data-weak="{w}" data-do="{d}" aria-pressed="{"true" if i == 0 else "false"}"><span>{n}</span>'
        f'<span class="bar-track"><span class="bar-fill" style="--w:{v}%;background:{c}"></span></span><b>{v}%</b></button>'
        for i, (n, v, c, w, d) in enumerate(divisions))
    first = divisions[0]
    return f"""
<section class="hero" style="padding-bottom:40px">
  <div class="bubbles" data-bubbles="10"></div>
  <div class="wrap grid2">
    <div><h1>Every unit test, every division, analysed</h1>
      <p class="lead">For schools, junior colleges and degree colleges. Teachers scan a whole class by turning pages under a phone; the Principal or Head of Department sees how
      every standard is doing, with clear suggestions, every week.</p>
      <div class="actions"><a class="btn" href="contact.html?role=school">Contact for pricing</a><a class="btn secondary" href="how-it-works.html">How it works</a></div></div>
    <div class="report-card" data-tilt="7"><div class="r-title">Sunrise School · last 30 days</div><p class="muted">640 copies · overall 61% · tap a class</p>{bars}
      <div class="bar-detail" id="bar-detail" aria-live="polite"><p><strong>Weak spot:</strong> <span id="bd-weak">{first[3]}</span></p>
      <p><strong>Suggestion:</strong> <span id="bd-do">{first[4]}</span></p></div></div>
  </div>
</section>
{scan_video("How your teachers send copies")}
<section style="padding-top:30px">
  <div class="wrap">
    <div class="fblock reveal"><div><h2>For every standard</h2>
      <ul class="ticks"><li>Your syllabus set up for each standard, any number of divisions</li><li>Every student's copy checked, with or without a parent plan</li>
      <li>Teachers, or a staff member they choose, scan a class in minutes; copies sort themselves by roll number</li>
      <li>Up to 3,500 copies a month per division (4,000 for degree colleges)</li><li>Your school's logo on every report</li></ul></div>
      <div class="fart water" data-tilt="8">{PHOTO}</div></div>
    <div class="fblock reveal"><div><h2>For teachers</h2>
      <ul class="ticks"><li>Division and standard result sheets, subject by subject</li><li>What to re-teach, and which students need help now</li>
      <li>Private dashboard, and the link by email every Monday</li><li>Paper Maker: model question papers with answer keys</li><li>Lesson planner: a plan for any chapter, using the division's own results</li></ul></div>
      <div class="fart sand" data-tilt="8">{MARKED}</div></div>
    <div class="fblock reveal"><div><h2>Lesson planner for each standard</h2>
      <p class="lead">Switch it on for the standards you choose. Every teacher of that standard can plan any chapter, tested or not, for any
      division and subject. Once a chapter is tested, the plan is built around that division's own mistakes.</p>
      <ul class="ticks"><li>A plan for the period: what to revise first, steps to teach, a board example and questions for the class</li>
      <li>Groups by score with roll numbers, so the weakest students get help first</li><li>An activity, homework, and a reminder of the next logged test</li>
      <li>Paper Maker is a separate add-on: 30 question papers a month per standard, in Marathi, Hindi or English medium</li></ul>
      <p class="note">Teachers send “lesson maths Fractions” on WhatsApp, or open the Lesson planner page.</p></div>
      <div class="fart water" style="display:block">{lesson_art("8A")}</div></div>
    <div class="fblock reveal"><div><h2>For the Principal or Head of Department</h2>
      <ul class="ticks"><li>Whole-school or department analysis every week</li><li>Classes and subjects that need attention, first</li>
      <li>Suggestions for teachers and for the management</li><li>Only you see the whole-institution view</li></ul></div>
      <div class="fart water" data-tilt="8"><div class="report-card" style="max-width:380px"><div class="r-title">This week's analysis</div>
        <p style="margin:6px 0">Overall 61%, up 3 points. 8A Maths needs attention on fractions (44%).</p>
        <p style="margin:0">1. One extra fractions period for 8A. 2. Share 8B's worksheet. 3. Check units in Science answers.</p></div></div></div>
    <div class="fblock reveal"><div><h2>Parents stay in the loop</h2>
      <p class="lead">Each division gets its own parent link. Every parent gets the marks; parents who take a plan also get full reports, voice notes
      and a study helper, so practice continues at home.</p></div>
      <div class="fart sand" data-tilt="8">{REPORT_ART}</div></div>
    {earn_block("school")}
    {contact_band("Pricing for your school or college", "Tell us your standards and divisions and we will send pricing, including Paper Maker and the Lesson planner.", "school")}
  </div>
</section>
"""


# ---------------------------------------------------------------- trust

def trust(B: dict) -> str:
    return f"""
<section class="hero" style="padding-bottom:40px">
  <div class="bubbles" data-bubbles="10"></div>
  <div class="wrap grid2">
    <div><h1>Careful with marks. Careful with children's data.</h1>
      <p class="lead">How Flairbary keeps checking accurate, and what happens to every photo and every mark.</p></div>
    <div class="fart water" data-tilt="8">{READ_TWICE}</div>
  </div>
</section>
<section style="padding-top:20px">
  <div class="wrap">
    <div class="section-head reveal"><h2>How marks stay accurate</h2></div>
    <div class="grid3">
      <div class="card reveal" data-tilt="6"><h3>Read twice</h3><p>Every page is read twice, separately. Where the two readings disagree, the answer is flagged instead of guessed.</p></div>
      <div class="card reveal" data-tilt="6"><h3>Teacher confirms</h3><p>Low-confidence answers, essays, maps, constructions and translations go to the teacher before any report is sent.</p></div>
      <div class="card reveal" data-tilt="6"><h3>Learns from corrections</h3><p>Every mark a teacher changes is remembered, with the reason, and used for similar answers by that teacher next time.</p></div>
      <div class="card reveal" data-tilt="6"><h3>Every handwriting</h3><p>Notes on each student's handwriting are kept, so difficult writing gets easier to read over the year.</p></div>
      <div class="card reveal" data-tilt="6"><h3>Blurred photo? Retake.</h3><p>Pages that are too dark, blurred or cut off are sent back straight away with what to fix.</p></div>
      <div class="card reveal" data-tilt="6"><h3>Practice feedback</h3><p>Reports help students improve. They are not official board or university marks.</p></div>
    </div>
  </div>
</section>
{life_slider()}
<section class="band-sea">
  <div class="bubbles" data-bubbles="10"></div>
  <svg class="wave-top" viewBox="0 0 1440 60" preserveAspectRatio="none" aria-hidden="true" style="color:#08313f"><path d="M0 60V30C120 8 240 0 360 14s240 40 360 36 240-38 360-40 240 18 360 30v20Z" fill="currentColor"/></svg>
  <div class="wrap grid2">
    <div class="reveal"><h2>Privacy by design</h2>
      <ul class="ticks" style="color:#e7f8fa"><li>A parent's consent before any copy of their child is checked</li><li>Photos deleted after 30 days, unless a parent on a plan chooses to keep them for the school year</li>
      <li>Parents can stop corrections being used for learning, or delete their data, by WhatsApp</li><li>Dashboards are private links that expire after 7 days</li>
      <li>Built for India's Digital Personal Data Protection Act</li></ul>
      <p><a href="privacy.html">Read the Privacy Policy</a></p></div>
    <div class="report-card reveal" data-tilt="6"><div class="r-title">Your controls on WhatsApp</div>
      <p><strong>optout</strong> — don't use corrected answers for learning<br><strong>storage</strong> — keep or don't keep copies for the year<br>
      <strong>delete</strong> — remove your data<br><strong>cancel</strong> — stop your plan renewing</p></div>
  </div>
</section>
"""


# ---------------------------------------------------------------- about

def about(B: dict) -> str:
    return f"""
<section class="hero" style="padding-bottom:40px">
  <div class="bubbles" data-bubbles="10"></div>
  <div class="wrap grid2">
    <div><h1>Built in Mumbai, for Maharashtra's classrooms</h1>
      <p class="lead">Flairbary is made by {B["legal"]}, in Chembur, Mumbai. We started with one question: why does a parent only find out what went
      wrong when the report card arrives?</p></div>
    <div class="fart sand" data-tilt="8">{PHOTO}</div>
  </div>
</section>
<section style="padding-top:20px">
  <div class="wrap grid2" style="align-items:start">
    <div class="reveal">
      <h2>What we believe</h2>
      <p>A test is only useful if the child learns from it. That needs the marks, and the reason behind every lost mark, while the topic is still fresh.</p>
      <p>Teachers already know this, but checking forty copies by hand leaves no time to write a note for every child. Flairbary does the checking
      and the writing, and the teacher stays in charge of every mark.</p>
      <p>And a parent should be able to understand the report, so it comes in the language the family speaks at home.</p>
    </div>
    <div class="reveal">
      <h2>What we hold ourselves to</h2>
      <ul class="ticks"><li>Every student's copy checked, whether or not the parent pays</li><li>The teacher confirms anything uncertain</li>
      <li>Help children learn, never hand them answers to copy</li><li>Children's data kept only as long as needed</li><li>Fair, simple prices, and a 7-day full refund</li></ul>
    </div>
  </div>
</section>
<section class="band-sand">
  <div class="wrap grid2">
    <div class="reveal"><h2>Company details</h2>
      <p>{B["legal"]}<br>{B["address"]}<br>Email: <a href="mailto:{B["email"]}">{B["email"]}</a><br>Phone / WhatsApp: {B["phone"]}</p></div>
    <div class="reveal"><h2>Work with us</h2><p>Teachers, schools and colleges who want to try Flairbary with a class: we would like to hear from you.</p>
      <a class="btn" href="contact.html">Get in touch</a></div>
  </div>
</section>
"""


# ---------------------------------------------------------------- FAQ

FAQ = [
    ("Parents", [
        ("Is it really free to have my child's copies checked?", "Yes. Every copy the teacher sends is checked for every student. Without a plan you get the marks and the topic to practise on WhatsApp at 6 pm the next day, and the first full report for each child is free."),
        ("Can I use Flairbary if my child's school or tuition class doesn't?", "Yes. Create a parent account at <a href='login.html#parent'>flairbary.in</a>, add your child and choose a plan. Then photograph any test: the question paper, the answer key if you have it, and your child's answer pages. Basic includes <span data-cfg=tests.basic>4</span> such tests a month; Complete and Yearly include <span data-cfg=tests.complete>10</span>. For <span data-cfg=price.tests_addon>₹49</span> a month you can add <span data-cfg=tests.addon>20</span> more."),
        ("I forgot my password. What do I do?", "On the <a href='login.html#forgot'>Sign in</a> page, choose “Forgot password?” and enter your email. We send a link to choose a new password, to the email you confirmed. If you used Flairbary on WhatsApp before signing up on the website, choose “First time on the website?” instead."),
        ("My child's class joined Flairbary after I signed up. Can I link it?", "Yes. On your child's page, enter the class code from the class's Flairbary join link and your child's roll number. We check with the class before linking. Your plan carries on as it is and also covers that class's copies."),
        ("What does a plan add?", "The full report within minutes of checking, with corrections drawn on the copy and step marks for sums and long answers, a voice note in your language, the study helper on WhatsApp, practice every evening at 9 pm, a weekly home mini-test, revision before logged tests, a live progress page, practice papers to print and the option to keep copies for the school year. See <a href='parents.html'>parent plans</a>."),
        ("Can Flairbary read Marathi and Hindi answers, even in poor handwriting?", "Yes. Answers in Marathi, Hindi and English are read, including untidy handwriting. Each page is read twice; where the two readings disagree or a word can't be made out, that answer goes to the teacher (or, for your own tests, is shown as unsure) instead of being guessed."),
        ("If my child's school or class uses Flairbary, do the tests I check go to the teacher?", "No. Tests you check yourself stay with your family: the report comes to you, and nothing is sent to the teacher, the school or the tuition class. Your child doesn't need to be linked to any class to use this. Tests the school or class gives are scanned by the teacher or their staff, and those reports come to you too."),
        ("How do practice papers work?", "On a plan, choose “Get a practice paper” on your child's page, pick the subject and, if you like, a chapter. You get a 20-mark paper in the board's pattern to print (a new paper is first checked by our team, usually within a day). When your child has written it, choose “Check the answers” and photograph the answer pages. Checking it counts as one of your monthly tests."),
        ("Does my child have to write the exact words of the answer key?", "No. Answers in your child's own words get full marks when the idea is right and complete. Facts such as dates, names, numbers, units and formulas must be correct, and a teacher can mark a question that needs exact wording, such as a definition. Where it is unclear whether an answer shows the idea, the teacher checks it."),
        ("What do we get on days without a test?", "On a plan: at 9 pm, one question to ask your child and 3 short practice questions from chapters already taught; send your child's answers and they are checked. Once a week, send “mini test” for a 20-minute home test built around your child's own mistakes, checked straight away. To stop the 9 pm message, send “practice off”."),
        ("Which subjects are checked?", "Std 5 to 10: English, Hindi, Marathi, Sanskrit, Science, Maths, History and Geography. Std 11 and 12: the subjects of your stream, Science (Physics, Chemistry, Biology, Maths), Commerce (Accountancy, Economics, Organisation of Commerce, Secretarial Practice, Maths) or Arts (History, Geography, Political Science, Economics, Psychology, Sociology), plus languages. Degree colleges: the subjects of your course."),
        ("Which languages are available?", "Reports and voice notes in Marathi, Hindi, English, Gujarati and Urdu. You choose the report language and the voice-note language separately."),
        ("Will the study helper do my child's homework?", "No. It explains, gives hints and similar worked examples, and asks your child to try. It will not write out a graded answer to copy."),
        ("My child is in a tuition class and a school. Do I pay twice?", "The second class is half price, adjusted to the days left on your current plan, and both renew together. Without it, copies from the second class are still checked and you get the marks."),
        ("How do refunds work?", "Full refund within 7 days of your first payment of any plan, no questions asked. See the <a href='refund.html'>Refund Policy</a>."),
    ]),
    ("Teachers", [
        ("Do I need to install an app?", "No. You work in a WhatsApp chat with Flairbary and, whenever you like, on your dashboard at flairbary.in. The dashboard updates by itself as question papers, scans and marks come in."),
        ("How do I send a whole class's copies?", "Send “scan” on WhatsApp and open the link on your phone. Put the phone on a stand (or rest it on a steel glass) looking down at the desk, and turn the pages. Each page is captured by itself and copies are sorted by the name and roll number on the front page. Open booklets are captured two pages at a time. You can also choose photos or a PDF you already have."),
        ("What if a student forgets the roll number, or pages get mixed up?", "A copy or page Flairbary cannot place for certain is not guessed. It waits on your check-and-fix page with the reason, and one tap puts it with the right student. Copies already placed go for marking straight away."),
        ("What if the handwriting is hard to read?", "Each page is read twice. Where the readings disagree, or the answer is unclear, it comes to you to confirm before any report goes out."),
        ("Can I change a mark?", "Yes. Open the copy on your dashboard (from the result sheet, or the link in Flairbary's WhatsApp message) and change the mark, with the reason if you like. Flairbary remembers the reason and applies it to similar answers next time. On WhatsApp, “fix 12 q3 2 reason” works too."),
        ("Can I see which parents have joined?", "Yes. Students on your dashboard shows how many of your students have a parent on Flairbary, which ones don't yet, and each parent's name and mobile number, whether they joined through your parents' link or asked us to link their child. You can download the list for a spreadsheet. Principals see the same for every division."),
        ("I teach several standards and batches. Can I keep them apart?", "Yes. Make a batch for each one in Settings, for example Std 8 Morning, Std 8 Evening and Std 9. Each batch has its own roll list (roll numbers only need to be unique within a batch), papers, results, Planner and parents' link. Switch batch from the menu at the top of the page, or send “class Std 9” on WhatsApp."),
        ("Do students have to match my answer key word for word?", "No. Your key shows the points each answer needs; answers in the student's own words get the marks when the idea is right. Send “exact 3” (or tick Exact on the class page) for a question that needs exact wording, such as a definition."),
        ("What do parents' evening practice questions cover?", "Only chapters your class has done: chapters in your checked papers count by themselves, and you can add others with “taught maths Fractions”. Log a test with “test maths 20 dec Fractions” and parents on a plan get a short revision plan in the 5 days before."),
        ("What is in a lesson plan?", "A plan for one period (30 to 60 minutes) for the chapter you choose, tested or not: what to revise first, with your class's score on those topics; what students should be able to show by the end; steps to teach it; a board example; the mistakes to watch for (your own students' mistakes once the chapter has been tested); questions to ask the class; an activity; groups by score with roll numbers; and homework. It is the Lesson planner add-on. Send “lesson maths Fractions” on WhatsApp, or use it on your free trial's class page."),
        ("Can the teachers who work with me use Flairbary too?", "Yes. Add them under <b>Staff</b> after you sign in. Each gets their own sign-in, works on your class's roll list, and chooses 2 subjects for the year: they see and add papers only in those subjects. Staff access is charged per staff member for each year."),
        ("How much do Teacher Pro, Paper Maker, the Lesson planner and staff access cost?", "<a href='contact.html?role=tuition'>Contact us</a> with your class size and we will send pricing."),
    ]),
    ("Schools and colleges", [
        ("How do we start?", "<a href='contact.html?role=school'>Contact us</a> with your standards and divisions. We set up your syllabus and send a staff code; teachers join on WhatsApp, or the Principal adds them on the website."),
        ("How do teachers get access?", "Each teacher has their own access, paid for each year by the school or college. Every teacher chooses 2 subjects for the year and checks papers in those subjects. If a teacher chooses the wrong subjects, they raise a ticket and we change them."),
        ("Who sees the whole-school analysis?", "Only the Principal or Head of Department registered with us."),
        ("Do teachers get lesson plans?", "Yes, for standards with the Lesson planner: any chapter, for any division and subject, built around that division's results once the chapter is tested. Teachers send “lesson maths Fractions” on WhatsApp or open the Lesson planner page."),
        ("Are these official marks?", "No. Reports are practice feedback for unit tests and internal tests, not official board or university marks."),
    ]),
    ("Privacy", [
        ("How long are photos kept?", "Photos are deleted about a day after the copy is marked; the marks and the report stay. For a child on a plan, the checked copy is kept as a PDF for 30 days, or until the end of the academic year if you choose. See the <a href='privacy.html'>Privacy Policy</a>."),
        ("What is the checked copy?", "Your child's own answer sheet, checked in red pen: the marks for every answer, the exact line where marks were lost with a short note beside it, then a page that explains each lost mark (what was written, what was needed, why marks went, and how to write it next time). It comes as a link in the report, in the language your child wrote in. Families on a plan get it after every test; families without a plan get it once, with their first full report."),
        ("Why do class test reports wait for the teacher?", "For tests from your child's school or class, the teacher looks through the checked copies first and then sends the reports to parents. Until then, your dashboard says the teacher is still looking at the test."),
        ("Can my child's teacher see my number?", "Yes, once you link your child to their class, school or college on Flairbary. The class's teachers, and the Principal or Head of Department, see your name and mobile number next to your child on their roll list, so they can reach you. They don't see other children's parents, and nobody else sees your number."),
        ("Can I delete my data?", "Yes. Delete your profile in Settings on the website, send “delete” on WhatsApp, or email us. See the <a href='privacy.html'>Privacy Policy</a>."),
    ]),
]


def faq(B: dict) -> str:
    groups = "".join(
        f'<div class="faq-group"><h2>{g}</h2>' + "".join(f'<details class="faq"><summary>{q}</summary><div class="a"><p>{a}</p></div></details>' for q, a in items) + "</div>"
        for g, items in FAQ)
    return f"""
<section class="hero" style="padding-bottom:30px"><div class="wrap"><h1>Questions, answered</h1>
  <p class="lead">Type a word to find it fast.</p>
  <input id="faq-search" class="faq-search" type="search" placeholder="Search, for example: refund, language, marks" aria-label="Search questions"></div></section>
<section style="padding-top:0"><div class="wrap" style="max-width:860px">{groups}
  <p style="margin-top:30px">Still have a question? <a href="contact.html">Contact us</a> or message us on <a href="{wa(B, "Hi")}">WhatsApp</a>.</p></div></section>
"""


# ---------------------------------------------------------------- contact

def contact(B: dict) -> str:
    return f"""
<section class="hero" style="padding-bottom:30px">
  <div class="bubbles" data-bubbles="10"></div>
  <div class="wrap grid2" style="align-items:start">
    <div><h1>Talk to us</h1>
      <p class="lead">Pricing for tuition classes, schools and colleges is set for your size. Tell us about your classes and we will reply within one
      working day.</p>
      <div class="card" style="margin-top:24px"><h3>Customer support</h3>
        <p>Email: <a href="mailto:{B["email"]}">{B["email"]}</a><br>Phone / WhatsApp: {B["phone"]}<br>Monday to Saturday, 10:00–18:00 IST</p></div>
    </div>
    <form class="contact card" data-wa="{B["wa"]}" data-email="{B["email"]}">
      <h2 style="font-size:28px;margin:0">Contact for pricing</h2>
      <label>I would like to know about
        <select name="topic"><option value="pricing">Pricing</option><option value="trial">A free 7-day trial for my class</option>
        <option value="commission">Commission for my class, school or college</option>
        <option value="both">Pricing and commission</option></select></label>
      <label>Your name<input name="name" required autocomplete="name"></label>
      <label>I am
        <select name="role"><option value="tuition">A tuition teacher or coaching class</option><option value="school">A school or junior college</option>
        <option value="college">A degree college</option><option value="parent">A parent or student</option></select></label>
      <div class="two"><label>Institution or class name<input name="org" autocomplete="organization"></label>
        <label>City<input name="city" autocomplete="address-level2"></label></div>
      <label>About how many students?<input name="students" inputmode="numeric"></label>
      <label>Message<textarea name="msg" placeholder="Standards, subjects, anything you would like to know"></textarea></label>
      <div class="actions" style="margin:0"><button class="btn" type="submit" value="wa">{WA_ICON}Send on WhatsApp</button>
        <button class="btn secondary" type="submit" value="mail">Send by email</button></div>
      <p class="note" style="margin:0">This opens WhatsApp or your email app with the message ready to send.</p>
    </form>
  </div>
</section>
<section class="band-sand" id="grievance">
  <div class="wrap grid2">
    <div><h2>Registered business</h2><p>{B["legal"]}<br>{B["address"]}</p></div>
    <div><h2>Grievance Officer</h2><p>For complaints about the service, payments or personal data: {B["owner"]}, {B["legal"]}.<br>
      Email: <a href="mailto:{B["email"]}">{B["email"]}</a> (subject: "Grievance"). We acknowledge grievances within 48 hours and aim to resolve them within 15 days.</p></div>
  </div>
</section>
"""


def pages(B: dict) -> dict:
    """name -> (title, body, description, script)"""
    return {
        "index.html": ("Flairbary – answer copies checked on WhatsApp", home(B),
                       "Handwritten answer copies checked on WhatsApp for Std 5–12 and degree colleges in Maharashtra, with reports for parents in their language.",
                       home_script()),
        "how-it-works.html": ("How it works – Flairbary", how(B), "How teachers, parents and schools use Flairbary on WhatsApp.", ""),
        "parents.html": ("Plans for parents and students – Flairbary", parents(B), "Free checking for every copy, and plans from ₹169 a month.", parents_script(B)),
        "sample-report.html": ("Sample report – Flairbary", sample(B), "See the report, voice note, progress page and study helper parents get.", ""),
        "teachers.html": ("For tuition teachers – Flairbary", teachers(B), "Check answer copies on WhatsApp, with result sheets, question papers and lesson plans.", ""),
        "schools.html": ("For schools and colleges – Flairbary", schools(B), "Unit tests checked for every division, with analysis for teachers and the Principal.", ""),
        "trust.html": ("Accuracy and privacy – Flairbary", trust(B), "How Flairbary keeps marks accurate and children's data private.", ""),
        "about.html": ("About us – Flairbary", about(B), "Flairbary Industries Pvt. Ltd., Chembur, Mumbai.", ""),
        "faq.html": ("FAQ – Flairbary", faq(B), "Answers for parents, teachers, schools and colleges.", ""),
        "contact.html": ("Contact – Flairbary", contact(B), "Contact Flairbary for pricing, support and grievances.", ""),
    }
