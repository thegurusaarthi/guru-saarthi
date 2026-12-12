"""Builds the static Flairbary website (index + policy pages) into this folder.

Run:  python3 website/build.py
Edit business details in BUSINESS below; every page picks them up.
"""

from pathlib import Path

OUT = Path(__file__).parent

BUSINESS = {
    "brand": "Flairbary",
    "legal": "Flairbary Industries Pvt. Ltd.",
    "owner": "Amit Pratap Pawar",
    "address": "32/23 Saraswati Baugh, near Dominos Pizza, Chembur Naka, Chembur, Mumbai (Suburban), Maharashtra 400071, India",
    "email": "help@flairbary.in",
    "phone": "+91 98205 43299",
    "wa": "919820543299",
    "domain": "flairbary.in",
    "updated": "12 December 2026",
}
B = BUSINESS


def page(title: str, body: str, description: str) -> str:
    return f"""<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>{title}</title>
<meta name="description" content="{description}">
<link rel="stylesheet" href="style.css">
</head>
<body>
<header class="site"><div class="wrap">
  <a class="logo" href="index.html">Flair<span>bary</span></a>
  <nav><a href="index.html#how">How it works</a><a href="index.html#pricing">Pricing</a><a href="join.html">Join a class</a><a href="contact.html">Contact</a></nav>
</div></header>
{body}
<footer class="site"><div class="wrap cols">
  <div>
    <strong>{B["legal"]}</strong><br>
    {B["address"]}<br>
    Email: <a style="display:inline" href="mailto:{B["email"]}">{B["email"]}</a> · Phone/WhatsApp: {B["phone"]}
  </div>
  <div>
    <a href="terms.html">Terms of Service</a>
    <a href="privacy.html">Privacy Policy</a>
    <a href="refund.html">Refund &amp; Cancellation Policy</a>
    <a href="delivery.html">Service Delivery Policy</a>
    <a href="contact.html">Contact &amp; Grievances</a>
  </div>
</div>
<div class="wrap" style="margin-top:16px">© 2026 {B["legal"]}. All prices in Indian Rupees (INR), inclusive of applicable taxes.</div>
</footer>
</body>
</html>
"""


