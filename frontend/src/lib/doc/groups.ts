// Groups, see `document-model.md § Groups`. They are flat, their members are next to each other in
// `items`, and there is no group of one.

import type { DesignDoc, Item } from './types.ts';

/** Gives the items one new group, and moves them together to the place of the front one. */
export function group(doc: DesignDoc, ids: readonly string[]): DesignDoc {
  const wanted = new Set(ids);
  const members = doc.items.filter((item) => wanted.has(item.id));
  if (members.length < 2 || wholeGroup(doc, ids) !== null) return doc;
  const groupId = crypto.randomUUID();
  const front = doc.items.indexOf(members.at(-1)!);
  const below = doc.items.slice(0, front).filter((item) => !wanted.has(item.id)).length;
  const rest = doc.items.filter((item) => !wanted.has(item.id));
  const grouped = members.map((item): Item => ({ ...item, groupId }));
  return { ...doc, items: tidyGroups(rest.toSpliced(below, 0, ...grouped)) };
}

export function ungroup(doc: DesignDoc, groupId: string): DesignDoc {
  if (!doc.items.some((item) => item.groupId === groupId)) return doc;
  const items = doc.items.map((item): Item =>
    item.groupId === groupId ? { ...item, groupId: null } : item
  );
  return { ...doc, items };
}

/** Ungroups every group that any of the items is in. */
export function ungroupItems(doc: DesignDoc, ids: readonly string[]): DesignDoc {
  return [...groupsOf(doc, ids)].reduce(ungroup, doc);
}

export function groupsOf(doc: DesignDoc, ids: readonly string[]): Set<string> {
  const wanted = new Set(ids);
  return new Set(
    doc.items.flatMap((item) => (wanted.has(item.id) && item.groupId !== null ? item.groupId : []))
  );
}

/** The ids, and after them those of the other members of their groups. */
export function withGroups(doc: DesignDoc, ids: readonly string[]): string[] {
  const groups = groupsOf(doc, ids);
  const all = new Set(ids);
  for (const item of doc.items) {
    if (item.groupId !== null && groups.has(item.groupId)) all.add(item.id);
  }
  return [...all];
}

/** The group, if the ids are exactly its members. */
export function wholeGroup(doc: DesignDoc, ids: readonly string[]): string | null {
  const [groupId, ...others] = groupsOf(doc, ids);
  if (groupId === undefined || others.length > 0) return null;
  const members = doc.items.filter((item) => item.groupId === groupId);
  const wanted = new Set(ids);
  const found = doc.items.filter((item) => wanted.has(item.id));
  return members.length === found.length && members.every((item) => wanted.has(item.id))
    ? groupId
    : null;
}

/** The group, if the ids are some of its members and nothing else: the user has gone into it. */
export function enteredGroup(doc: DesignDoc, ids: readonly string[]): string | null {
  const wanted = new Set(ids);
  const items = doc.items.filter((item) => wanted.has(item.id));
  const groupId = items[0]?.groupId ?? null;
  if (groupId === null || items.some((item) => item.groupId !== groupId)) return null;
  return doc.items.filter((item) => item.groupId === groupId).length > items.length
    ? groupId
    : null;
}

/** The items as they stack: each group together, and every other item alone. */
export function unitsOf(items: readonly Item[]): Item[][] {
  const units: Item[][] = [];
  for (const item of items) {
    const last = units.at(-1);
    if (last && item.groupId !== null && last[0]!.groupId === item.groupId) last.push(item);
    else units.push([item]);
  }
  return units;
}

/** Takes the group from a member that is the only one left. */
export function dissolveSingles(items: Item[]): Item[] {
  const counts = new Map<string | null, number>();
  for (const { groupId } of items) counts.set(groupId, (counts.get(groupId) ?? 0) + 1);
  const isSingle = ({ groupId }: Item) => groupId !== null && counts.get(groupId) === 1;
  return items.some(isSingle)
    ? items.map((item) => (isSingle(item) ? { ...item, groupId: null } : item))
    : items;
}

/**
 * For an edit that moves or takes items by its own rules: brings the members of each group together
 * again, at the place of the front one, and dissolves groups of one.
 */
export function tidyGroups(items: Item[]): Item[] {
  const members = Map.groupBy(items, (item) => item.groupId);
  const tidy = items.flatMap((item) => {
    if (item.groupId === null) return [item];
    const all = members.get(item.groupId)!;
    return item === all.at(-1) ? all : [];
  });
  return dissolveSingles(tidy.every((item, i) => item === items[i]) ? items : tidy);
}
