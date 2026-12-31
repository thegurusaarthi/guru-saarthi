// Bot message strings. English, Marathi and Hindi are written in full.
// Gujarati and Urdu menus fall back to English for now; reports and voice notes in those
// languages are generated directly by the AI. A native speaker must review mr/hi before launch.

import { allShown } from "./live_values.ts";
import { overrideOf } from "./text_overrides.ts";
import type { Lang, Subject } from "./types.ts";

type Dict = Record<string, string>;

const en: Dict = {
  pick_lang: "Welcome to Flairbary 🙏\nPlease choose your language.\nकृपया आपली भाषा निवडा.\nकृपया अपनी भाषा चुनें।",
  pick_lang_btn: "Choose language",
  pick_role: "Are you a teacher, a parent, or from a school or college?",
  role_teacher: "Tuition teacher",
  role_parent: "Parent",
  ask_teacher_name: "Great! What is your name?",
  ask_town: "Which area or town do you teach in? (for example: Andheri, Thane)",
  ask_boards: "Which boards do you teach? Reply with numbers, for example 1,2\n1. State Board\n2. CBSE\n3. ICSE",
  ask_standards: "Which standards do you teach? Reply like 9,10 or 5-8 (Std 5 to 12 supported).",
  ask_subjects: "Which subjects do you teach? Reply with numbers, for example 6,7\n{list}",
  teacher_ready:
    "You're all set, {name} ✅\n\n*1. Share your parent link* in your class's parents' WhatsApp group:\n{parentLink}\n\n*2. Check a test:* tap *Menu* → *Check a test*. Send the question paper, add the answer key if you have one, then scan the answers.\n\nTap *Menu* for everything else. Your referral code: {ref}",
  help_teacher:
    "*Checking a test*\n• Photo + caption *paper* → question paper (*key* → answer key)\n• Photo + caption roll number, e.g. *12* → a student's copy\n• *done* → finish the paper or copy\n• *scan* → scan a whole class\n• *ok 12* → accept roll 12's flagged answers\n• *fix 12 q3 2* → roll 12, Q3 gets 2 marks\n• *sheet* → result sheet\n• *exact 3* → Q3 needs exact wording\n\n*Your class*\n• *class Std 9* → switch batch\n• *code* → parent link\n• *taught maths Fractions* → chapters taught\n• *test maths 20 dec* → a test date\n\n*More*\n• *dashboard*, *email you@example.com* (Pro)\n• *paper maker*, *lesson maths Fractions*\n• *pro* → Teacher Pro, {$price.teacher_pro}/month\n• Photo + caption *logo* → your logo on reports (Pro)",
  paper_started: "Question paper received (page {n}). Send more pages, or type *done*.",
  key_added: "Answer key page {n} received. Type *done* when finished.",
  paper_done: "Paper saved ✅ I'm preparing the marking scheme and will send it to you for one-tap approval.",
  copy_started: "Roll {roll}: page {n} received. Send more pages, or type *done*.",
  copy_done: "Roll {roll}: {pages} page(s) received ✅ Checking now; results in about 2–5 minutes.",
  need_paper: "Please send the question paper first (photo with caption *paper*).",
  need_roll: "Please add the student's roll number as the photo caption (for example *12*).",
  nothing_open: "There is nothing open to finish. Send photos first.",
  fix_saved:
    "Updated roll {roll}, question {q}: {mark} marks ✅ Thank you, Flairbary will remember this for similar answers.",
  fix_bad: "Please write it like: *fix 12 q3 2 reason*",
  unknown_code: "Sorry, that link code is not valid. Please ask your teacher for the Flairbary link again.",
  consent:
    "🔒 Before we start\nYour child's teacher uses Flairbary's automatic checker to mark answer copies.\n• We keep your number, your child's first name and roll number, and photos of the copies.\n• Photos are deleted after 30 days. Corrected answers, without names, help the checker improve (send *optout* to say no).\n• Reports are practice feedback, not official marks.\n• Send *delete* any time to remove your data.\n\nDo you agree, as the parent or guardian?",
  agree: "I agree",
  disagree: "No",
  consent_declined: "Okay, nothing has been saved. You can join later using the same link.",
  ask_roll: "What is your child's roll number in this class?",
  ask_child_name: "What is your child's first name? (Type *skip* to leave it out.)",
  ask_board: "Which board is your child's school?",
  board_state: "State Board",
  board_cbse: "CBSE",
  board_icse: "ICSE",
  ask_standard: "Which standard is your child in? (5 to 12)",
  ask_plan_subjects:
    "Which subjects do you want reports for?\nReply *all* for all subjects, or any 4 numbers like 1,5,6,7\n{list}",
  ask_report_lang: "Which language should reports and voice notes be in?",
  ask_voice_lang: "In which language should the voice note be?",
  parent_ready:
    "All set ✅ After every test, your child's marks come here, free. The first full report is free too.\n\nTap *Menu* to see plans and everything else.",
  invalid: "Sorry, I didn't catch that. Send *menu* to see what you can do.",
  help_parent:
    "• *plans* – paid plans\n• Ask any syllabus question (type or voice note)\n• *progress* – progress page\n• Photo + subject caption – check a school test\n• *mini test* – this week's home test\n• *copies* – checked copies\n• *practice off* / *practice on* – 9 pm practice\n• *refer* – invite parents\n• *language*, *subjects*\n• *cancel*, *storage*, *optout*, *delete*",
  photo_retake:
    "This photo is hard to read ({issues}). Please retake it: flat page, good light, whole page in the frame, no shadow.",
  cancel_done:
    "Your plan will not renew. Reports continue until the end of the period you paid for. Within 7 days of your first payment? Email help@flairbary.in for a full refund.",
  optout_done: "Done. Your child's answers will not be used to improve the checker.",
  delete_requested: "Deleting your profile now. You'll get one last message when it's done.",
  help_staff:
    "*Checking a test*\n• *class 8A* → choose the class\n• Photo + caption *paper* → question paper (*key* → answer key)\n• Photo + caption roll number, e.g. *12* → a student's copy\n• *done* → finish the paper or copy\n• *scan* → scan a whole class\n• *ok 12* / *fix 12 q3 2* → accept or change marks\n• *sheet* → result sheet\n• *exact 3* → Q3 needs exact wording\n\n*Your class*\n• *code* → parent link\n• *taught maths Fractions* → chapters taught\n• *test maths 20 dec* → a test date\n\n*More*\n• *dashboard*, *email you@example.com*\n• *paper maker*, *lesson maths Fractions*",
  staff_joined:
    "Welcome to {school} on Flairbary ✅\nFirst choose the class you are checking, for example *class 8A*.\nClasses: {list}",
  division_set:
    "Now checking class {division} ✅\nParent link for this class:\n{link}\nSend the question paper with the caption *paper*.",
  division_unknown: "I couldn't find that class. Type *class* and one of: {list}",
  batch_set:
    "Now working on {batch} ✅\nParent link for this batch:\n{link}\nSend the question paper with the caption *paper*.",
  batch_unknown: "I couldn't find that batch. Type *class* and one of: {list}",
  pick_batch: "Which batch is your child in?",
  pick_batch_btn: "Choose the batch",
  need_division: "Please choose the class first, for example *class 8A*.",
  quota_reached:
    "This month's {n} copies for students without a Flairbary plan are used up, so roll {roll} was not checked. Copies of students whose parents have a plan are always checked.\n{more}",
  quota_more_teacher:
    "Type *pro* for Teacher Pro: {$price.teacher_pro}/month for {$copies.teacher_pro} copies and your logo on reports.",
  quota_more_division:
    "The limit grows by 100 copies for every parent in this class who takes a plan. Share the parent link:\n{link}",
  pro_link:
    "Teacher Pro: {$price.teacher_pro}/month – {$copies.teacher_pro} copies a month, your logo on reports, and a detailed result sheet 👉 {url}",
  pro_active:
    "✅ Teacher Pro is active until {date}. Send your logo as a photo with the caption *logo* to show it on reports.",
  logo_saved: "Logo saved ✅ It will appear on parents' reports.",
  logo_school_office: "Your school's logo is changed by the office (the Principal or Head of Department).",
  logo_need_pro: "Your own logo on reports is part of Teacher Pro. Type *pro* to upgrade.",
  copies_none:
    "No kept copies yet. Copies are kept in Flairbary's Google Drive for parents on a plan, for 30 days or the whole school year (send *storage* to choose).",
  copies_list: "📄 Checked copies:\n{list}",
  scan_link:
    "📷 Scan *{label}*:\n{link}\n\nOpen it on a phone held above the desk (a stand or a steel glass works) and turn the pages. Roll numbers are read from the copies, so no captions.\n\nA helper can use this link too: it only scans this test and stops in 3 days. I'll send you the sorted list here.",
  scan_sorted: "✅ *{label}*: {pages} pages sorted into {copies} copies. {sent} sent for marking.",
  scan_doubts: "⚠️ To check: {n}. Pages or copies we could not place for certain wait for you.",
  scan_missing: "No copy found for roll {rolls}. Absent?",
  scan_check: "Check and fix (only for you, one tap per page):\n{link}",
  scan_over_limit: "Not sent yet, because the monthly limit is reached: roll {rolls}.",
  dashboard_need_pro:
    "The private dashboard with charts and suggestions, and its Monday email, are part of Teacher Pro. Type *pro* to upgrade. Type *sheet* for the free result sheet.",
  ask_course_subjects:
    "Which subjects do you want reports for?\nReply *all* for all subjects of the course, or any 4 numbers like 1,3,4,6\n{list}",
  plans_menu:
    "Choose a plan for {child}:\n• {monthly_label}: ₹{monthly}/month\n• {yearly_label}: ₹{yearly}/year\nAll plans: full report after every test, 3 voice notes a day, practice questions, study helper and progress tracking. 7-day full refund on your first payment.",
  btn_monthly: "Monthly ₹{amount}",
  btn_yearly: "Yearly ₹{amount}",
  plan_link: "{label}: ₹{amount} 👉 {url}",
  credit_used: "₹{credit} of your referral credit is applied.",
  paid_by_credit: "✅ Paid with your referral credit. {label} is active until {date}.",
  payment_received:
    "✅ Payment received. Full reports, 3 voice notes a day and the study helper are on until {date}.\nAsk any syllabus question here, or send *menu* to see everything.",
  refer_link:
    "Share this link with parents of {child}'s classmates. When {$referral.count} of them take a plan and their {$refund.days}-day refund period is over, you get {$referral.bonus} credit, usable for {$referral.months} months:\n{link}",
  refer_need_plan: "Referral rewards are for parents on a paid plan. Type *plans* to see plans.",
  credit_granted:
    "🎉 {$referral.count} parents you referred are now on a plan. {$referral.bonus} credit has been added to your Flairbary account, usable until {date}.",
  storage_on:
    "✅ Your child's copies will be kept until {date}, the end of the school year, and then deleted. Type *storage* again to go back to 30 days.",
  storage_off: "✅ Copies will be deleted 30 days after upload. Type *storage* to keep them for the school year.",
  need_plan: "This is part of the paid plans. Type *plans* to see them.",
  staff_use_website:
    "You work with your tuition class on flairbary.in: sign in there to scan copies, add papers and see results.",
  staff_access_off:
    "Your Flairbary access at {school} isn't active yet. Each staff member's access is {$price.staff_seat} a year, paid by the school: please ask the office to switch it on.",
  staff_access_ended:
    "Your Flairbary access at {school} has ended. Please ask the office to renew it ({$price.staff_seat} a year).",
  staff_choose_subjects:
    "Choose the 2 subjects you will check this year. Reply *subjects* with their numbers, for example *subjects 1 3*:\n{list}\nChoose carefully: to change them later you'd have to raise a ticket.",
  staff_subjects_saved:
    "Your subjects for this year: {list}. To change them, raise a ticket on flairbary.in (Settings).",
  staff_subjects_locked:
    "Your subjects for this year are {list} and can't be changed here. Raise a ticket on flairbary.in (Settings) and we'll fix it.",
  tests_used_up:
    "This month's {n} tests are used. For ₹{rupees} a month you can check {more} more: ask for it on flairbary.in (Sign in → Check a test). The count starts again on the 1st.",
  assistant_limit: "You have reached today's limit for questions. Please ask again tomorrow 🙂",
  assistant_voice_limit: "(Today's 3 voice notes are used, so here is the answer in writing.)",
  free_report_note:
    "🎁 This first full report is free. For a full report after every test, voice notes and the study helper, type *plans*.",
  same_child: "Is this {name}, who is already on Flairbary with you?",
  btn_same_child: "Yes, same child",
  btn_other_child: "Another child",
  teacher_month: "Flairbary in {month}: {copies} copies checked, about {hours} hours of checking saved ✅",
  teacher_month_earn: "You earned ₹{amount} from parent plans this month.",
  sheet_none: "No checked copies for the latest paper yet.",
  addon_offer:
    "{child} is now linked to this class too. Reports, voice notes and help for this class's tests need the second-class plan at half price: ₹{full} per period. For the days left on your current plan (until {date}) it is ₹{amount}; after that both renew together.\nWithout it, copies from this class are still checked and you get the marks.",
  btn_addon: "Add for ₹{amount}",
  addon_label: "Second class for {child} until {date}",
  addon_active: "✅ Paid with your referral credit. Full reports for {child}'s second class are on until {date}.",
  copy_queued_free:
    "Roll {roll}: {pages} page(s) received ✅ This student has no Flairbary plan, so marks come within 24 hours (usually sooner). Students on a plan get marks in minutes.",
  free_summary:
    "{child}: {total}/{max} in {subject}.{weak}\nFor the full report, a voice note and the study helper, choose a plan.",
  free_summary_weak: " Needs practice: {topic}.",
  dashboard_link: "Your private Flairbary dashboard (valid for 7 days, please don't forward):\n{url}",
  login_link:
    "Set your Flairbary password here (works once, for 7 days; please don't forward):\n{url}\nAfter that, sign in at flairbary.in with this mobile number.",
  email_saved: "✅ Email saved. You'll get the dashboard link every Monday at {email}. Send *email off* to stop.",
  email_off: "✅ Weekly email stopped.",
  email_invalid: "Please send it like this: *email name@example.com*",
  paper_maker_buy_link:
    "Paper Maker: {$price.paper_maker}/month – 30 model question papers a month with answer keys 👉 {url}",
  paper_maker_active: "✅ Paper Maker is on until {date}. Send *paper maker* to make your first paper.",
  paper_maker_need_pro:
    "Paper Maker is an add-on for Teacher Pro ({$price.paper_maker}/month for 30 papers). Type *pro* to get Teacher Pro first.",
  lesson_planner_buy_link:
    "Lesson planner: {$price.lesson_planner}/month – a ready-to-use plan for any chapter you choose, built around your class's results 👉 {url}",
  lesson_planner_active:
    "✅ The lesson planner is on until {date}. Send the subject and chapter, like *lesson maths Fractions*, for a plan.",
  lesson_planner_need_pro:
    "The lesson planner is an add-on for Teacher Pro ({$price.lesson_planner}/month). Type *pro* to get Teacher Pro first.",
  lesson_planner_offer:
    "The lesson planner makes a ready-to-use plan for the chapter you choose, tested or not: what to revise first, how to teach it, the mistakes to watch for (your own class's, once it is tested), questions for the board and the class, groups and homework. {$price.lesson_planner}/month. Send *buy lesson planner* to start.",
  paper_maker_offer:
    "Paper Maker makes model question papers with answer keys in minutes: you pick the standard, subject, marks, topics and difficulty, then edit any question. {$price.paper_maker}/month for 30 papers. Send *buy paper maker* to start.",
  paper_maker_link:
    "Your Paper Maker (private link, valid for 7 days):\n{url}\nPapers you approve there are ready to check: send the copies here as usual.",
  free_delay_note: "Parents on a Flairbary plan get the full report within minutes of checking.",
  role_school: "School / college",
  school_info:
    "🏫 Schools and colleges join through their office.\n• Teachers and staff: send *staff* and the code your office gave you, for example *staff AB12CD*.\n• Principals and office staff: see flairbary.in/schools.html or write to help@flairbary.in.",
  parent_need_link:
    "👋 Welcome! To add your child, open the Flairbary link from your child's teacher, tuition class or school. It opens this chat with a *JOIN* code.\n\nNo link yet? Sign up at flairbary.in/login.html (New parent).",
  teacher_not_parent:
    "This number is set up as a teacher, so it can't also join as a parent. To add your own child, please use another number.",
  parent_not_staff:
    "This number is set up as a parent. Staff need their own number: please send the staff code from another number.",
  menu_btn: "Menu",
  menu_hi: "Hi{name} 👋 What would you like to do?",
  menu_unknown: "Sorry, I didn't catch that 🙂 Pick something from the menu.",
  menu_tip_teacher: "Tip: to check a test, tap *Check a test* in the menu or send *check*.",
  m_check: "Check a test",
  m_check_d: "Question paper, answer key, then scan the answers",
  m_scan: "Scan a whole class",
  m_scan_d: "Turn the pages under your phone, no captions",
  m_sheet: "Result sheet",
  m_sheet_d: "Marks for the latest test",
  m_code: "Parent link",
  m_code_d: "Share it in your parents' WhatsApp group",
  m_batch: "Switch batch",
  m_class: "Choose class",
  m_now: "Now: {now}",
  m_class_none: "Not chosen yet",
  m_dashboard: "Dashboard",
  m_dashboard_d: "Charts and suggestions for your class",
  m_paper: "Paper Maker",
  m_paper_d: "Model papers with answer keys",
  m_lesson: "Lesson plan",
  m_lesson_d: "A ready plan for the chapter you choose",
  m_tests: "Chapters and tests",
  m_tests_d: "So parents practise the right topics",
  m_all: "All commands",
  m_all_d: "Everything you can type, in one list",
  m_ask: "Ask a question",
  m_ask_d: "Type it, or send a voice note",
  m_progress: "Progress page",
  m_progress_d: "Marks and topics over time",
  m_send: "Send a test to check",
  m_send_d: "Photos of a school test, with a full report",
  m_mini: "Mini-test",
  m_mini_d: "This week's 20-minute home test",
  m_copies: "Checked copies",
  m_copies_d: "See the copies that were checked",
  m_practice: "9 pm practice",
  m_practice_d: "Turn the nightly practice on or off",
  m_refer: "Invite parents",
  m_refer_d: "Earn credit when they take a plan",
  m_language: "Language",
  m_language_d: "For reports and voice notes",
  m_subjects: "Subjects",
  m_subjects_d: "Choose the subjects for reports",
  m_account: "Plan and privacy",
  m_account_d: "Cancel, keep copies longer, delete data",
  m_plans: "See plans",
  m_plans_d: "Full reports, voice notes, nightly practice",
  m_free: "How it works",
  m_free_d: "What you get for free",
  m_privacy: "Privacy",
  m_privacy_d: "Opt out or delete your data",
  howto_check:
    "📄 *Check a test in 3 steps*\n1. Send the question paper photo with the caption *paper*. Have an answer key? Send it with the caption *key*.\n2. Send each student's pages with their roll number as the caption, for example *12*. Extra pages need no caption.\n3. Type *done* after each student.\n\nMarks come in a few minutes. Any answer that needs your check comes with a link: the copy opens on your dashboard. Or change a mark here: *fix 12 q3 2* (roll 12, question 3, 2 marks).",
  howto_tests:
    "🗓️ Tell Flairbary what you've taught and when tests are, so parents get practice on the right topics:\n• *taught maths Fractions*\n• *test maths 20 dec Fractions*\nSend *taught* alone to see the list.",
  howto_ask:
    "💬 Just type your question here, or send a voice note. For example: _How do I explain fractions at home?_\nAdd the word *voice* to get the answer as a voice note.",
  howto_send:
    "📸 Send photos of a school test copy here with the subject as the caption, for example *Maths*. Send more pages without a caption, then type *done*.",
  howto_practice:
    "🌙 Every night at 9 you get a short practice from the papers checked so far: one question to ask your child, and a 2-minute fix to answer here.",
  btn_practice_on: "Keep it on",
  btn_practice_off: "Turn it off",
  howto_free:
    "Free for every parent:\n• Your child's marks after every test the class checks (the next evening)\n• The first full report\n\nPlans add a full report after every test, voice notes, nightly practice and help with any syllabus question.",
  btn_see_plans: "See plans",
  account_info:
    "Your plan and data:\n• *cancel* – stop your plan renewing\n• *storage* – keep copies for the whole school year\n• *optout* – don't use corrected answers to improve the checker\n• *delete* – remove all your data",
  privacy_info:
    "Your data:\n• *optout* – don't use corrected answers to improve the checker\n• *delete* – remove all your data\nMore: flairbary.in/privacy.html",
  need_caption_subject:
    "Please add the subject as the caption, for example *Maths*. Then send more pages and type *done*.",
  pick_class: "Which class or batch?",
  pick_class_btn: "Choose",
  lang_saved: "Done ✅ Reports and voice notes will be in {lang}.",
  btn_full_report: "Full report 🔓",
  btn_all_subjects: "All subjects",
  subjects_saved: "Done ✅ Subjects saved.",
  delete_confirm_parent:
    "⚠️ This deletes your Flairbary profile: your children's reports, plans, kept copies and photos. A plan you paid for ends now. This can't be undone.\n\nDelete everything?",
  delete_confirm_teacher:
    "⚠️ This deletes your Flairbary profile with your classes, students, papers, marks and photos. Parents in your class will stop getting reports. This can't be undone.\n\nDelete everything?",
  delete_confirm_staff:
    "⚠️ This deletes your Flairbary profile. Papers and copies you checked stay with your school or class. This can't be undone.\n\nDelete your profile?",
  btn_delete_yes: "Yes, delete",
  btn_delete_no: "No, keep it",
  delete_done:
    "✅ Your Flairbary profile is deleted. Thank you for being with us. To come back any time, just send Hi.",
  delete_kept: "👍 Nothing was deleted.",
  delete_blocked_paid:
    "Families in your class have paid plans running, so your profile can't be deleted yet. Write to help@flairbary.in and we'll sort those plans out first.",
  delete_blocked_commissions:
    "There are commission records for your class. Write to help@flairbary.in and we'll settle them first.",
  grant_notice: "🎁 A gift from Flairbary: {what}, free until {until}.",
  grant_teacher_pro: "Teacher Pro",
  grant_paper_maker: "Paper Maker",
  grant_lesson_planner: "the Lesson planner",
  grant_tests_addon: "{n} extra tests a month for {child}",
  grant_plan: "the {plan} plan for {child}",
  plan_basic: "Basic",
  plan_complete: "Complete",
  plan_yearly: "Yearly",
  your_child: "your child",
  paper_maker_ask_owner:
    "Paper Maker comes with your class's Teacher Pro and Paper Maker add-on. Please ask your class owner to switch it on.",
  the_test: "the test",
  checked_copy_line: "📄 *{subject}, {total}/{max}*: the checked copy, with the reason for every lost mark:\n{link}",
  btn_send_parents: "Send to parents",
  btn_send: "Send",
  held_reminder:
    "Good morning! These tests are checked and waiting for you:\n{tests}\n\nParents get the reports after you tap *Send*. Copies that need your check will wait.\n\nSee them on your dashboard: {link}",
  released: "✅ Sent {n} {subject} reports to parents.",
  released_none: "Nothing is ready to send for {subject} yet.",
  released_waiting: "{n} copies still need your check. They go to parents once you settle them and tap Send again.",
  check_start:
    "📄 *Check a test*\nSend the question paper: photos (one per page), or one PDF or Word file.\nAdd the subject as the caption, for example *Science*.",
  check_paper_got:
    "📄 *{subject}* question paper received ({n} so far). It's on your dashboard too:\n{link}\n\nMore pages? Send them now. Then choose:",
  btn_check_key: "Add answer key",
  btn_check_scan: "Scan answers",
  btn_subject: "Choose subject",
  check_which_subject: "Which subject is this question paper?",
  check_which_subject_again: "Please choose the subject from the list, or type it, for example *Science*.",
  check_subject_type: "Which subject is this question paper? Type its name, for example *Financial Accounting*.",
  check_page_added: "✓ Page {n} added.",
  check_key_ask:
    "🔑 Send the answer key for *{subject}*: photos, or one PDF or Word file. It's kept with this question paper only.",
  check_key_got: "🔑 Answer key for *{subject}* received. More pages? Send them now. Then:",
  check_scan_link:
    "📷 *Scan the answer papers: {label}*\nOpen this link on any phone and scan each student's pages, one copy after another:\n{link}\n\nEverything scanned with this link is checked against this question paper only. You can forward it to a helper. Flairbary is reading the question paper now.\n\nMarks appear on your dashboard as copies are checked:\n{dash}",
  check_no_scanner:
    "The scanner is switched off right now. Send each student's pages with their roll number as the caption (for example *12*), then *done*.",
  check_bad_file:
    "Please send photos, a PDF or a Word (.docx) file. Old .doc files, spreadsheets and slides can't be read.",
  check_which_child: "Whose test is it?",
  btn_child: "Choose child",
  check_scan_link_parent:
    "📷 *Scan the answer pages: {label}*\nOpen this link on your phone and scan the pages in order:\n{link}\n\nEverything scanned with this link is checked against this question paper only. Press *Finish* when you're done; marks come in a few minutes. Flairbary is reading the question paper now.",
  check_no_scanner_parent:
    "The scanner is switched off right now. Send the answer pages here with the subject as the caption, for example *Science*.",
  parent_scan_done: "✅ *{label}*: {n} pages received. Marks come in a few minutes.",
  // The teacher's messages when copies are checked (one per test, not one per copy) and when a paper is read.
  notice_one: "📄 *Roll {roll}{name}* · {subject}: *{total}/{max}*",
  notice_one_check:
    "⚠️ *Roll {roll}{name}* · {subject}: {total}/{max}\nFlairbary wasn't sure about {qs}. Open the copy, then accept the marks or change them.",
  notice_many: "✅ *{subject}*: {n} copies checked. Class average: {avg}%.",
  notice_many_check:
    "⚠️ {k} copies have answers Flairbary wasn't sure about. They open one after another: accept the marks or change them.",
  notice_see_copy: "See the checked copy: {link}",
  notice_see_results: "See the result sheet: {link}",
  notice_held: "Parents get the reports after you tap *Send to parents*, here or on your dashboard.",
  btn_check_now: "Check now",
  btn_open_copy: "Open the copy",
  btn_see_results: "See results",
  btn_approve: "Approve ✅",
  scheme_read:
    "📄 *{subject}* paper read: {n} questions, {total} marks.\n{marks}\n\nCheck the questions and marks on your dashboard and change anything that's wrong:\n{link}\n\nAll right? Tap *Approve*.",
  scan_watch: "Marks appear on your dashboard as copies are checked: {link}",
};

