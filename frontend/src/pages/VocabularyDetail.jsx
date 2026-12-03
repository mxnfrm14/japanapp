import React, { useEffect, useState } from "react";
import { useLocation, useNavigate, useParams } from "react-router-dom";
import apiClient from "../services/api";
import { useFavoriteItems } from "../hooks/useFavorites";
import FavoriteButton from "../components/FavoriteButton";
import FavoritesNotice from "../components/FavoritesNotice";
import ExampleSentence from "../components/ExampleSentence";
import { resolveExample } from "../utils/tatoeba";
import { ArrowLeftIcon, ArrowUpRightIcon, SpeakerHighIcon } from "@phosphor-icons/react";

function DetailRow({ label, children }) {
  return (
    <div className="rounded-2xl border border-border bg-surface p-4">
      <div className="text-xs font-semibold uppercase tracking-[0.2em] text-text-muted">
        {label}
      </div>
      <div className="mt-2 text-sm text-text-primary">{children}</div>
    </div>
  );
}

export default function VocabularyDetail() {
  const { vocabularyId } = useParams();
  const navigate = useNavigate();
  const location = useLocation();
  const [item, setItem] = useState(() => location.state?.item ?? null);
  const [isLoading, setIsLoading] = useState(!location.state?.item);
  const [error, setError] = useState("");
  const [reloadKey, setReloadKey] = useState(0);
  const favorites = useFavoriteItems('vocabulary', [vocabularyId]);
  const canSpeak = typeof window !== "undefined"
    && "speechSynthesis" in window
    && "SpeechSynthesisUtterance" in window;

  const speak = () => {
    if (!item?.japanese || !canSpeak) return;
    const utterance = new window.SpeechSynthesisUtterance(item.japanese);
    utterance.lang = "ja-JP";
    window.speechSynthesis.cancel();
    window.speechSynthesis.speak(utterance);
  };

  useEffect(() => {
    let isActive = true;

    const loadVocabularyItem = async () => {
      if (!vocabularyId) {
        setIsLoading(false);
        return;
      }

      setIsLoading(true);
      setError("");

      try {
        const response = await apiClient.get(`/vocabulary/${vocabularyId}`);

        if (!isActive) {
          return;
        }

        setItem(response.data);
      } catch (requestError) {
        if (!isActive) {
          return;
        }

        setError(
          requestError instanceof Error
            ? requestError.message
            : "Failed to load vocabulary detail",
        );
      } finally {
        if (isActive) {
          setIsLoading(false);
        }
      }
    };

    loadVocabularyItem();

    return () => {
      isActive = false;
    };
  }, [vocabularyId, reloadKey]);

  return (
    <div className="mx-auto max-w-5xl">
      <div className="mb-6 flex items-center justify-between gap-4">
        <button type="button" onClick={() => navigate(-1)} className="btn btn-secondary">
          <ArrowLeftIcon size={18} weight="bold" aria-hidden="true" />
          Back
        </button>
      </div>

      <FavoritesNotice favorites={favorites} />
      {isLoading ? (
        <div className="state-panel" role="status">
          <span className="spinner" aria-hidden="true" />
          <span>Loading vocabulary detail...</span>
        </div>
      ) : error ? (
        <div className="state-panel state-panel-error" role="alert">
          <p className="font-semibold">Couldn&apos;t load this word.</p>
          <p className="text-xs text-text-muted">{error}</p>
          <button type="button" onClick={() => setReloadKey((key) => key + 1)} className="btn btn-secondary btn-sm">
            Try again
          </button>
        </div>
      ) : item ? (
        <div className="space-y-6">
          <section className="card p-6 md:p-8">
            <div className="grid gap-6 md:grid-cols-[minmax(0,1fr)_auto] md:items-start">
              <div className="min-w-0 break-words">
                <div className="font-display text-5xl text-text-primary md:text-6xl">
                  {item.japanese}
                </div>
                <div className="mt-2 text-base text-text-secondary md:text-lg">
                  {item.reading || "—"}
                </div>
                <h1 className="mt-4 font-display text-3xl font-bold text-text-primary md:text-4xl">
                  {item.meaning || "No meaning provided."}
                </h1>
              </div>

              <div className="flex flex-wrap items-center gap-2 md:gap-3">
                <FavoriteButton {...favorites.forItem(vocabularyId)} />
                <button
                  type="button"
                  title="Pronounce"
                  aria-label="Pronounce"
                  onClick={speak}
                  disabled={!canSpeak || !item.japanese}
                  className="icon-btn bg-surface-raised hover:bg-hover"
                >
                  <SpeakerHighIcon size={20} aria-hidden="true" />
                </button>
                <div className="flex h-11 shrink-0 items-center justify-center rounded-xl bg-surface-raised px-2 text-text-secondary sm:px-4">
                  <div className="text-sm font-semibold leading-tight text-text-primary">
                    N{item.difficulty_level ?? "—"}
                  </div>
                </div>

                {/* button to jisho url */}
                {item.jisho_url && (
                  <a
                    href={item.jisho_url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="btn btn-primary h-11"
                  >
                    Open in Jisho <ArrowUpRightIcon size={20} weight="bold" aria-hidden="true" className="shrink-0" />
                  </a>
                )}
              </div>
            </div>
          </section>

          {resolveExample(item).source !== "none" && (
            <section className="">
              <DetailRow label="Example Sentence">
                <ExampleSentence item={item} />
              </DetailRow>
            </section>
          )}
          <section className="grid gap-4 md:grid-cols-2">
            <DetailRow label="Tags">
              <div className="flex flex-wrap gap-2">
                {(item.tags || []).length > 0
                  ? item.tags.map((tag) => (
                      <span key={tag} className="chip text-xs">
                        {tag}
                      </span>
                    ))
                  : "—"}
              </div>
            </DetailRow>
            <DetailRow label="Linked Kanji">
              {item.linked_kanjis && item.linked_kanjis.length > 0 ? (
                <div className="flex flex-wrap gap-2">
                  {item.linked_kanjis.map((kanji) => (
                    <button
                      onClick={() => navigate(`/kanji/${kanji.kanji_id}`)}
                      type="button"
                      key={kanji.kanji_id}
                      className="chip min-h-11 min-w-11 justify-center font-cjk text-base hover:bg-hover hover:text-primary-text"
                    >
                      {kanji.kanji}
                    </button>
                  ))}
                </div>
              ) : (
                <span className="text-text-muted">—</span>
              )}
            </DetailRow>
          </section>
        </div>
      ) : null}
    </div>
  );
}
