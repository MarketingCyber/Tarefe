import { Fragment } from "react";

/**
 * Text that mixes Persian with German / English words, numbers and amounts (letter summaries, owner 2026-12-11):
 * each line gets its own direction from its first letter (Persian lines right-aligned, German lines left-aligned, in any
 * UI language), and inside a line every run of Latin letters, digits and amounts («1.917,91 €», «01.11.2026»,
 * «HH-YF 3001», «'Vollkasko'») is isolated left-to-right, so its parts don't get reordered by the Persian around it.
 */
const LATIN_RUN = /['"„“]?[A-Za-zÄÖÜäöüß0-9€$%][A-Za-zÄÖÜäöüß0-9€$%.,:/+\-–'"„“ ]*[A-Za-zÄÖÜäöüß0-9€$%'"“]|[A-Za-zÄÖÜäöüß0-9€$%]/g;

/** One line (or a short clamped preview): Latin / number runs isolated left-to-right inside it. */
export function MixedLine({ text }: { text: string }) {
  const parts: React.ReactNode[] = [];
  let last = 0;
  for (const m of text.matchAll(LATIN_RUN)) {
    const at = m.index ?? 0;
    if (at > last) parts.push(text.slice(last, at));
    parts.push(
      <bdi key={at} dir="ltr">
        {m[0]}
      </bdi>,
    );
    last = at + m[0].length;
  }
  if (last < text.length) parts.push(text.slice(last));
  return <>{parts}</>;
}

export function MixedText({ text, className = "" }: { text: string; className?: string }) {
  return (
    <div className={className}>
      {text.split("\n").map((line, i) =>
        line.trim() ? (
          <p key={i} dir="auto" className="text-start">
            <MixedLine text={line} />
          </p>
        ) : (
          <Fragment key={i}>{i > 0 && <span aria-hidden className="block h-2" />}</Fragment>
        ),
      )}
    </div>
  );
}
