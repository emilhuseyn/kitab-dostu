// Read-aloud in three steps: the browser's own Azerbaijani voice (Edge; nothing leaves the device), then a
// pre-made clip for the sample pages, then Gemini speech through /api/speak (Chrome and most phones have no
// Azerbaijani voice). Also photo shrinking before upload.

export function azVoice(): SpeechSynthesisVoice | null {
  if (!("speechSynthesis" in window)) return null;
  const voices = window.speechSynthesis.getVoices();
  return voices.find((v) => v.lang.toLowerCase().startsWith("az")) ?? null;
}

let player: HTMLAudioElement | null = null;
const clips = new Map<string, string>(); // text hash -> object URL, for this visit

export async function textKey(text: string): Promise<string> {
  const buf = await crypto.subtle.digest("SHA-1", new TextEncoder().encode(text.trim()));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

function play(url: string): void {
  player?.pause();
  player = new Audio(url);
  void player.play();
}

export async function speak(text: string, rate = 0.9): Promise<"device" | "clip" | "cloud" | "failed"> {
  stopSpeaking();
  const voice = azVoice();
  if (voice) {
    const u = new SpeechSynthesisUtterance(text);
    u.voice = voice;
    u.lang = voice.lang;
    u.rate = rate;
    window.speechSynthesis.speak(u);
    return "device";
  }
  const key = await textKey(text);
  const cached = clips.get(key);
  if (cached) {
    play(cached);
    return "clip";
  }
  try {
    const r = await fetch(`/audio/${key}.mp3`);
    if (r.ok && (r.headers.get("content-type") ?? "").includes("audio")) {
      const url = URL.createObjectURL(await r.blob());
      clips.set(key, url);
      play(url);
      return "clip";
    }
  } catch {
    // no pre-made clip; ask the server
  }
  try {
    const r = await fetch("/api/speak", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ text }) });
    if (!r.ok) return "failed";
    const { mimeType, data } = (await r.json()) as { mimeType: string; data: string };
    const bytes = Uint8Array.from(atob(data), (c) => c.charCodeAt(0));
    const url = URL.createObjectURL(new Blob([bytes], { type: mimeType }));
    clips.set(key, url);
    play(url);
    return "cloud";
  } catch {
    return "failed";
  }
}

export function stopSpeaking(): void {
  if ("speechSynthesis" in window) window.speechSynthesis.cancel();
  player?.pause();
}

// Phone photos are 3-12 MB; 1600 px on the long side keeps print readable and the upload under 1 MB.
export async function shrinkPhoto(file: File, maxSide = 1600): Promise<{ mimeType: string; data: string; preview: string }> {
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, maxSide / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  canvas.getContext("2d")!.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  const preview = canvas.toDataURL("image/jpeg", 0.85);
  return { mimeType: "image/jpeg", data: preview.slice(preview.indexOf(",") + 1), preview };
}