const mr: Dict = {
  pick_lang: "Flairbary मध्ये आपले स्वागत आहे 🙏\nकृपया आपली भाषा निवडा.",
  pick_lang_btn: "भाषा निवडा",
  pick_role: "आपण शिक्षक आहात, पालक आहात, की शाळा/कॉलेजमधून आहात?",
  role_teacher: "ट्यूशन शिक्षक",
  role_parent: "पालक",
  ask_teacher_name: "छान! आपले नाव काय आहे?",
  ask_town: "आपण कोणत्या भागात शिकवता? (उदा. अंधेरी, ठाणे)",
  ask_boards: "आपण कोणत्या बोर्डाचे विद्यार्थी शिकवता? क्रमांक लिहा, उदा. 1,2\n1. राज्य मंडळ (State Board)\n2. CBSE\n3. ICSE",
  ask_standards: "आपण कोणत्या इयत्ता शिकवता? उदा. 9,10 किंवा 5-8 (इयत्ता 5 ते 12).",
  ask_subjects: "आपण कोणते विषय शिकवता? क्रमांक लिहा, उदा. 6,7\n{list}",
  teacher_ready:
    "सर्व तयार आहे, {name} ✅\n\n*1. पालक लिंक* आपल्या वर्गाच्या पालकांच्या WhatsApp ग्रुपमध्ये पाठवा:\n{parentLink}\n\n*2. चाचणी तपासा:* *मेनू* → *चाचणी तपासा* दाबा. प्रश्नपत्रिका पाठवा, उत्तरसूची असल्यास जोडा, मग उत्तरे स्कॅन करा.\n\nबाकी सर्वासाठी *मेनू* दाबा. आपला रेफरल कोड: {ref}",
  help_teacher:
    "*चाचणी तपासणे*\n• फोटो + कॅप्शन *paper* → प्रश्नपत्रिका (*key* → उत्तरसूची)\n• फोटो + कॅप्शन रोल नंबर, उदा. *12* → विद्यार्थ्याची उत्तरपत्रिका\n• *done* → पेपर किंवा उत्तरपत्रिका पूर्ण\n• *scan* → संपूर्ण वर्ग स्कॅन\n• *ok 12* → रोल 12 ची तपासणी मान्य\n• *fix 12 q3 2* → रोल 12, प्र.3 ला 2 गुण\n• *sheet* → निकाल-पत्रक\n• *exact 3* → प्र.3 ला अचूक शब्द हवे\n\n*आपला वर्ग*\n• *class Std 9* → बॅच बदला\n• *code* → पालक लिंक\n• *taught maths Fractions* → शिकवलेले धडे\n• *test maths 20 dec* → चाचणीची तारीख\n\n*अधिक*\n• *dashboard*, *email you@example.com* (Pro)\n• *paper maker*, *lesson maths Fractions*\n• *pro* → Teacher Pro, {$price.teacher_pro}/महिना\n• फोटो + कॅप्शन *logo* → अहवालावर आपला लोगो (Pro)",
  paper_started: "प्रश्नपत्रिका मिळाली (पान {n}). आणखी पाने पाठवा किंवा *done* लिहा.",
  key_added: "उत्तरसूचीचे पान {n} मिळाले. पूर्ण झाल्यावर *done* लिहा.",
  paper_done: "प्रश्नपत्रिका जतन झाली ✅ गुणदान योजना तयार करून मंजुरीसाठी आपल्याला पाठवत आहोत.",
  copy_started: "रोल {roll}: पान {n} मिळाले. आणखी पाने पाठवा किंवा *done* लिहा.",
  copy_done: "रोल {roll}: {pages} पान/पाने मिळाली ✅ तपासणी सुरू आहे; निकाल साधारण 2–5 मिनिटांत.",
  need_paper: "कृपया आधी प्रश्नपत्रिका पाठवा (*paper* कॅप्शनसह फोटो).",
  need_roll: "कृपया फोटोच्या कॅप्शनमध्ये विद्यार्थ्याचा रोल नंबर लिहा (उदा. *12*).",
  nothing_open: "पूर्ण करण्यासाठी काहीही उघडे नाही. आधी फोटो पाठवा.",
  fix_saved: "रोल {roll}, प्रश्न {q}: {mark} गुण असा बदल केला ✅ धन्यवाद, अशा उत्तरांसाठी Flairbary हे लक्षात ठेवेल.",
  fix_bad: "कृपया असे लिहा: *fix 12 q3 2 कारण*",
  unknown_code: "क्षमस्व, ही लिंक वैध नाही. कृपया शिक्षकांकडून Flairbary ची लिंक पुन्हा घ्या.",
  consent:
    "🔒 सुरुवात करण्याआधी\nआपल्या पाल्याचे शिक्षक उत्तरपत्रिका तपासण्यासाठी Flairbary ची स्वयंचलित तपासणी वापरतात.\n• आम्ही आपला नंबर, पाल्याचे पहिले नाव व रोल नंबर आणि उत्तरपत्रिकांचे फोटो ठेवतो.\n• फोटो 30 दिवसांनी हटवले जातात. दुरुस्त उत्तरे (नावाशिवाय) तपासणी सुधारण्यास मदत करतात (नको असल्यास *optout* पाठवा).\n• अहवाल सरावासाठी आहेत, अधिकृत गुण नाहीत.\n• आपला डेटा हटवण्यासाठी कधीही *delete* पाठवा.\n\nपालक म्हणून आपण संमती देता का?",
  agree: "मी सहमत आहे",
  disagree: "नाही",
  consent_declined: "ठीक आहे, काहीही जतन केलेले नाही. आपण नंतर याच लिंकने जोडू शकता.",
  ask_roll: "या वर्गातील आपल्या मुलाचा/मुलीचा रोल नंबर काय आहे?",
  ask_child_name: "आपल्या पाल्याचे पहिले नाव काय आहे? (नको असल्यास *skip* लिहा.)",
  ask_board: "आपल्या पाल्याची शाळा कोणत्या बोर्डाची आहे?",
  board_state: "राज्य मंडळ",
  board_cbse: "CBSE",
  board_icse: "ICSE",
  ask_standard: "आपला पाल्य कोणत्या इयत्तेत आहे? (5 ते 12)",
  ask_plan_subjects:
    "कोणत्या विषयांचे अहवाल हवे आहेत?\nसर्व विषयांसाठी *all* लिहा, किंवा कोणतेही 4 क्रमांक लिहा, उदा. 1,5,6,7\n{list}",
  ask_report_lang: "अहवाल आणि व्हॉइस नोट्स कोणत्या भाषेत हव्यात?",
  ask_voice_lang: "व्हॉइस नोट कोणत्या भाषेत हवी?",
  parent_ready:
    "सर्व तयार ✅ प्रत्येक चाचणीनंतर पाल्याचे गुण इथे मोफत येतील. पहिला संपूर्ण अहवालही मोफत आहे.\n\nप्लॅन आणि बाकी सर्वासाठी *मेनू* दाबा.",
  invalid: "माफ करा, समजले नाही. काय करता येईल ते पाहण्यासाठी *menu* पाठवा.",
  help_parent:
    "• *plans* – पेड प्लॅन\n• अभ्यासक्रमाचा कोणताही प्रश्न विचारा (लिहून किंवा व्हॉइस नोट)\n• *progress* – प्रगतीचे पान\n• फोटो + विषयाचे कॅप्शन – शाळेची चाचणी तपासा\n• *mini test* – या आठवड्याची घरची चाचणी\n• *copies* – तपासलेल्या प्रती\n• *practice off* / *practice on* – रात्री 9 चा सराव\n• *refer* – पालकांना बोलवा\n• *language*, *subjects*\n• *cancel*, *storage*, *optout*, *delete*",
  photo_retake:
    "हा फोटो वाचायला अवघड आहे ({issues}). कृपया पुन्हा काढा: पान सपाट, चांगला प्रकाश, संपूर्ण पान फ्रेममध्ये, सावली नको.",
  cancel_done:
    "आपली योजना पुढे नूतनीकृत होणार नाही. भरलेल्या कालावधीच्या शेवटपर्यंत अहवाल मिळत राहतील. पहिल्या पेमेंटपासून 7 दिवसांच्या आत असल्यास संपूर्ण परताव्यासाठी help@flairbary.in वर ईमेल करा.",
  optout_done: "ठीक आहे. आपल्या पाल्याची उत्तरे तपासणी सुधारण्यासाठी वापरली जाणार नाहीत.",
  delete_requested: "आपले प्रोफाइल आता हटवत आहोत. पूर्ण झाल्यावर एक शेवटचा मेसेज येईल.",
  help_staff:
    "*चाचणी तपासणे*\n• *class 8A* → वर्ग निवडा\n• फोटो + कॅप्शन *paper* → प्रश्नपत्रिका (*key* → उत्तरसूची)\n• फोटो + कॅप्शन रोल नंबर, उदा. *12* → विद्यार्थ्याची उत्तरपत्रिका\n• *done* → पेपर किंवा उत्तरपत्रिका पूर्ण\n• *scan* → संपूर्ण वर्ग स्कॅन\n• *ok 12* / *fix 12 q3 2* → गुण मान्य करा किंवा बदला\n• *sheet* → निकाल-पत्रक\n• *exact 3* → प्र.3 ला अचूक शब्द हवे\n\n*आपला वर्ग*\n• *code* → पालक लिंक\n• *taught maths Fractions* → शिकवलेले धडे\n• *test maths 20 dec* → चाचणीची तारीख\n\n*अधिक*\n• *dashboard*, *email you@example.com*\n• *paper maker*, *lesson maths Fractions*",
  staff_joined: "Flairbary वर {school} मध्ये आपले स्वागत ✅\nआधी आपण तपासत असलेला वर्ग निवडा, उदा. *class 8A*.\nवर्ग: {list}",
  division_set: "आता वर्ग {division} तपासत आहोत ✅\nया वर्गाच्या पालकांसाठी लिंक:\n{link}\nप्रश्नपत्रिका *paper* कॅप्शनसह पाठवा.",
  division_unknown: "हा वर्ग सापडला नाही. *class* आणि यापैकी एक लिहा: {list}",
  batch_set: "आता बॅच {batch} ✅\nया बॅचच्या पालकांसाठी लिंक:\n{link}\nप्रश्नपत्रिका *paper* कॅप्शनसह पाठवा.",
  batch_unknown: "ही बॅच सापडली नाही. *class* आणि यापैकी एक लिहा: {list}",
  pick_batch: "तुमचे मूल कोणत्या बॅचमध्ये आहे?",
  pick_batch_btn: "बॅच निवडा",
  need_division: "कृपया आधी वर्ग निवडा, उदा. *class 8A*.",
  quota_reached:
    "Flairbary प्लॅन नसलेल्या विद्यार्थ्यांच्या या महिन्यातील {n} उत्तरपत्रिका संपल्या, त्यामुळे रोल {roll} तपासला नाही. प्लॅन असलेल्या पालकांच्या मुलांच्या उत्तरपत्रिका नेहमी तपासल्या जातात.\n{more}",
  quota_more_teacher:
    "Teacher Pro साठी *pro* लिहा: {$price.teacher_pro}/महिना, {$copies.teacher_pro} उत्तरपत्रिका आणि अहवालावर आपला लोगो.",
  quota_more_division:
    "या वर्गातील प्रत्येक पालकाने प्लॅन घेतल्यावर मर्यादा 100 उत्तरपत्रिकांनी वाढते. पालकांना ही लिंक पाठवा:\n{link}",
  pro_link:
    "Teacher Pro: {$price.teacher_pro}/महिना – महिन्याला {$copies.teacher_pro} उत्तरपत्रिका, अहवालावर आपला लोगो आणि सविस्तर निकाल-पत्रक 👉 {url}",
  pro_active: "✅ Teacher Pro {date} पर्यंत सुरू आहे. अहवालावर लोगो दाखवण्यासाठी लोगोचा फोटो *logo* कॅप्शनसह पाठवा.",
  logo_saved: "लोगो जतन केला ✅ तो पालकांच्या अहवालावर दिसेल.",
  logo_school_office: "शाळेचा लोगो कार्यालय (मुख्याध्यापक किंवा विभागप्रमुख) बदलते.",
  logo_need_pro: "अहवालावर स्वतःचा लोगो Teacher Pro मध्ये आहे. अपग्रेडसाठी *pro* लिहा.",
  copies_none:
    "अजून जपून ठेवलेल्या उत्तरपत्रिका नाहीत. प्लॅन असलेल्या पालकांसाठी उत्तरपत्रिका Flairbary च्या Google Drive मध्ये 30 दिवस किंवा संपूर्ण शैक्षणिक वर्ष ठेवल्या जातात (निवडण्यासाठी *storage* पाठवा).",
  copies_list: "📄 तपासलेल्या उत्तरपत्रिका:\n{list}",
  scan_link:
    "📷 *{label}* स्कॅन करा:\n{link}\n\nही लिंक फोनवर उघडा, फोन टेबलावर वरून धरा (स्टँड किंवा स्टीलचा ग्लास चालेल) आणि पाने उलटा. रोल नंबर उत्तरपत्रिकेवरूनच वाचले जातात, कॅप्शन नको.\n\nमदतनीसही ही लिंक वापरू शकतो: ती फक्त ही चाचणी स्कॅन करते आणि 3 दिवसांत बंद होते. तयार यादी मी इथे पाठवेन.",
  scan_sorted: "✅ *{label}*: {pages} पाने {copies} उत्तरपत्रिकांमध्ये लावली. {sent} तपासणीसाठी पाठवल्या.",
  scan_doubts: "⚠️ {n} पाहून घ्या: ही पाने किंवा उत्तरपत्रिका कोणाच्या आहेत हे खात्रीने ठरले नाही.",
  scan_missing: "रोल {rolls} यांची उत्तरपत्रिका मिळाली नाही. गैरहजर?",
  scan_check: "तपासा आणि दुरुस्त करा (फक्त तुमच्यासाठी, प्रत्येक पानाला एक टॅप):\n{link}",
  scan_over_limit: "मासिक मर्यादा पूर्ण झाल्यामुळे अजून पाठवल्या नाहीत: रोल {rolls}.",
  dashboard_need_pro:
    "आलेख आणि सूचनांसह खाजगी डॅशबोर्ड आणि त्याचा सोमवारचा ईमेल Teacher Pro मध्ये आहेत. अपग्रेडसाठी *pro* लिहा. मोफत निकाल-पत्रकासाठी *sheet* लिहा.",
  ask_course_subjects:
    "कोणत्या विषयांचे अहवाल हवे आहेत?\nअभ्यासक्रमाच्या सर्व विषयांसाठी *all* लिहा, किंवा कोणतेही 4 क्रमांक, उदा. 1,3,4,6\n{list}",
  plans_menu:
    "{child} साठी प्लॅन निवडा:\n• {monthly_label}: ₹{monthly}/महिना\n• {yearly_label}: ₹{yearly}/वर्ष\nसर्व प्लॅनमध्ये: प्रत्येक चाचणीनंतर संपूर्ण अहवाल, दिवसाला 3 व्हॉइस नोट्स, सरावाचे प्रश्न, अभ्यास-मदतनीस आणि प्रगतीचा मागोवा. पहिल्या पेमेंटवर 7 दिवसांत पूर्ण परतावा.",
  btn_monthly: "मासिक ₹{amount}",
  btn_yearly: "वार्षिक ₹{amount}",
  plan_link: "{label}: ₹{amount} 👉 {url}",
  credit_used: "आपल्या रेफरल क्रेडिटपैकी ₹{credit} वापरले आहेत.",
  paid_by_credit: "✅ आपल्या रेफरल क्रेडिटने पेमेंट झाले. {label} {date} पर्यंत सुरू आहे.",
  payment_received:
    "✅ पेमेंट मिळाले. संपूर्ण अहवाल, दिवसाला 3 व्हॉइस नोट्स आणि अभ्यास-मदतनीस {date} पर्यंत सुरू आहेत.\nअभ्यासक्रमातील कोणताही प्रश्न इथे विचारा, किंवा सर्व पर्यायांसाठी *menu* पाठवा.",
  refer_link:
    "{child} च्या वर्गमित्रांच्या पालकांना ही लिंक पाठवा. त्यापैकी {$referral.count} पालकांनी प्लॅन घेतल्यावर आणि त्यांचा {$refund.days} दिवसांचा परतावा कालावधी संपल्यावर आपल्याला {$referral.bonus} क्रेडिट मिळेल, {$referral.months} महिने वापरता येईल:\n{link}",
  refer_need_plan: "रेफरल बक्षीस पेड प्लॅन असलेल्या पालकांसाठी आहे. प्लॅन पाहण्यासाठी *plans* लिहा.",
  credit_granted:
    "🎉 आपण आमंत्रित केलेल्या {$referral.count} पालकांनी प्लॅन घेतला. आपल्या Flairbary खात्यात {$referral.bonus} क्रेडिट जमा झाले, {date} पर्यंत वापरता येईल.",
  storage_on:
    "✅ आपल्या मुलाच्या उत्तरपत्रिका शैक्षणिक वर्षाच्या शेवटपर्यंत ({date}) ठेवल्या जातील, नंतर हटवल्या जातील. 30 दिवसांवर परत जाण्यासाठी पुन्हा *storage* लिहा.",
  storage_off: "✅ उत्तरपत्रिका अपलोडनंतर 30 दिवसांनी हटवल्या जातील. वर्षभर ठेवण्यासाठी *storage* लिहा.",
  need_plan: "हे पेड प्लॅनमध्ये आहे. पाहण्यासाठी *plans* लिहा.",
  staff_use_website:
    "तुम्ही तुमच्या ट्युशन क्लाससोबत flairbary.in वर काम करता: प्रती स्कॅन करणे, पेपर जोडणे आणि निकाल पाहण्यासाठी तिथे साइन इन करा.",
  staff_access_off:
    "{school} मधील तुमचा Flairbary प्रवेश अजून सुरू झालेला नाही. प्रत्येक कर्मचाऱ्याचा प्रवेश वर्षाला {$price.staff_seat}, शाळा भरते: कृपया कार्यालयाला सुरू करायला सांगा.",
  staff_access_ended:
    "{school} मधील तुमचा Flairbary प्रवेश संपला आहे. कृपया कार्यालयाला नूतनीकरण करायला सांगा (वर्षाला {$price.staff_seat}).",
  staff_choose_subjects:
    "या वर्षी तपासणार असलेले 2 विषय निवडा. *subjects* आणि क्रमांक लिहा, उदा. *subjects 1 3*:\n{list}\nकाळजीपूर्वक निवडा: नंतर बदलण्यासाठी तिकीट द्यावे लागेल.",
  staff_subjects_saved: "या वर्षीचे तुमचे विषय: {list}. बदलण्यासाठी flairbary.in वर (Settings) तिकीट द्या.",
  staff_subjects_locked: "या वर्षीचे तुमचे विषय {list} आहेत आणि इथे बदलता येत नाहीत. flairbary.in वर (Settings) तिकीट द्या.",
  tests_used_up:
    "या महिन्याच्या {n} चाचण्या झाल्या. महिना ₹{rupees} मध्ये आणखी {more} चाचण्या तपासता येतात: flairbary.in वर मागा (Sign in → Check a test). १ तारखेपासून मोजणी पुन्हा सुरू होते.",
  assistant_limit: "आजची प्रश्नांची मर्यादा संपली. कृपया उद्या पुन्हा विचारा 🙂",
  assistant_voice_limit: "(आजच्या 3 व्हॉइस नोट्स वापरल्या आहेत, म्हणून उत्तर लिखित स्वरूपात.)",
  free_report_note:
    "🎁 हा पहिला संपूर्ण अहवाल मोफत आहे. प्रत्येक चाचणीनंतर संपूर्ण अहवाल, व्हॉइस नोट्स आणि अभ्यास-मदतनीससाठी *plans* लिहा.",
  same_child: "हे {name} आहेत का, जे आधीपासून आपल्यासोबत Flairbary वर आहेत?",
  btn_same_child: "हो, तेच मूल",
  btn_other_child: "दुसरे मूल",
  teacher_month: "{month} मध्ये Flairbary: {copies} उत्तरपत्रिका तपासल्या, सुमारे {hours} तास वाचले ✅",
  teacher_month_earn: "या महिन्यात पालकांच्या प्लॅनमधून आपण ₹{amount} कमावले.",
  sheet_none: "शेवटच्या प्रश्नपत्रिकेच्या अजून कोणत्याही उत्तरपत्रिका तपासलेल्या नाहीत.",
  addon_offer:
    "{child} आता या वर्गाशीही जोडले गेले आहेत. या वर्गाच्या चाचण्यांचे अहवाल, व्हॉइस नोट्स आणि मदतीसाठी दुसऱ्या वर्गाचा प्लॅन अर्ध्या किमतीत आहे: ₹{full} प्रति कालावधी. सध्याच्या प्लॅनचे उरलेले दिवस ({date} पर्यंत) फक्त ₹{amount}; त्यानंतर दोन्ही एकत्र नूतनीकरण होतील.\nहा प्लॅन न घेतल्यासही या वर्गाच्या उत्तरपत्रिका तपासल्या जातील आणि गुण मिळतील.",
  btn_addon: "₹{amount} मध्ये जोडा",
  addon_label: "{child} चा दुसरा वर्ग, {date} पर्यंत",
  addon_active: "✅ आपल्या रेफरल क्रेडिटने पेमेंट झाले. {child} च्या दुसऱ्या वर्गाचे संपूर्ण अहवाल {date} पर्यंत सुरू आहेत.",
  copy_queued_free:
    "रोल {roll}: {pages} पान(ने) मिळाली ✅ या विद्यार्थ्याचा Flairbary प्लॅन नाही, त्यामुळे गुण 24 तासांत (बहुतेक लवकर) मिळतील. प्लॅन असलेल्या विद्यार्थ्यांना काही मिनिटांत गुण मिळतात.",
  free_summary: "{child}: {subject} मध्ये {total}/{max}.{weak}\nसंपूर्ण अहवाल, व्हॉइस नोट आणि अभ्यास-मदतनीससाठी प्लॅन निवडा.",
  free_summary_weak: " सराव हवा: {topic}.",
  dashboard_link: "आपला खाजगी Flairbary डॅशबोर्ड (7 दिवस वैध, कृपया पुढे पाठवू नका):\n{url}",
  login_link:
    "आपला Flairbary पासवर्ड इथे ठेवा (एकदाच, 7 दिवस वैध; कृपया पुढे पाठवू नका):\n{url}\nनंतर flairbary.in वर या मोबाईल नंबरने साइन इन करा.",
  email_saved: "✅ ईमेल जतन केला. दर सोमवारी {email} वर डॅशबोर्डची लिंक येईल. थांबवण्यासाठी *email off* पाठवा.",
  email_off: "✅ साप्ताहिक ईमेल थांबवला.",
  email_invalid: "कृपया असे पाठवा: *email name@example.com*",
  paper_maker_buy_link: "Paper Maker: {$price.paper_maker}/महिना – महिन्याला 30 नमुना प्रश्नपत्रिका उत्तरसूचीसह 👉 {url}",
  paper_maker_active: "✅ Paper Maker {date} पर्यंत सुरू आहे. पहिली प्रश्नपत्रिका बनवण्यासाठी *paper maker* पाठवा.",
  paper_maker_need_pro:
    "Paper Maker हे Teacher Pro साठी ॲड-ऑन आहे (30 प्रश्नपत्रिकांसाठी {$price.paper_maker}/महिना). आधी Teacher Pro साठी *pro* लिहा.",
  lesson_planner_buy_link:
    "पाठ-नियोजक (Lesson planner): {$price.lesson_planner}/महिना – आपण निवडलेल्या कोणत्याही धड्यासाठी, वर्गाच्या निकालानुसार तयार पाठ-नियोजन 👉 {url}",
  lesson_planner_active: "✅ पाठ-नियोजक {date} पर्यंत सुरू आहे. विषय आणि धडा पाठवा, जसे *lesson maths Fractions*.",
  lesson_planner_need_pro:
    "पाठ-नियोजक हे Teacher Pro साठी ॲड-ऑन आहे ({$price.lesson_planner}/महिना). आधी Teacher Pro साठी *pro* लिहा.",
  lesson_planner_offer:
    "पाठ-नियोजक आपण निवडलेल्या धड्यासाठी तयार पाठ-नियोजन बनवतो, चाचणी झाली असो वा नसो: आधी काय उजळणी करायची, कसे शिकवायचे, कोणत्या चुकांकडे लक्ष द्यायचे (चाचणी झाल्यावर आपल्या वर्गाच्याच), फळ्यावरचे आणि वर्गासाठी प्रश्न, गट आणि गृहपाठ. {$price.lesson_planner}/महिना. सुरू करण्यासाठी *buy lesson planner* पाठवा.",
  paper_maker_offer:
    "Paper Maker काही मिनिटांत उत्तरसूचीसह नमुना प्रश्नपत्रिका बनवते: इयत्ता, विषय, गुण, घटक आणि काठिण्य आपण निवडा, नंतर कोणताही प्रश्न बदला. 30 प्रश्नपत्रिकांसाठी {$price.paper_maker}/महिना. सुरू करण्यासाठी *buy paper maker* पाठवा.",
  paper_maker_link:
    "आपले Paper Maker (खाजगी लिंक, 7 दिवस वैध):\n{url}\nतिथे मंजूर केलेल्या प्रश्नपत्रिका तपासणीसाठी तयार असतात: उत्तरपत्रिका नेहमीप्रमाणे इथे पाठवा.",
  free_delay_note: "Flairbary प्लॅन असलेल्या पालकांना तपासणीनंतर काही मिनिटांत संपूर्ण अहवाल मिळतो.",
  role_school: "शाळा / कॉलेज",
  school_info:
    "🏫 शाळा आणि कॉलेज त्यांच्या कार्यालयामार्फत जोडले जातात.\n• शिक्षक व कर्मचारी: *staff* आणि कार्यालयाने दिलेला कोड पाठवा, उदा. *staff AB12CD*.\n• मुख्याध्यापक व कार्यालय: flairbary.in/schools.html पहा किंवा help@flairbary.in वर लिहा.",
  parent_need_link:
    "👋 स्वागत! आपल्या पाल्याला जोडण्यासाठी शिक्षक, क्लास किंवा शाळेने दिलेली Flairbary लिंक उघडा. ती *JOIN* कोडसह हा चॅट उघडते.\n\nलिंक नाही? flairbary.in/login.html वर (New parent) नोंदणी करा.",
  teacher_not_parent:
    "हा नंबर शिक्षक म्हणून नोंदलेला आहे, त्यामुळे तो पालक म्हणून जोडता येत नाही. स्वतःच्या पाल्याला जोडण्यासाठी कृपया दुसरा नंबर वापरा.",
  parent_not_staff: "हा नंबर पालक म्हणून नोंदलेला आहे. कर्मचाऱ्यांना स्वतंत्र नंबर लागतो: कृपया staff कोड दुसऱ्या नंबरवरून पाठवा.",
  menu_btn: "मेनू",
  menu_hi: "नमस्कार{name} 👋 आज काय करायचे?",
  menu_unknown: "माफ करा, समजले नाही 🙂 मेनूमधून निवडा.",
  menu_tip_teacher: "टीप: चाचणी तपासण्यासाठी मेनूमध्ये *चाचणी तपासा* दाबा किंवा *check* पाठवा.",
  m_check: "चाचणी तपासा",
  m_check_d: "प्रश्नपत्रिका, उत्तरसूची, मग उत्तरे स्कॅन करा",
  m_scan: "संपूर्ण वर्ग स्कॅन",
  m_scan_d: "फोनखाली पाने उलटा, कॅप्शन नको",
  m_sheet: "निकाल-पत्रक",
  m_sheet_d: "शेवटच्या चाचणीचे गुण",
  m_code: "पालक लिंक",
  m_code_d: "पालकांच्या WhatsApp ग्रुपमध्ये पाठवा",
  m_batch: "बॅच बदला",
  m_class: "वर्ग निवडा",
  m_now: "सध्या: {now}",
  m_class_none: "अजून निवडलेला नाही",
  m_dashboard: "डॅशबोर्ड",
  m_dashboard_d: "वर्गासाठी आलेख आणि सूचना",
  m_paper: "Paper Maker",
  m_paper_d: "उत्तरसूचीसह नमुना प्रश्नपत्रिका",
  m_lesson: "पाठ-नियोजन",
  m_lesson_d: "आपण निवडलेल्या धड्याचे तयार नियोजन",
  m_tests: "धडे आणि चाचण्या",
  m_tests_d: "म्हणजे पालकांना योग्य धड्यांचा सराव मिळेल",
  m_all: "सर्व आदेश",
  m_all_d: "लिहिता येणारे सर्व आदेश एका यादीत",
  m_ask: "प्रश्न विचारा",
  m_ask_d: "लिहा किंवा व्हॉइस नोट पाठवा",
  m_progress: "प्रगतीचे पान",
  m_progress_d: "वेळेनुसार गुण आणि धडे",
  m_send: "चाचणी तपासायला पाठवा",
  m_send_d: "शाळेच्या चाचणीचे फोटो, संपूर्ण अहवालासह",
  m_mini: "मिनी-टेस्ट",
  m_mini_d: "या आठवड्याची 20 मिनिटांची घरची चाचणी",
  m_copies: "तपासलेल्या प्रती",
  m_copies_d: "तपासलेल्या उत्तरपत्रिका पहा",
  m_practice: "रात्री 9 चा सराव",
  m_practice_d: "रोजचा सराव चालू किंवा बंद करा",
  m_refer: "पालकांना बोलवा",
  m_refer_d: "त्यांनी प्लॅन घेतल्यावर क्रेडिट मिळवा",
  m_language: "भाषा",
  m_language_d: "अहवाल आणि व्हॉइस नोट्ससाठी",
  m_subjects: "विषय",
  m_subjects_d: "अहवालासाठी विषय निवडा",
  m_account: "प्लॅन आणि गोपनीयता",
  m_account_d: "रद्द करा, प्रती जास्त काळ ठेवा, डेटा हटवा",
  m_plans: "प्लॅन पहा",
  m_plans_d: "संपूर्ण अहवाल, व्हॉइस नोट्स, रोजचा सराव",
  m_free: "हे कसे चालते",
  m_free_d: "मोफत काय मिळते",
  m_privacy: "गोपनीयता",
  m_privacy_d: "नकार द्या किंवा डेटा हटवा",
  howto_check:
    "📄 *3 पायऱ्यांत चाचणी तपासा*\n1. प्रश्नपत्रिकेचा फोटो *paper* कॅप्शनसह पाठवा. उत्तरसूची असल्यास *key* कॅप्शनसह पाठवा.\n2. प्रत्येक विद्यार्थ्याची पाने रोल नंबरच्या कॅप्शनसह पाठवा, उदा. *12*. पुढील पानांना कॅप्शन नको.\n3. प्रत्येक विद्यार्थ्यानंतर *done* लिहा.\n\nकाही मिनिटांत गुण येतात. तुम्ही तपासायचे उत्तर असल्यास लिंक येईल: उत्तरपत्रिका तुमच्या डॅशबोर्डवर उघडेल. किंवा इथे गुण बदला: *fix 12 q3 2* (रोल 12, प्रश्न 3, 2 गुण).",
  howto_tests:
    "🗓️ काय शिकवले आणि चाचण्या कधी आहेत ते Flairbary ला सांगा, म्हणजे पालकांना योग्य धड्यांचा सराव मिळेल:\n• *taught maths Fractions*\n• *test maths 20 dec Fractions*\nयादी पाहण्यासाठी फक्त *taught* पाठवा.",
  howto_ask:
    "💬 आपला प्रश्न इथे लिहा किंवा व्हॉइस नोट पाठवा. उदा. _घरी अपूर्णांक कसे समजावू?_\nउत्तर व्हॉइस नोटमध्ये हवे असल्यास *voice* लिहा.",
  howto_send:
    "📸 शाळेच्या चाचणीच्या उत्तरपत्रिकेचे फोटो विषयाच्या कॅप्शनसह इथे पाठवा, उदा. *Maths*. पुढील पाने कॅप्शनशिवाय पाठवा, मग *done* लिहा.",
  howto_practice:
    "🌙 रोज रात्री 9 वाजता तपासलेल्या पेपरमधून छोटा सराव मिळतो: पाल्याला विचारायचा एक प्रश्न, आणि इथे उत्तर द्यायचा 2 मिनिटांचा सराव.",
  btn_practice_on: "चालू ठेवा",
  btn_practice_off: "बंद करा",
  howto_free:
    "प्रत्येक पालकाला मोफत:\n• वर्गाने तपासलेल्या प्रत्येक चाचणीनंतर पाल्याचे गुण (दुसऱ्या दिवशी संध्याकाळी)\n• पहिला संपूर्ण अहवाल\n\nप्लॅनमध्ये प्रत्येक चाचणीनंतर संपूर्ण अहवाल, व्हॉइस नोट्स, रोजचा सराव आणि अभ्यासक्रमातील कोणत्याही प्रश्नासाठी मदत मिळते.",
  btn_see_plans: "प्लॅन पहा",
  account_info:
    "आपला प्लॅन आणि डेटा:\n• *cancel* – प्लॅनचे नूतनीकरण थांबवा\n• *storage* – संपूर्ण शैक्षणिक वर्ष प्रती ठेवा\n• *optout* – दुरुस्त उत्तरे तपासणी सुधारण्यासाठी वापरू नका\n• *delete* – आपला सर्व डेटा हटवा",
  privacy_info:
    "आपला डेटा:\n• *optout* – दुरुस्त उत्तरे तपासणी सुधारण्यासाठी वापरू नका\n• *delete* – आपला सर्व डेटा हटवा\nअधिक: flairbary.in/privacy.html",
  need_caption_subject: "कृपया कॅप्शनमध्ये विषय लिहा, उदा. *Maths*. मग पुढील पाने पाठवा आणि *done* लिहा.",
  pick_class: "कोणता वर्ग किंवा बॅच?",
  pick_class_btn: "निवडा",
  lang_saved: "झाले ✅ अहवाल आणि व्हॉइस नोट्स {lang} मध्ये येतील.",
  btn_full_report: "संपूर्ण अहवाल 🔓",
  btn_all_subjects: "सर्व विषय",
  subjects_saved: "झाले ✅ विषय जतन केले.",
  delete_confirm_parent:
    "⚠️ यामुळे आपले Flairbary प्रोफाइल हटवले जाईल: पाल्यांचे अहवाल, प्लॅन, ठेवलेल्या प्रती आणि फोटो. पैसे भरलेला प्लॅन आताच संपेल. हे परत आणता येणार नाही.\n\nसर्व हटवायचे?",
  delete_confirm_teacher:
    "⚠️ यामुळे आपले Flairbary प्रोफाइल आपले वर्ग, विद्यार्थी, पेपर, गुण आणि फोटोंसह हटवले जाईल. आपल्या वर्गातील पालकांना अहवाल मिळणे बंद होईल. हे परत आणता येणार नाही.\n\nसर्व हटवायचे?",
  delete_confirm_staff:
    "⚠️ यामुळे आपले Flairbary प्रोफाइल हटवले जाईल. आपण तपासलेले पेपर आणि प्रती आपल्या शाळेकडे किंवा क्लासकडे राहतील. हे परत आणता येणार नाही.\n\nप्रोफाइल हटवायचे?",
  btn_delete_yes: "हो, हटवा",
  btn_delete_no: "नको, ठेवा",
  delete_done: "✅ आपले Flairbary प्रोफाइल हटवले आहे. आमच्यासोबत असल्याबद्दल धन्यवाद. कधीही परत यायचे असल्यास फक्त Hi पाठवा.",
  delete_kept: "👍 काहीही हटवले नाही.",
  delete_blocked_paid:
    "आपल्या वर्गातील कुटुंबांचे पेड प्लॅन सुरू आहेत, त्यामुळे प्रोफाइल अजून हटवता येत नाही. help@flairbary.in वर लिहा, आम्ही आधी ते प्लॅन मार्गी लावू.",
  delete_blocked_commissions: "आपल्या वर्गाच्या कमिशनच्या नोंदी आहेत. help@flairbary.in वर लिहा, आम्ही आधी त्या पूर्ण करू.",
  grant_notice: "🎁 Flairbary कडून भेट: {what}, {until} पर्यंत मोफत.",
  grant_teacher_pro: "Teacher Pro",
  grant_paper_maker: "Paper Maker",
  grant_lesson_planner: "पाठ-नियोजन",
  grant_tests_addon: "{child} साठी दर महिन्याला {n} जास्त चाचण्या",
  grant_plan: "{child} साठी {plan} प्लॅन",
  plan_basic: "Basic",
  plan_complete: "Complete",
  plan_yearly: "Yearly",
  your_child: "आपला पाल्य",
  paper_maker_ask_owner:
    "Paper Maker आपल्या क्लासच्या Teacher Pro आणि Paper Maker ॲड-ऑनसोबत मिळतो. कृपया क्लासच्या मालकांना ते सुरू करायला सांगा.",
  the_test: "चाचणी",
  checked_copy_line: "📄 *{subject}, {total}/{max}*: तपासलेली उत्तरपत्रिका, प्रत्येक कापलेल्या गुणाच्या कारणासह:\n{link}",
  btn_send_parents: "पालकांना पाठवा",
  btn_send: "पाठवा",
  held_reminder:
    "सुप्रभात! या चाचण्या तपासून तयार आहेत:\n{tests}\n\n*पाठवा* दाबल्यावर पालकांना अहवाल मिळतील. ज्या उत्तरपत्रिका तुम्ही तपासायच्या आहेत, त्या थांबतील.\n\nडॅशबोर्डवर पाहा: {link}",
  released: "✅ {subject} चे {n} अहवाल पालकांना पाठवले.",
  released_none: "{subject} साठी अजून पाठवण्यासारखे काही तयार नाही.",
  released_waiting: "{n} उत्तरपत्रिका अजून तुम्ही तपासायच्या आहेत. त्या तपासून पुन्हा पाठवा दाबल्यावर पालकांना जातील.",
  check_start:
    "📄 *चाचणी तपासा*\nप्रश्नपत्रिका पाठवा: फोटो (प्रत्येक पानाचा एक), किंवा एक PDF किंवा Word फाइल.\nकॅप्शनमध्ये विषय लिहा, उदा. *Science*.",
  check_paper_got:
    "📄 *{subject}* ची प्रश्नपत्रिका मिळाली (आतापर्यंत {n}). ती तुमच्या डॅशबोर्डवरही आहे:\n{link}\n\nआणखी पाने आहेत? आत्ताच पाठवा. मग निवडा:",
  btn_check_key: "उत्तरसूची जोडा",
  btn_check_scan: "उत्तरे स्कॅन करा",
  btn_subject: "विषय निवडा",
  check_which_subject: "ही कोणत्या विषयाची प्रश्नपत्रिका आहे?",
  check_which_subject_again: "यादीतून विषय निवडा, किंवा टाइप करा, उदा. *Science*.",
  check_subject_type: "ही कोणत्या विषयाची प्रश्नपत्रिका आहे? विषयाचे नाव टाइप करा, उदा. *Financial Accounting*.",
  check_page_added: "✓ पान {n} जोडले.",
  check_key_ask:
    "🔑 *{subject}* ची उत्तरसूची पाठवा: फोटो, किंवा एक PDF किंवा Word फाइल. ती फक्त याच प्रश्नपत्रिकेसोबत ठेवली जाईल.",
  check_key_got: "🔑 *{subject}* ची उत्तरसूची मिळाली. आणखी पाने आहेत? आत्ताच पाठवा. मग:",
  check_scan_link:
    "📷 *उत्तरपत्रिका स्कॅन करा: {label}*\nही लिंक कोणत्याही फोनवर उघडा आणि प्रत्येक विद्यार्थ्याची पाने एकामागून एक स्कॅन करा:\n{link}\n\nया लिंकने स्कॅन केलेले सर्व फक्त याच प्रश्नपत्रिकेनुसार तपासले जाईल. तुम्ही ही लिंक मदतनीसाला पाठवू शकता. Flairbary आता प्रश्नपत्रिका वाचत आहे.\n\nउत्तरपत्रिका तपासल्या जातील तसे गुण तुमच्या डॅशबोर्डवर दिसतील:\n{dash}",
  check_no_scanner: "स्कॅनर सध्या बंद आहे. प्रत्येक विद्यार्थ्याची पाने रोल नंबर कॅप्शनमध्ये लिहून पाठवा (उदा. *12*), मग *done*.",
  check_bad_file: "कृपया फोटो, PDF किंवा Word (.docx) फाइल पाठवा. जुन्या .doc फाइल्स, स्प्रेडशीट आणि स्लाइड्स वाचता येत नाहीत.",
  check_which_child: "कोणाची चाचणी आहे?",
  btn_child: "मूल निवडा",
  check_scan_link_parent:
    "📷 *उत्तरपत्रिका स्कॅन करा: {label}*\nही लिंक फोनवर उघडा आणि पाने क्रमाने स्कॅन करा:\n{link}\n\nया लिंकने स्कॅन केलेले सर्व फक्त याच प्रश्नपत्रिकेनुसार तपासले जाईल. झाल्यावर *Finish* दाबा; काही मिनिटांत गुण येतील. Flairbary आता प्रश्नपत्रिका वाचत आहे.",
  check_no_scanner_parent: "स्कॅनर सध्या बंद आहे. उत्तरपत्रिकेची पाने इथे पाठवा आणि कॅप्शनमध्ये विषय लिहा, उदा. *Science*.",
  parent_scan_done: "✅ *{label}*: {n} पाने मिळाली. काही मिनिटांत गुण येतील.",
  notice_one: "📄 *रोल {roll}{name}* · {subject}: *{total}/{max}*",
  notice_one_check:
    "⚠️ *रोल {roll}{name}* · {subject}: {total}/{max}\n{qs} बद्दल Flairbary ला खात्री नव्हती. उत्तरपत्रिका उघडा आणि गुण मान्य करा किंवा बदला.",
  notice_many: "✅ *{subject}*: {n} उत्तरपत्रिका तपासल्या. वर्गाची सरासरी: {avg}%.",
  notice_many_check:
    "⚠️ {k} उत्तरपत्रिकांमधील काही उत्तरांबद्दल Flairbary ला खात्री नव्हती. त्या एकामागून एक उघडतील: गुण मान्य करा किंवा बदला.",
  notice_see_copy: "तपासलेली उत्तरपत्रिका पाहा: {link}",
  notice_see_results: "निकालपत्रक पाहा: {link}",
  notice_held: "तुम्ही *पालकांना पाठवा* दाबल्यानंतरच पालकांना अहवाल जातील, इथून किंवा डॅशबोर्डवरून.",
  btn_check_now: "आता तपासा",
  btn_open_copy: "उत्तरपत्रिका पाहा",
  btn_see_results: "निकाल पाहा",
  btn_approve: "मंजूर ✅",
  scheme_read:
    "📄 *{subject}* प्रश्नपत्रिका वाचली: {n} प्रश्न, {total} गुण.\n{marks}\n\nडॅशबोर्डवर प्रश्न आणि गुण तपासा आणि काही चुकले असल्यास बदला:\n{link}\n\nसर्व बरोबर? *मंजूर* दाबा.",
  scan_watch: "उत्तरपत्रिका तपासल्या जातील तसे गुण तुमच्या डॅशबोर्डवर दिसतील: {link}",
};