INDEX = f"""
<main>
<div class="wrap hero">
  <p class="devanagari">उत्तरपत्रिका तपासणी, आता WhatsApp वर</p>
  <h1>AI checks answer copies on WhatsApp, in minutes.</h1>
  <p class="lead">Flairbary checks handwritten answer copies for tuition classes, schools, junior colleges and degree colleges in Maharashtra
  (State Board, CBSE, ICSE). Parents and students get clear reports, voice notes and a study helper in the language they choose.</p>
  <a class="btn" href="https://wa.me/{B["wa"]}?text=Hi">Start on WhatsApp</a>
  <a class="btn secondary" href="#pricing">See pricing</a>
</div>

<section id="how"><div class="wrap">
  <h2>How it works</h2>
  <p class="sub">No app to install. Everything happens in a WhatsApp chat.</p>
  <div class="grid">
    <div class="card"><div class="step">STEP 1</div><h3>Teacher sends the paper</h3><p>A photo of the question paper, and the answer key if there is one.</p></div>
    <div class="card"><div class="step">STEP 2</div><h3>Teacher sends the copies</h3><p>Photos of each student's answer pages, with the roll number.</p></div>
    <div class="card"><div class="step">STEP 3</div><h3>AI marks question by question</h3><p>Step marks, as examiners give them. Unclear answers are flagged to the teacher for confirmation, never guessed.</p></div>
    <div class="card"><div class="step">STEP 4</div><h3>Parents get the report</h3><p>Marks, where marks were lost, practice questions and a voice note in Marathi, Hindi, English or another language.</p></div>
  </div>
</div></section>

<section><div class="wrap">
  <h2>Why parents and teachers trust it</h2>
  <p class="sub">English, Hindi, Marathi, Sanskrit, Science, Maths, History and Geography for Std 5 to 12, and course subjects for degree colleges.</p>
  <div class="grid">
    <div class="card"><h3>Checked by AI, confirmed by your teacher</h3><p>Any answer the AI is unsure about goes to the teacher before the report is sent.</p></div>
    <div class="card"><h3>Learns from teachers</h3><p>Every correction a teacher makes is remembered and used for similar answers, so checking gets more accurate over time.</p></div>
    <div class="card"><h3>Reads real handwriting</h3><p>Each page is read twice independently. Photos that are too blurred are sent back for a retake.</p></div>
    <div class="card"><h3>See progress, not just marks</h3><p>Weak topics are tracked test after test, so you can see what improved and what needs practice.</p></div>
    <div class="card"><h3>Ask anything about the syllabus</h3><p>Paid plans include a study helper on WhatsApp. It explains step by step and gives hints, so the child learns instead of copying answers.</p></div>
    <div class="card"><h3>Private by design</h3><p>Parents give consent before any copy is checked. Photos are deleted after 30 days, or kept for the school year only if the parent chooses.</p></div>
  </div>
</div></section>

<section id="pricing"><div class="wrap">
  <h2>Pricing</h2>
  <p class="sub">All prices in INR, inclusive of taxes. The first report for every child is free.</p>

  <h3>Parents and students · tuition classes, schools and junior colleges (Std 5 to 12)</h3>
  <div class="grid">
    <div class="card"><span class="tag">Free</span><div class="price">₹0</div>
      <ul class="ticks"><li>Every copy checked, marks at 6 pm the next day</li><li>Marks and the topic that needs practice</li><li>First full report free</li></ul></div>
    <div class="card"><span class="tag">Monthly</span><div class="price">₹149 <small>/ month</small></div>
      <ul class="ticks"><li>Any 4 subjects</li><li>Detailed report after every test</li><li>3 voice notes daily and practice questions</li><li>Report within minutes of checking</li><li>Study helper for syllabus questions</li><li>Live progress page and weak-topic tracking</li><li>Copies kept for the school year (optional)</li></ul></div>
    <div class="card featured"><span class="tag">Most chosen</span><div class="price">₹199 <small>/ month</small></div>
      <ul class="ticks"><li>All 8 subjects</li><li>Everything in the ₹149 plan</li><li>Upload school test copies too</li></ul></div>
    <div class="card"><span class="tag">Yearly</span><div class="price">₹1,499 <small>/ year</small></div>
      <ul class="ticks"><li>All subjects of your course for 12 months</li><li>Everything in the ₹199 plan</li><li>Saves ₹889 on monthly</li></ul></div>
  </div>

  <h3 style="margin-top:28px">Parents and students · degree colleges</h3>
  <div class="grid">
    <div class="card"><span class="tag">Free</span><div class="price">₹0</div>
      <ul class="ticks"><li>Every copy checked, marks at 6 pm the next day</li><li>Marks and the topic that needs practice</li><li>First full report free</li></ul></div>
    <div class="card"><span class="tag">Monthly</span><div class="price">₹349 <small>/ month</small></div>
      <ul class="ticks"><li>Any 4 subjects</li><li>Detailed report after every test</li><li>3 voice notes daily and practice questions</li><li>Report within minutes of checking, study helper, live progress page and year-long storage (optional)</li></ul></div>
    <div class="card featured"><span class="tag">Monthly</span><div class="price">₹499 <small>/ month</small></div>
      <ul class="ticks"><li>All subjects of your course</li><li>Everything in the ₹349 plan</li></ul></div>
    <div class="card"><span class="tag">Yearly</span><div class="price">₹2,499 <small>/ year</small></div>
      <ul class="ticks"><li>All subjects of your course for 12 months</li><li>Everything in the ₹499 plan</li></ul></div>
  </div>
  <p class="note">Same child in a tuition class and a school or college? The plan for the second class is half price (₹75, ₹99 or ₹749 a
  year; degree ₹175, ₹249 or ₹1,249 a year). The first payment covers only the days left on your current plan, then both renew together.<br>
  Refer parents and earn: when 10 parents you refer start a paid plan and their 7-day refund period is over, you get ₹300 credit
  in your Flairbary account, usable for 5 months.</p>

  <h3 style="margin-top:28px">Tuition teachers</h3>
  <div class="grid">
    <div class="card"><span class="tag">Free</span><div class="price">₹0</div>
      <ul class="ticks"><li>Unlimited copies for children whose parents subscribe</li><li>150 other copies a month</li><li>Class result sheet</li><li>Private dashboard with charts</li></ul></div>
    <div class="card featured"><span class="tag">Teacher Pro</span><div class="price">₹499 <small>/ month</small></div>
      <ul class="ticks"><li>Unlimited copies for children whose parents subscribe</li><li>Up to 1,000 other copies a month</li><li>Your own logo on reports</li><li>Subject-wise result sheet with detailed analysis and suggestions</li><li>Dashboard with suggestions, by WhatsApp or weekly email</li></ul></div>
    <div class="card"><span class="tag">Pro add-on</span><div class="price">₹99 <small>/ month</small></div>
      <ul class="ticks"><li>Paper Maker: 30 model question papers a month</li><li>You choose standard, subject, marks, topics and difficulty</li><li>Edit any question with a click</li><li>Answer key made for you; copies are checked against it straight away</li></ul></div>
  </div>

  <h3 style="margin-top:28px">Schools, junior colleges and degree colleges</h3>
  <div class="grid">
    <div class="card"><span class="tag">Schools &amp; junior colleges</span><div class="price">₹1,499 <small>/ standard / year</small></div>
      <ul class="ticks"><li>Syllabus onboarding for the standard, any number of divisions</li><li>Unlimited copies for children whose parents subscribe</li><li>Up to 3,500 copies a month per division*</li><li>School's own logo on reports</li><li>Division and standard result sheets with subject-wise analysis and suggestions for teachers</li><li>Whole-school analysis and suggestions for the Principal</li><li>Dashboards for teachers and the Principal, weekly email</li></ul></div>
    <div class="card"><span class="tag">Degree colleges</span><div class="price">₹2,499 <small>/ standard / year</small></div>
      <ul class="ticks"><li>Syllabus onboarding for the year of the course, any number of divisions</li><li>Unlimited copies for students who subscribe</li><li>Up to 4,000 copies a month per division*</li><li>College's own logo on reports</li><li>Division and standard result sheets with subject-wise analysis and suggestions for teachers</li><li>Department-wide analysis and suggestions for the Head of Department</li><li>Dashboards for teachers and the HoD, weekly email</li></ul></div>
  </div>
  <p class="note">Paper Maker for schools and colleges: ₹999 per standard per year (fair use: 30 papers per standard a month).</p>
  <p class="note">* Each division starts with 800 copies a month for students without a paid plan, plus 100 more for every paying parent or
  student in that division, up to the limit shown. Copies of subscribed students are always unlimited.<br>
  Tuition classes, schools and colleges earn 30% of the subscriptions of parents who join through them. Schools and colleges earn it for a
  division in any month in which at least half of that division has a paid plan.</p>
  <p class="note">Reports are practice feedback to help students improve; they are not official board or university marks. 7-day full refund
  on your first payment of any plan, see the <a href="refund.html">Refund &amp; Cancellation Policy</a>.</p>
</div></section>
</main>
"""

