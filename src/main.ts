import "./style.css";
import { markWords, type Explanation, type Grade, type GroundingReport } from "./grounding.ts";
import { Notebook } from "./notebook.ts";
import { shrinkPhoto, speak, stopSpeaking } from "./media.ts";
import { SAMPLES } from "./samples.ts";
import precomputed from "./samples.json";

type Result = { result: Explanation; report: GroundingReport; model: string };
type View =
  | { name: "home" }
  | { name: "loading" }
  | { name: "result"; data: Result; title: string; photo?: string }
  | { name: "notebook" }
  | { name: "review"; index: number; flipped: boolean };

const GRADE_LABEL: Record<Grade, string> = { "1-2": "1-2-ci sinif", "3-4": "3-4-cü sinif", "5-6": "5-6-cı sinif" };
const app = document.getElementById("app")!;
const notebook = new Notebook();
let grade: Grade = "3-4";
let view: View = { name: "home" };
let quiz = { index: 0, picked: -1, correct: 0 };
let errorMsg = "";

type Child = Node | string | null | undefined | false;
function h(tag: string, attrs: Record<string, unknown> = {}, ...children: Child[]): HTMLElement {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v === undefined || v === null || v === false) continue;
    if (k.startsWith("on") && typeof v === "function") el.addEventListener(k.slice(2), v as EventListener);
    else if (k === "class") el.className = String(v);
    else el.setAttribute(k, v === true ? "" : String(v));
  }
  for (const c of children) if (c) el.append(c);
  return el;
}

function go(next: View): void {
  stopSpeaking();
  view = next;
  render();
  window.scrollTo({ top: 0 });
}

function speakButton(text: string, label = "Səsləndir"): HTMLElement {
  return h(
    "button",
    {
      class: "icon",
      title: label,
      "aria-label": label,
      onclick: async (e: Event) => {
        const btn = e.currentTarget as HTMLButtonElement;
        btn.classList.add("busy");
        btn.disabled = true;
        const how = await speak(text);
        btn.classList.remove("busy");
        btn.disabled = false;
        if (how === "failed") {
          btn.classList.add("muted");
          btn.title = "Səs indi alınmadı. Bir az sonra yenə yoxla.";
        }
      },
    },
    "🔊",
  );
}

async function ask(body: Record<string, unknown>, title: string, photo?: string): Promise<void> {
  errorMsg = "";
  go({ name: "loading" });
  try {
    const res = await fetch("/api/explain", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ grade, ...body }),
    });
    const data = await res.json().catch(() => ({ error: "Cavab oxunmadı." }));
    if (!res.ok) throw new Error(data.error || "Xəta baş verdi.");
    quiz = { index: 0, picked: -1, correct: 0 };
    go({ name: "result", data, title, photo });
  } catch (e) {
    errorMsg = (e as Error).message || "Şəbəkə xətası. Yenə yoxla.";
    go({ name: "home" });
  }
}

function header(): HTMLElement {
  const count = notebook.all().length;
  return h(
    "header",
    {},
    h("button", { class: "brand", onclick: () => go({ name: "home" }) }, h("span", { class: "logo" }, "📖"), "Kitab Dostu"),
    h("button", { class: "pill", onclick: () => go({ name: "notebook" }) }, `Söz dəftərim · ${count}`),
  );
}

function gradePicker(): HTMLElement {
  const grades: Grade[] = ["1-2", "3-4", "5-6"];
  return h(
    "div",
    { class: "grades", role: "radiogroup", "aria-label": "Sinif" },
    h("span", { class: "label" }, "Sinif:"),
    ...grades.map((g) =>
      h(
        "button",
        {
          class: g === grade ? "chip on" : "chip",
          role: "radio",
          "aria-checked": g === grade ? "true" : "false",
          onclick: () => {
            grade = g;
            render();
          },
        },
        g,
      ),
    ),
  );
}

