import { newId } from "./bill";

export type Person = { id: string; name: string };

/** The most people one bill can be split between. */
export const MAX_PEOPLE = 30;

/**
 * One marker colour per person, so it is clear at a glance who had what.
 * Dark enough for white initials (4.5:1) and for use as ink on paper.
 */
export const PERSON_COLORS = ["#cc2b1d", "#1d5fc4", "#0d7747", "#ac4f00", "#b02a80", "#0b6e80", "#6b41bd", "#4f5a55"];

export function personColor(index: number) {
  return PERSON_COLORS[index % PERSON_COLORS.length];
}

export function defaultName(n: number) {
  return `Orang ${n}`;
}

export function makePeople(count: number): Person[] {
  return Array.from({ length: count }, (_, i) => ({ id: newId("p"), name: defaultName(i + 1) }));
}

/** Grow or shrink the list from the end, keeping names already typed. */
export function resizePeople(people: Person[], count: number): Person[] {
  if (count <= people.length) return people.slice(0, Math.max(1, count));
  const next = [...people];
  while (next.length < count) {
    next.push({ id: newId("p"), name: nextDefaultName(next) });
  }
  return next;
}

export function nextDefaultName(people: Person[]) {
  const taken = new Set(people.map((p) => p.name));
  let n = people.length + 1;
  while (taken.has(defaultName(n))) n += 1;
  return defaultName(n);
}

export function initial(name: string) {
  const trimmed = name.trim();
  if (/^Orang \d+$/.test(trimmed)) return trimmed.slice(6);
  return (trimmed[0] ?? "?").toUpperCase();
}