CONTACT = f"""
<main class="wrap legal">
<h1>Contact &amp; Grievances</h1>
<p class="updated">We reply within 1 working day (Monday to Saturday, 10:00–18:00 IST).</p>
<h2>Customer support</h2>
<p>Email: <a href="mailto:{B["email"]}">{B["email"]}</a><br>
Phone / WhatsApp: {B["phone"]}<br>
WhatsApp chat: <a href="https://wa.me/{B["wa"]}">wa.me/{B["wa"]}</a></p>
<h2>Registered business</h2>
<p>{B["legal"]}<br>{B["address"]}</p>
<h2>Grievance Officer</h2>
<p>For complaints about the service, payments or personal data, contact our Grievance Officer:<br>
{B["owner"]}, {B["legal"]}<br>Email: <a href="mailto:{B["email"]}">{B["email"]}</a> (subject: "Grievance")<br>
We acknowledge grievances within 48 hours and aim to resolve them within 15 days.</p>
</main>
"""

TERMS = f"""
<main class="wrap legal">
<h1>Terms of Service</h1>
<p class="updated">Last updated: {B["updated"]}</p>
<p>These terms govern your use of Flairbary, a WhatsApp-based answer-copy checking and reporting service operated by
{B["legal"]} ("Flairbary", "we", "us"), {B["address"]}. By using the service or paying for a plan you agree to these terms.</p>

<h2>1. The service</h2>
<p>Teachers at tuition classes, schools, junior colleges and degree colleges send photos of question papers and students' handwritten
answer copies to our WhatsApp number. Our software, which uses artificial intelligence, suggests marks and feedback. Parents and students
on a paid plan receive detailed reports, voice notes, practice questions and a study helper on WhatsApp in the language they choose.
Teachers may review and change any mark.</p>

<h2>2. Practice feedback, not official marks</h2>
<p>Marks and feedback are for practice and learning only. They are not official marks of any board, school or examination authority,
and may contain errors. Do not rely on them for admissions, results or any official purpose.</p>

<h2>3. Who can use it</h2>
<p>Teachers and parents or legal guardians aged 18 or over. Students under 18 may use the service only through a parent or guardian
who has given consent, as described in our <a href="privacy.html">Privacy Policy</a>.</p>

<h2>4. Plans and payment</h2>
<p>Prices are listed on our <a href="index.html#pricing">website</a> in Indian Rupees and include applicable taxes. Payments are
processed by Zoho Payments; we do not see or store your card or bank details. Monthly plans renew every month by UPI AutoPay or
payment link until cancelled. Teacher Pro is billed monthly to the teacher. The onboarding fee for schools and colleges is billed per
standard (or year of a degree course) for one academic year.</p>
<p><strong>Copy limits.</strong> Copies of students on a paid plan are unlimited. Copies of other students count towards the monthly
limit of the teacher's or institution's plan. For schools and colleges, each division starts with 500 such copies a month plus 100 for
every paying parent or student in that division, up to the limit of the plan.</p>
<p><strong>Second class for the same child.</strong> If a child on a paid plan is also linked through a second tuition class,
school or college, full reports for that second class need the second-class plan at half the price of the child's plan. The first
payment covers only the days left on the current plan; after that both plans renew on the same date. Without it, copies from the second
class are still checked and the marks are shared.</p>
<p><strong>Checking times.</strong> Copies of students on a paid plan are usually checked within minutes, and their parents get the report
straight away. Copies of other students are checked within 24 hours, and their parents get the marks at 6 pm on the day after the copy
was sent.</p>
<p><strong>Dashboards and email.</strong> Teachers, Principals, Heads of Department and parents on a paid plan can open a private
dashboard through a link sent on WhatsApp, valid for 7 days. Teachers and Principals may ask for the link by email every week. Do not
forward these links: they show students' marks.</p>
<p><strong>Paper Maker.</strong> Paper Maker writes new model question papers and answer keys with AI. Teachers must check every
question and answer before use. It learns only patterns from checked papers (question types, marks and how students scored); it does not
copy any school's or teacher's questions into another's paper. Teacher Pro add-on: ₹99 a month for 30 papers. Schools and colleges: ₹999
per standard per academic year, fair use 30 papers per standard a month.</p>
<p><strong>Fair use.</strong> Paid plans include up to 3 voice notes a day from the study helper, in addition to report voice notes.
Written answers from the study helper are included within reasonable personal use. The study helper is for learning: it explains and
gives hints, and it may decline to write out graded homework or test answers.</p>

<h2>5. Cancellation and refunds</h2>
<p>See our <a href="refund.html">Refund &amp; Cancellation Policy</a>.</p>

<h2>6. Your responsibilities</h2>
<p>Teachers must share the Flairbary consent link with parents and must only send copies of students whose parents have agreed.
You must not send content that is unlawful, offensive, or that you have no right to share, and must not misuse or attempt to
disrupt the service.</p>

<h2>7. Income share and referral credit</h2>
<p>Tuition classes, schools and colleges earn 30% of the subscription payments of parents and students who join through them. A school
or college earns it for a division only in months in which at least half of the students of that division have a paid plan. Each
subscription earns one share only, for the tuition class, school or college through which the parent or student joined first.
Shares are paid monthly to a bank or UPI account after deduction of any taxes required by law.</p>
<p>A parent or student on a paid plan who refers others gets ₹300 credit when 10 people they referred have started a paid plan and
the 7-day refund period of each has ended. Credit can be used only towards Flairbary plans, cannot be exchanged for cash, and expires
5 months after it is given.</p>

<h2>8. Intellectual property</h2>
<p>You keep all rights in the papers and answer copies you send. You give us permission to process them to provide the service and,
unless a parent opts out, to use corrected answers without names to improve checking accuracy. The Flairbary name, software and
reports format belong to {B["legal"]}.</p>

<h2>9. Availability and liability</h2>
<p>We aim to keep the service available but do not guarantee uninterrupted operation. To the extent permitted by law, our total
liability for any claim relating to the service is limited to the amount you paid us in the 3 months before the claim.</p>

<h2>10. Suspension</h2>
<p>We may suspend or close an account that breaks these terms, after notice where reasonable.</p>

<h2>11. Changes</h2>
<p>We may update these terms. We will post the new version here and tell subscribers on WhatsApp before material changes take effect.</p>

<h2>12. Governing law</h2>
<p>These terms are governed by the laws of India. Courts in Mumbai, Maharashtra, have exclusive jurisdiction.</p>

<h2>13. Contact</h2>
<p>{B["email"]} · {B["phone"]} · {B["address"]}</p>
</main>
"""