const hi: Dict = {
  pick_lang: "Flairbary में आपका स्वागत है 🙏\nकृपया अपनी भाषा चुनें।",
  pick_lang_btn: "भाषा चुनें",
  pick_role: "आप शिक्षक हैं, अभिभावक हैं, या स्कूल/कॉलेज से हैं?",
  role_teacher: "ट्यूशन शिक्षक",
  role_parent: "अभिभावक",
  ask_teacher_name: "बढ़िया! आपका नाम क्या है?",
  ask_town: "आप किस इलाके में पढ़ाते हैं? (जैसे अंधेरी, ठाणे)",
  ask_boards: "आप किन बोर्ड के छात्रों को पढ़ाते हैं? नंबर लिखें, जैसे 1,2\n1. राज्य बोर्ड (State Board)\n2. CBSE\n3. ICSE",
  ask_standards: "आप कौन-सी कक्षाएँ पढ़ाते हैं? जैसे 9,10 या 5-8 (कक्षा 5 से 12)।",
  ask_subjects: "आप कौन-से विषय पढ़ाते हैं? नंबर लिखें, जैसे 6,7\n{list}",
  teacher_ready:
    "सब तैयार है, {name} ✅\n\n*1. अभिभावक लिंक* अपनी कक्षा के अभिभावकों के WhatsApp ग्रुप में भेजें:\n{parentLink}\n\n*2. टेस्ट जाँचें:* *मेनू* → *टेस्ट जाँचें* दबाएँ। प्रश्नपत्र भेजें, उत्तर कुंजी हो तो जोड़ें, फिर उत्तर स्कैन करें।\n\nबाकी सब के लिए *मेनू* दबाएँ। आपका रेफ़रल कोड: {ref}",
  help_teacher:
    "*टेस्ट जाँचना*\n• फ़ोटो + कैप्शन *paper* → प्रश्नपत्र (*key* → उत्तर कुंजी)\n• फ़ोटो + कैप्शन रोल नंबर, जैसे *12* → छात्र की कॉपी\n• *done* → पेपर या कॉपी पूरी\n• *scan* → पूरी कक्षा स्कैन\n• *ok 12* → रोल 12 की जाँच मान्य\n• *fix 12 q3 2* → रोल 12, प्र.3 को 2 अंक\n• *sheet* → रिज़ल्ट शीट\n• *exact 3* → प्र.3 में सटीक शब्द चाहिए\n\n*आपकी कक्षा*\n• *class Std 9* → बैच बदलें\n• *code* → अभिभावक लिंक\n• *taught maths Fractions* → पढ़ाए गए अध्याय\n• *test maths 20 dec* → टेस्ट की तारीख\n\n*और*\n• *dashboard*, *email you@example.com* (Pro)\n• *paper maker*, *lesson maths Fractions*\n• *pro* → Teacher Pro, {$price.teacher_pro}/महीना\n• फ़ोटो + कैप्शन *logo* → रिपोर्ट पर आपका लोगो (Pro)",
  paper_started: "प्रश्नपत्र मिला (पन्ना {n})। और पन्ने भेजें या *done* लिखें।",
  key_added: "उत्तर कुंजी का पन्ना {n} मिला। पूरा होने पर *done* लिखें।",
  paper_done: "प्रश्नपत्र सहेज लिया ✅ अंक-योजना तैयार करके मंज़ूरी के लिए आपको भेज रहे हैं।",
  copy_started: "रोल {roll}: पन्ना {n} मिला। और पन्ने भेजें या *done* लिखें।",
  copy_done: "रोल {roll}: {pages} पन्ने मिले ✅ जाँच चल रही है; नतीजा लगभग 2–5 मिनट में।",
  need_paper: "कृपया पहले प्रश्नपत्र भेजें (*paper* कैप्शन के साथ फ़ोटो)।",
  need_roll: "कृपया फ़ोटो के कैप्शन में छात्र का रोल नंबर लिखें (जैसे *12*)।",
  nothing_open: "पूरा करने के लिए कुछ खुला नहीं है। पहले फ़ोटो भेजें।",
  fix_saved: "रोल {roll}, प्रश्न {q}: {mark} अंक कर दिए ✅ धन्यवाद, ऐसे उत्तरों के लिए Flairbary यह याद रखेगा।",
  fix_bad: "कृपया ऐसे लिखें: *fix 12 q3 2 कारण*",
  unknown_code: "माफ़ कीजिए, यह लिंक मान्य नहीं है। कृपया शिक्षक से Flairbary की लिंक दोबारा लें।",
  consent:
    "🔒 शुरू करने से पहले\nआपके बच्चे के शिक्षक कॉपियाँ जाँचने के लिए Flairbary की स्वचालित जाँच का उपयोग करते हैं।\n• हम आपका नंबर, बच्चे का पहला नाम व रोल नंबर और कॉपियों की फ़ोटो रखते हैं।\n• फ़ोटो 30 दिन बाद हटा दी जाती हैं। सुधारे गए उत्तर (बिना नाम) जाँच बेहतर करने में मदद करते हैं (न चाहें तो *optout* भेजें)।\n• रिपोर्ट अभ्यास के लिए है, आधिकारिक अंक नहीं।\n• अपना डेटा हटाने के लिए कभी भी *delete* भेजें।\n\nक्या आप अभिभावक के रूप में सहमति देते हैं?",
  agree: "मैं सहमत हूँ",
  disagree: "नहीं",
  consent_declined: "ठीक है, कुछ भी सहेजा नहीं गया। आप बाद में इसी लिंक से जुड़ सकते हैं।",
  ask_roll: "इस कक्षा में आपके बच्चे का रोल नंबर क्या है?",
  ask_child_name: "आपके बच्चे का पहला नाम क्या है? (न देना हो तो *skip* लिखें।)",
  ask_board: "आपके बच्चे का स्कूल किस बोर्ड का है?",
  board_state: "राज्य बोर्ड",
  board_cbse: "CBSE",
  board_icse: "ICSE",
  ask_standard: "आपका बच्चा किस कक्षा में है? (5 से 12)",
  ask_plan_subjects: "किन विषयों की रिपोर्ट चाहिए?\nसभी विषयों के लिए *all* लिखें, या कोई भी 4 नंबर, जैसे 1,5,6,7\n{list}",
  ask_report_lang: "रिपोर्ट और वॉइस नोट किस भाषा में चाहिए?",
  ask_voice_lang: "वॉइस नोट किस भाषा में चाहिए?",
  parent_ready:
    "सब तैयार ✅ हर टेस्ट के बाद बच्चे के अंक यहाँ मुफ़्त आएँगे। पहली पूरी रिपोर्ट भी मुफ़्त है।\n\nप्लान और बाकी सब के लिए *मेनू* दबाएँ।",
  invalid: "माफ़ कीजिए, समझ नहीं आया। क्या-क्या कर सकते हैं, यह देखने के लिए *menu* भेजें।",
  help_parent:
    "• *plans* – पेड प्लान\n• सिलेबस का कोई भी सवाल पूछें (लिखकर या वॉइस नोट)\n• *progress* – प्रगति पेज\n• फ़ोटो + विषय का कैप्शन – स्कूल टेस्ट जाँचें\n• *mini test* – इस हफ़्ते का घर का टेस्ट\n• *copies* – जाँची गई कॉपियाँ\n• *practice off* / *practice on* – रात 9 बजे का अभ्यास\n• *refer* – अभिभावकों को बुलाएँ\n• *language*, *subjects*\n• *cancel*, *storage*, *optout*, *delete*",
  photo_retake: "यह फ़ोटो पढ़ना मुश्किल है ({issues})। कृपया दोबारा लें: पन्ना सीधा, अच्छी रोशनी, पूरा पन्ना फ़्रेम में, छाया नहीं।",
  cancel_done:
    "आपका प्लान आगे रिन्यू नहीं होगा। भुगतान की गई अवधि के अंत तक रिपोर्ट मिलती रहेंगी। पहले भुगतान के 7 दिनों के भीतर हों तो पूरे रिफ़ंड के लिए help@flairbary.in पर ईमेल करें।",
  optout_done: "ठीक है। आपके बच्चे के उत्तर जाँच सुधारने में इस्तेमाल नहीं होंगे।",
  delete_requested: "आपका प्रोफ़ाइल अभी हटाया जा रहा है। पूरा होने पर एक आख़िरी मैसेज आएगा।",
  help_staff:
    "*टेस्ट जाँचना*\n• *class 8A* → कक्षा चुनें\n• फ़ोटो + कैप्शन *paper* → प्रश्नपत्र (*key* → उत्तर कुंजी)\n• फ़ोटो + कैप्शन रोल नंबर, जैसे *12* → छात्र की कॉपी\n• *done* → पेपर या कॉपी पूरी\n• *scan* → पूरी कक्षा स्कैन\n• *ok 12* / *fix 12 q3 2* → अंक मान्य करें या बदलें\n• *sheet* → रिज़ल्ट शीट\n• *exact 3* → प्र.3 में सटीक शब्द चाहिए\n\n*आपकी कक्षा*\n• *code* → अभिभावक लिंक\n• *taught maths Fractions* → पढ़ाए गए अध्याय\n• *test maths 20 dec* → टेस्ट की तारीख\n\n*और*\n• *dashboard*, *email you@example.com*\n• *paper maker*, *lesson maths Fractions*",
  staff_joined:
    "Flairbary पर {school} में आपका स्वागत है ✅\nपहले जिस कक्षा की कॉपियाँ जाँच रहे हैं उसे चुनें, जैसे *class 8A*.\nकक्षाएँ: {list}",
  division_set: "अब कक्षा {division} की जाँच ✅\nइस कक्षा के अभिभावकों के लिए लिंक:\n{link}\nप्रश्नपत्र *paper* कैप्शन के साथ भेजें।",
  division_unknown: "यह कक्षा नहीं मिली। *class* और इनमें से एक लिखें: {list}",
  batch_set: "अब बैच {batch} ✅\nइस बैच के अभिभावकों के लिए लिंक:\n{link}\nप्रश्नपत्र *paper* कैप्शन के साथ भेजें।",
  batch_unknown: "यह बैच नहीं मिला। *class* और इनमें से एक लिखें: {list}",
  pick_batch: "आपका बच्चा किस बैच में है?",
  pick_batch_btn: "बैच चुनें",
  need_division: "कृपया पहले कक्षा चुनें, जैसे *class 8A*.",
  quota_reached:
    "Flairbary प्लान के बिना छात्रों की इस महीने की {n} कॉपियाँ पूरी हो गईं, इसलिए रोल {roll} नहीं जाँचा गया। जिन बच्चों के अभिभावकों का प्लान है, उनकी कॉपियाँ हमेशा जाँची जाती हैं।\n{more}",
  quota_more_teacher:
    "Teacher Pro के लिए *pro* लिखें: {$price.teacher_pro}/महीना, {$copies.teacher_pro} कॉपियाँ और रिपोर्ट पर आपका लोगो।",
  quota_more_division: "इस कक्षा में हर अभिभावक के प्लान लेने पर सीमा 100 कॉपियाँ बढ़ जाती है। अभिभावकों को यह लिंक भेजें:\n{link}",
  pro_link:
    "Teacher Pro: {$price.teacher_pro}/महीना – महीने में {$copies.teacher_pro} कॉपियाँ, रिपोर्ट पर आपका लोगो और विस्तृत रिज़ल्ट शीट 👉 {url}",
  pro_active: "✅ Teacher Pro {date} तक चालू है। रिपोर्ट पर लोगो दिखाने के लिए लोगो का फ़ोटो *logo* कैप्शन के साथ भेजें।",
  logo_saved: "लोगो सेव हो गया ✅ यह अभिभावकों की रिपोर्ट पर दिखेगा।",
  logo_school_office: "स्कूल का लोगो कार्यालय (प्रधानाचार्य या विभागाध्यक्ष) बदलता है।",
  logo_need_pro: "रिपोर्ट पर अपना लोगो Teacher Pro में है। अपग्रेड के लिए *pro* लिखें।",
  copies_none:
    "अभी कोई सँभाली हुई पुस्तिका नहीं है। प्लान वाले अभिभावकों के लिए पुस्तिकाएँ Flairbary के Google Drive में 30 दिन या पूरे शैक्षणिक वर्ष तक रखी जाती हैं (चुनने के लिए *storage* भेजें)।",
  copies_list: "📄 जाँची हुई कॉपियाँ:\n{list}",
  scan_link:
    "📷 *{label}* स्कैन करें:\n{link}\n\nयह लिंक फ़ोन पर खोलें, फ़ोन को मेज़ के ऊपर रखें (स्टैंड या स्टील का गिलास चलेगा) और पन्ने पलटें। रोल नंबर कॉपी से ही पढ़े जाते हैं, कैप्शन नहीं चाहिए।\n\nमदद करने वाला भी यह लिंक इस्तेमाल कर सकता है: यह सिर्फ़ इसी टेस्ट को स्कैन करती है और 3 दिन में बंद हो जाती है। तैयार सूची मैं यहाँ भेजूँगा।",
  scan_sorted: "✅ *{label}*: {pages} पन्ने {copies} पुस्तिकाओं में छाँटे गए। {sent} जाँच के लिए भेजी गईं।",
  scan_doubts: "⚠️ {n} देख लें: ये पन्ने या पुस्तिकाएँ किसकी हैं, पक्का तय नहीं हो सका।",
  scan_missing: "रोल {rolls} की पुस्तिका नहीं मिली। अनुपस्थित?",
  scan_check: "जाँचें और ठीक करें (सिर्फ़ आपके लिए, हर पन्ने पर एक टैप):\n{link}",
  scan_over_limit: "मासिक सीमा पूरी होने के कारण अभी नहीं भेजी गईं: रोल {rolls}.",
  dashboard_need_pro:
    "चार्ट और सुझावों वाला निजी डैशबोर्ड और उसका सोमवार का ईमेल Teacher Pro में हैं। अपग्रेड के लिए *pro* लिखें। मुफ़्त रिज़ल्ट शीट के लिए *sheet* लिखें।",
  ask_course_subjects:
    "किन विषयों की रिपोर्ट चाहिए?\nकोर्स के सभी विषयों के लिए *all* लिखें, या कोई भी 4 नंबर, जैसे 1,3,4,6\n{list}",
  plans_menu:
    "{child} के लिए प्लान चुनें:\n• {monthly_label}: ₹{monthly}/महीना\n• {yearly_label}: ₹{yearly}/साल\nसभी प्लान में: हर टेस्ट के बाद पूरी रिपोर्ट, रोज़ 3 वॉइस नोट, अभ्यास प्रश्न, स्टडी हेल्पर और प्रगति की जानकारी। पहले भुगतान पर 7 दिन में पूरा रिफ़ंड।",
  btn_monthly: "मासिक ₹{amount}",
  btn_yearly: "वार्षिक ₹{amount}",
  plan_link: "{label}: ₹{amount} 👉 {url}",
  credit_used: "आपके रेफ़रल क्रेडिट में से ₹{credit} लगाए गए हैं।",
  paid_by_credit: "✅ आपके रेफ़रल क्रेडिट से भुगतान हुआ। {label} {date} तक चालू है।",
  payment_received:
    "✅ भुगतान मिल गया। पूरी रिपोर्ट, रोज़ 3 वॉइस नोट और स्टडी हेल्पर {date} तक चालू हैं।\nसिलेबस का कोई भी सवाल यहाँ पूछें, या सब कुछ देखने के लिए *menu* भेजें।",
  refer_link:
    "{child} के सहपाठियों के अभिभावकों को यह लिंक भेजें। उनमें से {$referral.count} के प्लान लेने और उनकी {$refund.days} दिन की रिफ़ंड अवधि खत्म होने पर आपको {$referral.bonus} क्रेडिट मिलेगा, {$referral.months} महीने तक उपयोग के लिए:\n{link}",
  refer_need_plan: "रेफ़रल इनाम पेड प्लान वाले अभिभावकों के लिए है। प्लान देखने के लिए *plans* लिखें।",
  credit_granted:
    "🎉 आपके बुलाए {$referral.count} अभिभावकों ने प्लान ले लिया। आपके Flairbary खाते में {$referral.bonus} क्रेडिट जोड़ा गया, {date} तक उपयोग करें।",
  storage_on:
    "✅ आपके बच्चे की कॉपियाँ शैक्षणिक वर्ष के अंत ({date}) तक रखी जाएँगी, फिर हटा दी जाएँगी। 30 दिन पर वापस जाने के लिए फिर से *storage* लिखें।",
  storage_off: "✅ कॉपियाँ अपलोड के 30 दिन बाद हटा दी जाएँगी। साल भर रखने के लिए *storage* लिखें।",
  need_plan: "यह पेड प्लान में है। देखने के लिए *plans* लिखें।",
  staff_use_website:
    "आप अपनी ट्यूशन क्लास के साथ flairbary.in पर काम करते हैं: कॉपियाँ स्कैन करने, पेपर जोड़ने और नतीजे देखने के लिए वहाँ साइन इन करें।",
  staff_access_off:
    "{school} में आपका Flairbary एक्सेस अभी चालू नहीं है। हर स्टाफ़ का एक्सेस साल का {$price.staff_seat} है, स्कूल भरता है: कृपया ऑफ़िस से चालू करवाएँ।",
  staff_access_ended:
    "{school} में आपका Flairbary एक्सेस ख़त्म हो गया है। कृपया ऑफ़िस से रिन्यू करवाएँ (साल का {$price.staff_seat})।",
  staff_choose_subjects:
    "इस साल जाँचने वाले 2 विषय चुनें। *subjects* और नंबर लिखें, जैसे *subjects 1 3*:\n{list}\nध्यान से चुनें: बाद में बदलने के लिए टिकट देना होगा।",
  staff_subjects_saved: "इस साल आपके विषय: {list}। बदलने के लिए flairbary.in पर (Settings) टिकट दें।",
  staff_subjects_locked: "इस साल आपके विषय {list} हैं और यहाँ नहीं बदले जा सकते। flairbary.in पर (Settings) टिकट दें।",
  tests_used_up:
    "इस महीने के {n} टेस्ट हो गए। महीने के ₹{rupees} में {more} और टेस्ट जाँचे जा सकते हैं: flairbary.in पर माँगें (Sign in → Check a test)। 1 तारीख से गिनती फिर शुरू होती है।",
  assistant_limit: "आज के सवालों की सीमा पूरी हो गई। कृपया कल फिर पूछें 🙂",
  assistant_voice_limit: "(आज के 3 वॉइस नोट पूरे हो गए, इसलिए जवाब लिखकर।)",
  free_report_note: "🎁 यह पहली पूरी रिपोर्ट मुफ़्त है। हर टेस्ट के बाद पूरी रिपोर्ट, वॉइस नोट और स्टडी हेल्पर के लिए *plans* लिखें।",
  same_child: "क्या यह {name} है, जो पहले से आपके साथ Flairbary पर है?",
  btn_same_child: "हाँ, वही बच्चा",
  btn_other_child: "दूसरा बच्चा",
  teacher_month: "{month} में Flairbary: {copies} कॉपियाँ जाँची गईं, लगभग {hours} घंटे बचे ✅",
  teacher_month_earn: "इस महीने अभिभावकों के प्लान से आपने ₹{amount} कमाए।",
  sheet_none: "पिछले प्रश्नपत्र की अभी कोई कॉपी जाँची नहीं गई है।",
  addon_offer:
    "{child} अब इस कक्षा से भी जुड़ गए हैं। इस कक्षा के टेस्ट की रिपोर्ट, वॉइस नोट और मदद के लिए दूसरी कक्षा का प्लान आधी कीमत पर है: ₹{full} प्रति अवधि। मौजूदा प्लान के बचे दिनों ({date} तक) के लिए सिर्फ़ ₹{amount}; उसके बाद दोनों एक साथ नवीनीकृत होंगे।\nयह प्लान न लेने पर भी इस कक्षा की कॉपियाँ जाँची जाएँगी और अंक मिलेंगे।",
  btn_addon: "₹{amount} में जोड़ें",
  addon_label: "{child} की दूसरी कक्षा, {date} तक",
  addon_active: "✅ आपके रेफ़रल क्रेडिट से भुगतान हुआ। {child} की दूसरी कक्षा की पूरी रिपोर्ट {date} तक चालू है।",
  copy_queued_free:
    "रोल {roll}: {pages} पन्ने मिले ✅ इस छात्र का Flairbary प्लान नहीं है, इसलिए अंक 24 घंटे में (अक्सर जल्दी) मिलेंगे। प्लान वाले छात्रों को अंक कुछ मिनटों में मिलते हैं।",
  free_summary: "{child}: {subject} में {total}/{max}।{weak}\nपूरी रिपोर्ट, वॉइस नोट और स्टडी हेल्पर के लिए प्लान चुनें।",
  free_summary_weak: " अभ्यास चाहिए: {topic}।",
  dashboard_link: "आपका निजी Flairbary डैशबोर्ड (7 दिन मान्य, कृपया आगे न भेजें):\n{url}",
  login_link:
    "अपना Flairbary पासवर्ड यहाँ सेट करें (एक बार, 7 दिन मान्य; कृपया आगे न भेजें):\n{url}\nफिर flairbary.in पर इसी मोबाइल नंबर से साइन इन करें।",
  email_saved: "✅ ईमेल सेव हो गया। हर सोमवार {email} पर डैशबोर्ड लिंक आएगी। रोकने के लिए *email off* भेजें।",
  email_off: "✅ साप्ताहिक ईमेल बंद।",
  email_invalid: "कृपया ऐसे भेजें: *email name@example.com*",
  paper_maker_buy_link: "Paper Maker: {$price.paper_maker}/महीना – महीने में 30 मॉडल प्रश्नपत्र उत्तर कुंजी के साथ 👉 {url}",
  paper_maker_active: "✅ Paper Maker {date} तक चालू है। पहला प्रश्नपत्र बनाने के लिए *paper maker* भेजें।",
  paper_maker_need_pro:
    "Paper Maker, Teacher Pro का ऐड-ऑन है (30 प्रश्नपत्रों के लिए {$price.paper_maker}/महीना)। पहले Teacher Pro के लिए *pro* लिखें।",
  lesson_planner_buy_link:
    "पाठ-योजनाकार (Lesson planner): {$price.lesson_planner}/महीना – आपके चुने किसी भी अध्याय के लिए, कक्षा के नतीजों के अनुसार तैयार पाठ-योजना 👉 {url}",
  lesson_planner_active: "✅ पाठ-योजनाकार {date} तक चालू है। विषय और अध्याय भेजें, जैसे *lesson maths Fractions*।",
  lesson_planner_need_pro:
    "पाठ-योजनाकार Teacher Pro का ऐड-ऑन है ({$price.lesson_planner}/महीना)। पहले Teacher Pro के लिए *pro* लिखें।",
  lesson_planner_offer:
    "पाठ-योजनाकार आपके चुने अध्याय के लिए तैयार पाठ-योजना बनाता है, टेस्ट हुआ हो या नहीं: पहले क्या दोहराना है, कैसे पढ़ाना है, किन गलतियों पर ध्यान देना है (टेस्ट के बाद आपकी अपनी कक्षा की), बोर्ड और कक्षा के लिए प्रश्न, समूह और होमवर्क। {$price.lesson_planner}/महीना। शुरू करने के लिए *buy lesson planner* भेजें।",
  paper_maker_offer:
    "Paper Maker कुछ ही मिनटों में उत्तर कुंजी के साथ मॉडल प्रश्नपत्र बनाता है: आप कक्षा, विषय, अंक, टॉपिक और कठिनाई चुनें, फिर कोई भी प्रश्न बदलें। 30 प्रश्नपत्रों के लिए {$price.paper_maker}/महीना। शुरू करने के लिए *buy paper maker* भेजें।",
  paper_maker_link:
    "आपका Paper Maker (निजी लिंक, 7 दिन मान्य):\n{url}\nवहाँ मंज़ूर किए गए प्रश्नपत्र जाँच के लिए तैयार रहते हैं: कॉपियाँ हमेशा की तरह यहाँ भेजें।",
  free_delay_note: "Flairbary प्लान वाले अभिभावकों को जाँच के कुछ ही मिनटों में पूरी रिपोर्ट मिलती है।",
  role_school: "स्कूल / कॉलेज",
  school_info:
    "🏫 स्कूल और कॉलेज अपने ऑफ़िस के ज़रिए जुड़ते हैं।\n• शिक्षक और स्टाफ़: *staff* और ऑफ़िस से मिला कोड भेजें, जैसे *staff AB12CD*।\n• प्रिंसिपल और ऑफ़िस: flairbary.in/schools.html देखें या help@flairbary.in पर लिखें।",
  parent_need_link:
    "👋 स्वागत है! अपने बच्चे को जोड़ने के लिए शिक्षक, ट्यूशन क्लास या स्कूल की दी हुई Flairbary लिंक खोलें। वह *JOIN* कोड के साथ यह चैट खोलती है।\n\nलिंक नहीं है? flairbary.in/login.html पर (New parent) साइन अप करें।",
  teacher_not_parent:
    "यह नंबर शिक्षक के रूप में दर्ज है, इसलिए अभिभावक के रूप में नहीं जुड़ सकता। अपने बच्चे को जोड़ने के लिए कृपया दूसरा नंबर इस्तेमाल करें।",
  parent_not_staff: "यह नंबर अभिभावक के रूप में दर्ज है। स्टाफ़ के लिए अलग नंबर चाहिए: कृपया staff कोड दूसरे नंबर से भेजें।",
  menu_btn: "मेनू",
  menu_hi: "नमस्ते{name} 👋 आप क्या करना चाहेंगे?",
  menu_unknown: "माफ़ कीजिए, समझ नहीं आया 🙂 मेनू से चुनें।",
  menu_tip_teacher: "सुझाव: टेस्ट जाँचने के लिए मेनू में *टेस्ट जाँचें* दबाएँ या *check* भेजें।",
  m_check: "टेस्ट जाँचें",
  m_check_d: "प्रश्नपत्र, उत्तर कुंजी, फिर उत्तर स्कैन करें",
  m_scan: "पूरी कक्षा स्कैन",
  m_scan_d: "फ़ोन के नीचे पन्ने पलटें, कैप्शन नहीं",
  m_sheet: "रिज़ल्ट शीट",
  m_sheet_d: "पिछले टेस्ट के अंक",
  m_code: "अभिभावक लिंक",
  m_code_d: "अभिभावकों के WhatsApp ग्रुप में भेजें",
  m_batch: "बैच बदलें",
  m_class: "कक्षा चुनें",
  m_now: "अभी: {now}",
  m_class_none: "अभी नहीं चुनी",
  m_dashboard: "डैशबोर्ड",
  m_dashboard_d: "आपकी कक्षा के चार्ट और सुझाव",
  m_paper: "Paper Maker",
  m_paper_d: "उत्तर कुंजी के साथ मॉडल प्रश्नपत्र",
  m_lesson: "पाठ-योजना",
  m_lesson_d: "आपके चुने अध्याय की तैयार योजना",
  m_tests: "अध्याय और टेस्ट",
  m_tests_d: "ताकि अभिभावकों को सही विषयों का अभ्यास मिले",
  m_all: "सभी कमांड",
  m_all_d: "लिखे जा सकने वाले सभी कमांड एक सूची में",
  m_ask: "सवाल पूछें",
  m_ask_d: "लिखें या वॉइस नोट भेजें",
  m_progress: "प्रगति पेज",
  m_progress_d: "समय के साथ अंक और विषय",
  m_send: "टेस्ट जाँचने भेजें",
  m_send_d: "स्कूल टेस्ट की फ़ोटो, पूरी रिपोर्ट के साथ",
  m_mini: "मिनी-टेस्ट",
  m_mini_d: "इस हफ़्ते का 20 मिनट का घर का टेस्ट",
  m_copies: "जाँची गई कॉपियाँ",
  m_copies_d: "जाँची गई कॉपियाँ देखें",
  m_practice: "रात 9 बजे का अभ्यास",
  m_practice_d: "रोज़ का अभ्यास चालू या बंद करें",
  m_refer: "अभिभावकों को बुलाएँ",
  m_refer_d: "उनके प्लान लेने पर क्रेडिट पाएँ",
  m_language: "भाषा",
  m_language_d: "रिपोर्ट और वॉइस नोट के लिए",
  m_subjects: "विषय",
  m_subjects_d: "रिपोर्ट के विषय चुनें",
  m_account: "प्लान और निजता",
  m_account_d: "रद्द करें, कॉपियाँ ज़्यादा समय रखें, डेटा हटाएँ",
  m_plans: "प्लान देखें",
  m_plans_d: "पूरी रिपोर्ट, वॉइस नोट, रोज़ का अभ्यास",
  m_free: "यह कैसे काम करता है",
  m_free_d: "मुफ़्त में क्या मिलता है",
  m_privacy: "निजता",
  m_privacy_d: "मना करें या अपना डेटा हटाएँ",
  howto_check:
    "📄 *3 कदमों में टेस्ट जाँचें*\n1. प्रश्नपत्र की फ़ोटो *paper* कैप्शन के साथ भेजें। उत्तर कुंजी हो तो *key* कैप्शन के साथ भेजें।\n2. हर छात्र के पन्ने रोल नंबर के कैप्शन के साथ भेजें, जैसे *12*। अगले पन्नों पर कैप्शन नहीं चाहिए।\n3. हर छात्र के बाद *done* लिखें।\n\nकुछ मिनटों में अंक आते हैं। जिस उत्तर को आपको देखना हो, उसके साथ लिंक आएगा: कॉपी आपके डैशबोर्ड पर खुलेगी। या यहीं अंक बदलें: *fix 12 q3 2* (रोल 12, प्रश्न 3, 2 अंक)।",
  howto_tests:
    "🗓️ Flairbary को बताएँ कि क्या पढ़ाया है और टेस्ट कब हैं, ताकि अभिभावकों को सही विषयों का अभ्यास मिले:\n• *taught maths Fractions*\n• *test maths 20 dec Fractions*\nसूची देखने के लिए सिर्फ़ *taught* भेजें।",
  howto_ask: "💬 अपना सवाल यहाँ लिखें या वॉइस नोट भेजें। जैसे: _घर पर भिन्न कैसे समझाऊँ?_\nजवाब वॉइस नोट में चाहिए तो *voice* लिखें।",
  howto_send: "📸 स्कूल टेस्ट की कॉपी की फ़ोटो विषय के कैप्शन के साथ यहाँ भेजें, जैसे *Maths*। अगले पन्ने बिना कैप्शन भेजें, फिर *done* लिखें।",
  howto_practice:
    "🌙 हर रात 9 बजे जाँचे गए पेपरों से छोटा अभ्यास आता है: बच्चे से पूछने के लिए एक सवाल, और यहाँ जवाब देने के लिए 2 मिनट का अभ्यास।",
  btn_practice_on: "चालू रखें",
  btn_practice_off: "बंद करें",
  howto_free:
    "हर अभिभावक के लिए मुफ़्त:\n• कक्षा के हर जाँचे गए टेस्ट के बाद बच्चे के अंक (अगली शाम)\n• पहली पूरी रिपोर्ट\n\nप्लान में हर टेस्ट के बाद पूरी रिपोर्ट, वॉइस नोट, रोज़ का अभ्यास और सिलेबस के किसी भी सवाल में मदद मिलती है।",
  btn_see_plans: "प्लान देखें",
  account_info:
    "आपका प्लान और डेटा:\n• *cancel* – प्लान का नवीनीकरण रोकें\n• *storage* – पूरे शैक्षणिक वर्ष कॉपियाँ रखें\n• *optout* – सुधारे गए उत्तरों का उपयोग जाँच सुधारने में न करें\n• *delete* – अपना सारा डेटा हटाएँ",
  privacy_info:
    "आपका डेटा:\n• *optout* – सुधारे गए उत्तरों का उपयोग जाँच सुधारने में न करें\n• *delete* – अपना सारा डेटा हटाएँ\nऔर जानकारी: flairbary.in/privacy.html",
  need_caption_subject: "कृपया कैप्शन में विषय लिखें, जैसे *Maths*। फिर अगले पन्ने भेजें और *done* लिखें।",
  pick_class: "कौन-सी कक्षा या बैच?",
  pick_class_btn: "चुनें",
  lang_saved: "हो गया ✅ रिपोर्ट और वॉइस नोट {lang} में आएँगे।",
  btn_full_report: "पूरी रिपोर्ट 🔓",
  btn_all_subjects: "सभी विषय",
  subjects_saved: "हो गया ✅ विषय सहेज लिए गए।",
  delete_confirm_parent:
    "⚠️ इससे आपका Flairbary प्रोफ़ाइल हट जाएगा: बच्चों की रिपोर्ट, प्लान, रखी गई कॉपियाँ और फ़ोटो। भुगतान किया हुआ प्लान अभी खत्म हो जाएगा। इसे वापस नहीं लाया जा सकता।\n\nसब कुछ हटाएँ?",
  delete_confirm_teacher:
    "⚠️ इससे आपका Flairbary प्रोफ़ाइल आपकी कक्षाओं, छात्रों, पेपर, अंकों और फ़ोटो के साथ हट जाएगा। आपकी कक्षा के अभिभावकों को रिपोर्ट मिलना बंद हो जाएगा। इसे वापस नहीं लाया जा सकता।\n\nसब कुछ हटाएँ?",
  delete_confirm_staff:
    "⚠️ इससे आपका Flairbary प्रोफ़ाइल हट जाएगा। आपके जाँचे गए पेपर और कॉपियाँ आपके स्कूल या क्लास के पास रहेंगी। इसे वापस नहीं लाया जा सकता।\n\nप्रोफ़ाइल हटाएँ?",
  btn_delete_yes: "हाँ, हटाएँ",
  btn_delete_no: "नहीं, रखें",
  delete_done: "✅ आपका Flairbary प्रोफ़ाइल हटा दिया गया है। हमारे साथ रहने के लिए धन्यवाद। कभी भी वापस आने के लिए बस Hi भेजें।",
  delete_kept: "👍 कुछ भी नहीं हटाया गया।",
  delete_blocked_paid:
    "आपकी कक्षा के परिवारों के पेड प्लान चल रहे हैं, इसलिए प्रोफ़ाइल अभी नहीं हटाया जा सकता। help@flairbary.in पर लिखें, हम पहले उन प्लान को सुलझा देंगे।",
  delete_blocked_commissions: "आपकी कक्षा के कमीशन के रिकॉर्ड हैं। help@flairbary.in पर लिखें, हम पहले उन्हें निपटा देंगे।",
  grant_notice: "🎁 Flairbary की ओर से तोहफ़ा: {what}, {until} तक मुफ़्त।",
  grant_teacher_pro: "Teacher Pro",
  grant_paper_maker: "Paper Maker",
  grant_lesson_planner: "पाठ-योजना",
  grant_tests_addon: "{child} के लिए हर महीने {n} ज़्यादा टेस्ट",
  grant_plan: "{child} के लिए {plan} प्लान",
  plan_basic: "Basic",
  plan_complete: "Complete",
  plan_yearly: "Yearly",
  your_child: "आपका बच्चा",
  paper_maker_ask_owner:
    "Paper Maker आपकी क्लास के Teacher Pro और Paper Maker ऐड-ऑन के साथ मिलता है। कृपया क्लास के मालिक से इसे चालू करने को कहें।",
  the_test: "टेस्ट",
  checked_copy_line: "📄 *{subject}, {total}/{max}*: जाँची हुई कॉपी, हर कटे अंक की वजह के साथ:\n{link}",
  btn_send_parents: "पेरेंट्स को भेजें",
  btn_send: "भेजें",
  held_reminder:
    "सुप्रभात! ये टेस्ट जाँचकर तैयार हैं:\n{tests}\n\n*भेजें* दबाने पर पेरेंट्स को रिपोर्ट मिलेगी। जिन कॉपियों को आपको देखना है, वे रुकी रहेंगी।\n\nडैशबोर्ड पर देखें: {link}",
  released: "✅ {subject} की {n} रिपोर्ट पेरेंट्स को भेज दी गईं।",
  released_none: "{subject} के लिए अभी भेजने को कुछ तैयार नहीं है।",
  released_waiting: "{n} कॉपियाँ अभी आपको देखनी हैं। उन्हें देखकर फिर से भेजें दबाने पर वे पेरेंट्स को जाएँगी।",
  check_start: "📄 *टेस्ट जाँचें*\nप्रश्नपत्र भेजें: फ़ोटो (हर पन्ने की एक), या एक PDF या Word फ़ाइल।\nकैप्शन में विषय लिखें, जैसे *Science*।",
  check_paper_got:
    "📄 *{subject}* का प्रश्नपत्र मिल गया (अब तक {n})। यह आपके डैशबोर्ड पर भी है:\n{link}\n\nऔर पन्ने हैं? अभी भेजें। फिर चुनें:",
  btn_check_key: "उत्तर कुंजी जोड़ें",
  btn_check_scan: "उत्तर स्कैन करें",
  btn_subject: "विषय चुनें",
  check_which_subject: "यह किस विषय का प्रश्नपत्र है?",
  check_which_subject_again: "सूची से विषय चुनें, या टाइप करें, जैसे *Science*।",
  check_subject_type: "यह किस विषय का प्रश्नपत्र है? विषय का नाम टाइप करें, जैसे *Financial Accounting*।",
  check_page_added: "✓ पन्ना {n} जोड़ा गया।",
  check_key_ask: "🔑 *{subject}* की उत्तर कुंजी भेजें: फ़ोटो, या एक PDF या Word फ़ाइल। यह सिर्फ़ इसी प्रश्नपत्र के साथ रखी जाएगी।",
  check_key_got: "🔑 *{subject}* की उत्तर कुंजी मिल गई। और पन्ने हैं? अभी भेजें। फिर:",
  check_scan_link:
    "📷 *उत्तर पुस्तिकाएँ स्कैन करें: {label}*\nयह लिंक किसी भी फ़ोन पर खोलें और हर छात्र के पन्ने एक के बाद एक स्कैन करें:\n{link}\n\nइस लिंक से स्कैन की गई हर चीज़ सिर्फ़ इसी प्रश्नपत्र के अनुसार जाँची जाएगी। आप यह लिंक किसी मददगार को भेज सकते हैं। Flairbary अभी प्रश्नपत्र पढ़ रहा है।\n\nकॉपियाँ जाँची जाने के साथ अंक आपके डैशबोर्ड पर दिखेंगे:\n{dash}",
  check_no_scanner: "स्कैनर अभी बंद है। हर छात्र के पन्ने रोल नंबर कैप्शन में लिखकर भेजें (जैसे *12*), फिर *done*।",
  check_bad_file: "कृपया फ़ोटो, PDF या Word (.docx) फ़ाइल भेजें। पुरानी .doc फ़ाइलें, स्प्रेडशीट और स्लाइड पढ़ी नहीं जा सकतीं।",
  check_which_child: "किसका टेस्ट है?",
  btn_child: "बच्चा चुनें",
  check_scan_link_parent:
    "📷 *उत्तर पुस्तिका स्कैन करें: {label}*\nयह लिंक फ़ोन पर खोलें और पन्ने क्रम से स्कैन करें:\n{link}\n\nइस लिंक से स्कैन की गई हर चीज़ सिर्फ़ इसी प्रश्नपत्र के अनुसार जाँची जाएगी। हो जाने पर *Finish* दबाएँ; कुछ मिनटों में अंक आ जाएँगे। Flairbary अभी प्रश्नपत्र पढ़ रहा है।",
  check_no_scanner_parent: "स्कैनर अभी बंद है। उत्तर के पन्ने यहाँ भेजें और कैप्शन में विषय लिखें, जैसे *Science*।",
  parent_scan_done: "✅ *{label}*: {n} पन्ने मिल गए। कुछ मिनटों में अंक आ जाएँगे।",
  notice_one: "📄 *रोल {roll}{name}* · {subject}: *{total}/{max}*",
  notice_one_check:
    "⚠️ *रोल {roll}{name}* · {subject}: {total}/{max}\n{qs} को लेकर Flairbary पक्का नहीं था। कॉपी खोलें, फिर अंक मानें या बदलें।",
  notice_many: "✅ *{subject}*: {n} कॉपियाँ जाँची गईं। कक्षा का औसत: {avg}%।",
  notice_many_check: "⚠️ {k} कॉपियों के कुछ उत्तरों को लेकर Flairbary पक्का नहीं था। वे एक के बाद एक खुलेंगी: अंक मानें या बदलें।",
  notice_see_copy: "जाँची हुई कॉपी देखें: {link}",
  notice_see_results: "नतीजों की शीट देखें: {link}",
  notice_held: "आपके *पेरेंट्स को भेजें* दबाने के बाद ही पेरेंट्स को रिपोर्ट जाएगी, यहाँ से या डैशबोर्ड से।",
  btn_check_now: "अभी जाँचें",
  btn_open_copy: "कॉपी देखें",
  btn_see_results: "नतीजे देखें",
  btn_approve: "मंज़ूर ✅",
  scheme_read:
    "📄 *{subject}* प्रश्नपत्र पढ़ लिया: {n} प्रश्न, {total} अंक।\n{marks}\n\nडैशबोर्ड पर प्रश्न और अंक देखें और जो गलत हो उसे बदलें:\n{link}\n\nसब ठीक? *मंज़ूर* दबाएँ।",
  scan_watch: "कॉपियाँ जाँची जाने के साथ अंक आपके डैशबोर्ड पर दिखेंगे: {link}",
};

