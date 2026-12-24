import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  DEFAULT_READING_PREFS,
  READING_FONT_STEPS,
  READING_PREFS_FONT_KEY,
  READING_PREFS_WIDTH_KEY,
  READING_WIDTH_STEPS,
  decreaseReadingFont,
  increaseReadingFont,
  loadReadingPrefs,
  readingColumnMaxWidth,
  readingFontSize,
  saveReadingPrefs,
  setReadingWidth,
} from "./reading-prefs.ts";

type MemoryStorage = {
  data: Map<string, string>;
  getItem: (key: string) => string | null;
  setItem: (key: string, value: string) => void;
};

function memoryStorage(initial: Record<string, string> = {}): MemoryStorage {
  const data = new Map(Object.entries(initial));
  return {
    data,
    getItem(key: string) {
      return data.get(key) ?? null;
    },
    setItem(key: string, value: string) {
      data.set(key, value);
    },
  };
}

function throwingStorage(): MemoryStorage {
  return {
    data: new Map(),
    getItem() {
      throw new Error("storage unavailable");
    },
    setItem() {
      throw new Error("storage unavailable");
    },
  };
}

describe("reading preference steps", () => {
  it("keeps font and width on a closed set that includes the defaults", () => {
    assert.ok(READING_FONT_STEPS.includes(DEFAULT_READING_PREFS.font));
    assert.ok(READING_WIDTH_STEPS.includes(DEFAULT_READING_PREFS.width));
    assert.ok(READING_FONT_STEPS.length >= 3);
    assert.ok(READING_WIDTH_STEPS.length >= 3);
    assert.equal(new Set(READING_FONT_STEPS).size, READING_FONT_STEPS.length);
    assert.equal(new Set(READING_WIDTH_STEPS).size, READING_WIDTH_STEPS.length);
  });

  it("maps each closed step to a concrete size or column width", () => {
    for (const font of READING_FONT_STEPS) {
      assert.match(readingFontSize(font), /^\d+(\.\d+)?rem$/);
    }
    for (const width of READING_WIDTH_STEPS) {
      assert.match(readingColumnMaxWidth(width), /^\d+(\.\d+)?rem$/);
    }
    const fontSizes = READING_FONT_STEPS.map((step) => readingFontSize(step));
    const widths = READING_WIDTH_STEPS.map((step) =>
      readingColumnMaxWidth(step),
    );
    assert.equal(new Set(fontSizes).size, fontSizes.length);
    assert.equal(new Set(widths).size, widths.length);
  });

  it("increases and decreases font only inside the closed set", () => {
    let font = READING_FONT_STEPS[0];
    assert.equal(decreaseReadingFont(font), font);
    for (let i = 0; i < READING_FONT_STEPS.length - 1; i += 1) {
      const next = increaseReadingFont(font);
      assert.notEqual(next, font);
      assert.ok(READING_FONT_STEPS.includes(next));
      font = next;
    }
    assert.equal(increaseReadingFont(font), font);
    for (let i = 0; i < READING_FONT_STEPS.length - 1; i += 1) {
      font = decreaseReadingFont(font);
      assert.ok(READING_FONT_STEPS.includes(font));
    }
    assert.equal(font, READING_FONT_STEPS[0]);
  });
});

describe("loadReadingPrefs", () => {
  it("uses defaults when nothing is stored", () => {
    assert.deepEqual(loadReadingPrefs(memoryStorage()), DEFAULT_READING_PREFS);
  });

  it("reads a saved closed-set choice", () => {
    const storage = memoryStorage({
      [READING_PREFS_FONT_KEY]:
        READING_FONT_STEPS[READING_FONT_STEPS.length - 1],
      [READING_PREFS_WIDTH_KEY]: READING_WIDTH_STEPS[0],
    });
    assert.deepEqual(loadReadingPrefs(storage), {
      font: READING_FONT_STEPS[READING_FONT_STEPS.length - 1],
      width: READING_WIDTH_STEPS[0],
    });
  });

  it("falls back to defaults when stored values are outside the closed set", () => {
    const storage = memoryStorage({
      [READING_PREFS_FONT_KEY]: "huge",
      [READING_PREFS_WIDTH_KEY]: "12px",
    });
    assert.deepEqual(loadReadingPrefs(storage), DEFAULT_READING_PREFS);
  });

  it("falls back to defaults when storage is missing or throws", () => {
    assert.deepEqual(loadReadingPrefs(null), DEFAULT_READING_PREFS);
    assert.deepEqual(loadReadingPrefs(undefined), DEFAULT_READING_PREFS);
    assert.deepEqual(
      loadReadingPrefs(throwingStorage()),
      DEFAULT_READING_PREFS,
    );
  });
});

describe("saveReadingPrefs", () => {
  it("writes only the font and width keys and survives the next load", () => {
    const storage = memoryStorage();
    const next = {
      font: increaseReadingFont(DEFAULT_READING_PREFS.font),
      width: setReadingWidth(
        DEFAULT_READING_PREFS.width,
        READING_WIDTH_STEPS[0],
      ),
    };
    saveReadingPrefs(storage, next);
    assert.deepEqual(
      [...storage.data.keys()].sort(),
      [READING_PREFS_FONT_KEY, READING_PREFS_WIDTH_KEY].sort(),
    );
    assert.equal(storage.data.get(READING_PREFS_FONT_KEY), next.font);
    assert.equal(storage.data.get(READING_PREFS_WIDTH_KEY), next.width);
    assert.deepEqual(loadReadingPrefs(storage), next);
  });

  it("does not write a session secret or reading preference keys besides font and width", () => {
    const storage = memoryStorage({ "linkbook.session": "secret" });
    saveReadingPrefs(storage, DEFAULT_READING_PREFS);
    assert.equal(storage.data.get("linkbook.session"), "secret");
    assert.equal(
      [...storage.data.keys()].filter((key) =>
        key.startsWith("linkbook.reading"),
      ).length,
      2,
    );
    assert.equal(READING_PREFS_FONT_KEY.includes("session"), false);
    assert.equal(READING_PREFS_WIDTH_KEY.includes("session"), false);
  });

  it("ignores a write failure so reading can stay on the in-memory choice", () => {
    assert.doesNotThrow(() =>
      saveReadingPrefs(throwingStorage(), DEFAULT_READING_PREFS),
    );
    assert.doesNotThrow(() => saveReadingPrefs(null, DEFAULT_READING_PREFS));
  });

  it("rejects a width outside the closed set and keeps the current width", () => {
    assert.equal(
      setReadingWidth(DEFAULT_READING_PREFS.width, "huge"),
      DEFAULT_READING_PREFS.width,
    );
    assert.equal(
      setReadingWidth(
        "narrow",
        READING_WIDTH_STEPS[READING_WIDTH_STEPS.length - 1],
      ),
      READING_WIDTH_STEPS[READING_WIDTH_STEPS.length - 1],
    );
  });
});
