import { FAMILY_NAMES } from "./lexicon";
import { caseFamilyNames, mergeCorrections, placeFamilyName, recoverMangles } from "./mangle";
import type { HonestyDialect, LexiconEntry, PorchCorrection } from "./types";

export type DialectLayer = {
  asSaid: string;
  forTheFamily: string;
  corrections: PorchCorrection[];
  route: string[];
  dialect: HonestyDialect;
};

// The local model is asked one small question per line: which family names did
// the ear mishear, and as what words. It never rewrites the line. It used to
// write the whole line back as JSON (as_said, for_the_family, corrections,
// route): about 120 words of output per line on this CPU, 25 to 60+ seconds a
// line, so lines piled up behind each other and the porch ear hung up on them.
// Now it answers in a handful of words and the code puts each name back into
// the line itself (placeFamilyName), so dialect cannot be "corrected" and the
// model cannot invent speech. 2026-12-04.
const DIALECT_SYSTEM = `Everett Christman spoke one line and speech-to-text wrote it down. It often mishears these family names: ${FAMILY_NAMES.join(", ")}.
For each of these names he said that the line spells wrong (split into words, or sound-alike words), copy the wrong words exactly as heard. A name already spelled right does not count. Do not guess: if no name was misheard, fixes is empty.
Reply JSON only: {"fixes":[{"heard":words from the line,"name":name}]}`;

// Two short examples teach the compact answer and that an empty one is normal.
const DIALECT_EXAMPLES = [
  { role: "user", content: "we was fixin to call brock stone" },
  { role: "assistant", content: `{"fixes":[{"heard":"brock stone","name":"Brockston"}]}` },
  { role: "user", content: "i reckon it done rained up yonder" },
  { role: "assistant", content: `{"fixes":[]}` },
];

const DIALECT_FORMAT = {
  type: "object",
  properties: {
    fixes: {
      type: "array",
      maxItems: 3,
      items: {
        type: "object",
        properties: {
          heard: { type: "string" },
          name: { type: "string", enum: [...FAMILY_NAMES] },
        },
        required: ["heard", "name"],
      },
    },
  },
  required: ["fixes"],
};

/** A line that is not back from the local model by then passes through as heard. */
const DIALECT_TIMEOUT_MS = 20_000;

function beingsIn(text: string): string[] {
  return namedBeings(
    FAMILY_NAMES.filter((n) => text.toLowerCase().includes(n.toLowerCase())),
  );
}

const PASSTHROUGH = (rawEar: string): DialectLayer => {
  const local = recoverMangles(rawEar);
  return {
    asSaid: local.text,
    forTheFamily: local.text,
    corrections: local.corrections,
    route: beingsIn(local.text),
    dialect: "passthrough",
  };
};

function asRecord(value: unknown): Record<string, unknown> | null {
  if (typeof value === "object" && value !== null && !Array.isArray(value)) {
    return value as Record<string, unknown>;
  }
  return null;
}

function parseJsonObject(content: string): unknown {
  const trimmed = content.trim();
  try {
    return JSON.parse(trimmed) as unknown;
  } catch {
    const start = trimmed.indexOf("{");
    const end = trimmed.lastIndexOf("}");
    if (start < 0 || end <= start) return null;
    try {
      return JSON.parse(trimmed.slice(start, end + 1)) as unknown;
    } catch {
      return null;
    }
  }
}

function namedBeings(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  const out: string[] = [];
  const seen = new Set<string>();
  for (const item of value) {
    if (typeof item !== "string") continue;
    const found = FAMILY_NAMES.find(
      (n) => n.toLowerCase() === item.trim().toLowerCase(),
    );
    if (!found) continue;
    const id = found.toLowerCase();
    if (seen.has(id)) continue;
    seen.add(id);
    out.push(found);
  }
  return out;
}

function contentFromChat(body: unknown): string | null {
  const rec = asRecord(body);
  if (!rec) return null;
  // Local shape first: { message: { content } }.
  const direct = asRecord(rec.message);
  if (direct && typeof direct.content === "string") return direct.content;
  // Hosted chat shape: { choices: [ { message: { content } } ] }.
  const choices = rec.choices;
  if (!Array.isArray(choices) || choices.length === 0) return null;
  const first = asRecord(choices[0]);
  if (!first) return null;
  const message = asRecord(first.message);
  if (!message) return null;
  return typeof message.content === "string" ? message.content : null;
}

export async function reconstructDialect(
  rawEar: string,
  extraLexicon: LexiconEntry[] = [],
): Promise<DialectLayer> {
  if (!rawEar.trim()) {
    return {
      asSaid: "",
      forTheFamily: "",
      corrections: [],
      route: [],
      dialect: "passthrough",
    };
  }

  // The reconstruction runs on this machine too. No key, no outside call; if the
  // local model is not up, the words pass through untouched rather than leaving.
  const brain = process.env.LOCAL_DIALECT_URL?.trim() || "http://127.0.0.1:11434/api/chat";
  const model = process.env.LOCAL_DIALECT_MODEL?.trim() || "llama3.1:8b";

  const local = recoverMangles(rawEar);

  try {
    const res = await fetch(brain, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      // Giving up also frees the model's one slot for the next line.
      signal: AbortSignal.timeout(DIALECT_TIMEOUT_MS),
      body: JSON.stringify({
        model,
        stream: false,
        format: DIALECT_FORMAT,
        options: { temperature: 0, num_predict: 64 },
        messages: [
          { role: "system", content: DIALECT_SYSTEM },
          ...DIALECT_EXAMPLES,
          { role: "user", content: local.text },
        ],
      }),
    });

    if (!res.ok) return PASSTHROUGH(rawEar);

    const body: unknown = await res.json();
    const content = contentFromChat(body);
    if (!content) return PASSTHROUGH(rawEar);

    const parsed = asRecord(parseJsonObject(content));
    if (!parsed || !Array.isArray(parsed.fixes)) return PASSTHROUGH(rawEar);

    // User-taught keep-words need no prompt now: the model changes no word
    // that is not a misheard family name, so every other word stays as said.
    void extraLexicon;
    let text = local.text;
    const found: PorchCorrection[] = [];
    for (const item of parsed.fixes) {
      const fix = asRecord(item);
      if (!fix || typeof fix.heard !== "string" || typeof fix.name !== "string") continue;
      const name = FAMILY_NAMES.find((n) => n === fix.name);
      if (!name) continue;
      const placed = placeFamilyName(text, name, fix.heard, FAMILY_NAMES);
      if (!placed) continue;
      text = placed.text;
      found.push({ from: placed.from, to: name, why: "family name" });
    }
    text = caseFamilyNames(text, FAMILY_NAMES);

    return {
      asSaid: text,
      forTheFamily: text,
      corrections: mergeCorrections(local.corrections, found),
      route: beingsIn(text),
      dialect: "filament",
    };
  } catch {
    return PASSTHROUGH(rawEar);
  }
}
