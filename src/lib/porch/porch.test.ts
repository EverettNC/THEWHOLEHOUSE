import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { caseFamilyNames, placeFamilyName, recoverMangles } from "./mangle.ts";
import { buildKeyterms, FAMILY_NAMES } from "./lexicon.ts";
import { PORCH_HONESTY_RULE } from "./types.ts";

describe("STT mangles", () => {
  it("recovers the porch clip names without touching dialect", () => {
    const raw =
      "I ain't about to sit still. I'm fixing to send this over to Alpha Vox in Broxton, courtier measures, Mike could use a mess of key terms so Inferno and Serafina don't get lost, y'all hear me?";
    const { text, corrections } = recoverMangles(raw);
    assert.match(text, /ain't/);
    assert.match(text, /y'all/);
    assert.match(text, /AlphaVox/);
    assert.match(text, /Brockston/);
    assert.match(text, /Corti/);
    assert.match(text, /might could/);
    assert.match(text, /Seraphina/);
    assert.match(text, /fixin' to/);
    assert.ok(corrections.some((c) => c.to === "Corti"));
  });

  it("keeps ten dollar. does not invent $10", () => {
    const { text } = recoverMangles("That was ten dollar, y'all.");
    assert.equal(text, "That was ten dollar, y'all.");
    assert.doesNotMatch(text, /\$/);
  });

  it("does not flip live to leave", () => {
    const { text } = recoverMangles("I live here. I lived it. Leave me be.");
    assert.match(text, /\blive\b/);
    assert.match(text, /\blived\b/);
    assert.match(text, /\bLeave\b/);
  });

  it("never writes Miss Reed", () => {
    const { text } = recoverMangles("They Miss Reed the whole damn thing.");
    assert.match(text, /misread/);
    assert.doesNotMatch(text, /Miss Reed/);
  });
});

describe("placing a misheard family name", () => {
  it("puts the name back and leaves the dialect alone", () => {
    const placed = placeFamilyName(
      "we was fixin to talk to brock stone, y'all",
      "Brockston",
      "brock stone",
      FAMILY_NAMES,
    );
    assert.equal(placed?.text, "we was fixin to talk to Brockston, y'all");
    assert.equal(placed?.from, "brock stone");
  });

  it("takes the whole two-word mishearing", () => {
    const placed = placeFamilyName(
      "derek see said the court eye ear was down",
      "Derek C",
      "derek see",
      FAMILY_NAMES,
    );
    assert.equal(placed?.text, "Derek C said the court eye ear was down");
  });

  it("drops a name the line does not sound like", () => {
    const line = "i reckon y'all ain't misread the haptic feedback notes";
    assert.equal(placeFamilyName(line, "Anthropic", "haptic feedback notes", FAMILY_NAMES), null);
  });

  it("never swaps a right name for another", () => {
    const line = "i done told him about AlphaWolf";
    assert.equal(placeFamilyName(line, "AlphaVox", "AlphaWolf", FAMILY_NAMES), null);
  });
});

describe("family names heard right", () => {
  it("get their own spelling back and nothing else changes", () => {
    const text = caseFamilyNames(
      "tell giuseppe an inferno i might could get to it on the porch",
      FAMILY_NAMES,
    );
    assert.equal(text, "tell Giuseppe an Inferno i might could get to it on the porch");
  });

  it("hears Derek see as Derek C", () => {
    assert.match(recoverMangles("derek see said so").text, /^Derek C said so$/);
  });
});

describe("keyterms", () => {
  it("biases Corti, Brockston, live, and the four minds", () => {
    const terms = buildKeyterms().map((t) => t.toLowerCase());
    for (const need of [
      "corti",
      "brockston",
      "live",
      "misread",
      "ain't",
      "harper",
      "lucas",
      "benjamin",
    ]) {
      assert.ok(terms.includes(need), `missing ${need}`);
    }
    assert.ok(!(FAMILY_NAMES as readonly string[]).includes("Grok"));
    assert.ok(!terms.includes("whisper"));
  });
});

describe("honesty", () => {
  it("names xAI STT, keeps the tape off this house, and never uses Whisper", () => {
    assert.match(PORCH_HONESTY_RULE, /xAI STT/);
    assert.match(PORCH_HONESTY_RULE, /does not keep the recording/);
    assert.match(PORCH_HONESTY_RULE, /Whisper is not in this body/);
  });
});
