"""Record the Kitab Dostu demo video: drives the live site in Chromium, shows English captions, writes an MP4.

Usage (Windows, Python Playwright + ffmpeg on PATH):
    py tools/record-video.py https://kitab-dostu.vercel.app out/kitab-dostu-demo.mp4

No narration: captions only. The "Ay" sample makes one live Gemini call.
"""
import json
import shutil
import subprocess
import sys
import tempfile
import time
from pathlib import Path

from playwright.sync_api import sync_playwright

W, H = 1280, 720
ROOT = Path(__file__).resolve().parent.parent

CAPTION_JS = """
(text) => {
  let el = document.getElementById('__caption');
  if (!el) {
    el = document.createElement('div');
    el.id = '__caption';
    Object.assign(el.style, {
      position: 'fixed', left: '50%', bottom: '28px', transform: 'translateX(-50%)', zIndex: 2147483647,
      maxWidth: '1100px', padding: '14px 22px', borderRadius: '10px', background: 'rgba(16,20,32,0.9)',
      color: '#fdfbf5', font: '600 24px/1.35 system-ui, sans-serif', textAlign: 'center',
      boxShadow: '0 6px 24px rgba(0,0,0,0.35)', pointerEvents: 'none', transition: 'opacity 250ms'
    });
    document.body.appendChild(el);
  }
  el.textContent = text;
  el.style.opacity = text ? '1' : '0';
}
"""

CARD_JS = """
([title, sub]) => {
  let el = document.getElementById('__card');
  if (!title) { if (el) el.remove(); return; }
  if (!el) {
    el = document.createElement('div');
    el.id = '__card';
    Object.assign(el.style, {
      position: 'fixed', inset: '0', zIndex: 2147483646, display: 'flex', flexDirection: 'column',
      alignItems: 'center', justifyContent: 'center', background: '#16213e', color: '#fdfbf5',
      font: '700 56px/1.2 system-ui, sans-serif', textAlign: 'center', padding: '40px'
    });
    document.body.appendChild(el);
  }
  el.innerHTML = '';
  const t = document.createElement('div'); t.textContent = title;
  const s = document.createElement('div'); s.textContent = sub || '';
  Object.assign(s.style, { font: '400 27px/1.45 system-ui, sans-serif', marginTop: '24px', color: '#c9d2e8', maxWidth: '1000px' });
  el.append(t, s);
}
"""


def secs_for(text):
    return max(3.5, len(text.split()) / 2.4 + 1.0)


def caption(page, text, seconds=None):
    page.evaluate(CAPTION_JS, text)
    time.sleep(secs_for(text) if seconds is None else seconds)


def card(page, title, sub, seconds):
    page.evaluate(CAPTION_JS, "")
    page.evaluate(CARD_JS, [title, sub])
    time.sleep(seconds)
    page.evaluate(CARD_JS, [None, None])


def center(page, selector, pause=1.2):
    page.locator(selector).first.evaluate("el => el.scrollIntoView({behavior: 'smooth', block: 'center'})")
    time.sleep(pause)


def answer_index(sample_id, q):
    data = json.loads((ROOT / "src" / "samples.json").read_text(encoding="utf-8"))
    return data[sample_id]["result"]["questions"][q]["answer"]