PRIVACY = f"""
<main class="wrap legal">
<h1>Privacy Policy</h1>
<p class="updated">Last updated: {B["updated"]}</p>
<p>{B["legal"]} ("Flairbary") respects your privacy. This policy explains what we collect, why, and your rights, including under
India's Digital Personal Data Protection Act, 2023.</p>

<h2>1. What we collect</h2>
<ul>
<li>WhatsApp number and display name of teachers and parents.</li>
<li>Teacher's name, area, boards, standards and subjects taught.</li>
<li>Child's roll number, first name (optional), board and standard.</li>
<li>Photos of question papers and answer copies, the text read from them, and the marks and feedback.</li>
<li>Parent's chosen subjects and languages, and the date of consent.</li>
<li>Payment status and plan. Card, UPI and bank details are handled by Zoho Payments, not by us.</li>
<li>Questions asked to the study helper, and its answers, to provide the service and keep it safe.</li>
<li>Email addresses that teachers, Principals and Heads of Department give us for the weekly dashboard email, sent through our email
provider (Brevo).</li>
<li>For schools and colleges: the institution's name, standards, divisions and the contact details of the staff who use the service.</li>
</ul>

<h2>2. Children's data and parental consent</h2>
<p>We process a child's answer copies only after a parent or legal guardian has given consent on WhatsApp. We do not use children's
data for advertising, tracking or profiling, and we do not sell it.</p>

<h2>3. Why we use it</h2>
<p>To check answer copies, send results and reports, take payments, provide support, keep records required by law, and improve
checking accuracy. Corrected answers are stored without names to improve accuracy; parents can opt out at any time by sending
<em>optout</em> on WhatsApp.</p>

<h2>4. Who we share it with</h2>
<p>Only with service providers that help us run the service, under contract: Meta (WhatsApp messaging), Google (AI processing on paid
services that do not use your data to train their models), Supabase (secure database and storage), and Zoho (payments and accounting).
We share data with authorities only when the law requires it.</p>

<h2>5. How long we keep it</h2>
<p>Photos of answer copies are deleted 30 days after upload. If a parent or student on a paid plan chooses to keep their copies for
the school or college year, the photos are kept until the end of that academic year (31 May, or the academic year end set by the school or college) and then
deleted. If the plan ends, the 30-day rule applies again. A copy of the photos can be requested by email before deletion.
This choice can be changed at any time by sending <em>storage</em> on WhatsApp. Marks and reports are kept while the account is active. Payment records
are kept as long as tax law requires. When you ask us to delete your data, we do so within 7 days, except records we must keep by law.</p>

<h2>6. Your rights</h2>
<p>You can ask to see, correct or delete your data, withdraw consent, or name someone to act for you. Send <em>delete</em> on WhatsApp
or email {B["email"]}. Withdrawing consent stops further processing; it does not affect what was done before.</p>

<h2>7. Security</h2>
<p>Data is encrypted in transit and stored in access-controlled systems. Only authorised staff can access it, for support and quality checks.</p>

<h2>8. Grievance Officer</h2>
<p>{B["owner"]}, {B["legal"]}, {B["address"]} · {B["email"]}. If you are not satisfied with our response, you may complain to the
Data Protection Board of India.</p>

<h2>9. Changes</h2>
<p>We will post any change here and tell users on WhatsApp before material changes take effect.</p>
</main>
"""

