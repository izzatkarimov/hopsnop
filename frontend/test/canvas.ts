import { fireEvent } from "@testing-library/react";
import { vi } from "vitest";

/* jsdom has no canvas and loads no pictures: just enough to see what would be drawn. */

export type Drawing = { source: CanvasImageSource; args: number[]; width: number; height: number };

type FakeCanvasOptions = {
  /** What a canvas gives back for a pixel; by default what was drawn. */
  pixel?: (drawn: number[]) => number[];
  blob?: Blob | null;
};

export function fakeCanvas({ pixel = (drawn) => drawn, blob }: FakeCanvasOptions = {}) {
  const drawings: Drawing[] = [];
  const types: (string | undefined)[] = [];

  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockImplementation(function (
    this: HTMLCanvasElement,
  ) {
    let drawn = [0, 0, 0, 0];
    return {
      set fillStyle(color: string) {
        drawn = [...(color.match(/\d+/g) ?? []).map(Number), 255];
      },
      fillRect() {},
      getImageData: (x: number, y: number, width: number, height: number) => ({
        data: Uint8ClampedArray.from(Array.from({ length: width * height }, () => pixel(drawn)).flat()),
      }),
      drawImage: (source: CanvasImageSource, ...args: number[]) => {
        drawings.push({ source, args, width: this.width, height: this.height });
      },
    } as unknown as CanvasRenderingContext2D;
  } as unknown as typeof HTMLCanvasElement.prototype.getContext);

  vi.spyOn(HTMLCanvasElement.prototype, "toBlob").mockImplementation((callback, type) => {
    types.push(type);
    callback(blob === undefined ? new Blob(["cropped"], { type }) : blob);
  });

  return { drawings, types };
}

export function setPictureSize(image: HTMLElement, width: number, height: number) {
  Object.defineProperty(image, "naturalWidth", { configurable: true, value: width });
  Object.defineProperty(image, "naturalHeight", { configurable: true, value: height });
}

export function loadPicture(image: HTMLElement, width: number, height: number) {
  setPictureSize(image, width, height);
  fireEvent.load(image);
}
