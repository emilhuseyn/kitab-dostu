# Kitab Dostu

A reading companion for Azerbaijani primary-school textbooks. A child or parent photographs a page (or types it),
picks the grade, and gets back, in simple Azerbaijani:

- the page text with the hard words highlighted, each with a child-friendly meaning, an everyday example and
  read-aloud;
- a two or three sentence explanation of the page;
- three comprehension questions with instant feedback that points back to the sentence on the page;
- a word notebook with flashcard review, kept only on the device.

Entry for SLAY HACKS 2026.

## The problem

Homework help in Azerbaijani is thin. Most reading tools and AI tutors are built for English, and a parent who
works late cannot always explain what "kondensasiya" means to a nine-year-old. General chatbots answer in
Azerbaijani, but they also invent facts with confidence, and a child cannot tell.

## How it works

1. The browser shrinks the photo to 1600 px (JPEG) and sends it, with the grade band, to one serverless function.
2. The function asks Gemini (`gemini-3.5-flash-lite`, falling back to `gemini-3.1-flash-lite` when it is busy;
   structured JSON output) to transcribe the page and to write
   the explanation, the word cards and three questions for that age, each question with the sentence from the page
   that answers it.
3. **Grounding check (code, not a prompt).** Every word card must name a word that occurs on the page, matched
   whole-word with Azerbaijani lower-casing (I/ı and İ/i are different letters). Every question must quote, verbatim,
   a sentence of at least 12 characters from the page, have unique options and a valid answer. Anything else is
   dropped before the child sees it, and the page says how many parts were dropped.
4. **Review pass.** A second call checks the word cards for factual, grammar and spelling mistakes, fixes what it can
   and drops cards it cannot fix. In testing this caught a misspelt example ("sətrində" for "səthində") and an
   example that called condensation "evaporation".
5. The result shows the page with the hard words marked; answering a question highlights its sentence on the page.

Pasted text is used as the page as typed. For a photo, the model's transcription is shown next to the photo with a
note to compare them.

## Responsible use

- **Nothing is stored.** Photos and text are sent only to be explained; the function does not log or save them.
  The word notebook lives in the browser's local storage.
- **Child safety.** Gemini safety settings are at the strictest level (`BLOCK_LOW_AND_ABOVE` for all four
  categories). A page without readable text, or a blocked answer, gets a friendly message instead.
- **Honest about mistakes.** Examples are labelled "Misal" (written by the AI) and every screen says the helper can
  be wrong and to ask a teacher or parent.
- **Read-aloud everywhere.** Microsoft Edge has an Azerbaijani voice, so the text never leaves the device there.
  Other browsers (Chrome, most phones) have none: the sample pages play pre-made clips, and live pages ask Gemini
  speech (`gemini-3.8-flash-tts`, falling back to `gemini-3.1-flash-tts-preview`). The free speech quota is 10
  requests a day per model, so live read-aloud can run out; the app then says so.
- **Fair use of a free quota.** Per-visitor and daily limits on the API, a size limit on photos, and three sample
  pages with precomputed results, so the demo keeps working when the quota is gone.

## Try it

Live: https://kitab-dostu.vercel.app

The home page has three sample pages (precomputed, open instantly) and a sample photo ("Ay") that runs the live
photo path.

## Run it

```bash
npm install
echo GEMINI_API_KEY=your-key > .env   # a Google AI Studio key
npm run dev        # http://localhost:5173, the same handler as production answers /api/explain
npm test           # grounding, review pass, limits, notebook (Vitest)
npm run build
npm run precompute # refresh src/samples.json for the sample pages
```

Deploy: any host with Node serverless functions (built for Vercel: `api/explain.ts`), with `GEMINI_API_KEY` set as an
environment variable. `GEMINI_MODEL` overrides the model.

## Layout

| Path | What it is |
|---|---|
| `src/grounding.ts` | Azerbaijani lower-casing, whole-word and passage checks, `ground()`, word marking |
| `src/server/explain.ts` | Prompt, Gemini call, safety settings, review pass, friendly errors |
| `src/server/limit.ts`, `handler.ts` | Rate limits and the framework-free request handler |
| `api/explain.ts` | Vercel function |
| `src/main.ts`, `style.css` | The app (TypeScript, no framework) |
| `src/notebook.ts`, `media.ts` | Word notebook; read-aloud and photo shrinking |
| `src/samples.ts`, `samples.json` | Our own sample texts and their precomputed results |

## Limits

- Transcription quality depends on the photo; blur and glare cost letters, and a missing "ə" changes words. The
  grounding check then drops cards for words it can no longer find, which is the safe direction.
- The review pass reduces mistakes but does not remove them; a teacher is still the authority.
- Sample pages are short texts we wrote; no textbook pages are included.

Built during SLAY HACKS 2026 (from 20 November). Development was assisted by AI coding tools. MIT licence.