// ---------- value between tests (9 pm message, practice, mini-test, taught topics, tests) ----------
Object.assign(en, {
  nightly_head: "🌙 Today's practice for {child}, from papers checked so far",
  nightly_ask: "👪 Ask {child} tonight ({subject}): {question}",
  nightly_good: "A good answer mentions: {points}",
  nightly_fix_head: "✍️ 2-minute fix for {child}. Reply here with the answers in your own words, like “1. … 2. … 3. …”",
  nightly_countdown: "⏳ {subject} test on {date}: tonight, revise {topic}.",
  nightly_none: "{child}: nothing new tonight.",
  nightly_homework: "📸 Stuck on homework? Send a photo or a voice note and ask.",
  nightly_no_notes: "Nothing else today.",
  nightly_week: "📈 This week {child} got {right} of {answered} practice answers right",
  nightly_week_fixed: ", and fixed {fixed} of {repeats} repeated mistakes",
  nightly_week_weak: ". Still weak: {topic}.",
  nightly_minitest: "📝 This week's mini-test for {child} is ready: send *mini test*.",
  nightly_off_hint: "Reply *practice off* to stop these 9 pm messages.",
  practice_off: "Done. No more 9 pm practice messages. Send *practice on* to start them again.",
  practice_on: "The 9 pm practice message is on again ✅",
  practice_checked: "✅ Practice checked for {child}:",
  practice_again: "(it comes back in {days} days)",
  practice_skipped: "not answered",
  practice_nothing: "I couldn't find answers to tonight's questions. Reply like “1. … 2. … 3. …”.",
  mini_used: "This week's mini-test is used. A new one opens on Sunday.",
  mini_pick: "Which subject for {child}'s mini-test this week? About 20 minutes, only on topics already taught.",
  mini_none:
    "There's nothing taught yet that a mini-test can use. It becomes available once the class's checked papers or the teacher's chapter list are in.",
  mini_making: "Making {child}'s {subject} mini-test… it comes in a minute.",
  mini_ready:
    "📝 {child}'s mini-test: {subject}, {marks} marks, about 20 minutes.\n\n{questions}\n\nWrite the answers on paper. Then send photos of the pages here and type *done*. It is checked straight away and the report comes to you.",
  mini_failed: "Sorry, the mini-test could not be made just now. Send *mini test* again in a few minutes.",
  taught_added:
    "Noted as taught ({scope}): {subject} – {topics}. Parents on a plan get practice only from taught topics.",
  taught_list: "Taught so far ({scope}):\n{list}",
  taught_none:
    "No taught topics yet ({scope}). Checked papers add their topics by themselves. To add a chapter: *taught maths Fractions*.",
  taught_usage:
    "Write it like *taught maths Fractions, Decimals* (add *std 8* if you teach several standards). *taught* alone shows the list.",
  test_added:
    "Test noted: {subject} on {date}{chapters}. Parents on a plan get a short revision plan in the 5 days before.",
  test_usage: "Write it like *test maths 20 dec Fractions, Decimals* (add *std 8* if you teach several standards).",
  exact_set: "Q{q} of your latest paper: exact wording {state}.",
  exact_usage:
    "Write it like *exact 3* to make Q3 need exact wording (definitions, terms). Send it again to switch it off.",
  need_class: "First choose the class you mean: *class 8A*.",
  lesson_link:
    "📘 Lesson plan{what} (private link, valid for 7 days):\n{url}\nChoose the chapter you will teach. The plan uses your class's checked copies wherever it has them: what to revise first, the mistakes to watch for, questions from your own papers, groups and homework. Print it or open it in class.",
  lesson_which_std: "Which class? Write it like *lesson maths Fractions std 8*.",
});

