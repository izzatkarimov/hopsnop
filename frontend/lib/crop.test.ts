import { describe, expect, it, vi } from "vitest";
import { fakeCanvas, setPictureSize } from "@/test/canvas";
import { CanvasBlockedError, cropPicture, cropSide, initialCrop, moveCrop, zoomCrop } from "./crop";

const landscape = { width: 2000, height: 1000 };
const portrait = { width: 600, height: 1800 };

function picture(width: number, height: number): HTMLImageElement {
  const image = document.createElement("img");
  setPictureSize(image, width, height);
  return image;
}

describe("the crop's geometry", () => {
  it.each([
    ["a landscape picture", landscape, { x: 1000, y: 500, zoom: 1 }, 1000],
    ["a portrait picture", portrait, { x: 300, y: 900, zoom: 1 }, 600],
  ])("starts as the largest square in the middle of %s", (_, size, crop, side) => {
    expect(initialCrop(size)).toEqual(crop);
    expect(cropSide(size, 1)).toBe(side);
  });

  it("moves the square the other way from the picture", () => {
    expect(moveCrop(landscape, initialCrop(landscape), 100, 0)).toEqual({ x: 900, y: 500, zoom: 1 });
  });

  it("never leaves the picture, however far it is moved", () => {
    const crop = initialCrop(landscape);
    expect(moveCrop(landscape, crop, 5000, 5000)).toEqual({ x: 500, y: 500, zoom: 1 });
    expect(moveCrop(landscape, crop, -5000, -5000)).toEqual({ x: 1500, y: 500, zoom: 1 });
  });

  it("zooms around its middle, between 1 and 3", () => {
    const crop = { x: 700, y: 500, zoom: 1 };
    expect(zoomCrop(landscape, crop, 2)).toEqual({ x: 700, y: 500, zoom: 2 });
    expect(zoomCrop(landscape, crop, 9)).toEqual({ x: 700, y: 500, zoom: 3 });
    expect(zoomCrop(landscape, crop, 0.2)).toEqual({ x: 700, y: 500, zoom: 1 });
  });

  it("comes back inside the picture when zoomed out near an edge", () => {
    expect(zoomCrop(landscape, { x: 1800, y: 200, zoom: 3 }, 1)).toEqual({ x: 1500, y: 500, zoom: 1 });
  });
});

describe("cropPicture", () => {
  it("draws exactly the chosen square, at most 800 pixels a side", async () => {
    const { drawings } = fakeCanvas();
    const image = picture(2000, 1000);

    await cropPicture(image, { x: 700, y: 500, zoom: 1 }, "image/jpeg");

    expect(drawings).toEqual([
      { source: image, args: [200, 0, 1000, 1000, 0, 0, 800, 800], width: 800, height: 800 },
    ]);
  });

  it("never enlarges a small picture", async () => {
    const { drawings } = fakeCanvas();

    await cropPicture(picture(300, 200), { x: 150, y: 100, zoom: 2 }, "image/png");

    expect(drawings[0].args).toEqual([100, 50, 100, 100, 0, 0, 100, 100]);
  });

  it.each([
    ["image/jpeg", "image/jpeg"],
    ["image/png", "image/png"],
    ["image/webp", "image/png"],
    ["", "image/png"],
  ])("turns %j into %s", async (source, type) => {
    const { types } = fakeCanvas();

    const blob = await cropPicture(picture(900, 900), { x: 450, y: 450, zoom: 1 }, source);

    expect(types).toEqual([type]);
    expect(blob.type).toBe(type);
  });

  it("accepts a canvas with a little noise", async () => {
    fakeCanvas({ pixel: (drawn) => drawn.map((value) => Math.max(0, value - 2)) });

    await expect(
      cropPicture(picture(900, 900), { x: 450, y: 450, zoom: 1 }, "image/png"),
    ).resolves.toBeInstanceOf(Blob);
  });

  it.each([
    ["white", () => [255, 255, 255, 255]],
    ["noise", () => [140, 12, 77, 255]],
    ["nothing", () => [0, 0, 0, 0]],
  ])("refuses a canvas that gives back %s, and draws no picture", async (_, pixel) => {
    const { drawings } = fakeCanvas({ pixel });

    await expect(
      cropPicture(picture(900, 900), { x: 450, y: 450, zoom: 1 }, "image/png"),
    ).rejects.toBeInstanceOf(CanvasBlockedError);
    expect(drawings).toEqual([]);
  });

  it("refuses a browser without a canvas context", async () => {
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null);

    await expect(
      cropPicture(picture(900, 900), { x: 450, y: 450, zoom: 1 }, "image/png"),
    ).rejects.toBeInstanceOf(CanvasBlockedError);
  });

  it("fails when the canvas gives no file", async () => {
    fakeCanvas({ blob: null });

    await expect(
      cropPicture(picture(900, 900), { x: 450, y: 450, zoom: 1 }, "image/png"),
    ).rejects.toThrow();
  });
});
