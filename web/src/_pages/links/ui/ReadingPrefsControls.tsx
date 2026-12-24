"use client";

import {
  READING_FONT_STEPS,
  READING_WIDTH_STEPS,
  decreaseReadingFont,
  increaseReadingFont,
  setReadingWidth,
  type ReadingPrefs,
  type ReadingWidthStep,
} from "../model";

const WIDTH_LABEL: Record<ReadingWidthStep, string> = {
  narrow: "Узкая",
  medium: "Обычная",
  wide: "Широкая",
};

type ReadingPrefsControlsProps = {
  prefs: ReadingPrefs;
  onChange: (prefs: ReadingPrefs) => void;
};

export function ReadingPrefsControls({
  prefs,
  onChange,
}: ReadingPrefsControlsProps) {
  const fontIndex = READING_FONT_STEPS.indexOf(prefs.font);
  const atMinFont = fontIndex <= 0;
  const atMaxFont = fontIndex >= READING_FONT_STEPS.length - 1;
  const buttonClassName =
    "text-sm font-medium text-foreground underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-foreground disabled:text-muted disabled:no-underline";

  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
      <div className="flex items-center gap-2">
        <button
          type="button"
          className={buttonClassName}
          disabled={atMinFont}
          onClick={() =>
            onChange({ ...prefs, font: decreaseReadingFont(prefs.font) })
          }
        >
          Уменьшить шрифт
        </button>
        <button
          type="button"
          className={buttonClassName}
          disabled={atMaxFont}
          onClick={() =>
            onChange({ ...prefs, font: increaseReadingFont(prefs.font) })
          }
        >
          Увеличить шрифт
        </button>
      </div>
      <div
        className="flex flex-wrap items-center gap-2"
        role="group"
        aria-label="Ширина колонки"
      >
        {READING_WIDTH_STEPS.map((width) => (
          <button
            key={width}
            type="button"
            className={buttonClassName}
            aria-pressed={prefs.width === width}
            onClick={() =>
              onChange({
                ...prefs,
                width: setReadingWidth(prefs.width, width),
              })
            }
          >
            {WIDTH_LABEL[width]}
          </button>
        ))}
      </div>
    </div>
  );
}