REFUND = f"""
<main class="wrap legal">
<h1>Refund &amp; Cancellation Policy</h1>
<p class="updated">Last updated: {B["updated"]}</p>

<h2>7-day full refund</h2>
<p>If you are not happy, ask for a refund within 7 days of your first payment for any plan: parent and student plans (₹149, ₹199,
₹349 or ₹499 monthly, ₹1,499 or ₹2,499 yearly, and second-class plans), Teacher Pro (₹499 monthly), Paper Maker (₹99 monthly, or
₹999 per standard per year), or the onboarding fee for schools and colleges (₹1,499 or
₹2,499 per standard per year). We will refund the full amount, no questions asked.</p>
<p>Referral credit is not refundable or exchangeable for cash. If a payment made partly with credit is refunded, the credit is returned
to your Flairbary account with its original expiry date.</p>

<h2>Cancelling a plan</h2>
<p>You can cancel any time by sending <em>cancel</em> on WhatsApp or emailing {B["email"]}. Auto-renewal stops immediately.</p>

<h2>After 7 days</h2>
<p>After the first 7 days, payments are not refundable. If you cancel, your plan stays active until the end of the period you have
already paid for (month or year).</p>

<h2>Failed or duplicate payments</h2>
<p>If money was deducted but the plan was not activated, or you were charged twice, write to us with the payment reference. We will
activate the plan or refund the extra amount.</p>

<h2>How refunds are paid</h2>
<p>Refunds go back to the original payment method through Zoho Payments within 5–7 working days of approval. Your bank may take
longer to show the credit.</p>

<h2>Contact</h2>
<p>{B["email"]} · {B["phone"]}</p>
</main>
"""

