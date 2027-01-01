// Dialogs opened from the main menu: puzzles, settings and achievements.

import { CITIES, type CityDef } from '../game/cities';
import { MEDALS, SKINS, achieved, ACHIEVEMENTS, cityMedal, medalCount, nextTarget } from '../progress';
import { PUZZLES, puzzleMedal } from '../game/puzzles';
import type { Skin } from '../game/render';
import { THEMES, type ThemeId } from '../game/themes';
import { type Settings, getSettings, getSolved, saveSettings } from '../storage';
import { $, closeModal, onEach, openModal } from './modal';

export const medalDot = (medal: string) => (medal ? `<i class="medal ${medal}" role="img" aria-label="${medal} medal" title="${medal} medal"></i>` : '');
export const clock = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

export function showPuzzles(play: (city: CityDef) => void) {
  const solved = getSolved();
  openModal(
    `
    <div class="eyebrow">Puzzles</div>
    <h2>Small maps, one goal</h2>
    <p class="aside">Deliver enough passengers before the clock runs out. Plan first: puzzles start paused, and you can rebuild at any time.</p>
    <div class="cards">
      ${PUZZLES.map((c, i) => {
        const p = c.puzzle!;
        const t = solved[c.id];
        return `<button class="card" data-puzzle="${i}">
          <span class="card-top">${i + 1}. ${c.name}${t ? medalDot(puzzleMedal(p, t)) : ''}${c.difficulty > 1 ? ` <span class="dim small">${c.difficulty === 2 ? 'medium' : 'hard'}</span>` : ''}</span>
          <span class="dim small">${c.tagline}</span>
          <span class="card-foot">${t ? `Best ${clock(t)}` : `${p.goal} passengers in ${clock(p.limit)}`}</span>
        </button>`;
      }).join('')}
    </div>
    <div class="actions"><button class="primary" id="pz-close">Done</button></div>`,
    true,
  );
  onEach('puzzle', (i) => play(PUZZLES[Number(i)]));
  $('pz-close').addEventListener('click', closeModal);
}

export function showSettings(apply: (s: Settings) => void, focus = '') {
  const s = getSettings();
  const medals = medalCount();
  const choice = (group: string, id: string, name: string, desc: string, on: boolean, locked = false) =>
    `<button class="card" data-${group}="${id}" aria-pressed="${on}" ${locked ? 'disabled' : ''}><span class="card-top">${name}</span><span class="dim small">${desc}</span></button>`;
  openModal(
    `
    <div class="eyebrow">Settings</div>
    <h2>Look and feel</h2>
    <div class="section-label">Map colours</div>
    <div class="cards">${(Object.keys(THEMES) as ThemeId[]).map((id) => choice('theme', id, THEMES[id].name, THEMES[id].desc, s.theme === id)).join('')}</div>
    <div class="section-label">Trains · ${medals} medal${medals === 1 ? '' : 's'} earned</div>
    <div class="cards">${(Object.keys(SKINS) as Skin[])
      .map((id) => {
        const { name, medals: need } = SKINS[id];
        return choice('skin', id, name, medals >= need ? 'Unlocked' : `Earn ${need} city medals`, s.skin === id, medals < need);
      })
      .join('')}</div>
    <div class="section-label">Motion</div>
    <div class="cards">${choice('effects', 'toggle', s.effects ? 'Effects on' : 'Effects off', 'Delivery pops, shaking stations, rain, night and slow motion.', s.effects)}</div>
    <div class="actions"><button class="primary" id="set-close">Done</button></div>`,
    true,
  );
  const update = (next: Partial<Settings>, key: string) => {
    const all = { ...s, ...next };
    saveSettings(all);
    apply(all);
    showSettings(apply, key);
  };
  onEach('theme', (id) => update({ theme: id as ThemeId }, `[data-theme="${id}"].card`));
  onEach('skin', (id) => update({ skin: id as Skin }, `[data-skin="${id}"]`));
  onEach('effects', () => update({ effects: !s.effects }, '[data-effects]'));
  $('set-close').addEventListener('click', closeModal);
  // The dialog was rebuilt; keep the keyboard where it was.
  if (focus) $('modal-card').querySelector<HTMLElement>(focus)?.focus();
}

export function achievementsHTML() {
  const have = achieved();
  return `<div class="section-label">Achievements · ${have.length} of ${ACHIEVEMENTS.length}</div>
    <ul class="badges">${ACHIEVEMENTS.map((a) => `<li class="${have.includes(a.id) ? 'got' : ''}"><b>${a.name}</b><span>${a.desc}</span></li>`).join('')}</ul>`;
}

export function medalsHTML() {
  return `<div class="section-label">City medals, from Normal and Extreme</div>
    <ul class="badges">${CITIES.map((c) => {
      const m = cityMedal(c);
      const next = nextTarget(c);
      return `<li class="${m ? 'got' : ''}"><b>${c.name} ${medalDot(MEDALS[m])}</b><span>${next ? `${next} for ${MEDALS[m + 1]}` : 'All medals earned'}</span></li>`;
    }).join('')}</ul>`;
}
