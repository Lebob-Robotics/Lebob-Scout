import { simulate, type SimInput } from "./sim";

self.onmessage = (e: MessageEvent<SimInput>) => {
  const t0 = performance.now();
  const out = simulate(e.data);
  out.ms = Math.round(performance.now() - t0);
  self.postMessage(out);
};