DELIVERY = f"""
<main class="wrap legal">
<h1>Service Delivery Policy</h1>
<p class="updated">Last updated: {B["updated"]}</p>
<p>Flairbary is a digital service. Nothing is shipped physically.</p>
<h2>How the service is delivered</h2>
<p>Everything is delivered on WhatsApp to the number used to sign up. A plan starts as soon as payment is confirmed, usually within
a few minutes, and a confirmation message is sent on WhatsApp.</p>
<h2>Delivery time</h2>
<p>Checked results usually arrive within 2 to 15 minutes of the teacher sending a copy. Answers that need the teacher's confirmation
are sent after the teacher confirms them.</p>
<h2>If something does not arrive</h2>
<p>If a plan is not active within 1 hour of payment, or a report does not arrive within 24 hours, contact {B["email"]} or
{B["phone"]}. See also our <a href="refund.html">Refund &amp; Cancellation Policy</a>.</p>
</main>
"""

JOIN = f"""
<main class="wrap legal">
<h1>Join your child's class on Flairbary</h1>
<p>Enter the class code from your child's tuition class, school or college. If another parent invited you, their referral code is
filled in already. Tapping the button opens WhatsApp with a message ready to send.</p>
<form id="join" class="card" style="max-width:520px" onsubmit="return go(event)">
  <label for="code"><strong>Class code</strong> (8 letters and numbers, from the teacher's link)</label><br>
  <input id="code" name="code" required pattern="[A-Za-z0-9]{{6,12}}" autocomplete="off"
    style="width:100%;padding:10px;margin:6px 0 14px;font-size:16px;border:1px solid #ccc;border-radius:8px">
  <label for="ref"><strong>Referral code</strong> (optional)</label><br>
  <input id="ref" name="ref" pattern="[A-Za-z0-9]{{4,10}}" autocomplete="off"
    style="width:100%;padding:10px;margin:6px 0 18px;font-size:16px;border:1px solid #ccc;border-radius:8px">
  <button class="btn" type="submit" style="border:0;cursor:pointer">Continue on WhatsApp</button>
</form>
<p class="note">After you send the message, Flairbary asks for your language and your consent before anything is saved.
See our <a href="privacy.html">Privacy Policy</a>.</p>
<script>
  const q = new URLSearchParams(location.search);
  const clean = (v) => (v || "").replace(/[^A-Za-z0-9]/g, "");
  document.getElementById("code").value = clean(q.get("code"));
  document.getElementById("ref").value = clean(q.get("ref"));
  function go(e) {{
    e.preventDefault();
    const code = clean(document.getElementById("code").value).toLowerCase();
    const ref = clean(document.getElementById("ref").value).toUpperCase();
    const text = "JOIN " + code + (ref ? " REF " + ref : "");
    location.href = "https://wa.me/{B["wa"]}?text=" + encodeURIComponent(text);
    return false;
  }}
</script>
</main>
"""

