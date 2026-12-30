// First run: each step waits for the player to do the thing, then moves on by itself.

import type { Game, Station } from '../game/sim';
import { getFlag, setFlag } from '../storage';
import { $ } from './modal';

interface Step {
  text: string;
  done?(g: Game): boolean;
  /** A move to demonstrate on the map. */
  hint?(g: Game): [Station, Station] | null;
}

const loose = (g: Game) => g.stations.find((s) => !g.lines.some((l) => l.stations.includes(s)));

const STEPS: Step[] = [
  {
    text: 'Drag from one station to another to lay your first line. A train comes with it.',
    done: (g) => g.lines.length > 0,
    hint: (g) => [g.stations[0], g.stations[1]],
  },
  {
    text: 'Passengers show the shape they want to reach. Drag the ⊤ at a line’s end to add the third station.',
    done: (g) => g.lines.some((l) => l.stations.length > 2) || (g.stations.length > 2 && !loose(g)),
    hint: (g) => {
      const l = g.lines[0];
      const s = loose(g);
      return l && s ? [l.stations[l.stations.length - 1], s] : null;
    },
  },
  { text: 'Now watch. Your train picks people up and drops them off by itself.', done: (g) => g.score >= 2 },
  { text: 'New stations keep appearing. Connect each one, and use more lines when one gets busy.', done: (g) => g.stations.length > 4 && !loose(g) },
  { text: 'A ring means a station is overcrowded. If it fills, the run ends. Space pauses, and you can build while paused.' },
];

let i = -1;
let relayout = () => {};

export function startTutorial(layout: () => void) {
  relayout = layout;
  i = getFlag('tips-done') ? -1 : 0;
  render();
}

export function hideTutorial() {
  i = -1;
  render();
}

function render() {
  const el = $('tips');
  el.classList.toggle('hidden', i < 0);
  if (i < 0) return;
  const last = i === STEPS.length - 1;
  el.innerHTML = `<div class="tip-step">${i + 1}/${STEPS.length}</div><div class="tip-text">${STEPS[i].text}</div><button class="tip-next">${last ? 'Got it' : 'Skip'}</button>`;
  el.querySelector('.tip-next')!.addEventListener('click', finish);
}

function finish() {
  setFlag('tips-done');
  hideTutorial();
  relayout();
}

/** Call every frame: advances when a step is done, and returns a move to demonstrate. */
export function tutorialHint(g: Game): [Station, Station] | null {
  if (i < 0) return null;
  if (STEPS[i].done?.(g)) {
    i++;
    render();
    relayout();
  }
  return STEPS[i].hint?.(g) ?? null;
}
