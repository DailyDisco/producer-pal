// Copyright (C) Producer Pal contributors
// SPDX-License-Identifier: MIT

// The values Producer Pal's writes left on device parameters and track mixer
// controls, so a later read or write can say one has changed since. It can't
// tell who changed it: a hand edit, undo, a clip envelope and so on all look
// alike.
//
// Kept in module state, so it goes when the device reloads, which opening
// another Set does. Only ids and published values: never a LiveAPI object.

import { owningTrackFollowsArrangement } from "#src/tools/shared/arrangement/tracks/follows-arrangement.ts";

/** Caps the memory in a long session; the oldest write is dropped first. */
export const MAX_REMEMBERED_PARAMS = 1000;

/** A value as a read publishes it: a number or a label. */
type Published = unknown;

const remembered = new Map<string, { name: string; value: Published }>();

/**
 * Remember what a write left on a parameter.
 * @param id - The parameter's id
 * @param name - The name its reads carry, which guards against a reused id
 * @param value - The value as a read publishes it
 */
export function rememberParamValue(
  id: string,
  name: string,
  value: Published,
): void {
  const key = idKey(id);

  // Re-inserted, so the map stays in order of last write.
  remembered.delete(key);
  remembered.set(key, { name, value });

  if (remembered.size > MAX_REMEMBERED_PARAMS) {
    remembered.delete(remembered.keys().next().value as string);
  }
}

/**
 * Whether a write to this parameter is remembered. Lets a caller skip reads
 * that are only needed to compare.
 * @param id - The parameter's id
 * @returns True when there is a value to compare with
 */
export function hasRememberedValue(id: string): boolean {
  return remembered.has(idKey(id));
}

/**
 * What Producer Pal last left on a parameter that now holds something else.
 * Reads Live only when the values differ.
 *
 * Says nothing while arrangement automation is driving the parameter, or while
 * something else owns it (a rack macro): the value moving is expected there.
 * Also silent while its track plays from Session, where `automation_state`
 * can't tell whether automation moved it.
 * @param id - The parameter's id
 * @param name - The name the current read carries
 * @param current - What the current read publishes
 * @returns The remembered value, or undefined when there is nothing to say
 */
export function lastSetIfChanged(
  id: string,
  name: string,
  current: Published,
): Published {
  const held = remembered.get(idKey(id));

  if (held == null || held.name !== name || held.value === current) {
    return undefined;
  }

  const param = LiveAPI.from(id);
  const driven =
    param.getProperty("automation_state") === 1 ||
    param.getProperty("is_enabled") === 0;

  return driven || !owningTrackFollowsArrangement(param)
    ? undefined
    : held.value;
}

/**
 * Forget a device's parameters, for a write that rewrites many of them at once
 * (a preset, an A/B swap, a macro variation, a device action).
 * @param device - The device
 */
export function forgetParamValues(device: LiveAPI): void {
  if (remembered.size === 0) {
    return;
  }

  for (const id of device.getChildIds("parameters")) {
    remembered.delete(idKey(id));
  }
}

/** Forget everything (tests). */
export function resetParamMemory(): void {
  remembered.clear();
}

/**
 * The detail for a read of a value that has changed since it was written.
 * @param lastSet - What Producer Pal left
 * @param unit - The unit the read reports, if any
 * @returns The detail
 */
export function changedSinceDetail(lastSet: Published, unit?: unknown): string {
  return `differs from the ${valueText(lastSet, unit)} Producer Pal last set`;
}

/**
 * The detail for a write over a value that had changed since the last write.
 * @param found - What the parameter held before this write
 * @param lastSet - What Producer Pal had left
 * @param unit - The unit a read reports, if any
 * @returns The detail
 */
export function changedBeforeWriteDetail(
  found: Published,
  lastSet: Published,
  unit?: unknown,
): string {
  return `was ${valueText(found, unit)} before this write, not the ${valueText(lastSet, unit)} Producer Pal last set`;
}

// An id arrives bare from `id` and as "id 5" from a child list.
function idKey(id: string | number): string {
  return String(id).replace(/^id /, "");
}

function valueText(value: Published, unit: unknown): string {
  // "pan" names the -1..1 scale, not something to print after a number. A label
  // such as "Auto" among numbers takes no unit either.
  return typeof unit === "string" && unit !== "pan" && typeof value === "number"
    ? `${value} ${unit}`
    : String(value);
}
