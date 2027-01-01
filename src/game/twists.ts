// Everything that makes one city, week or run different from another.
// Data and wording only; the simulation in sim.ts applies the effects.

import type { Shape } from './sim';

// ---- City events: one a week, announced a day ahead ---------------------------

export type EventKind = 'stadium' | 'rain' | 'festival' | 'closure' | 'powercut';

export interface CityEvent {
  kind: EventKind;
  phase: 'planned' | 'soon' | 'on';
  at: number;
  until: number;
  /** Random pick made when planned, used once the target is known. */
  roll: number;
  station: number | null;
  shape: Shape | null;
  slot: number | null;
}

export const EVENTS: Record<EventKind, { name: string; soon: string; on: string }> = {
  stadium: { name: 'Stadium match', soon: 'Crowds will pour out of the marked station.', on: 'Crowds are pouring out of the marked station.' },
  rain: { name: 'Heavy rain', soon: 'Every train will run slower.', on: 'Every train is running slower.' },
  festival: { name: 'Festival', soon: 'Most people will head for one kind of station.', on: 'Most people are heading for one kind of station.' },
  closure: { name: 'Station closed', soon: 'Trains will pass through the marked station.', on: 'Trains are passing through the marked station.' },
  powercut: { name: 'Power cut', soon: 'One line will lose power.', on: 'One line has lost power.' },
};

// ---- Signature city rules ------------------------------------------------------

export type RuleId = 'nights' | 'cafes' | 'express' | 'crush' | 'monsoon' | 'heat' | 'ferries' | 'vertical' | 'hills' | 'wall' | 'tides' | 'canals' | 'commute' | 'carnival' | 'boom' | 'skyrail' | 'showers' | 'danfo';

export const CITY_RULES: Record<RuleId, { name: string; desc: string }> = {
  nights: { name: 'Night service', desc: 'Weekends are busier, but trains run faster.' },
  cafes: { name: 'No hurry', desc: 'Stations hold 2 more people, but boarding is slow.' },
  express: { name: 'Express tracks', desc: 'Start with an express train. Expresses run even faster here.' },
  crush: { name: 'Crush hour', desc: 'Weekday middays are packed. Trains run a little faster all week.' },
  monsoon: { name: 'Monsoon', desc: 'From Wednesday to Friday every second week, trains crawl across water.' },
  heat: { name: 'Midday heat', desc: 'Crowded stations fail faster at midday, and slower at night.' },
  ferries: { name: 'Ferries', desc: 'Cross water as often as you like, at half speed.' },
  vertical: { name: 'Vertical city', desc: 'Stations hold 3 more people, but more people travel.' },
  hills: { name: 'Hills', desc: 'Trains climb north slowly and roll south quickly.' },
  wall: { name: 'Divided city', desc: 'Crossing the wall uses up a bridge until it falls in week 4.' },
  tides: { name: 'High tide', desc: 'Every afternoon the tide comes in, and trains crawl across the water.' },
  canals: { name: 'Canal rings', desc: 'Bridges come three at a time, but every crossing slows trains a little.' },
  commute: { name: 'Commuter tides', desc: 'Mornings, everyone heads for the squares. Evenings, everyone heads home.' },
  carnival: { name: 'Carnival', desc: 'Every other week a three-day festival takes over the city.' },
  skyrail: { name: 'Skyrail', desc: 'Monorails run straight through buildings: three extra crossings, but no line can have more than 8 stops.' },
  showers: { name: 'Afternoon showers', desc: 'A tropical downpour slows every train each afternoon.' },
  danfo: { name: 'Danfo city', desc: 'Start with two minibuses, and get another one every week.' },
  boom: { name: 'Boomtown', desc: 'New stations arrive half as fast again, and two locomotives come each week.' },
};

/** Week index in which Berlin's wall comes down. */
export const WALL_FALLS = 3;

// ---- Weekly twists -------------------------------------------------------------

export type Mutator = 'express' | 'twolines' | 'rush' | 'long' | 'storms';

export const MUTATORS: Record<Mutator, { name: string; desc: string }> = {
  express: { name: 'All express', desc: 'Every train is an express, but the city is busier.' },
  twolines: { name: 'Two lines only', desc: 'You never get a third line. You start with extra trains and carriages.' },
  rush: { name: 'Endless rush hour', desc: 'A third more passengers, and two new trains each week.' },
  long: { name: 'Long trains', desc: 'Every train comes with a carriage, but runs slower.' },
  storms: { name: 'Storm season', desc: 'Heavy rain every week, for three days at a time.' },
};
export const MUTATOR_IDS = Object.keys(MUTATORS) as Mutator[];