function home(): HTMLElement {
  const file = h("input", { type: "file", accept: "image/*", capture: "environment", hidden: true }) as HTMLInputElement;
  file.addEventListener("change", async () => {
    const f = file.files?.[0];
    if (!f) return;
    try {
      const img = await shrinkPhoto(f);
      await ask({ image: { mimeType: img.mimeType, data: img.data } }, "Mənim səhifəm", img.preview);
    } catch {
      errorMsg = "Şəkli aça bilmədim. Başqa şəkil seç.";
      render();
    }
  });
  const area = h("textarea", { rows: 5, placeholder: "Dərslikdəki mətni bura yaz və ya yapışdır..." }) as HTMLTextAreaElement;

  return h(
    "main",
    { class: "home" },
    h("section", { class: "hero" },
      h("h1", {}, "Səhifəni çək, Kitab Dostu izah etsin"),
      h("p", {}, "Sadə dildə izah, çətin sözlərin mənası və səhifəyə aid 3 sual. Hər söz və sual səhifədəki mətnlə yoxlanılır."),
    ),
    gradePicker(),
    errorMsg ? h("div", { class: "error", role: "alert" }, errorMsg) : null,
    h("section", { class: "cards" },
      h("div", { class: "card action" },
        h("div", { class: "big" }, "📷"),
        h("h2", {}, "Səhifənin şəklini çək"),
        h("p", {}, "Telefonda kamera açılır. Kompüterdə şəkil seç."),
        h("button", { class: "primary", onclick: () => file.click() }, "Şəkil çək / seç"),
        file,
      ),
      h("div", { class: "card action" },
        h("div", { class: "big" }, "✍️"),
        h("h2", {}, "Mətni yaz"),
        area,
        h("button", {
          class: "primary",
          onclick: () => {
            const t = area.value.trim();
            if (t.length < 20) {
              errorMsg = "Ən azı bir-iki cümlə yaz.";
              render();
              return;
            }
            void ask({ text: t }, "Mənim mətnim");
          },
        }, "İzah et"),
      ),
    ),
    h("section", { class: "samples" },
      h("h2", {}, "Nümunə səhifələr"),
      h("p", { class: "muted" }, "İlk üçü hazır nəticələrdir, internet olmasa da açılır. Sonuncu canlı işləyir."),
      h("div", { class: "sample-row" },
        ...SAMPLES.map((s) =>
          h("button", {
            class: "sample",
            onclick: () => {
              grade = s.grade;
              quiz = { index: 0, picked: -1, correct: 0 };
              go({ name: "result", data: (precomputed as Record<string, Result>)[s.id], title: s.title });
            },
          }, h("strong", {}, s.title), h("span", {}, GRADE_LABEL[s.grade])),
        ),
        h("button", {
          class: "sample live",
          onclick: async () => {
            try {
              const blob = await (await fetch("/sample-page.jpg")).blob();
              const img = await shrinkPhoto(new File([blob], "sample-page.jpg", { type: "image/jpeg" }));
              await ask({ image: { mimeType: img.mimeType, data: img.data } }, "Ay (nümunə foto)", img.preview);
            } catch {
              errorMsg = "Nümunə şəkli açılmadı.";
              render();
            }
          },
        }, h("strong", {}, "📷 Nümunə foto: “Ay”"), h("span", {}, "Canlı: şəkil köməkçiyə göndərilir")),
      ),
    ),
    privacyNote(),
  );
}

function privacyNote(): HTMLElement {
  return h("p", { class: "privacy" },
    "🔒 Şəkil və mətn yalnız izah üçün göndərilir, saxlanılmır. Söz dəftəri yalnız bu cihazdadır. ",
    "Səsləndirmə: Edge-də cihazın öz səsi; başqa brauzerlərdə mətn Gemini-yə göndərilib səsə çevrilir, saxlanılmır. ",
    "Kitab Dostu süni intellektdir və səhv edə bilər: şübhəli bir şey görsən müəlliminə və ya valideyninə soruş.",
  );
}

let loadingTimer = 0;
function loading(): HTMLElement {
  const started = Date.now();
  const step = h("p", {}, "Kitab Dostu səhifəni oxuyur...");
  const clock = h("p", { class: "muted" }, "0 san · adətən 10-15 saniyə");
  window.clearInterval(loadingTimer);
  loadingTimer = window.setInterval(() => {
    if (view.name !== "loading") return window.clearInterval(loadingTimer);
    const s = Math.round((Date.now() - started) / 1000);
    clock.textContent = `${s} san · adətən 10-15 saniyə`;
    step.textContent = s < 5 ? "Kitab Dostu səhifəni oxuyur..." : s < 10 ? "Çətin sözləri seçir və sualları hazırlayır..." : "Hər sözü və sualı səhifə ilə yoxlayır...";
  }, 500);
  return h("main", { class: "loading", "aria-live": "polite" }, h("div", { class: "book" }, "📖"), step, clock);
}

