// Copyright (C) Producer Pal contributors
// SPDX-License-Identifier: MIT

import { beforeEach, describe, expect, it } from "vitest";
import "#src/live-api-adapter/live-api-extensions.ts";
import { livePath } from "#src/shared/live-api-path-builders.ts";
import { children } from "#src/test/mocks/mock-live-api.ts";
import {
  type RegisteredMockObject,
  registerMockObject,
} from "#src/test/mocks/mock-registry.ts";
import { readOneTrack } from "#src/tools/track/read/read-track.ts";
import { updateTrack } from "../../update-track.ts";
import { registerReturnTracks } from "../sends/send-return-fixtures.ts";

describe("a mixer value changed since Producer Pal set it", () => {
  let track: RegisteredMockObject;
  let volume: RegisteredMockObject;
  let panning: RegisteredMockObject;
  let send: RegisteredMockObject;

  beforeEach(() => {
    const mixer = livePath.track(0).mixerDevice();

    track = registerMockObject("123", {
      path: livePath.track(0),
      properties: { playing_slot_index: -1 },
    });
    registerMockObject("mixer_1", {
      path: mixer,
      properties: { sends: children("send_1") },
    });
    volume = registerMockObject("volume_1", { path: `${mixer} volume` });
    panning = registerMockObject("panning_1", { path: `${mixer} panning` });
    send = registerMockObject("send_1", { path: `${mixer} sends 0` });
    registerReturnTracks("A-Reverb");

    updateTrack({
      id: "123",
      gainDb: -3,
      pan: 0,
      sends: [{ return: "A", gainDb: -12 }],
    });
  });

  const read = (): Record<string, unknown> =>
    readOneTrack({ trackIndex: 0, include: ["mixer"] });

  it("says nothing while the values hold", () => {
    const result = read();

    expect(result).not.toHaveProperty("detail");
    expect(JSON.stringify(result.sends)).not.toContain("Producer Pal");
  });

  it("says so on a read of the track and of the send", () => {
    volume.properties.display_value = -6;
    panning.properties.value = 0.5;
    send.properties.display_value = -20;

    const result = read();

    expect(result.detail).toBe(
      "gainDb differs from the -3 Producer Pal last set; " +
        "pan differs from the 0 Producer Pal last set",
    );
    expect(result.sends).toStrictEqual([
      expect.objectContaining({
        gainDb: -20,
        detail: "gainDb differs from the -12 Producer Pal last set",
      }),
    ]);
  });

  it("says nothing while the track plays from Session", () => {
    volume.properties.display_value = -6;
    send.properties.display_value = -20;
    track.properties.playing_slot_index = 0;

    const result = read();

    expect(result.detail).toBe(
      "arrangement automation unknown while the track plays from Session",
    );
    expect(JSON.stringify(result.sends)).not.toContain("Producer Pal");

    const written = updateTrack({
      id: "123",
      gainDb: -4,
      sends: [{ return: "A", gainDb: -10 }],
    });

    expect(JSON.stringify(written)).not.toContain("Producer Pal");
  });

  it("keeps the note beside a send count mismatch", () => {
    volume.properties.display_value = -6;
    registerReturnTracks("A-Reverb", "B-Delay");

    expect(read().detail).toBe(
      "gainDb differs from the -3 Producer Pal last set; " +
        "send count (1) doesn't match return track count (2)",
    );
  });

  it("says what a write found, then nothing on the next", () => {
    volume.properties.display_value = -6;
    send.properties.display_value = -20;

    const result = updateTrack({
      id: "123",
      gainDb: -4,
      sends: [{ return: "A", gainDb: -10 }],
    }) as unknown as { detail: string; sends: Array<{ detail?: string }> };

    expect(result.detail).toBe(
      "gainDb was -6 before this write, not the -3 Producer Pal last set",
    );
    expect(result.sends[0]!.detail).toBe(
      "gainDb was -20 before this write, not the -12 Producer Pal last set",
    );
    expect(updateTrack({ id: "123", gainDb: -5 })).not.toHaveProperty("detail");
    expect(read()).not.toHaveProperty("detail");
  });
});
