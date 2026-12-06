import { useState } from 'react';
import type { ActionDefinition } from '../../domain/actions';
import type { SessionConfig } from '../../domain/session';
import { modeLabel } from '../format';

interface WelcomeScreenProps {
  config: SessionConfig;
  actions: ActionDefinition[];
  errors: string[];
  onStart: () => void;
  onOpenSettings: () => void;
  /**
   * True whenever the discovery/conquest phases are off, whether they were
   * migrated from V1 or switched off explicitly. With phases off there is no
   * collective opening at 40%, so the welcome screen must say so.
   */
  phasesOff?: boolean;
  /** True when the current settings came from a V1 migration. */
  migratedFromV1?: boolean;
  backgroundUrl?: string | null;
}

export function WelcomeScreen({
  config,
  actions,
  errors,
  onStart,
  onOpenSettings,
  phasesOff = false,
  migratedFromV1 = false,
  backgroundUrl = null,
}: WelcomeScreenProps) {
  const active = actions.filter((action) => action.active).length;
  // The approved artwork carries the wordmark, so on wide screens the HTML
  // title is hidden to avoid duplication. On narrow screens the background is
  // cropped and the baked title may be cut off, so the title stays visible; the
  // same happens when the image fails to load.
  const [backgroundFailed, setBackgroundFailed] = useState(false);
  const showBackground = Boolean(backgroundUrl) && !backgroundFailed;

  return (
    <main className="screen screen--welcome" data-testid="welcome-screen">
      {showBackground ? (
        <img
          className="stage-bg"
          src={backgroundUrl ?? undefined}
          alt=""
          aria-hidden="true"
          data-testid="welcome-background"
          onError={() => setBackgroundFailed(true)}
        />
      ) : null}
      <span className="stage-scrim" aria-hidden="true" />

      <section className="welcome__dock marquee-panel">
        <div className="welcome__hero">
          <p className="welcome__eyebrow">Concurso de fiestas</p>
          <h1
            className={`welcome__title${
              showBackground ? ' welcome__title--over-background' : ''
            }`}
          >
            Regalos del Destino
          </h1>
          <p className="welcome__subtitle">
            Sortea acciones, sigue los turnos y deja que la voz del presentador
            marque el ritmo de la partida.
          </p>
        </div>

        <dl className="summary summary--compact" aria-label="Resumen de la partida">
          <div className="summary__item">
            <dt>Jugadores</dt>
            <dd>{config.players}</dd>
          </div>
          <div className="summary__item">
            <dt>Rondas</dt>
            <dd>{config.rounds}</dd>
          </div>
          <div className="summary__item">
            <dt>Duración</dt>
            <dd>{config.durationMinutes} min</dd>
          </div>
          <div className="summary__item">
            <dt>Finalización</dt>
            <dd>{modeLabel(config.completionMode)}</dd>
          </div>
          <div className="summary__item">
            <dt>Acciones activas</dt>
            <dd>{active}</dd>
          </div>
        </dl>

        {phasesOff ? (
          <div
            className="alert alert--warning welcome__migrated"
            role="status"
            data-testid="phases-off-notice"
          >
            {migratedFromV1 ? (
              <p>
                Tu configuración se migró desde la V1 y las fases de
                descubrimiento y conquista quedaron desactivadas para conservar
                tus ajustes. No se han activado automáticamente.
              </p>
            ) : null}
            <p>
              Con las fases desactivadas no habrá apertura colectiva al llegar
              al 40%: el sorteo usa una única bolsa de acciones durante toda la
              partida.
            </p>
            <button
              type="button"
              className="button button--secondary"
              onClick={onOpenSettings}
              data-testid="phases-off-settings"
            >
              Revisar en Ajustes
            </button>
          </div>
        ) : null}

        {errors.length > 0 ? (
          <ul className="alert alert--error" role="alert">
            {errors.map((error) => (
              <li key={error}>{error}</li>
            ))}
          </ul>
        ) : null}

        <div className="welcome__actions">
          <button
            type="button"
            className="button button--play button--large"
            onClick={onStart}
            disabled={errors.length > 0}
            data-testid="start-button"
          >
            EMPEZAR PARTIDA
          </button>
          <button
            type="button"
            className="button button--secondary"
            onClick={onOpenSettings}
            data-testid="open-settings"
          >
            Ajustes y acciones
          </button>
        </div>

        <p className="welcome__hint">
          No hay giros automáticos. La partida empieza solo cuando pulses el botón.
        </p>
      </section>
    </main>
  );
}
