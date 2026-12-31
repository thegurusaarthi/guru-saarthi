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
    "updated": "17 December 2026",
}
B = BUSINESS


from pages import layout, pages  # noqa: E402
from editable import tag_page  # noqa: E402


def page(title: str, body: str, description: str, name: str = "") -> str:
    return layout(B, name, title, body, description)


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
<p><strong>Tests parents check themselves.</strong> Parents on a paid plan can upload a question paper, its answer key and their
child's answer pages on flairbary.in to have the test checked: up to <span data-cfg=tests.basic>4</span> tests a month on Basic and <span data-cfg=tests.complete>10</span> a month on Complete and Yearly, for each
child on a plan. Photos of school tests sent on WhatsApp count in the same number. A parent of a child on a paid plan can add <span data-cfg=tests.addon>20</span> more tests a
month for <span data-cfg=price.tests_addon>₹49</span> a month; the add-on is not available on the free service and ends when the child's plan ends. The count starts again on the
first day of each month; unused tests do not carry over.</p>
<p><strong>Practice papers.</strong> Parents on a paid plan can ask for practice papers for their child, up to <span data-cfg=practice.per_day>3</span> a day for each child.
Practice papers are written by Flairbary for practice, checked by our team before any family gets them, shared between families and never repeated for the same child. Checking a
practice paper counts as one of the month's tests. They are not board or university papers.</p>
<p><strong>Tests a parent checks.</strong> Tests and homework a parent checks themselves are checked for that family only. They are
not sent to the child's teacher, school, college or tuition class. Tests a school, college or tuition class gives are scanned by its
teachers or staff.</p>
<p><strong>Detailed feedback.</strong> On a paid plan, reports can include step marks for sums and long answers, the kind of each mistake,
corrections drawn on the photos of the copy, a presentation tip and, for tests a parent checks, the points a full-mark answer needed. Like
all Flairbary marks, this is practice feedback and may differ from how a school, board or university examiner would mark.</p>
<p><strong>Free trials.</strong> Flairbary may give a free trial to a teacher or tuition class, a school or college, or a parent, for
the number of days we tell them. During a trial every feature is provided at no charge, and the families of students in a trial class or
school (and a trial parent's children) have the features of the Complete plan until the trial ends. A trial ends on its end date with no
charge and nothing renews by itself; plans bought during a trial are not affected by it. Flairbary may extend or end a trial early.</p>
<p><strong>Staff access.</strong> Schools, colleges and tuition classes pay a yearly fee for each staff member who uses Flairbary, as agreed
with us. Each staff member chooses <span data-cfg=staff.subjects>2</span> subjects for each paid year and can check papers only in those subjects. A staff member who chose the wrong
subjects can raise a ticket; we change them after checking.</p>
<p><strong>Linking to a class later.</strong> A parent who signed up on the website can ask to link their child to a tuition class, school or
college that uses Flairbary. We link only after checking with the class that the child belongs to it. The parent's plan continues unchanged.</p>
<p><strong>Second class for the same child.</strong> If a child on a paid plan is also linked through a second tuition class,
school or college, full reports for that second class need the second-class plan at half the price of the child's plan. The first
payment covers only the days left on the current plan; after that both plans renew on the same date. Without it, copies from the second
class are still checked and the marks are shared.</p>
<p><strong>Checking times.</strong> Copies of students on a paid plan are usually checked within minutes, and their parents get the report
straight away. Copies of other students are checked within 24 hours, and their parents get the marks at 6 pm on the day after the copy
was sent.</p>
<p><strong>Accounts.</strong> Teachers, parents, Principals and Heads of Department can sign in at flairbary.in with their mobile
number or email and a password. Keep your password private; you are responsible for activity on your account. Tuition teachers and parents
can create an account themselves. Anyone already on Flairbary (for example on WhatsApp, or added by a school or class) sets their first
password from a one-time link sent to their email or on WhatsApp. If you forget your password, we send a reset link only to an email address
you have confirmed; we do not reset passwords over the phone or on WhatsApp.</p>
<p><strong>Dashboards and email.</strong> Teachers, Principals, Heads of Department and parents on a paid plan can also open a private
dashboard through a link sent on WhatsApp, valid for 7 days. Teachers and Principals may ask for the link by email every week. Do not
forward these links: they show students' marks.</p>
<p><strong>Paper Maker.</strong> Paper Maker writes new model question papers and answer keys automatically. Teachers must check every
question and answer before use. It learns only patterns from checked papers (question types, marks and how students scored); it does not
copy any school's or teacher's questions into another's paper. It is available to Teacher Pro and to schools and colleges, at the price
quoted to them, with up to 30 papers a month (per standard for schools and colleges).</p>
<p><strong>Lesson planner.</strong> The lesson planner makes a plan for the chapter a teacher chooses. It uses the class's checked
copies and the teacher's own question papers where they exist, and teaching notes for the chapter that are written automatically.
Plans are suggestions: teachers should check and adapt them before use. It is available to Teacher Pro and to schools and
colleges, at the price quoted to them.</p>
<p><strong>Fair use.</strong> Paid plans include up to 3 voice notes a day from the study helper, in addition to report voice notes.
Written answers from the study helper are included within reasonable personal use. The study helper is for learning: it explains and
gives hints, and it may decline to write out graded homework or test answers.</p>

<h2>5. Cancellation and refunds</h2>
<p>See our <a href="refund.html">Refund &amp; Cancellation Policy</a>.</p>

<h2>6. Your responsibilities</h2>
<p>Teachers must share the Flairbary consent link with parents and must only send copies of students whose parents have agreed.
You must not send content that is unlawful, offensive, or that you have no right to share, and must not misuse or attempt to
disrupt the service.</p>

<h2>7. Referral credit and partner commission</h2>
<p>A parent or student on a paid plan who refers others gets <span data-cfg=referral.bonus>₹300</span> credit when <span data-cfg=referral.count>10</span> people they referred have started a paid plan and
the <span data-cfg=refund.days>7</span>-day refund period of each has ended. Credit can be used only towards Flairbary plans, cannot be exchanged for cash, and expires
<span data-cfg=referral.months>5</span> months after it is given.</p>
<p>Tuition teachers, classes, schools and colleges can earn a commission when parents take a paid plan. Commission is set out in a
separate written agreement with each partner; please contact us for details.</p>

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
<li>Photos of question papers and answer copies, the text read from them, where each answer sits on the page (to draw corrections on the
copy), and the marks and feedback.</li>
<li>For practice papers: which paper each child was given, so the same paper is never given twice. The papers themselves contain no personal
data.</li>
<li>Parent's chosen subjects and languages, and the date of consent.</li>
<li>Payment status and plan. Card, UPI and bank details are handled by Zoho Payments, not by us.</li>
<li>Questions asked to the study helper, and its answers, to provide the service and keep it safe.</li>
<li>Email addresses that teachers, Principals and Heads of Department give us for the weekly dashboard email, sent through our email
provider (Brevo).</li>
<li>For schools and colleges: the institution's name, standards, divisions and the contact details of the staff who use the service.</li>
<li>For accounts on flairbary.in: mobile number, email, a securely hashed password (we never see or store the password itself), and
sign-in records. We email you to confirm your address and, when you ask, a link to reset your password; we send no marketing to it without
your agreement.</li>
<li>For school, college and class staff: the subjects each staff member chooses, their access dates, and tickets to change subjects.</li>
<li>For parents who sign up on the website: the child's first name, class, board and medium, and the names and areas of the child's school or
college and tuition class (and the tuition teacher's name and number, if given).</li>
</ul>

<h2>2. Children's data and parental consent</h2>
<p>We process a child's answer copies only after a parent or legal guardian has given consent, on WhatsApp or when signing up on flairbary.in. We do not use children's
data for advertising, tracking or profiling, and we do not sell it.</p>

<h2>3. Why we use it</h2>
<p>To check answer copies, send results and reports, take payments, provide support, keep records required by law, and improve
checking accuracy. We use the names of the school and tuition class a parent gives us to tell those schools and classes about Flairbary; we
do not share the parent's or the child's details with them unless the parent asks us to link the child to that class. Corrected answers are stored without names to improve accuracy; parents can opt out at any time by sending
“optout” on WhatsApp.</p>

<h2>4. Who we share it with</h2>
<p>Only with service providers that help us run the service, under contract: Meta (WhatsApp messaging), Google (AI processing on paid
services that do not use your data to train their models, and Google Drive storage for copies that a parent on a paid plan keeps),
Supabase (secure database and storage), Cloudflare (our website and download links) and Zoho (payments and accounting).
We share data with authorities only when the law requires it.</p>
<p>When a parent links their child to a tuition class, school or college on Flairbary (through the class's parents' link, or
by a request we approve), the teachers of that class, and the Principal or Head of Department of that school or college, can see
the parent's name, mobile number and the date they joined, next to that child on the roll list, so they can reach the families of
their own students. They see no other children's parents, and parents who have not linked to the class are not shown.</p>

<h2>5. How long we keep it</h2>
<p>Photos of answer copies are deleted about a day after the copy is marked (for a class test, a day after the teacher sends the
reports to parents); the marks and the report are kept. For a student whose parent or student account has a paid plan, the copy is
kept as one PDF, the checked copy with the red-pen notes beside it, in Flairbary's Google Drive, which only Flairbary can open, for
30 days after upload, or until the end of the academic year (31 May, or the academic year end set by the school or college) if the
parent chose to keep copies for the year, and then deleted. If the plan ends, the 30-day rule applies again. A parent without a plan
gets the checked copy once, with their first full report; that PDF is kept for 7 days and then deleted. Checked copies open from a
private link sent only to the child's parents and teachers; the link stops working when the copy is deleted. When a teacher scans a class, small previews of the pages are made for the
teacher's check-and-fix page; they, and any scanned photo that was not an answer page, are deleted within 30 days. A copy of the photos
can be requested by email before deletion.
This choice can be changed at any time by sending “storage” on WhatsApp. Marks and reports are kept while the account is active. Payment records
are kept as long as tax law requires. When you delete your profile yourself (in Settings on the website, or by sending “delete” on WhatsApp), it is deleted straight away; when you ask us by email, we do so within 7 days. Payment records are kept without your name or number, as tax law requires.</p>

<h2>6. Your rights</h2>
<p>You can ask to see, correct or delete your data, withdraw consent, or name someone to act for you. Delete your profile yourself in Settings on the website or by sending “delete” on WhatsApp,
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

<h2><span data-cfg=refund.days>7</span>-day full refund</h2>
<p>If you are not happy, ask for a refund within <span data-cfg=refund.days>7</span> days of your first payment for any plan: parent and student plans (<span data-cfg=price.s_four>₹169</span>, <span data-cfg=price.s_all>₹219</span>,
<span data-cfg=price.d_four>₹349</span> or <span data-cfg=price.d_all>₹499</span> monthly, <span data-cfg=price.s_yearly>₹1,799</span> or <span data-cfg=price.d_yearly>₹2,599</span> yearly, and second-class plans), and teacher, school and college plans (Teacher Pro, Paper
Maker and onboarding fees, at the price quoted on your invoice or payment link). We will refund the full amount, no questions asked.</p>
<p>Referral credit is not refundable or exchangeable for cash. If a payment made partly with credit is refunded, the credit is returned
to your Flairbary account with its original expiry date.</p>

<h2>Cancelling a plan</h2>
<p>You can cancel any time by sending “cancel” on WhatsApp or emailing {B["email"]}. Auto-renewal stops immediately.</p>

<h2>After <span data-cfg=refund.days>7</span> days</h2>
<p>After the first <span data-cfg=refund.days>7</span> days, payments are not refundable. If you cancel, your plan stays active until the end of the period you have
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
    "terms.html": ("Terms of Service – Flairbary", TERMS, "Terms of Service for Flairbary."),
    "privacy.html": ("Privacy Policy – Flairbary", PRIVACY, "How Flairbary collects, uses and protects personal data."),
    "refund.html": ("Refund & Cancellation Policy – Flairbary", REFUND, "Refunds and cancellations for Flairbary plans."),
    "delivery.html": ("Service Delivery Policy – Flairbary", DELIVERY, "How Flairbary delivers its digital service."),
    "join.html": ("Join a class – Flairbary", JOIN, "Join your child's tuition class, school or college on Flairbary."),
    "dashboard.html": ("Dashboard – Flairbary", DASHBOARD, "Your private Flairbary dashboard."),
    "paper-maker.html": ("Paper Maker and Lesson planner – Flairbary", PAPER_MAKER, "Question papers with answer keys, and lesson plans for the chapter you choose."),
}

built = []
for name, (title, body, desc) in PAGES.items():
    (OUT / name).write_text(tag_page(layout(B, name, title, body, desc)), encoding="utf-8")
    built.append(name)
for name, (title, body, desc, script) in pages(B).items():
    (OUT / name).write_text(tag_page(layout(B, name, title, body, desc, script)), encoding="utf-8")
    built.append(name)
(OUT / "CNAME").write_text(B["domain"] + "\n")
print("built", ", ".join(built))