DASHBOARD = (Path(__file__).parent / "dashboard_body.html").read_text(encoding="utf-8")
PAPER_MAKER = (Path(__file__).parent / "paper_maker_body.html").read_text(encoding="utf-8")

PAGES = {
    "index.html": ("Flairbary – AI answer-copy checking on WhatsApp", INDEX,
                   "AI checks handwritten answer copies for Std 5–12 on WhatsApp, with reports for parents in their language."),
    "contact.html": ("Contact & Grievances – Flairbary", CONTACT, "Contact Flairbary support and our Grievance Officer."),
    "terms.html": ("Terms of Service – Flairbary", TERMS, "Terms of Service for Flairbary."),
    "privacy.html": ("Privacy Policy – Flairbary", PRIVACY, "How Flairbary collects, uses and protects personal data."),
    "refund.html": ("Refund & Cancellation Policy – Flairbary", REFUND, "Flairbary refund and cancellation policy."),
    "delivery.html": ("Service Delivery Policy – Flairbary", DELIVERY, "How Flairbary delivers its digital service."),
    "join.html": ("Join a class – Flairbary", JOIN, "Join your child's tuition class, school or college on Flairbary."),
    "dashboard.html": ("Dashboard – Flairbary", DASHBOARD, "Your private Flairbary dashboard."),
    "paper-maker.html": ("Paper Maker – Flairbary", PAPER_MAKER, "Make model question papers with answer keys."),
}

for name, (title, body, desc) in PAGES.items():
    (OUT / name).write_text(page(title, body, desc), encoding="utf-8")
(OUT / "CNAME").write_text(B["domain"] + "\n")
print("built", ", ".join(PAGES))