function pageText(data: Explanation, evidence?: string): HTMLElement {
  const box = h("div", { class: "page-text" });
  const sentences = data.text.split(/(?<=[.!?])\s+/);
  for (const sentence of sentences) {
    const s = h("span", { class: evidence && sentence.includes(evidence.slice(0, 20)) ? "sentence hit" : "sentence" });
    for (const part of markWords(sentence, data.glossary)) {
      if (part.word) {
        const w = part.word;
        s.append(h("button", { class: "word", onclick: () => document.getElementById(`w-${w}`)?.scrollIntoView({ behavior: "smooth", block: "center" }) }, part.token));
      } else s.append(part.token);
    }
    box.append(s, " ");
  }
  return box;
}

function wordCard(g: Explanation["glossary"][number], title: string): HTMLElement {
  const saved = notebook.has(g.word);
  return h("article", { class: "word-card", id: `w-${g.word}` },
    h("div", { class: "word-head" }, h("h3", {}, g.word), speakButton(`${g.word}. ${g.meaning}`)),
    h("p", {}, g.meaning),
    g.example ? h("p", { class: "example" }, h("span", { class: "tag" }, "Misal"), " ", g.example) : null,
    h("button", {
      class: saved ? "ghost done" : "ghost",
      disabled: saved,
      onclick: () => {
        notebook.add(g, title);
        render();
      },
    }, saved ? "Dəftərdədir ✓" : "Dəftərə əlavə et"),
  );
}

function quizBlock(data: Explanation): HTMLElement {
  const qs = data.questions;
  if (qs.length === 0) return h("p", { class: "muted" }, "Bu səhifə üçün yoxlanılmış sual yoxdur.");
  if (quiz.index >= qs.length) {
    const msg = quiz.correct === qs.length ? "Əla! Hamısı düzdür 🎉" : quiz.correct > 0 ? "Yaxşı! Bir də oxu, sonra yenə yoxla." : "Səhifəni bir də oxu, sonra yenə yoxla.";
    return h("div", { class: "quiz done" },
      h("p", { class: "score" }, `${quiz.correct} / ${qs.length}`), h("p", {}, msg),
      h("button", { class: "primary", onclick: () => { quiz = { index: 0, picked: -1, correct: 0 }; render(); } }, "Yenidən"),
    );
  }
  const q = qs[quiz.index];
  const answered = quiz.picked >= 0;
  return h("div", { class: "quiz" },
    h("p", { class: "muted" }, `Sual ${quiz.index + 1} / ${qs.length}`),
    h("h3", {}, q.q),
    h("div", { class: "options" },
      ...q.options.map((o, i) =>
        h("button", {
          class: ["option", answered && i === q.answer ? "right" : "", answered && i === quiz.picked && i !== q.answer ? "wrong" : ""].join(" "),
          disabled: answered,
          onclick: () => {
            quiz.picked = i;
            if (i === q.answer) quiz.correct++;
            render();
            document.querySelector(".sentence.hit")?.scrollIntoView({ behavior: "smooth", block: "center" });
          },
        }, o),
      ),
    ),
    answered
      ? h("div", { class: quiz.picked === q.answer ? "feedback ok" : "feedback no" },
          h("strong", {}, quiz.picked === q.answer ? "Düzdür! " : "Bir də bax. "),
          q.why, h("p", { class: "evidence" }, "Səhifədə: “", q.evidence, "”"),
          h("button", { class: "primary", onclick: () => { quiz.index++; quiz.picked = -1; render(); } }, quiz.index + 1 < qs.length ? "Növbəti sual" : "Nəticə"),
        )
      : null,
  );
}

