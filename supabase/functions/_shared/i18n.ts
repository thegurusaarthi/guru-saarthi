// Bot message strings. English, Marathi and Hindi are written in full.
// Gujarati and Urdu menus fall back to English for now; reports and voice notes in those
// languages are generated directly by the AI. A native speaker must review mr/hi before launch.

import type { Lang, Subject } from "./types.ts";

type Dict = Record<string, string>;

const en: Dict = {
  pick_lang: "Welcome to Guru Saarthi 🙏\nPlease choose your language.",
  pick_lang_btn: "Choose language",
  pick_role: "Are you a teacher or a parent?",
  role_teacher: "Teacher",
  role_parent: "Parent",
  ask_teacher_name: "Great! What is your name?",
  ask_town: "Which area or town do you teach in? (for example: Andheri, Thane)",
  ask_boards: "Which boards do you teach? Reply with numbers, for example 1,2\n1. State Board\n2. CBSE\n3. ICSE",
  ask_standards: "Which standards do you teach? Reply like 9,10 or 5-8 (Std 5 to 12 supported).",
  ask_subjects: "Which subjects do you teach? Reply with numbers, for example 6,7\n{list}",
  teacher_ready:
    "You're all set, {name}! ✅\n\nYour referral code: *{ref}*\n\nShare this link in your parents' WhatsApp group so parents can join and give consent:\n{parentLink}\n\nTo check copies:\n1. Send photos of the question paper with the caption *paper*. Add the answer key with the caption *key* if you have it.\n2. Send each student's answer pages with the caption = roll number (for example *12*). Send more pages without a caption.\n3. Type *done* when a student's pages are complete.\n\nType *help* any time.",
  help_teacher:
    "Commands:\n• photo with caption *paper* – start a new question paper\n• photo with caption *key* – add answer key pages\n• photo with caption = roll number – start a student's copy\n• *done* – finish the current copy or paper\n• *fix 12 q3 2 reason* – change roll 12, question 3 to 2 marks\n• *code* – show your parent link again",
  paper_started: "Question paper received (page {n}). Send more pages, or type *done*.",
  key_added: "Answer key page {n} received. Type *done* when finished.",
  paper_done: "Paper saved ✅ I'm preparing the marking scheme and will send it to you for one-tap approval.",
  copy_started: "Roll {roll}: page {n} received. Send more pages, or type *done*.",
  copy_done: "Roll {roll}: {pages} page(s) received ✅ Checking now; results in about 2–5 minutes.",
  need_paper: "Please send the question paper first (photo with caption *paper*).",
  need_roll: "Please add the student's roll number as the photo caption (for example *12*).",
  nothing_open: "There is nothing open to finish. Send photos first.",
  fix_saved:
    "Updated roll {roll}, question {q}: {mark} marks ✅ Thank you, Guru Saarthi will remember this for similar answers.",
  fix_bad: "Please write it like: *fix 12 q3 2 reason*",
  unknown_code: "Sorry, that link code is not valid. Please ask your teacher for the Guru Saarthi link again.",
  consent:
    "Privacy notice 🔒\nYour child's teacher uses Guru Saarthi to check answer copies with AI.\n• We store your number, your child's roll number and first name, and photos of answer copies.\n• Photos are deleted after 30 days. Corrected answers (without names) help the checker improve; you can opt out any time by typing *optout*.\n• Reports are practice feedback, not official marks.\n• Type *delete* any time to remove your data.\n\nDo you agree, as the parent or guardian?",
  agree: "I agree",
  disagree: "No",
  consent_declined: "Okay, nothing has been saved. You can join later using the same link.",
  ask_roll: "What is your child's roll number in this tuition batch?",
  ask_child_name: "What is your child's first name? (Type *skip* to leave it out.)",
  ask_board: "Which board is your child's school?",
  board_state: "State Board",
  board_cbse: "CBSE",
  board_icse: "ICSE",
  ask_standard: "Which standard is your child in? (5 to 12)",
  ask_plan_subjects:
    "Which subjects do you want reports for?\nReply *all* for all 8 subjects, or 3 numbers like 1,5,6\n{list}",
  ask_report_lang: "In which language should the written report be?",
  ask_voice_lang: "In which language should the voice note be?",
  parent_ready:
    "Done ✅ After every test you will get your child's marks here for free.\nFor the full report (where marks were lost, voice note and practice questions):\n• 3 subjects: ₹129/month\n• All subjects: ₹199/month\nType *plans* to subscribe. Type *language* or *subjects* to change your choices.",
  invalid: "Sorry, I didn't understand that. Type *help* for options.",
  help_parent:
    "Options:\n• *plans* – subscribe for full reports\n• *language* – change report or voice language\n• *subjects* – change subjects\n• send a photo of a school test copy with the subject as caption (subscribers)\n• *cancel* – stop your plan renewing\n• *optout* – don't use corrected answers for learning\n• *delete* – remove your data",
  photo_retake:
    "This photo is hard to read ({issues}). Please retake it: flat page, good light, whole page in the frame, no shadow.",
  cancel_done:
    "Your plan will not renew. Reports continue until the end of the period you paid for. Within 7 days of your first payment? Email help@flairbary.in for a full refund.",
  optout_done: "Done. Your child's answers will not be used to improve the checker.",
  delete_requested: "Your request to delete your data is recorded. It will be completed within 7 days.",
};

