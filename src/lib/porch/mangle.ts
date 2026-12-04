import type { PorchCorrection } from "./types";

/**
 * High-confidence STT mangles. Local, deterministic.
 * Does not touch live/leave. That inversion needs the dialect layer.
 */
const MANGLES: Array<{ re: RegExp; to: string; from: string; why: string }> = [
  { re: /\balpha\s*vox\b/gi, to: "AlphaVox", from: "Alpha Vox", why: "family name" },
  { re: /\balpha\s*wolf\b/gi, to: "AlphaWolf", from: "Alpha Wolf", why: "family name" },
  { re: /\bbroxton\b/gi, to: "Brockston", from: "Broxton", why: "family name" },
  { re: /\bcourtier\b/gi, to: "Corti", from: "courtier", why: "family name" },
  { re: /\bcord(?:y|ie)\b/gi, to: "Corti", from: "cordy", why: "family name" },
  { re: /\bserafina\b/gi, to: "Seraphina", from: "Serafina", why: "family name" },
  { re: /\bopen\s*smell\b/gi, to: "OpenSmell", from: "Open Smell", why: "family name" },
  { re: /\bmike could\b/gi, to: "might could", from: "Mike could", why: "dialect" },
  { re: /\bmite could\b/gi, to: "might could", from: "mite could", why: "dialect" },
  { re: /\bfixing to\b/gi, to: "fixin' to", from: "fixing to", why: "dialect" },
  { re: /\bmiss\s+reed\b/gi, to: "misread", from: "Miss Reed", why: "mouth-cooperation" },
  { re: /\bmiss\s+reid\b/gi, to: "misread", from: "Miss Reid", why: "mouth-cooperation" },
  { re: /\bleaved\b/gi, to: "lived", from: "leaved", why: "mouth-cooperation" },
  { re: /\bderek\s+(?:see|sea)\b/gi, to: "Derek C", from: "Derek see", why: "family name" },
  // 2026-08-31. Everett said "haptic" five times describing Skin — his own
  // organ, the word printed in AGENTS.project.md — and the ear returned
  // "hectic" every time, then "heptic". Skin is the only organ whose name the
  // ear cannot hold, so it is the only one he cannot dictate about.
  { re: /\bhectic\s+feedback\b/gi, to: "haptic feedback", from: "hectic feedback", why: "mouth-cooperation" },
  { re: /\bheptic\b/gi, to: "haptic", from: "heptic", why: "mouth-cooperation" },
  { re: /\bhaptik\b/gi, to: "haptic", from: "haptik", why: "mouth-cooperation" },
];

export function recoverMangles(text: string): {
  text: string;
  corrections: PorchCorrection[];
} {
  let next = text;
  const corrections: PorchCorrection[] = [];
  for (const m of MANGLES) {
    if (!m.re.test(next)) {
      m.re.lastIndex = 0;
      continue;
    }
    m.re.lastIndex = 0;
    next = next.replace(m.re, m.to);
    m.re.lastIndex = 0;
    corrections.push({ from: m.from, to: m.to, why: m.why });
  }
  return { text: next, corrections };
}

function letters(s: string): string {
  return s.toLowerCase().replace(/[^a-z]/g, "");
}

function editDistance(a: string, b: string): number {
  let prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    for (let j = 1; j <= b.length; j++) {
      cur.push(
        Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)),
      );
    }
    prev = cur;
  }
  return prev[b.length];
}

function likeness(a: string, b: string): number {
  const longest = Math.max(a.length, b.length);
  return longest === 0 ? 0 : 1 - editDistance(a, b) / longest;
}

/**
 * Puts a family name back where the ear misheard it, and touches nothing else.
 * The local model only says which name it heard and roughly which words it
 * came out as. This finds those words in the line itself: one to three words
 * that sound like the name (same first letter, about the same length, at least
 * half the letters in common) and like what the model said it heard. Words that
 * are already a family name are never taken, so a right name is never swapped
 * for another. Anything the model invents that is not in the line is dropped.
 */
export function placeFamilyName(
  text: string,
  name: string,
  heard: string,
  familyNames: readonly string[],
): { text: string; from: string } | null {
  const target = letters(name);
  const said = letters(heard);
  if (!target || !said) return null;
  const known = new Set(familyNames.map(letters));
  const words = text.split(/\s+/).filter(Boolean);
  let best: { gap: number; size: number; at: number } | null = null;
  for (let at = 0; at < words.length; at++) {
    for (let size = 1; size <= 3 && at + size <= words.length; size++) {
      const part = words.slice(at, at + size);
      const span = letters(part.join(""));
      if (!span || span[0] !== target[0] || span === target) continue;
      if (part.some((w) => known.has(letters(w)))) continue;
      const gap = Math.abs(span.length - target.length);
      if (gap > Math.max(3, Math.floor(target.length / 3))) continue;
      if (likeness(span, target) < 0.5 || likeness(span, said) < 0.7) continue;
      if (!best || gap < best.gap || (gap === best.gap && size > best.size)) {
        best = { gap, size, at };
      }
    }
  }
  if (!best) return null;
  const part = words.slice(best.at, best.at + best.size);
  const lead = part[0].match(/^[^\p{L}\p{N}]*/u)?.[0] ?? "";
  const tail = part[part.length - 1].match(/[^\p{L}\p{N}]*$/u)?.[0] ?? "";
  const from = part.join(" ").slice(lead.length, part.join(" ").length - tail.length);
  const next = [
    ...words.slice(0, best.at),
    `${lead}${name}${tail}`,
    ...words.slice(best.at + best.size),
  ].join(" ");
  return { text: next, from };
}

/** Family names that are also everyday words; left as the ear wrote them. */
const EVERYDAY_WORDS = new Set(["porch", "canal", "penny", "opus", "sierra"]);

/**
 * A family name the ear heard right but wrote in lower case gets its own
 * spelling back ("giuseppe" -> "Giuseppe"). No other word is touched.
 */
export function caseFamilyNames(text: string, familyNames: readonly string[]): string {
  let next = text;
  for (const name of familyNames) {
    if (EVERYDAY_WORDS.has(name.toLowerCase())) continue;
    const pattern = name
      .split(/\s+/)
      .map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"))
      .join("\\s+");
    next = next.replace(new RegExp(`(?<![\\p{L}\\p{N}])${pattern}(?![\\p{L}\\p{N}])`, "giu"), name);
  }
  return next;
}

export function mergeCorrections(
  local: PorchCorrection[],
  remote: PorchCorrection[],
): PorchCorrection[] {
  const out: PorchCorrection[] = [];
  const seen = new Set<string>();
  for (const c of [...local, ...remote]) {
    const id = `${c.from.toLowerCase()}→${c.to.toLowerCase()}`;
    if (seen.has(id)) continue;
    seen.add(id);
    out.push(c);
  }
  return out;
}
