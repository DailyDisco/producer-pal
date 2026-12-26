// Copyright (C) Producer Pal contributors
// SPDX-License-Identifier: MIT

import { beforeEach, describe, expect, it } from "vitest";
import { livePath } from "#src/shared/live-api-path-builders.ts";
import { readDevice } from "#src/tools/device/read/read-device.ts";
import {
  hasRememberedValue,
  rememberParamValue,
} from "#src/tools/shared/device/helpers/params/param-memory.ts";
import {
  type RegisteredMockObject,
  children,
  paramsOf,
  registerContinuousParam,
  registerDeviceWithParams,
  registerMockObject,
  registerSimplerDevice,
  registerVariationRack,
  updateDevice,
} from "#src/tools/device/update/tests/update-device-test-helpers.ts";

const READ_DETAIL = "differs from the -3 dB Producer Pal last set";

/**
 * Register an EQ-like gain param, -15 to 15 dB over a raw 0 to 1.
 * @returns The param mock
 */
function registerGain(): RegisteredMockObject {
  registerDeviceWithParams("gain");

  registerMockObject("track-0", {
    path: livePath.track(0),
    properties: { playing_slot_index: -1 },
  });

  // Indexed, so its path names its track as a Live param's does.
  return registerContinuousParam("gain", {
    name: "Gain",
    index: 0,
    value: 0.5,
    display: (raw: unknown) =>
      `${Math.round((Number(raw) * 30 - 15) * 10) / 10} dB`,
  });
}

/** @param value - Gain to write, in dB */
function setGain(value: number): unknown {
  return updateDevice({
    id: "dev1",
    params: [{ name: "Gain", value: `${value}` }],
  });
}

/**
 * @param include - What to read
 * @returns The device's params
 */
async function readParams(
  include = "param-values",
): Promise<Record<string, unknown>[]> {
  const result = (await readDevice({
    path: "t0/d0",
    include: [include],
  })) as Record<string, unknown>;

  return result.parameters as Record<string, unknown>[];
}

/** @returns The first param of a read with values */
async function readGain(): Promise<Record<string, unknown>> {
  const [gain] = await readParams();

  return gain!;
}

describe("a param changed since Producer Pal set it", () => {
  let gain: RegisteredMockObject;

  beforeEach(() => {
    gain = registerGain();
  });

  it("says so on a read, with both values", async () => {
    setGain(-3);
    gain.properties.value = 0.45;

    expect(await readGain()).toStrictEqual(
      expect.objectContaining({
        value: -1.5,
        unit: "dB",
        detail: READ_DETAIL,
      }),
    );
  });

  it("keeps saying so until the value is written again", async () => {
    setGain(-3);
    gain.properties.value = 0.45;
    await readGain();

    const second = await readGain();

    expect(second.detail).toBe(READ_DETAIL);
  });

  it("says nothing while the value holds", async () => {
    setGain(-3);

    expect(await readGain()).not.toHaveProperty("detail");
  });

  it("says nothing about a param it never wrote", async () => {
    gain.properties.value = 0.45;

    expect(await readGain()).not.toHaveProperty("detail");
  });

  it("says nothing on a read without values", async () => {
    setGain(-3);
    gain.properties.value = 0.45;

    const parameters = await readParams("params");

    expect(parameters).toStrictEqual([{ id: "gain", name: "Gain" }]);
  });

  it("says nothing while arrangement automation drives the param", async () => {
    setGain(-3);
    gain.properties.value = 0.45;
    gain.properties.automation_state = 1;

    expect(await readGain()).not.toHaveProperty("detail");
  });

  it("says so once the automation is overridden", async () => {
    setGain(-3);
    gain.properties.value = 0.45;
    gain.properties.automation_state = 2;

    const second = await readGain();

    expect(second.detail).toBe(READ_DETAIL);
  });

  it("says nothing once a macro owns the param", async () => {
    setGain(-3);
    gain.properties.value = 0.45;
    gain.properties.is_enabled = 0;

    expect(await readGain()).not.toHaveProperty("detail");
  });

  it("says what the write found, then nothing on the next", async () => {
    setGain(-3);
    gain.properties.value = 0.45;

    expect(paramsOf(setGain(-4.5))[0]).toStrictEqual(
      expect.objectContaining({
        id: "gain",
        detail:
          "was -1.5 dB before this write, not the -3 dB Producer Pal last set",
      }),
    );
    expect(paramsOf(setGain(-6))[0]).toStrictEqual({
      id: "gain",
      name: "Gain",
    });
    expect(await readGain()).not.toHaveProperty("detail");
  });

  it("says nothing while its track plays from Session", async () => {
    setGain(-3);
    gain.properties.value = 0.45;
    registerMockObject("track-0", {
      path: livePath.track(0),
      properties: { playing_slot_index: 0 },
    });

    // Session clips read the same as a hand edit here: automation_state 0.
    expect(await readGain()).not.toHaveProperty("detail");
    expect(paramsOf(setGain(-4.5))[0]).toStrictEqual({
      id: "gain",
      name: "Gain",
    });
  });

  it("forgets the device on an A/B swap", async () => {
    registerMockObject("dev1", {
      properties: { can_compare_ab: 1, parameters: children("gain") },
    });
    setGain(-3);

    updateDevice({ id: "dev1", abCompare: "b" });
    gain.properties.value = 0.45;

    expect(await readGain()).not.toHaveProperty("detail");
  });
});