const mr: Dict = {
  pick_lang: "गुरु सारथीमध्ये आपले स्वागत आहे 🙏\nकृपया आपली भाषा निवडा.",
  pick_lang_btn: "भाषा निवडा",
  pick_role: "आपण शिक्षक आहात की पालक?",
  role_teacher: "शिक्षक",
  role_parent: "पालक",
  ask_teacher_name: "छान! आपले नाव काय आहे?",
  ask_town: "आपण कोणत्या भागात शिकवता? (उदा. अंधेरी, ठाणे)",
  ask_boards: "आपण कोणत्या बोर्डाचे विद्यार्थी शिकवता? क्रमांक लिहा, उदा. 1,2\n1. राज्य मंडळ (State Board)\n2. CBSE\n3. ICSE",
  ask_standards: "आपण कोणत्या इयत्ता शिकवता? उदा. 9,10 किंवा 5-8 (इयत्ता 5 ते 12).",
  ask_subjects: "आपण कोणते विषय शिकवता? क्रमांक लिहा, उदा. 6,7\n{list}",
  teacher_ready:
    "सर्व तयार आहे, {name}! ✅\n\nआपला रेफरल कोड: *{ref}*\n\nपालकांच्या WhatsApp ग्रुपमध्ये ही लिंक पाठवा, म्हणजे पालक जोडले जातील आणि संमती देतील:\n{parentLink}\n\nउत्तरपत्रिका तपासण्यासाठी:\n1. प्रश्नपत्रिकेचे फोटो *paper* या कॅप्शनसह पाठवा. उत्तरसूची असल्यास *key* कॅप्शनसह पाठवा.\n2. प्रत्येक विद्यार्थ्याची पाने रोल नंबरच्या कॅप्शनसह पाठवा (उदा. *12*). पुढील पाने कॅप्शनशिवाय पाठवा.\n3. सर्व पाने पाठवून झाल्यावर *done* लिहा.\n\nमदतीसाठी कधीही *help* लिहा.",
  help_teacher:
    "सूचना:\n• *paper* कॅप्शनसह फोटो – नवीन प्रश्नपत्रिका\n• *key* कॅप्शनसह फोटो – उत्तरसूची\n• रोल नंबर कॅप्शनसह फोटो – विद्यार्थ्याची उत्तरपत्रिका\n• *done* – सध्याची उत्तरपत्रिका / प्रश्नपत्रिका पूर्ण\n• *fix 12 q3 2 कारण* – रोल 12, प्रश्न 3 ला 2 गुण\n• *code* – पालकांसाठीची लिंक पुन्हा पहा",
  paper_started: "प्रश्नपत्रिका मिळाली (पान {n}). आणखी पाने पाठवा किंवा *done* लिहा.",
  key_added: "उत्तरसूचीचे पान {n} मिळाले. पूर्ण झाल्यावर *done* लिहा.",
  paper_done: "प्रश्नपत्रिका जतन झाली ✅ गुणदान योजना तयार करून मंजुरीसाठी आपल्याला पाठवत आहोत.",
  copy_started: "रोल {roll}: पान {n} मिळाले. आणखी पाने पाठवा किंवा *done* लिहा.",
  copy_done: "रोल {roll}: {pages} पान/पाने मिळाली ✅ तपासणी सुरू आहे; निकाल साधारण 2–5 मिनिटांत.",
  need_paper: "कृपया आधी प्रश्नपत्रिका पाठवा (*paper* कॅप्शनसह फोटो).",
  need_roll: "कृपया फोटोच्या कॅप्शनमध्ये विद्यार्थ्याचा रोल नंबर लिहा (उदा. *12*).",
  nothing_open: "पूर्ण करण्यासाठी काहीही उघडे नाही. आधी फोटो पाठवा.",
  fix_saved: "रोल {roll}, प्रश्न {q}: {mark} गुण असा बदल केला ✅ धन्यवाद, अशा उत्तरांसाठी गुरु सारथी हे लक्षात ठेवेल.",
  fix_bad: "कृपया असे लिहा: *fix 12 q3 2 कारण*",
  unknown_code: "क्षमस्व, ही लिंक वैध नाही. कृपया शिक्षकांकडून गुरु सारथीची लिंक पुन्हा घ्या.",
  consent:
    "गोपनीयता सूचना 🔒\nआपल्या पाल्याचे शिक्षक AI च्या मदतीने उत्तरपत्रिका तपासण्यासाठी गुरु सारथी वापरतात.\n• आम्ही आपला नंबर, पाल्याचा रोल नंबर व पहिले नाव आणि उत्तरपत्रिकांचे फोटो जतन करतो.\n• फोटो 30 दिवसांनी हटवले जातात. दुरुस्त केलेली उत्तरे (नावाशिवाय) तपासणी सुधारण्यासाठी वापरली जातात; *optout* लिहून आपण कधीही नकार देऊ शकता.\n• अहवाल हे सरावासाठी आहेत, अधिकृत गुण नाहीत.\n• आपला डेटा हटवण्यासाठी कधीही *delete* लिहा.\n\nपालक म्हणून आपण संमती देता का?",
  agree: "मी सहमत आहे",
  disagree: "नाही",
  consent_declined: "ठीक आहे, काहीही जतन केलेले नाही. आपण नंतर याच लिंकने जोडू शकता.",
  ask_roll: "या शिकवणी वर्गात आपल्या पाल्याचा रोल नंबर काय आहे?",
  ask_child_name: "आपल्या पाल्याचे पहिले नाव काय आहे? (नको असल्यास *skip* लिहा.)",
  ask_board: "आपल्या पाल्याची शाळा कोणत्या बोर्डाची आहे?",
  board_state: "राज्य मंडळ",
  board_cbse: "CBSE",
  board_icse: "ICSE",
  ask_standard: "आपला पाल्य कोणत्या इयत्तेत आहे? (5 ते 12)",
  ask_plan_subjects: "कोणत्या विषयांचे अहवाल हवे आहेत?\nसर्व 8 विषयांसाठी *all* लिहा, किंवा 3 क्रमांक लिहा, उदा. 1,5,6\n{list}",
  ask_report_lang: "लेखी अहवाल कोणत्या भाषेत हवा?",
  ask_voice_lang: "व्हॉइस नोट कोणत्या भाषेत हवी?",
  parent_ready:
    "झाले ✅ प्रत्येक चाचणीनंतर पाल्याचे गुण येथे मोफत मिळतील.\nसंपूर्ण अहवालासाठी (गुण कुठे गेले, व्हॉइस नोट आणि सराव प्रश्न):\n• 3 विषय: ₹129/महिना\n• सर्व विषय: ₹199/महिना\nसदस्य होण्यासाठी *plans* लिहा. भाषा किंवा विषय बदलण्यासाठी *language* किंवा *subjects* लिहा.",
  invalid: "क्षमस्व, समजले नाही. पर्यायांसाठी *help* लिहा.",
  help_parent:
    "पर्याय:\n• *plans* – संपूर्ण अहवालासाठी सदस्यता\n• *language* – अहवाल किंवा व्हॉइस नोटची भाषा बदला\n• *subjects* – विषय बदला\n• शाळेतील चाचणीच्या उत्तरपत्रिकेचा फोटो विषयाच्या नावासह पाठवा (सदस्यांसाठी)\n• *optout* – दुरुस्त उत्तरे शिकण्यासाठी वापरू नका\n• *delete* – आपला डेटा हटवा",
  photo_retake:
    "हा फोटो वाचायला अवघड आहे ({issues}). कृपया पुन्हा काढा: पान सपाट, चांगला प्रकाश, संपूर्ण पान फ्रेममध्ये, सावली नको.",
  cancel_done:
    "आपली योजना पुढे नूतनीकृत होणार नाही. भरलेल्या कालावधीच्या शेवटपर्यंत अहवाल मिळत राहतील. पहिल्या पेमेंटपासून 7 दिवसांच्या आत असल्यास संपूर्ण परताव्यासाठी help@flairbary.in वर ईमेल करा.",
  optout_done: "ठीक आहे. आपल्या पाल्याची उत्तरे तपासणी सुधारण्यासाठी वापरली जाणार नाहीत.",
  delete_requested: "डेटा हटवण्याची आपली विनंती नोंदवली आहे. 7 दिवसांत पूर्ण होईल.",
};

