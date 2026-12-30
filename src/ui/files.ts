import { toast } from './modal';

const byTouch = () => !!navigator.share && matchMedia('(pointer: coarse)').matches;
const cancelled = (e: unknown) => e instanceof DOMException && e.name === 'AbortError';

export async function shareText(text: string) {
  try {
    if (byTouch()) return await navigator.share({ text });
    await navigator.clipboard.writeText(text);
    toast('Copied. Paste it anywhere.');
  } catch (e) {
    if (!cancelled(e)) toast('Could not share from this browser.', true);
  }
}

/** Phones get the share sheet; everything else gets a download. */
export async function shareFile(btn: HTMLButtonElement, name: string, make: () => Promise<Blob>) {
  btn.disabled = true;
  try {
    const blob = await make();
    const file = new File([blob], name, { type: blob.type });
    if (byTouch() && navigator.canShare?.({ files: [file] })) await navigator.share({ files: [file] });
    else {
      const a = document.createElement('a');
      a.href = URL.createObjectURL(file);
      a.download = name;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 60_000);
      toast('Saved to your downloads.');
    }
  } catch (e) {
    if (!cancelled(e)) toast('Could not make that file in this browser.', true);
  }
  btn.disabled = false;
}
