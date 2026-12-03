import React from "react";
import { ArrowUpRightIcon } from "@phosphor-icons/react";
import {
  furiganaToText,
  getTatoebaState,
  highlightPlainText,
  highlightSegments,
  parseFurigana,
  safeTatoebaUrl,
} from "../utils/tatoeba";

function AttributionLink({ label, author, license, url }) {
  const content = (
    <>
      {label} by {author ?? "Anonymous"}
      {license ? ` · ${license}` : ""}
    </>
  );

  const href = safeTatoebaUrl(url);
  if (!href) return <span>{content}</span>;

  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      className="inline-flex items-center gap-1 py-1 hover:text-primary-text hover:underline"
    >
      {content}
      <ArrowUpRightIcon size={12} />
    </a>
  );
}

export default function TatoebaExample({ example, word, compact = false }) {
  if (example === undefined) return null;

  const state = getTatoebaState({ tatoeba_example: example });

  if (state !== "found") {
    if (compact) return null;
    return (
      <p className="text-sm text-text-muted">
        {state === "pending"
          ? "No Tatoeba example for this word yet."
          : "No Tatoeba example found for this word."}
      </p>
    );
  }

  const { sentence, translation } = example;
  const parsed = parseFurigana(sentence?.furigana);
  const segments =
    parsed && furiganaToText(parsed) === sentence?.text
      ? highlightSegments(parsed, word)
      : highlightPlainText(sentence?.text, word);

  const japanese = segments.map((segment, index) => {
    const className = segment.highlight ? "text-primary-text" : undefined;
    if (segment.ruby) {
      return (
        <ruby key={index} className={className}>
          {segment.base}
          <rp>(</rp>
          <rt className="text-xs text-text-muted">{segment.ruby}</rt>
          <rp>)</rp>
        </ruby>
      );
    }
    return (
      <span key={index} className={className}>
        {segment.base}
      </span>
    );
  });

  return (
    <div className="space-y-2">
      <p
        lang="ja"
        className={`font-display leading-relaxed text-text-primary ${
          compact ? "text-base md:text-lg" : "text-xl md:text-2xl"
        }`}
      >
        {japanese}
      </p>
      {translation?.text ? (
        <p className="text-sm text-text-muted">{translation.text}</p>
      ) : null}
      <div className="flex flex-col gap-0.5 text-xs text-text-muted">
        <AttributionLink
          label="Sentence"
          author={sentence?.author}
          license={sentence?.license}
          url={sentence?.url}
        />
        {translation ? (
          <AttributionLink
            label="Translation"
            author={translation.author}
            license={translation.license}
            url={translation.url}
          />
        ) : null}
      </div>
    </div>
  );
}