const hi: Dict = {
  pick_lang: "गुरु सारथी में आपका स्वागत है 🙏\nकृपया अपनी भाषा चुनें।",
  pick_lang_btn: "भाषा चुनें",
  pick_role: "आप शिक्षक हैं या अभिभावक?",
  role_teacher: "शिक्षक",
  role_parent: "अभिभावक",
  ask_teacher_name: "बढ़िया! आपका नाम क्या है?",
  ask_town: "आप किस इलाके में पढ़ाते हैं? (जैसे अंधेरी, ठाणे)",
  ask_boards: "आप किन बोर्ड के छात्रों को पढ़ाते हैं? नंबर लिखें, जैसे 1,2\n1. राज्य बोर्ड (State Board)\n2. CBSE\n3. ICSE",
  ask_standards: "आप कौन-सी कक्षाएँ पढ़ाते हैं? जैसे 9,10 या 5-8 (कक्षा 5 से 12)।",
  ask_subjects: "आप कौन-से विषय पढ़ाते हैं? नंबर लिखें, जैसे 6,7\n{list}",
  teacher_ready:
    "सब तैयार है, {name}! ✅\n\nआपका रेफ़रल कोड: *{ref}*\n\nअभिभावकों के WhatsApp ग्रुप में यह लिंक भेजें, ताकि अभिभावक जुड़ें और सहमति दें:\n{parentLink}\n\nकॉपी जाँचने के लिए:\n1. प्रश्नपत्र की फ़ोटो *paper* कैप्शन के साथ भेजें। उत्तर कुंजी हो तो *key* कैप्शन के साथ भेजें।\n2. हर छात्र के पन्ने रोल नंबर वाले कैप्शन के साथ भेजें (जैसे *12*)। अगले पन्ने बिना कैप्शन भेजें।\n3. सारे पन्ने भेजने के बाद *done* लिखें।\n\nमदद के लिए कभी भी *help* लिखें।",
  help_teacher:
    "निर्देश:\n• *paper* कैप्शन के साथ फ़ोटो – नया प्रश्नपत्र\n• *key* कैप्शन के साथ फ़ोटो – उत्तर कुंजी\n• रोल नंबर कैप्शन के साथ फ़ोटो – छात्र की कॉपी\n• *done* – मौजूदा कॉपी / प्रश्नपत्र पूरा\n• *fix 12 q3 2 कारण* – रोल 12, प्रश्न 3 को 2 अंक\n• *code* – अभिभावकों की लिंक दोबारा देखें",
  paper_started: "प्रश्नपत्र मिला (पन्ना {n})। और पन्ने भेजें या *done* लिखें।",
  key_added: "उत्तर कुंजी का पन्ना {n} मिला। पूरा होने पर *done* लिखें।",
  paper_done: "प्रश्नपत्र सहेज लिया ✅ अंक-योजना तैयार करके मंज़ूरी के लिए आपको भेज रहे हैं।",
  copy_started: "रोल {roll}: पन्ना {n} मिला। और पन्ने भेजें या *done* लिखें।",
  copy_done: "रोल {roll}: {pages} पन्ने मिले ✅ जाँच चल रही है; नतीजा लगभग 2–5 मिनट में।",
  need_paper: "कृपया पहले प्रश्नपत्र भेजें (*paper* कैप्शन के साथ फ़ोटो)।",
  need_roll: "कृपया फ़ोटो के कैप्शन में छात्र का रोल नंबर लिखें (जैसे *12*)।",
  nothing_open: "पूरा करने के लिए कुछ खुला नहीं है। पहले फ़ोटो भेजें।",
  fix_saved: "रोल {roll}, प्रश्न {q}: {mark} अंक कर दिए ✅ धन्यवाद, ऐसे उत्तरों के लिए गुरु सारथी यह याद रखेगा।",
  fix_bad: "कृपया ऐसे लिखें: *fix 12 q3 2 कारण*",
  unknown_code: "माफ़ कीजिए, यह लिंक मान्य नहीं है। कृपया शिक्षक से गुरु सारथी की लिंक दोबारा लें।",
  consent:
    "गोपनीयता सूचना 🔒\nआपके बच्चे के शिक्षक AI की मदद से कॉपी जाँचने के लिए गुरु सारथी का उपयोग करते हैं।\n• हम आपका नंबर, बच्चे का रोल नंबर व पहला नाम और कॉपियों की फ़ोटो सहेजते हैं।\n• फ़ोटो 30 दिन बाद हटा दी जाती हैं। सुधारे गए उत्तर (बिना नाम) जाँच बेहतर करने में मदद करते हैं; *optout* लिखकर आप कभी भी मना कर सकते हैं।\n• रिपोर्ट अभ्यास के लिए है, आधिकारिक अंक नहीं।\n• अपना डेटा हटाने के लिए कभी भी *delete* लिखें।\n\nक्या आप अभिभावक के रूप में सहमति देते हैं?",
  agree: "मैं सहमत हूँ",
  disagree: "नहीं",
  consent_declined: "ठीक है, कुछ भी सहेजा नहीं गया। आप बाद में इसी लिंक से जुड़ सकते हैं।",
  ask_roll: "इस ट्यूशन बैच में आपके बच्चे का रोल नंबर क्या है?",
  ask_child_name: "आपके बच्चे का पहला नाम क्या है? (न देना हो तो *skip* लिखें।)",
  ask_board: "आपके बच्चे का स्कूल किस बोर्ड का है?",
  board_state: "राज्य बोर्ड",
  board_cbse: "CBSE",
  board_icse: "ICSE",
  ask_standard: "आपका बच्चा किस कक्षा में है? (5 से 12)",
  ask_plan_subjects: "किन विषयों की रिपोर्ट चाहिए?\nसभी 8 विषयों के लिए *all* लिखें, या 3 नंबर लिखें, जैसे 1,5,6\n{list}",
  ask_report_lang: "लिखित रिपोर्ट किस भाषा में चाहिए?",
  ask_voice_lang: "वॉइस नोट किस भाषा में चाहिए?",
  parent_ready:
    "हो गया ✅ हर टेस्ट के बाद बच्चे के अंक यहाँ मुफ़्त मिलेंगे।\nपूरी रिपोर्ट के लिए (अंक कहाँ कटे, वॉइस नोट और अभ्यास प्रश्न):\n• 3 विषय: ₹129/महीना\n• सभी विषय: ₹199/महीना\nसदस्य बनने के लिए *plans* लिखें। भाषा या विषय बदलने के लिए *language* या *subjects* लिखें।",
  invalid: "माफ़ कीजिए, समझ नहीं आया। विकल्पों के लिए *help* लिखें।",
  help_parent:
    "विकल्प:\n• *plans* – पूरी रिपोर्ट के लिए सदस्यता\n• *language* – रिपोर्ट या वॉइस नोट की भाषा बदलें\n• *subjects* – विषय बदलें\n• स्कूल टेस्ट की कॉपी की फ़ोटो विषय के नाम के साथ भेजें (सदस्यों के लिए)\n• *optout* – सुधारे गए उत्तर सीखने के लिए न इस्तेमाल करें\n• *delete* – अपना डेटा हटाएँ",
  photo_retake: "यह फ़ोटो पढ़ना मुश्किल है ({issues})। कृपया दोबारा लें: पन्ना सीधा, अच्छी रोशनी, पूरा पन्ना फ़्रेम में, छाया नहीं।",
  cancel_done:
    "आपका प्लान आगे रिन्यू नहीं होगा। भुगतान की गई अवधि के अंत तक रिपोर्ट मिलती रहेंगी। पहले भुगतान के 7 दिनों के भीतर हों तो पूरे रिफ़ंड के लिए help@flairbary.in पर ईमेल करें।",
  optout_done: "ठीक है। आपके बच्चे के उत्तर जाँच सुधारने में इस्तेमाल नहीं होंगे।",
  delete_requested: "डेटा हटाने का आपका अनुरोध दर्ज हो गया है। 7 दिनों में पूरा होगा।",
};

const DICTS: Partial<Record<Lang, Dict>> = { en, mr, hi };

/** Translate a key into the user's language, falling back to English, and fill {placeholders}. */
export function t(lang: Lang, key: string, vars: Record<string, string | number> = {}): string {
  const dict = DICTS[lang] ?? en;
  let s = dict[key] ?? en[key];
  if (s === undefined) throw new Error(`Missing i18n key: ${key}`);
  for (const [k, v] of Object.entries(vars)) s = s.replaceAll(`{${k}}`, String(v));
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
