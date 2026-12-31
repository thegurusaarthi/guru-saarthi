import { deepStrictEqual as assertEquals } from "node:assert";
import { zipSync } from "npm:fflate@0.8.2";
import { DOCX, docxText, expandDocs, readableUpload } from "../supabase/functions/_shared/doc_pages.ts";

const enc = (s: string) => new TextEncoder().encode(s);

Deno.test("Word question papers: text by paragraph and table cell, pictures kept, old .doc refused", () => {
  const xml =
    `<w:document><w:body><w:p><w:r><w:t>Q1. State Ohm&apos;s law.</w:t></w:r><w:r><w:t xml:space="preserve"> (2)</w:t></w:r></w:p>` +
    `<w:p><w:r><w:t>प्र. २ आकृती काढा.</w:t></w:r><w:r><w:br/><w:t>(a) Lens</w:t></w:r></w:p>` +
    `<w:tbl><w:tr><w:tc><w:p><w:r><w:t>Metal</w:t></w:r></w:p></w:tc><w:tc><w:p><w:r><w:t>Iron</w:t></w:r></w:p></w:tc></w:tr></w:tbl></w:body></w:document>`;
  assertEquals(docxText(xml), "Q1. State Ohm's law. (2)\nप्र. २ आकृती काढा.\n(a) Lens\nMetal | Iron");
  const docx = zipSync({ "word/document.xml": enc(xml), "word/media/image1.png": new Uint8Array([137, 80, 78, 71]) });
  const parts = expandDocs([{ bytes: docx, mime: DOCX }, { bytes: new Uint8Array([1]), mime: "image/jpeg" }]);
  assertEquals(parts.map((p) => p.mime), ["text/plain", "image/png", "image/jpeg"]);
  assertEquals(readableUpload("application/msword"), false);
  assertEquals([readableUpload(DOCX), readableUpload("application/pdf"), readableUpload(undefined)], [
    true,
    true,
    true,
  ]);
});