function result(v: Extract<View, { name: "result" }>): HTMLElement {
  const { result: data, report, model } = v.data;
  const q = data.questions[quiz.index];
  const dropped = report.droppedWords.length + report.droppedQuestions.length;
  return h("main", { class: "result" },
    h("h1", {}, v.title),
    h("section", { class: "panel" },
      h("div", { class: "panel-head" }, h("h2", {}, "Səhifə"), speakButton(data.text, "Səhifəni oxu")),
      v.photo ? h("details", {}, h("summary", {}, "Şəkli göstər"), h("img", { src: v.photo, alt: "Çəkilmiş səhifə", class: "photo" })) : null,
      v.photo ? h("p", { class: "muted" }, "Mətni şəkillə müqayisə et: kamera bəzən səhv oxuyur.") : null,
      pageText(data, quiz.picked >= 0 ? q?.evidence : undefined),
    ),
    h("section", { class: "panel sun" },
      h("div", { class: "panel-head" }, h("h2", {}, "Sadə dildə"), speakButton(data.summary)),
      h("p", { class: "summary" }, data.summary),
    ),
    h("section", { class: "panel" },
      h("h2", {}, "Çətin sözlər"),
      h("div", { class: "word-grid" }, ...data.glossary.map((g) => wordCard(g, v.title))),
    ),
    h("section", { class: "panel" }, h("h2", {}, "Özünü yoxla"), quizBlock(data)),
    h("p", { class: "check" },
      `✔ Yoxlama: hər söz və hər sualın cavabı səhifədəki mətndə tapıldı.`,
      dropped ? ` Səhifədə tapılmayan ${dropped} hissə göstərilmədi.` : "",
      report.reviewSkipped ? " Söz kartlarının ikinci yoxlaması vaxt çatmadığı üçün edilmədi." : "",
      ` Model: ${model}.`,
    ),
    privacyNote(),
    h("button", { class: "ghost", onclick: () => go({ name: "home" }) }, "← Yeni səhifə"),
  );
}

function notebookView(): HTMLElement {
  const words = notebook.all();
  return h("main", { class: "notebook" },
    h("h1", {}, "Söz dəftərim"),
    words.length === 0
      ? h("p", { class: "muted" }, "Hələ söz yoxdur. Səhifədə sözün kartında “Dəftərə əlavə et” düyməsini bas.")
      : h("button", { class: "primary", onclick: () => go({ name: "review", index: 0, flipped: false }) }, `Təkrar et (${words.length} söz)`),
    h("div", { class: "word-grid" },
      ...words.map((w) =>
        h("article", { class: "word-card" },
          h("div", { class: "word-head" }, h("h3", {}, w.word), speakButton(`${w.word}. ${w.meaning}`)),
          h("p", {}, w.meaning),
          h("p", { class: "muted" }, w.page),
          h("button", { class: "ghost", onclick: () => { notebook.remove(w.word); render(); } }, "Sil"),
        ),
      ),
    ),
  );
}

function review(v: Extract<View, { name: "review" }>): HTMLElement {
  const queue = notebook.reviewQueue();
  if (v.index >= queue.length) {
    return h("main", { class: "review" }, h("h1", {}, "Təkrar bitdi 🎉"), h("button", { class: "primary", onclick: () => go({ name: "notebook" }) }, "Dəftərə qayıt"));
  }
  const w = queue[v.index];
  return h("main", { class: "review" },
    h("p", { class: "muted" }, `${v.index + 1} / ${queue.length}`),
    h("button", { class: "flash", onclick: () => go({ ...v, flipped: !v.flipped }) },
      v.flipped ? h("div", {}, h("p", {}, w.meaning), w.example ? h("p", { class: "example" }, w.example) : null) : h("h2", {}, w.word),
    ),
    h("p", { class: "muted" }, v.flipped ? "" : "Mənasını xatırla, sonra karta toxun."),
    v.flipped
      ? h("div", { class: "row" },
          h("button", { class: "ghost", onclick: () => go({ name: "review", index: v.index + 1, flipped: false }) }, "Yenə göstər"),
          h("button", { class: "primary", onclick: () => { notebook.markKnown(w.word); go({ name: "review", index: v.index + 1, flipped: false }); } }, "Bilirəm ✓"),
        )
      : null,
  );
}

function render(): void {
  const body =
    view.name === "home" ? home()
    : view.name === "loading" ? loading()
    : view.name === "result" ? result(view)
    : view.name === "notebook" ? notebookView()
    : review(view);
  app.replaceChildren(header(), body);
}

// Voices load late in some browsers; redraw so the speaker buttons know, but never while the child is typing.
if ("speechSynthesis" in window) window.speechSynthesis.onvoiceschanged = () => { if (view.name !== "home") render(); };

// ?sample=su-dovrani opens a sample page directly (links for judges and the README).
const deep = SAMPLES.find((s) => s.id === new URLSearchParams(location.search).get("sample"));
if (deep) {
  grade = deep.grade;
  view = { name: "result", data: (precomputed as Record<string, Result>)[deep.id], title: deep.title };
}
render();
