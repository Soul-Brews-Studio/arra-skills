// sk-frontmatter.ts: split a SKILL.md into frontmatter keys and body. Real shelves hold YAML that is not strict
// (an unquoted `: ` in a description), so Bun.YAML goes first and a forgiving line reader is the fallback.

export interface Parsed { meta: Record<string, unknown>; body: string; yaml: 'ok' | 'fallback' | 'none' }

const OPEN = /^﻿?---[ \t]*\r?\n/;

/** Dates and nested values become plain JSON so a listing can be serialised as is. */
function plain(v: unknown): unknown {
  if (v instanceof Date) return v.toISOString();
  if (Array.isArray(v)) return v.map(plain);
  if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, plain(x)]));
  return v;
}

function unquote(raw: string): string {
  const v = raw.trim();
  if (v.length >= 2 && v[0] === '"' && v.at(-1) === '"') { try { return JSON.parse(v); } catch { /* keep literal */ } }
  if (v.length >= 2 && v[0] === "'" && v.at(-1) === "'") return v.slice(1, -1).replace(/''/g, "'");
  return v;
}

/** `key: value` lines; an indented line continues the key above; `>` and `|` fold or keep the indented block. */
function lenient(block: string): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  let key = '', style = '';
  for (const line of block.split(/\r?\n/)) {
    const m = /^([A-Za-z0-9_.-]+):[ \t]*(.*)$/.exec(line);
    if (m && !/^\s/.test(line)) {
      key = m[1];
      style = /^[>|][+-]?$/.test(m[2].trim()) ? m[2].trim()[0] : '';
      out[key] = style ? '' : unquote(m[2]);
    } else if (key && /^\s+\S/.test(line)) {
      const cur = String(out[key] ?? '');
      const piece = line.trim();
      out[key] = cur ? cur + (style === '|' ? '\n' : ' ') + piece : piece;
    }
  }
  return out;
}

export function parseSkillMd(text: string): Parsed {
  const open = OPEN.exec(text);
  if (!open) return { meta: {}, body: text, yaml: 'none' };
  const rest = text.slice(open[0].length);
  const close = /^---[ \t]*$/m.exec(rest);
  if (!close) return { meta: {}, body: text, yaml: 'none' };   // an unterminated block is not frontmatter
  const block = rest.slice(0, close.index);
  const body = rest.slice(close.index + close[0].length).replace(/^\r?\n/, '');
  try {
    const v = (Bun as unknown as { YAML: { parse(s: string): unknown } }).YAML.parse(block);
    if (v && typeof v === 'object' && !Array.isArray(v)) return { meta: plain(v) as Record<string, unknown>, body, yaml: 'ok' };
  } catch { /* fall through to the line reader */ }
  return { meta: lenient(block), body, yaml: 'fallback' };
}

/** The first paragraph that is not a heading, flattened to one line and cut at `max` characters. */
export function firstParagraph(body: string, max = 400): string {
  for (const block of body.split(/\r?\n\s*\r?\n/)) {
    const lines = block.split(/\r?\n/).filter((l) => l.trim() && !/^\s*#{1,6}\s/.test(l) && !/^\s*```/.test(l));
    if (!lines.length) continue;
    const text = lines.map((l) => l.trim()).join(' ');
    return text.length > max ? text.slice(0, max - 1) + '…' : text;
  }
  return '';
}
