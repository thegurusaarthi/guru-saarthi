import { deepStrictEqual as assertEquals, ok as assert } from "node:assert";
import { parseFix, parseNumberList, parseRoll, subjectFromText } from "../supabase/functions/_shared/conversation.ts";
import { compareReadings, similarity } from "../supabase/functions/_shared/compare.ts";
import { finaliseMarks, roundHalf } from "../supabase/functions/_shared/marking.ts";
import { t } from "../supabase/functions/_shared/i18n.ts";

Deno.test("parseNumberList handles lists and ranges", () => {
  assertEquals(parseNumberList("1,2"), [1, 2]);
  assertEquals(parseNumberList("5-8"), [5, 6, 7, 8]);
  assertEquals(parseNumberList("9, 10 abc 12"), [9, 10, 12]);
});

Deno.test("parseFix reads teacher overrides", () => {
  assertEquals(parseFix("fix 12 q3 2 units missing"), { roll: "12", q: "3", mark: 2, reason: "units missing" });
  assertEquals(parseFix("FIX A-7 1a 1.5"), { roll: "A-7", q: "1a", mark: 1.5, reason: "" });
  assertEquals(parseFix("fix twelve"), null);
});

Deno.test("parseRoll accepts roll-number captions only", () => {
  assertEquals(parseRoll("12"), "12");
  assertEquals(parseRoll("roll no 7"), "7");
  assertEquals(parseRoll("a-12"), "A-12");
  assertEquals(parseRoll("paper"), null);
});

Deno.test("subjectFromText understands Marathi and English names", () => {
  assertEquals(subjectFromText("गणित"), "maths");
  assertEquals(subjectFromText("Geometry"), "maths");
  assertEquals(subjectFromText("मराठी"), "marathi");
  assertEquals(subjectFromText("cooking"), null);
});

Deno.test("similarity works on Devanagari", () => {
  assertEquals(similarity("पाणी हे जीवन आहे", "पाणी हे जीवन आहे"), 1);
  assert(similarity("पाणी हे जीवन आहे", "पानी हे जीवन आहे") > 0.9);
  assert(similarity("photosynthesis", "respiration") < 0.5);
});

Deno.test("compareReadings flags disagreement and illegible answers", () => {
  const a = [{ q: "1", text: "The sun rises in the east", illegible: false }, {
    q: "2",
    text: "[?] [?]",
    illegible: true,
  }];
  const b = [{ q: "1", text: "The sun rises in the east.", illegible: false }, { q: "2", text: "x", illegible: false }];
  const res = compareReadings(a, b);
  assertEquals(res[0].agree, true);
  assertEquals(res[1].agree, false);
  assertEquals(res[1].illegible, true);
});

Deno.test("finaliseMarks clamps, rounds to half marks and flags for teacher", () => {
  assertEquals(roundHalf(1.3), 1.5);
  const result = finaliseMarks(
    {
      marks: [
        { q: "1", awarded: 2.7, confidence: 0.95, lost: "", good: "ok" },
        { q: "2", awarded: 9, confidence: 0.9, lost: "", good: "" },
        { q: "3", awarded: 1, confidence: 0.4, lost: "units", good: "" },
      ],
      handwriting_score: 7,
      weakest_topic: "units",
      practice_questions: ["a", "b", "c", "d"],
    },
    {
      board: "STATE",
      standard: 9,
      subject: "science",
      scheme: [
        { q: "1", max: 3, type: "short", points: [] },
        { q: "2", max: 5, type: "essay", points: [] },
        { q: "3", max: 2, type: "numerical", points: [] },
        { q: "4", max: 1, type: "mcq", points: [] },
      ],
      readings: [],
      agreement: [{ q: "1", similarity: 1, agree: true, illegible: false }],
      memory: [],
      teacherRules: [],
    },
  );
  assertEquals(result.marks[0].awarded, 2.5); // 2.7 rounds to 2.5
  assertEquals(result.marks[0].needs_teacher, false);
  assertEquals(result.marks[1].awarded, 5); // clamped to max
  assertEquals(result.marks[1].needs_teacher, true); // essay in confirm mode
  assertEquals(result.marks[2].needs_teacher, true); // low confidence
  assertEquals(result.marks[3].needs_teacher, true); // AI did not mark it
  assertEquals(result.total, 8.5);
  assertEquals(result.max_total, 11);
  assertEquals(result.handwriting_score, 5);
  assertEquals(result.practice_questions.length, 3);
});

Deno.test("i18n fills placeholders and falls back to English", () => {
  assertEquals(t("mr", "copy_started", { roll: "12", n: 2 }).includes("12"), true);
  assertEquals(t("gu", "ask_roll"), t("en", "ask_roll"));
});
