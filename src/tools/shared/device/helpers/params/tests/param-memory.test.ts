// Copyright (C) Producer Pal contributors
// SPDX-License-Identifier: MIT

import { describe, expect, it } from "vitest";
import { registerMockObject } from "#src/test/mocks/mock-registry.ts";
import { children } from "#src/test/mocks/mock-live-api.ts";
import { livePath } from "#src/shared/live-api-path-builders.ts";
import {
  MAX_REMEMBERED_PARAMS,
  changedBeforeWriteDetail,
  changedSinceDetail,
  forgetParamValues,
  hasRememberedValue,
  lastSetIfChanged,
  rememberParamValue,
} from "../param-memory.ts";

describe("param memory", () => {
  it("returns the remembered value once the current one differs", () => {
    registerMockObject("7", {});
    rememberParamValue("7", "Gain", -3);

    expect(lastSetIfChanged("7", "Gain", -3)).toBeUndefined();
    expect(lastSetIfChanged("7", "Gain", -1.5)).toBe(-3);
  });

  it("reads nothing from Live while the values match", () => {
    const param = registerMockObject("7", {});

    rememberParamValue("7", "Gain", -3);
    lastSetIfChanged("7", "Gain", -3);

    expect(param.get).not.toHaveBeenCalled();
  });

  it("treats 'id 7' and '7' as one param", () => {
    rememberParamValue("id 7", "Gain", -3);

    expect(hasRememberedValue("7")).toBe(true);
  });

  it("says nothing when the id now carries another name", () => {
    registerMockObject("7", {});
    rememberParamValue("7", "Gain", -3);

    expect(lastSetIfChanged("7", "Frequency", 200)).toBeUndefined();
  });

  it("drops the oldest write past the cap", () => {
    for (let i = 0; i < MAX_REMEMBERED_PARAMS; i++) {
      rememberParamValue(String(i), "Gain", i);
    }

    // Written again, so it is no longer the oldest
    rememberParamValue("0", "Gain", 0);
    rememberParamValue("one-more", "Gain", 1);

    expect(hasRememberedValue("0")).toBe(true);
    expect(hasRememberedValue("1")).toBe(false);
    expect(hasRememberedValue("one-more")).toBe(true);
  });

  it("forgets one device's params and keeps the rest", () => {
    registerMockObject("dev", {
      path: livePath.track(0).device(0),
      properties: { parameters: children("7") },
    });
    rememberParamValue("7", "Gain", -3);
    rememberParamValue("8", "Gain", -3);

    forgetParamValues(LiveAPI.from(livePath.track(0).device(0)));

    expect(hasRememberedValue("7")).toBe(false);
    expect(hasRememberedValue("8")).toBe(true);
  });

  it("words a value with its unit, except a pan position or a label", () => {
    expect(changedSinceDetail(-3, "dB")).toBe(
      "differs from the -3 dB Producer Pal last set",
    );
    expect(changedSinceDetail(-0.5, "pan")).toBe(
      "differs from the -0.5 Producer Pal last set",
    );
    expect(changedBeforeWriteDetail("Auto", 100, "ms")).toBe(
      "was Auto before this write, not the 100 ms Producer Pal last set",
    );
  });
});