describe("writes that can move many params", () => {
  it("keeps the memory on an A/B save, which moves nothing", async () => {
    const mock = registerGain();

    registerMockObject("dev1", {
      properties: { can_compare_ab: 1, parameters: children("gain") },
    });
    setGain(-3);
    updateDevice({ id: "dev1", abCompare: "save" });
    mock.properties.value = 0.45;

    const gain = await readGain();

    expect(gain.detail).toBe(READ_DETAIL);
  });

  it("forgets the device on a sample write", async () => {
    const gain = registerContinuousParam("gain", {
      name: "Gain",
      value: 0.5,
    });

    const simpler = registerSimplerDevice("gain");

    registerMockObject("kick-sample", {
      type: "Sample",
      properties: { file_path: "/Library/kick.aif" },
    });
    simpler.properties.sample = children("kick-sample");
    updateDevice({
      id: "simpler-1",
      params: [{ name: "Gain", value: "80" }],
    });
    updateDevice({
      id: "simpler-1",
      params: [{ name: "sample", value: "/Library/kick.aif" }],
      force: true,
    });
    gain.properties.value = 0.1;

    const [read] = await readParams();

    expect(JSON.stringify(read)).not.toContain("Producer Pal");
  });
});

describe("a macro variation recall", () => {
  it("forgets the rack's params, so the recall isn't reported", async () => {
    const macro = registerContinuousParam("macro-1", { name: "Macro 1" });

    registerVariationRack(macro);
    updateDevice({ id: "rack", params: [{ name: "Macro 1", value: "20" }] });

    updateDevice({
      id: "rack",
      macroVariation: "load",
      macroVariationIndex: 0,
    });

    const parameters = await readParams();

    expect(JSON.stringify(parameters)).not.toContain("Producer Pal");
  });
});

describe("memory is only dropped by a write that lands", () => {
  let simpler: RegisteredMockObject;

  beforeEach(() => {
    registerContinuousParam("gain", { name: "Gain" });
    simpler = registerSimplerDevice("gain");
    registerMockObject("kick-sample", {
      type: "Sample",
      properties: { file_path: "/Library/kick.aif" },
    });
    simpler.properties.sample = children("kick-sample");
    rememberParamValue("gain", "Gain", 80);
  });

  /** @param value - Sample path to write */
  const setSample = (value: string): unknown =>
    updateDevice({
      id: "simpler-1",
      params: [{ name: "sample", value }],
      force: true,
    });

  it("keeps it when the sample path is refused", () => {
    expect(() => setSample("kick.aif")).toThrow("absolute");

    expect(hasRememberedValue("gain")).toBe(true);
  });

  it("keeps it when Live ignores the sample", () => {
    expect(() => setSample("/Library/missing.aif")).toThrow("is still there");

    expect(hasRememberedValue("gain")).toBe(true);
  });

  it("drops it when the failed load emptied the Simpler", () => {
    simpler.call.mockImplementation(() => {
      simpler.properties.sample = [];
    });

    setSample("/Library/missing.aif");

    expect(hasRememberedValue("gain")).toBe(false);
  });

  it("keeps it when A/B compare isn't available", () => {
    expect(() => updateDevice({ id: "simpler-1", abCompare: "b" })).toThrow(
      "A/B Compare is not available",
    );

    expect(hasRememberedValue("gain")).toBe(true);
  });

  it("keeps it when a macro variation is asked of a non-rack", () => {
    expect(() =>
      updateDevice({ id: "simpler-1", macroVariation: "randomize" }),
    ).toThrow("macroVariation");

    expect(hasRememberedValue("gain")).toBe(true);
  });

  it("keeps it when the action is refused", () => {
    expect(() => updateDevice({ id: "simpler-1", actions: ["nope"] })).toThrow(
      "unknown action",
    );

    expect(hasRememberedValue("gain")).toBe(true);
  });

  it("drops it when an action runs", () => {
    updateDevice({ id: "simpler-1", actions: ["reverse"] });

    expect(hasRememberedValue("gain")).toBe(false);
  });
});
