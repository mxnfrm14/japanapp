import React from "react";
import { highlightPlainText, resolveExample } from "../utils/tatoeba";
import TatoebaExample from "./TatoebaExample";

export default function ExampleSentence({ item, compact = false }) {
  const r = resolveExample(item);

  if (r.source === "tatoeba") {
    return (
      <TatoebaExample
        example={r.example}
        word={item.japanese}
        compact={compact}
      />
    );
  }

  if (r.source === "empty") {
    if (compact) return null;
    return <TatoebaExample example={item.tatoeba_example} word={item.japanese} />;
  }

  if (r.source === "jisho") {
    const segments = highlightPlainText(r.sentence, item.japanese, item.reading);
    return (
      <div className="space-y-2">
        <p
          lang="ja"
          className={`font-display leading-relaxed text-text-primary ${
            compact ? "text-base md:text-lg" : "text-xl md:text-2xl"
          }`}
        >
          {segments.map((segment, index) => (
            <span
              key={index}
              className={segment.highlight ? "text-primary-text" : undefined}
            >
              {segment.base}
            </span>
          ))}
        </p>
        {r.translation ? (
          <p className="text-sm text-text-muted">{r.translation}</p>
        ) : null}
        <div className="flex flex-col gap-0.5 text-xs text-text-muted">
          <span>Source: Jisho</span>
        </div>
      </div>
    );
  }

  return null;
}