Object.assign(mr, {
  nightly_head: "🌙 {child} साठी आजचा सराव, आतापर्यंत तपासलेल्या पेपरमधून",
  nightly_ask: "👪 आज रात्री {child} ला विचारा ({subject}): {question}",
  nightly_good: "चांगल्या उत्तरात हे मुद्दे येतात: {points}",
  nightly_fix_head: "✍️ {child} साठी 2 मिनिटांचा सराव. उत्तरे स्वतःच्या शब्दांत इथे पाठवा, जसे “1. … 2. … 3. …”",
  nightly_countdown: "⏳ {date} रोजी {subject} ची चाचणी: आज रात्री {topic} ची उजळणी करा.",
  nightly_none: "{child}: आज नवीन काही नाही.",
  nightly_homework: "📸 गृहपाठात अडलात? फोटो किंवा व्हॉइस नोट पाठवून विचारा.",
  nightly_no_notes: "आज इतकेच.",
  nightly_week: "📈 या आठवड्यात {child} ची {answered} पैकी {right} सराव उत्तरे बरोबर आली",
  nightly_week_fixed: ", आणि पुन्हा होणाऱ्या {repeats} पैकी {fixed} चुका सुधारल्या",
  nightly_week_weak: ". अजून कच्चा भाग: {topic}.",
  nightly_minitest: "📝 {child} साठी या आठवड्याची छोटी चाचणी तयार आहे: *mini test* पाठवा.",
  nightly_off_hint: "हे रात्री 9 चे संदेश थांबवण्यासाठी *practice off* पाठवा.",
  practice_off: "ठीक आहे. रात्री 9 चे सराव संदेश आता येणार नाहीत. पुन्हा सुरू करण्यासाठी *practice on* पाठवा.",
  practice_on: "रात्री 9 चा सराव संदेश पुन्हा सुरू झाला ✅",
  practice_checked: "✅ {child} चा सराव तपासला:",
  practice_again: "({days} दिवसांनी पुन्हा येईल)",
  practice_skipped: "उत्तर दिले नाही",
  practice_nothing: "आजच्या प्रश्नांची उत्तरे सापडली नाहीत. “1. … 2. … 3. …” अशी उत्तरे पाठवा.",
  mini_used: "या आठवड्याची छोटी चाचणी झाली आहे. नवीन चाचणी रविवारी उघडेल.",
  mini_pick: "{child} च्या या आठवड्याच्या छोट्या चाचणीसाठी कोणता विषय? सुमारे 20 मिनिटे, फक्त शिकवलेल्या भागावर.",
  mini_none: "छोट्या चाचणीसाठी अजून शिकवलेला भाग नोंदलेला नाही. वर्गाचे तपासलेले पेपर किंवा शिक्षकांची धड्यांची यादी आल्यावर ती मिळेल.",
  mini_making: "{child} ची {subject} ची छोटी चाचणी तयार करत आहे… एका मिनिटात येईल.",
  mini_ready:
    "📝 {child} ची छोटी चाचणी: {subject}, {marks} गुण, सुमारे 20 मिनिटे.\n\n{questions}\n\nउत्तरे कागदावर लिहा. मग पानांचे फोटो इथे पाठवा आणि *done* लिहा. लगेच तपासून अहवाल आपल्याला येईल.",
  mini_failed: "माफ करा, आत्ता चाचणी तयार होऊ शकली नाही. काही मिनिटांनी पुन्हा *mini test* पाठवा.",
  taught_added: "शिकवलेले म्हणून नोंदवले ({scope}): {subject} – {topics}. प्लॅनवरील पालकांना फक्त शिकवलेल्या भागाचा सराव मिळतो.",
  taught_list: "आतापर्यंत शिकवलेले ({scope}):\n{list}",
  taught_none:
    "अजून शिकवलेला भाग नोंदलेला नाही ({scope}). तपासलेल्या पेपरचे धडे आपोआप जोडले जातात. धडा जोडण्यासाठी: *taught maths Fractions*.",
  taught_usage:
    "असे लिहा: *taught maths Fractions, Decimals* (एकापेक्षा जास्त इयत्ता शिकवत असल्यास *std 8* जोडा). फक्त *taught* लिहिल्यास यादी दिसेल.",
  test_added: "चाचणी नोंदवली: {date} रोजी {subject}{chapters}. प्लॅनवरील पालकांना आधीच्या 5 दिवसांत छोटा उजळणी आराखडा मिळेल.",
  test_usage: "असे लिहा: *test maths 20 dec Fractions, Decimals* (एकापेक्षा जास्त इयत्ता असल्यास *std 8* जोडा).",
  exact_set: "आपल्या शेवटच्या पेपरचा प्र.{q}: अचूक शब्द {state}.",
  exact_usage: "प्र.3 ला अचूक शब्द हवे असल्यास *exact 3* लिहा (व्याख्या, संज्ञा). बंद करण्यासाठी पुन्हा पाठवा.",
  need_class: "आधी वर्ग निवडा: *class 8A*.",
  lesson_link:
    "📘 पाठ-नियोजन{what} (खाजगी लिंक, 7 दिवस वैध):\n{url}\nआपण शिकवणार असलेला धडा निवडा. जिथे तपासलेल्या उत्तरपत्रिका आहेत तिथे नियोजन त्यांचा वापर करते: आधी काय उजळणी करायची, कोणत्या चुकांकडे लक्ष द्यायचे, आपल्याच पेपरमधील प्रश्न, गट आणि गृहपाठ. प्रिंट करा किंवा वर्गात उघडा.",
  lesson_which_std: "कोणता वर्ग? असे लिहा: *lesson maths Fractions std 8*.",
});

