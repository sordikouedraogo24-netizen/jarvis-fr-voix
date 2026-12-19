import { afterEach, beforeEach, expect, it, vi } from "vitest";

// A native engine whose installed voices the tests choose, which records what it is asked
// to say (and in which voice), and which speaks for two polls, then stops.
type Voice = { name: string; language: string; quality: number; network: boolean };
let voices: Voice[] = [];
let notReadyFor = 0; // list_voices answers "not ready" this many times first: a cold engine
let listCalls = 0;
let polls = 0;
const spoken: Array<{ text: string; voice: string }> = [];
vi.mock("@tauri-apps/api/core", () => ({
  invoke: async (cmd: string, args?: { text: string; voice: string }) => {
    if (cmd === "plugin:phone|list_voices") {
      listCalls++;
      return listCalls <= notReadyFor ? { ready: false, voices: [] } : { ready: true, voices };
    }
    if (cmd === "plugin:phone|speak" && args) spoken.push(args);
    if (cmd === "plugin:phone|poll_speaking") return { speaking: ++polls <= 2 };
    return { ok: true };
  },
}));
vi.mock("../tools/httpClient", () => ({ inTauri: () => true }));

/** A fresh module each time: the French voice found is kept between replies. */
async function load() {
  vi.resetModules();
  return await import("./webspeech");
}

/** One reply, spoken, in fake time. */
async function say(mod: Awaited<ReturnType<typeof load>>, text = "Bonjour, il est dix heures.") {
  polls = 0;
  let done = false;
  void mod.webSpeechTTS.speak(text).then(() => (done = true));
  while (!done) await vi.advanceTimersByTimeAsync(100);
}

const voice = (name: string, language: string, quality = 400, network = false): Voice => ({
  name,
  language,
  quality,
  network,
});

beforeEach(() => {
  vi.useFakeTimers();
  voices = [];
  notReadyFor = 0;
  listCalls = 0;
  spoken.length = 0;
});
afterEach(() => vi.useRealTimers());

it("picks the France voice, then quality, then one that works offline", async () => {
  const { bestVoiceFor } = await load();
  const pick = (vs: Voice[]) => bestVoiceFor(vs, "fr", "fr");
  expect(pick([voice("a", "en-GB"), voice("b", "fr-CA", 500), voice("c", "fr-FR", 300)])).toBe("c");
  expect(pick([voice("a", "fr-FR", 300), voice("b", "fr-FR", 500)])).toBe("b");
  expect(pick([voice("a", "fr-FR", 400, true), voice("b", "fr-FR", 400, false)])).toBe("b");
  expect(pick([voice("a", "fr_FR")])).toBe("a"); // some engines write the tag with an underscore
  expect(pick([voice("a", "en-GB"), voice("b", "ff-SN")])).toBe("");
});

it("in French mode, reads the reply in the best French voice installed", async () => {
  voices = [
    voice("en-gb-x-gba-local", "en-GB"),
    voice("fr-fr-x-vlf-local", "fr-FR", 400),
    voice("fr-ca-x-caa-network", "fr-CA", 500, true),
  ];
  const mod = await load();
  mod.setSpeechLanguage("fr");
  await say(mod);
  expect(spoken.at(-1)?.voice).toBe("fr-fr-x-vlf-local");
});

it("waits for a cold engine to be ready before choosing", async () => {
  voices = [voice("fr-fr-x-vlf-local", "fr-FR")];
  notReadyFor = 2;
  const mod = await load();
  mod.setSpeechLanguage("fr");
  await say(mod);
  expect(listCalls).toBe(3);
  expect(spoken.at(-1)?.voice).toBe("fr-fr-x-vlf-local");
});

it("keeps the French voice it found, without asking the engine again", async () => {
  voices = [voice("fr-fr-x-vlf-local", "fr-FR")];
  const mod = await load();
  mod.setSpeechLanguage("fr");
  await say(mod);
  await say(mod, "Et il fait beau.");
  expect(listCalls).toBe(1);
  expect(spoken.map((s) => s.voice)).toEqual(["fr-fr-x-vlf-local", "fr-fr-x-vlf-local"]);
});

it("lets the voice chosen in Settings win", async () => {
  voices = [voice("fr-fr-x-vlf-local", "fr-FR")];
  const mod = await load();
  mod.setSpeechVoice("my-own-voice");
  mod.setSpeechLanguage("fr");
  await say(mod);
  expect(spoken.at(-1)?.voice).toBe("my-own-voice");
  expect(listCalls).toBe(0);
});

it("leaves the engine its own choice when French isn't asked for", async () => {
  voices = [voice("fr-fr-x-vlf-local", "fr-FR")];
  const mod = await load();
  for (const languages of ["en", "en-hi", "auto", undefined]) {
    mod.setSpeechLanguage(languages);
    await say(mod, "Hello there.");
  }
  expect(listCalls).toBe(0);
  expect(spoken.every((s) => s.voice === "")).toBe(true);
});

it("says once that no French voice is installed, and still speaks", async () => {
  voices = [voice("en-gb-x-gba-local", "en-GB")];
  const mod = await load();
  const trouble = vi.fn();
  mod.onSpeechTrouble(trouble);
  mod.setSpeechLanguage("fr");
  await say(mod);
  await say(mod, "Et il fait beau.");
  expect(trouble).toHaveBeenCalledTimes(1);
  expect(trouble).toHaveBeenCalledWith(mod.NO_FRENCH_VOICE_WARNING);
  expect(spoken.map((s) => s.voice)).toEqual(["", ""]);
});

it("doesn't judge an engine that lists no voices at all", async () => {
  voices = [];
  const mod = await load();
  const trouble = vi.fn();
  mod.onSpeechTrouble(trouble);
  mod.setSpeechLanguage("fr");
  await say(mod);
  expect(trouble).not.toHaveBeenCalled();
  expect(spoken.at(-1)?.voice).toBe("");
});

it("finds a French voice installed after the first miss, without a restart", async () => {
  voices = [voice("en-gb-x-gba-local", "en-GB")];
  const mod = await load();
  mod.setSpeechLanguage("fr");
  await say(mod);
  expect(spoken.at(-1)?.voice).toBe("");
  voices = [...voices, voice("fr-fr-x-vlf-local", "fr-FR")];
  await say(mod, "Et il fait beau.");
  expect(spoken.at(-1)?.voice).toBe("fr-fr-x-vlf-local");
});
