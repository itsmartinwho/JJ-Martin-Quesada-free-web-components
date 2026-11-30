import { carveKing, type Arrays } from "./kingsCarve";

/* The kings' carving, off the page's thread: asked for a king, it sends him back as arrays (theirs to keep: transferred, not copied). */

const scope = self as unknown as {
  onmessage: ((e: MessageEvent<{ variant: 0 | 1; grid: number; head: [number, number][] }>) => void) | null;
  postMessage(message: unknown, transfer: Transferable[]): void;
};

const buffers = (a: Arrays) => [a.position, a.normal, a.cav, a.eye, a.sun, a.index, ...(a.bend ? [a.bend] : [])].map((x) => x.buffer);

scope.onmessage = async (e) => {
  const king = await carveKing(e.data.variant, e.data.grid, e.data.head);
  scope.postMessage(king, [...buffers(king.body), ...buffers(king.moving)]);
};