Object.assign(hi, {
  nightly_head: "🌙 {child} के लिए आज का अभ्यास, अब तक जाँचे गए पेपरों से",
  nightly_ask: "👪 आज रात {child} से पूछें ({subject}): {question}",
  nightly_good: "अच्छे जवाब में ये बातें आती हैं: {points}",
  nightly_fix_head: "✍️ {child} के लिए 2 मिनट का अभ्यास। जवाब अपने शब्दों में यहाँ भेजें, जैसे “1. … 2. … 3. …”",
  nightly_countdown: "⏳ {date} को {subject} का टेस्ट: आज रात {topic} दोहराएँ।",
  nightly_none: "{child}: आज कुछ नया नहीं।",
  nightly_homework: "📸 होमवर्क में अटके हैं? फ़ोटो या वॉइस नोट भेजकर पूछें।",
  nightly_no_notes: "आज बस इतना ही।",
  nightly_week: "📈 इस हफ़्ते {child} के {answered} में से {right} अभ्यास जवाब सही रहे",
  nightly_week_fixed: ", और दोहराई जाने वाली {repeats} में से {fixed} गलतियाँ सुधरीं",
  nightly_week_weak: "। अभी भी कमज़ोर: {topic}।",
  nightly_minitest: "📝 {child} के लिए इस हफ़्ते का मिनी-टेस्ट तैयार है: *mini test* भेजें।",
  nightly_off_hint: "रात 9 बजे के ये संदेश बंद करने के लिए *practice off* भेजें।",
  practice_off: "ठीक है। रात 9 बजे के अभ्यास संदेश अब नहीं आएँगे। फिर से शुरू करने के लिए *practice on* भेजें।",
  practice_on: "रात 9 बजे का अभ्यास संदेश फिर से शुरू हो गया ✅",
  practice_checked: "✅ {child} का अभ्यास जाँचा गया:",
  practice_again: "({days} दिन बाद फिर आएगा)",
  practice_skipped: "जवाब नहीं दिया",
  practice_nothing: "आज के सवालों के जवाब नहीं मिले। “1. … 2. … 3. …” की तरह जवाब भेजें।",
  mini_used: "इस हफ़्ते का मिनी-टेस्ट हो चुका है। नया रविवार को खुलेगा।",
  mini_pick: "{child} के इस हफ़्ते के मिनी-टेस्ट के लिए कौन-सा विषय? लगभग 20 मिनट, सिर्फ़ पढ़ाए गए हिस्से पर।",
  mini_none: "मिनी-टेस्ट के लिए अभी पढ़ाया गया हिस्सा दर्ज नहीं है। कक्षा के जाँचे गए पेपर या शिक्षक की अध्याय सूची आने पर यह मिलेगा।",
  mini_making: "{child} का {subject} मिनी-टेस्ट बन रहा है… एक मिनट में आएगा।",
  mini_ready:
    "📝 {child} का मिनी-टेस्ट: {subject}, {marks} अंक, लगभग 20 मिनट।\n\n{questions}\n\nजवाब कागज़ पर लिखें। फिर पन्नों के फ़ोटो यहाँ भेजें और *done* लिखें। तुरंत जाँचकर रिपोर्ट आपको आएगी।",
  mini_failed: "माफ़ कीजिए, अभी मिनी-टेस्ट नहीं बन पाया। कुछ मिनट बाद फिर *mini test* भेजें।",
  taught_added:
    "पढ़ाया गया दर्ज किया ({scope}): {subject} – {topics}। प्लान वाले अभिभावकों को सिर्फ़ पढ़ाए गए हिस्से का अभ्यास मिलता है।",
  taught_list: "अब तक पढ़ाया गया ({scope}):\n{list}",
  taught_none:
    "अभी कोई पढ़ाया गया हिस्सा दर्ज नहीं है ({scope})। जाँचे गए पेपरों के अध्याय अपने-आप जुड़ते हैं। अध्याय जोड़ने के लिए: *taught maths Fractions*।",
  taught_usage:
    "ऐसे लिखें: *taught maths Fractions, Decimals* (एक से ज़्यादा कक्षाएँ पढ़ाते हों तो *std 8* जोड़ें)। सिर्फ़ *taught* लिखने पर सूची दिखेगी।",
  test_added: "टेस्ट दर्ज: {date} को {subject}{chapters}। प्लान वाले अभिभावकों को पहले के 5 दिनों में छोटा दोहराव प्लान मिलेगा।",
  test_usage: "ऐसे लिखें: *test maths 20 dec Fractions, Decimals* (एक से ज़्यादा कक्षाएँ हों तो *std 8* जोड़ें)।",
  exact_set: "आपके आख़िरी पेपर का प्र.{q}: सटीक शब्द {state}।",
  exact_usage: "प्र.3 में सटीक शब्द चाहिए तो *exact 3* लिखें (परिभाषाएँ, शब्दावली)। बंद करने के लिए फिर भेजें।",
  need_class: "पहले कक्षा चुनें: *class 8A*।",
  lesson_link:
    "📘 पाठ-योजना{what} (निजी लिंक, 7 दिन मान्य):\n{url}\nजो अध्याय पढ़ाना है वह चुनें। जहाँ जाँची गई कॉपियाँ हैं वहाँ योजना उनका उपयोग करती है: पहले क्या दोहराना है, किन गलतियों पर ध्यान देना है, आपके अपने पेपर के प्रश्न, समूह और होमवर्क। प्रिंट करें या कक्षा में खोलें।",
  lesson_which_std: "कौन-सी कक्षा? ऐसे लिखें: *lesson maths Fractions std 8*।",
});

