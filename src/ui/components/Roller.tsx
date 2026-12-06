import { useState } from 'react';

export interface RollerItem {
  id: string;
  name: string;
  imageUrl: string | null;
}

interface RollerProps {
  spinning: boolean;
  resultName: string | null;
  resultImage: string | null;
  resultDescription?: string | null;
  /** Preselected action id; used only to end the visual strip on that card. */
  resultId?: string | null;
  items: RollerItem[];
  spinDurationMs: number;
}

/**
 * Rotates the list so the preselected action sits first. The strip animation
 * ends at `translateY(0)`, which shows the first card, so this makes the reel
 * decelerate onto the action the engine already chose without touching the
 * selection or the transition itself.
 */
function orderForResult(
  items: RollerItem[],
  resultId: string | null,
): RollerItem[] {
  if (!resultId) return items;
  const index = items.findIndex((item) => item.id === resultId);
  if (index <= 0) return items;
  return [...items.slice(index), ...items.slice(0, index)];
}

function MediaImage({
  src,
  name,
  decorative = false,
}: {
  src: string | null;
  name: string;
  decorative?: boolean;
}) {
  const [failed, setFailed] = useState(false);

  if (!src || failed) {
    return (
      <div className="roller__fallback" aria-hidden={decorative}>
        <span>{name}</span>
      </div>
    );
  }
  return (
    <img
      src={src}
      alt={decorative ? '' : name}
      aria-hidden={decorative}
      onError={() => setFailed(true)}
    />
  );
}

/**
 * A single vertical roller. The selected result is pre-chosen by the engine;
 * this component only represents it. At rest it shows one complete image.
 */
export function Roller({
  spinning,
  resultName,
  resultImage,
  resultDescription = null,
  resultId = null,
  items,
  spinDurationMs,
}: RollerProps) {
  const orderedItems = orderForResult(items, resultId);
  const stripItems =
    orderedItems.length > 0
      ? [...orderedItems, ...orderedItems, ...orderedItems]
      : [];

  return (
    <section
      className={`roller${spinning ? ' roller--spinning' : ''}`}
      aria-live="polite"
      data-testid="roller"
    >
      <div className="roller__marquee">
        <div className="roller__viewport">
          {spinning ? (
            stripItems.length > 0 ? (
              <div
                className="roller__strip"
                style={{ animationDuration: `${spinDurationMs}ms` }}
                data-testid="roller-strip"
              >
                {stripItems.map((item, index) => (
                  <div
                    className="roller__card"
                    key={`${item.id}-${index}`}
                    data-testid="roller-card"
                    data-action-id={item.id}
                  >
                    <MediaImage
                      key={`${item.id}-${index}-${item.imageUrl ?? 'none'}`}
                      src={item.imageUrl}
                      name={item.name}
                      decorative
                    />
                  </div>
                ))}
              </div>
            ) : (
              <div className="roller__placeholder" data-testid="roller-strip">
                <p>Girando…</p>
              </div>
            )
          ) : resultName ? (
            <div className="roller__result" data-testid="roller-result">
              <div className="roller__card roller__card--result">
                <MediaImage
                  key={resultImage ?? 'none'}
                  src={resultImage}
                  name={resultName}
                  decorative
                />
              </div>
            </div>
          ) : (
            <div className="roller__placeholder">
              <p>Listo para girar</p>
            </div>
          )}
        </div>
        <span className="roller__rail" aria-hidden="true" />
      </div>

      {spinning ? (
        <p className="roller__spinning-label">Girando…</p>
      ) : resultName ? (
        <div className="roller__caption">
          <p className="roller__name" data-testid="result-name">
            {resultName}
          </p>
          {resultDescription ? (
            <p className="roller__description">{resultDescription}</p>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}
