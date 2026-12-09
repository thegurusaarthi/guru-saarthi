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
    "updated": "10 December 2026",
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
  <nav><a href="index.html#how">How it works</a><a href="index.html#pricing">Pricing</a><a href="contact.html">Contact</a></nav>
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
  <h1>AI checks your students' answer copies on WhatsApp, in minutes.</h1>
  <p class="lead">Flairbary helps tuition teachers in Maharashtra check handwritten answer copies for Std 5 to 12 (State Board, CBSE, ICSE).
  Parents get clear reports and voice notes in the language they choose.</p>
  <a class="btn" href="https://wa.me/{B["wa"]}?text=Hi">Start on WhatsApp</a>
  <a class="btn secondary" href="#pricing">See pricing</a>
</div>

<section id="how"><div class="wrap">
  <h2>How it works</h2>
  <p class="sub">No app to install. Everything happens in a WhatsApp chat.</p>
  <div class="grid">
    <div class="card"><div class="step">STEP 1</div><h3>Teacher sends the paper</h3><p>A photo of the question paper, and the answer key if there is one.</p></div>
    <div class="card"><div class="step">STEP 2</div><h3>Teacher sends the copies</h3><p>Photos of each student's answer pages, with the roll number.</p></div>
    <div class="card"><div class="step">STEP 3</div><h3>AI marks question by question</h3><p>Step marks, as board examiners give them. Unclear answers are flagged to the teacher, never guessed.</p></div>
    <div class="card"><div class="step">STEP 4</div><h3>Parents get the report</h3><p>Marks, where marks were lost, practice questions and a voice note in Marathi, Hindi, English or another language.</p></div>
  </div>
</div></section>

<section><div class="wrap">
  <h2>Subjects and boards</h2>
  <p class="sub">English, Hindi, Marathi, Sanskrit, Science, Maths, History and Geography · Maharashtra State Board, CBSE and ICSE · Std 5 to 12.</p>
  <div class="grid">
    <div class="card"><h3>Learns from teachers</h3><p>Every correction a teacher makes is remembered and used for similar answers, so checking gets more accurate over time.</p></div>
    <div class="card"><h3>Reads real handwriting</h3><p>Each page is read twice independently. Photos that are too blurred are sent back for a retake.</p></div>
    <div class="card"><h3>Private by design</h3><p>Parents give consent before any copy is checked. Photos are deleted after 30 days.</p></div>
  </div>
</div></section>

<section id="pricing"><div class="wrap">
  <h2>Pricing</h2>
  <p class="sub">Free for teachers. Parents choose a plan for detailed reports. All prices in INR, inclusive of taxes.</p>
  <div class="grid">
    <div class="card"><span class="tag">Teachers</span><div class="price">Free</div>
      <ul class="ticks"><li>Unlimited copies for children whose parents subscribe</li><li>100 other copies a month</li><li>Class result sheet</li></ul></div>
    <div class="card"><span class="tag">Parents</span><div class="price">₹129 <small>/ month</small></div>
      <ul class="ticks"><li>Any 3 subjects</li><li>Detailed report after every test</li><li>Voice note and practice questions</li></ul></div>
    <div class="card featured"><span class="tag">Parents · most chosen</span><div class="price">₹199 <small>/ month</small></div>
      <ul class="ticks"><li>All 8 subjects</li><li>Upload school test copies too</li><li>Monthly progress graph</li></ul></div>
    <div class="card"><span class="tag">Parents</span><div class="price">₹1,499 <small>/ year</small></div>
      <ul class="ticks"><li>All 8 subjects for 12 months</li><li>Saves ₹889 on monthly</li></ul></div>
  </div>
  <div class="grid" style="margin-top:20px">
    <div class="card"><span class="tag">Teachers</span><div class="price">₹499 <small>/ month</small></div><p>Teacher Pro: up to 1,500 copies a month and your own logo on reports.</p></div>
    <div class="card"><span class="tag">Std 10 &amp; 12</span><div class="price">₹299 <small>one-time</small></div><p>Pre-Board Mock Pack: 5 full mock papers checked with detailed feedback.</p></div>
  </div>
  <p class="note">Reports are practice feedback to help students improve; they are not official board marks. 7-day full refund on your first payment of any plan, see the <a href="refund.html">Refund &amp; Cancellation Policy</a>.</p>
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
<p>Tuition teachers send photos of question papers and students' handwritten answer copies to our WhatsApp number. Our software, which
uses artificial intelligence, suggests marks and feedback. Parents who subscribe receive detailed reports, voice notes and practice
questions on WhatsApp in the language they choose. Teachers may review and change any mark.</p>

<h2>2. Practice feedback, not official marks</h2>
<p>Marks and feedback are for practice and learning only. They are not official marks of any board, school or examination authority,
and may contain errors. Do not rely on them for admissions, results or any official purpose.</p>

<h2>3. Who can use it</h2>
<p>Teachers and parents or legal guardians aged 18 or over. Students under 18 may use the service only through a parent or guardian
who has given consent, as described in our <a href="privacy.html">Privacy Policy</a>.</p>

<h2>4. Plans and payment</h2>
<p>Prices are listed on our <a href="index.html#pricing">website</a> in Indian Rupees and include applicable taxes. Payments are
processed by Zoho Payments; we do not see or store your card or bank details. Monthly plans renew every month by UPI AutoPay or
payment link until cancelled. Teacher Pro is billed monthly to the teacher.</p>

<h2>5. Cancellation and refunds</h2>
<p>See our <a href="refund.html">Refund &amp; Cancellation Policy</a>.</p>

<h2>6. Your responsibilities</h2>
<p>Teachers must share the Flairbary consent link with parents and must only send copies of students whose parents have agreed.
You must not send content that is unlawful, offensive, or that you have no right to share, and must not misuse or attempt to
disrupt the service.</p>

<h2>7. Teacher income share</h2>
<p>Teachers who invite parents may receive a share of the parent subscriptions from their students, as stated to them in writing on
WhatsApp. Shares are paid monthly to the teacher's bank or UPI account after deduction of any taxes required by law.</p>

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
<p>Photos of answer copies are deleted 30 days after upload. Marks and reports are kept while the account is active. Payment records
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
<p>If you are not happy, ask for a refund within 7 days of your first payment for any plan (₹129 or ₹199 monthly, ₹1,499 yearly,
₹299 Pre-Board Mock Pack, or ₹499 Teacher Pro). We will refund the full amount, no questions asked.</p>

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

PAGES = {
    "index.html": ("Flairbary – AI answer-copy checking on WhatsApp", INDEX,
                   "AI checks handwritten answer copies for Std 5–12 on WhatsApp, with reports for parents in their language."),
    "contact.html": ("Contact & Grievances – Flairbary", CONTACT, "Contact Flairbary support and our Grievance Officer."),
    "terms.html": ("Terms of Service – Flairbary", TERMS, "Terms of Service for Flairbary."),
    "privacy.html": ("Privacy Policy – Flairbary", PRIVACY, "How Flairbary collects, uses and protects personal data."),
    "refund.html": ("Refund & Cancellation Policy – Flairbary", REFUND, "Flairbary refund and cancellation policy."),
    "delivery.html": ("Service Delivery Policy – Flairbary", DELIVERY, "How Flairbary delivers its digital service."),
}

for name, (title, body, desc) in PAGES.items():
    (OUT / name).write_text(page(title, body, desc), encoding="utf-8")
(OUT / "CNAME").write_text(B["domain"] + "\n")
print("built", ", ".join(PAGES))