const DICTS: Partial<Record<Lang, Dict>> = { en, mr, hi };

/** Every message as written here, for the Admin page: key → language → text. */
export function allMessages(): Record<string, Partial<Record<Lang, string>>> {
  const out: Record<string, Partial<Record<Lang, string>>> = {};
  for (const [lang, dict] of Object.entries(DICTS) as [Lang, Dict][]) {
    for (const [k, v] of Object.entries(dict)) (out[k] ??= {})[lang] = v;
  }
  return out;
}

/** Translate a key into the user's language, falling back to English, and fill {placeholders}. */
export function t(lang: Lang, key: string, vars: Record<string, string | number> = {}): string {
  const dict = DICTS[lang] ?? en;
  // An admin's wording first (Admin page → WhatsApp messages), then the one written here.
  let s = overrideOf(lang, key) ?? dict[key] ?? overrideOf("en", key) ?? en[key];
  if (s === undefined) throw new Error(`Missing i18n key: ${key}`);
  for (const [k, v] of Object.entries(vars)) s = s.replaceAll(`{${k}}`, String(v));
  // Prices and limits from the Admin page's settings, e.g. {$price.teacher_pro} → "₹499".
  if (s.includes("{$")) {
    const shownNow = allShown();
    s = s.replace(/\{\$([a-z_.]+)\}/g, (m, k: string) => shownNow[k] ?? m);
  }
  return s;
}