def run(url, out):
    out = Path(out)
    out.parent.mkdir(parents=True, exist_ok=True)
    tmp = Path(tempfile.mkdtemp(prefix="kitab-video-"))
    with sync_playwright() as p:
        browser = p.chromium.launch()
        ctx = browser.new_context(viewport={"width": W, "height": H}, record_video_dir=str(tmp),
                                  record_video_size={"width": W, "height": H}, color_scheme="light", locale="az-AZ")
        page = ctx.new_page()
        t_start = time.time()
        page.goto(url)
        page.wait_for_load_state("networkidle")

        page.evaluate(CARD_JS, ["Kitab Dostu", ""])
        lead = time.time() - t_start + 0.3
        card(page, "Kitab Dostu", "A reading companion for Azerbaijani schoolchildren. Every answer is checked against the page.", 4.5)
        caption(page, "A child in Azerbaijan is stuck on a textbook page, and nobody at home can explain it right now.")
        caption(page, "A general chatbot will answer in Azerbaijani, but it can invent facts, and a child cannot tell which part is wrong.")
        page.get_by_role("radio", name="3-4").click()
        caption(page, "Kitab Dostu: pick the grade (1-2, 3-4 or 5-6), then photograph the page or type it in.")

        center(page, ".samples")
        caption(page, "Three sample pages open instantly. Let's open \"Su dövranı\", the water cycle, for grades 3-4.")
        page.locator("button.sample", has_text="Su dövranı").click()
        page.wait_for_selector("main.result")
        caption(page, "The page comes back with the hard words marked in blue.")

        page.locator(".page-text button.word", has_text="kondensasiya").first.click()
        time.sleep(1.2)
        caption(page, "Tap a word: a child-friendly meaning and an everyday example, written for this grade.")
        caption(page, "The speaker button reads it aloud in Azerbaijani.")

        center(page, ".panel.sun")
        caption(page, "\"Sadə dildə\": the whole page explained in two or three simple sentences.")

        center(page, ".quiz")
        caption(page, "Then three questions about the page.", 3.5)
        right = answer_index("su-dovrani", 0)
        wrong = (right + 2) % 4
        page.locator(".quiz .option").nth(wrong).click()
        time.sleep(1.5)
        caption(page, "A wrong answer? The app highlights the sentence on the page that holds the answer, so the child learns to find it.")
        center(page, ".feedback")
        caption(page, "Every question quotes a real sentence from the page. If it can't, the question is dropped.")
        page.locator(".feedback button.primary").click()
        time.sleep(0.8)
        page.locator(".quiz .option").nth(answer_index("su-dovrani", 1)).click()
        time.sleep(1.2)
        caption(page, "Right answer: \"Düzdür!\"", 3)
        caption(page, "", 0.3)

        page.locator("button.brand").click()
        time.sleep(0.8)
        center(page, ".samples")
        caption(page, "Now the live path: a photo of a page about the Moon.", 3.5)
        page.locator("button.sample.live").click()
        page.wait_for_selector("main.loading, main.result", timeout=15000)
        caption(page, "Gemini reads the photo, writes the explanation, the word cards and three questions for the chosen grade...", 0)
        t0 = time.time()
        try:
            page.wait_for_selector("main.result", timeout=45000)
            live = True
        except Exception:
            live = False
        waited = time.time() - t0
        if waited < 5:
            time.sleep(5 - waited)
        if live:
            caption(page, "...then code checks every word card and every question against the text on the page.")
            center(page, ".check")
            caption(page, "This line reports the check. Anything not found on the page is dropped before the child sees it.")
            caption(page, "A second Gemini pass reviews the word cards for wrong facts and spelling.")

            center(page, ".word-grid")
            buttons = page.locator(".word-card button.ghost")
            for i in range(min(2, buttons.count())):
                buttons.nth(0 if i == 0 else 1).click()
                time.sleep(0.9)
            caption(page, "New words go into the child's word notebook.", 3.5)
        else:
            caption(page, "(The live model was busy this time; the sample pages always work.)", 4)

        page.locator("button.pill").click()
        page.wait_for_selector("main.notebook")
        caption(page, "\"Söz dəftərim\": the word notebook. It stays on this device only.")
        if page.locator("main.notebook button.primary").count():
            page.locator("main.notebook button.primary").click()
            time.sleep(1)
            caption(page, "Review with flashcards: remember the meaning, then tap the card.", 4)
            page.locator("button.flash").click()
            time.sleep(1)
            caption(page, "Words marked as known move to the back of the review queue.", 3.5)
            page.locator("button.primary", has_text="Bilirəm").click()
            time.sleep(1)

        page.locator("button.brand").click()
        time.sleep(0.8)
        center(page, ".privacy")
        caption(page, "Photos and text are only sent to be explained, never stored. Gemini runs with the strictest safety settings.")
        caption(page, "And every screen says it plainly: the helper can be wrong, ask your teacher or a parent.")
        card(page, "Kitab Dostu", "Next: teacher mode, Russian-medium textbooks, offline mode. Built with the Gemini API, TypeScript and Vercel. kitab-dostu.vercel.app", 5)

        video_path = page.video.path()
        ctx.close()
        browser.close()

    subprocess.run(["ffmpeg", "-y", "-loglevel", "error", "-ss", f"{lead:.2f}", "-i", str(video_path), "-c:v", "libx264", "-pix_fmt", "yuv420p",
                    "-crf", "20", "-preset", "medium", "-movflags", "+faststart", str(out)], check=True)
    shutil.rmtree(tmp, ignore_errors=True)
    dur = subprocess.run(["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", str(out)],
                         capture_output=True, text=True).stdout.strip()
    print(f"wrote {out} ({dur} s, live={'yes' if live else 'no'})")


if __name__ == "__main__":
    run(sys.argv[1], sys.argv[2])
