import { expect, it } from "vitest";
import { kv, loadStored, sanitizeCastConfig, withFrenchDefault } from "./storage";

it("keeps a chosen Cast device only with an id and a literal address", () => {
  expect(
    sanitizeCastConfig({
      id: "a1b2-c3",
      name: "Bedroom\u0007 TV\u2028",
      model: "Chromecast",
      host: "192.168.1.40",
      port: 8009,
      extra: "dropped",
    }),
  ).toEqual({
    id: "a1b2-c3",
    name: "Bedroom TV",
    model: "Chromecast",
    host: "192.168.1.40",
    port: 8009,
  });
  expect(sanitizeCastConfig({ id: "x", host: "fe80::1%wlan0" })).toEqual({
    id: "x",
    name: "Cast device",
    host: "fe80::1%wlan0",
    port: 8009,
  });
  expect(sanitizeCastConfig({ id: "x", host: "evil.example.com" })).toBeNull();
  expect(sanitizeCastConfig({ id: "", host: "192.168.1.40" })).toBeNull();
  expect(sanitizeCastConfig({ id: "x/../y", host: "192.168.1.40" })).toBeNull();
  expect(sanitizeCastConfig({ id: "x", host: "192.168.1.40", port: 99999 })?.port).toBe(8009);
  expect(sanitizeCastConfig(null)).toBeNull();
});

it("moves a config saved before the French build off the old English default, once", () => {
  // Never set, or "en" (the old default that nobody chose): French, and marked done.
  expect(withFrenchDefault({})).toEqual({ speechLanguages: "fr", speechLanguagesMigrated: true });
  expect(withFrenchDefault({ groq: "k", speechLanguages: "en" })).toEqual({
    groq: "k",
    speechLanguages: "fr",
    speechLanguagesMigrated: true,
  });
  // Another choice is kept, just marked.
  expect(withFrenchDefault({ speechLanguages: "auto" })).toEqual({
    speechLanguages: "auto",
    speechLanguagesMigrated: true,
  });
});

it("leaves a choice made after the migration alone, English included", () => {
  const chosen = { speechLanguages: "en", speechLanguagesMigrated: true };
  expect(withFrenchDefault(chosen)).toBe(chosen);
});

it("loads an old config already moved to French, and saves it so", () => {
  kv.set("jarvis.android.config.v1", JSON.stringify({ speechLanguages: "en", ttsVoice: "v1" }));
  const loaded = loadStored();
  expect(loaded).toMatchObject({
    speechLanguages: "fr",
    speechLanguagesMigrated: true,
    ttsVoice: "v1",
  });
  expect(JSON.parse(kv.get("jarvis.android.config.v1"))).toMatchObject({
    speechLanguages: "fr",
    speechLanguagesMigrated: true,
    ttsVoice: "v1",
  });
  // A later choice of English in Settings is saved as such, and loaded as such.
  kv.set(
    "jarvis.android.config.v1",
    JSON.stringify({ speechLanguages: "en", speechLanguagesMigrated: true }),
  );
  expect(loadStored().speechLanguages).toBe("en");
});