export const LANG_NAMES: Record<Lang, string> = {
  en: "English",
  mr: "मराठी (Marathi)",
  hi: "हिन्दी (Hindi)",
  gu: "ગુજરાતી (Gujarati)",
  ur: "اردو (Urdu)",
};

const SUBJECT_NAMES: Record<Lang, Record<Subject, string>> = {
  en: {
    english: "English",
    hindi: "Hindi",
    marathi: "Marathi",
    sanskrit: "Sanskrit",
    science: "Science",
    maths: "Maths",
    history: "History",
    geography: "Geography",
  },
  mr: {
    english: "इंग्रजी",
    hindi: "हिंदी",
    marathi: "मराठी",
    sanskrit: "संस्कृत",
    science: "विज्ञान",
    maths: "गणित",
    history: "इतिहास",
    geography: "भूगोल",
  },
  hi: {
    english: "अंग्रेज़ी",
    hindi: "हिंदी",
    marathi: "मराठी",
    sanskrit: "संस्कृत",
    science: "विज्ञान",
    maths: "गणित",
    history: "इतिहास",
    geography: "भूगोल",
  },
  gu: {
    english: "English",
    hindi: "Hindi",
    marathi: "Marathi",
    sanskrit: "Sanskrit",
    science: "Science",
    maths: "Maths",
    history: "History",
    geography: "Geography",
  },
  ur: {
    english: "English",
    hindi: "Hindi",
    marathi: "Marathi",
    sanskrit: "Sanskrit",
    science: "Science",
    maths: "Maths",
    history: "History",
    geography: "Geography",
  },
};

export function subjectName(lang: Lang, s: Subject): string {
  return SUBJECT_NAMES[lang][s];
}
