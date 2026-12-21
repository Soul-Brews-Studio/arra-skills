// A deterministic embedder for tests: a text becomes a vector of concept counts, so words that mean the same thing
// (in Thai or English) land on the same axis. It records every call, so a test can see what was embedded and when.
const CONCEPTS: string[][] = [
  ['cpu', 'processor', 'โปรเซสเซอร์', 'ซีพียู'],
  ['transcribe', 'ถอดเสียง', 'speech'],
  ['screenshot', 'แคป', 'ภาพหน้าจอ'],
  ['kill', 'get rid', 'ฆ่า', 'orphan'],
  ['member', 'สมาชิก', 'group'],
  ['export', 'ส่งออก'],
  ['umbrella', 'brolly'],
];
export interface Call { texts: string[]; type?: string; model?: string }

export function fakeHost(opts: { models?: Record<string, { collection: string; model: string }>; failOn?: (texts: string[], type?: string) => boolean; delayMs?: number } = {}) {
  const calls: Call[] = [];
  const own = new Map<string, number>();            // a text with no concept word gets an axis of its own: unrelated texts are orthogonal
  const vector = {
    models: async () => opts.models ?? { 'bge-m3': { collection: 'c', model: 'fake-1' } },
    embed: async (texts: string[], o?: { model?: string; type?: string }) => {
      calls.push({ texts, type: o?.type, model: o?.model });
      if (opts.delayMs) await new Promise((r) => setTimeout(r, opts.delayMs));
      if (opts.failOn?.(texts, o?.type)) throw new Error('embedder is down');
      return texts.map((t) => {
        const low = t.toLowerCase();
        const v = CONCEPTS.map((words) => words.filter((w) => low.includes(w)).length);
        const spare = new Array(256).fill(0);
        if (!v.some(Boolean)) { if (!own.has(low)) own.set(low, own.size); spare[own.get(low)!] = 1; }
        return [...v, ...spare];
      });
    },
  };
  return { host: { vector }, calls, passages: () => calls.filter((c) => c.type === 'passage').flatMap((c) => c.texts) };
}
