import { audio } from '../audio';

export const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;

export const modal = { open: false };
let returnTo: Element | null = null;

export function openModal(html: string, wide = false) {
  clearToast();
  if (!modal.open) returnTo = document.activeElement;
  $('modal-card').innerHTML = html;
  $('modal-card').classList.toggle('wide', wide);
  $('modal').classList.remove('hidden');
  modal.open = true;
  $('modal-card').scrollTop = 0;
  $('modal-card').focus();
}

export function closeModal() {
  $('modal').classList.add('hidden');
  if (modal.open && returnTo instanceof HTMLElement && returnTo.isConnected) returnTo.focus();
  modal.open = false;
}

let toastTimer = 0;
/** Old messages must not sit on top of a new screen. */
export const clearToast = () => ($('toast').className = '');
export function toast(msg: string, warn = false) {
  const el = $('toast');
  el.textContent = msg;
  el.className = `show ${warn ? 'warn' : ''}`;
  if (warn) audio.warn();
  clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => (el.className = ''), 3200);
}

/** Wire up buttons in the open dialog by data attribute: onEach('up', (value) => …). */
export function onEach(name: string, run: (value: string, el: HTMLButtonElement) => void) {
  $('modal-card')
    .querySelectorAll<HTMLButtonElement>(`[data-${name}]`)
    .forEach((b) => b.addEventListener('click', () => run(b.dataset[name]!, b)));
}
