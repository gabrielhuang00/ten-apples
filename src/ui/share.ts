/**
 * Sharing that works everywhere, or tells the truth when it can't.
 *
 * Order of attempts:
 *  1. The system share sheet (navigator.share): phones, Safari.
 *  2. Copy to clipboard: the async Clipboard API, then the older
 *     execCommand("copy") route, which some browsers allow when the newer
 *     one is denied (in-app browsers, some desktop setups).
 *  3. If both are blocked: a sheet showing the text, already selected for
 *     manual copying, plus direct links to post it.
 * Returns what actually happened so the caller never claims a copy that
 * didn't occur.
 */
export type ShareOutcome = "shared" | "copied" | "manual" | "cancelled";

export async function shareOrCopy(text: string, opts: { url?: string; preferCopy?: boolean } = {}): Promise<ShareOutcome> {
  if (!opts.preferCopy && typeof navigator.share === "function") {
    try {
      await navigator.share(opts.url ? { text, url: opts.url } : { text });
      return "shared";
    } catch (e) {
      if ((e as Error)?.name === "AbortError") return "cancelled";
      // NotAllowedError etc.: fall through to copying
    }
  }
  const full = opts.url && !text.includes(opts.url) ? `${text}\n${opts.url}` : text;
  if (await copyText(full)) return "copied";
  openManualSheet(full);
  return "manual";
}

export async function copyText(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard?.writeText) { await navigator.clipboard.writeText(text); return true; }
  } catch { /* denied: try the legacy route */ }
  try {
    const ta = document.createElement("textarea");
    ta.value = text;
    ta.setAttribute("readonly", "");
    ta.style.cssText = "position:fixed;top:0;left:0;opacity:0;pointer-events:none";
    document.body.appendChild(ta);
    ta.select();
    ta.setSelectionRange(0, text.length);
    const ok = document.execCommand("copy");
    ta.remove();
    return ok;
  } catch {
    return false;
  }
}

function openManualSheet(text: string) {
  const sheet = document.querySelector<HTMLElement>("#sharebox")!;
  const ta = sheet.querySelector<HTMLTextAreaElement>("textarea")!;
  ta.value = text;
  const enc = encodeURIComponent(text);
  sheet.querySelector<HTMLAnchorElement>("[data-x]")!.href = `https://twitter.com/intent/tweet?text=${enc}`;
  sheet.querySelector<HTMLAnchorElement>("[data-wa]")!.href = `https://wa.me/?text=${enc}`;
  sheet.hidden = false;
  ta.focus();
  ta.select();
  const status = sheet.querySelector<HTMLElement>("[data-status]")!;
  status.textContent = "Your browser blocked automatic copying. The text is selected: copy it, or post it directly.";
  sheet.querySelector<HTMLButtonElement>("[data-copy]")!.onclick = async () => {
    ta.select();
    status.textContent = (await copyText(text)) ? "Copied." : "Still blocked. Long-press or right-click the text to copy it.";
  };
  const close = () => (sheet.hidden = true);
  sheet.querySelector<HTMLButtonElement>("[data-close]")!.onclick = close;
  sheet.onclick = (e) => { if (e.target === sheet) close(); };
}
