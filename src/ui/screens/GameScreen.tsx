import { useState } from 'react';
import type { GameState } from '../../engine/types';
import type { Controls } from '../../engine/types';
import { finalStretchActive } from '../../domain/finalStretch';
import { roundProgress } from '../../domain/turnOrder';
import { formatElapsed, formatRemaining } from '../format';
import { Roller, type RollerItem } from '../components/Roller';

interface GameScreenProps {
  state: GameState;
  controls: Controls;
  items: RollerItem[];
  resultImage: string | null;
  remaining: number;
  elapsed: number;
  storageError: string | null;
  onSpin: () => void;
  onAdvance: () => void;
  onOpeningEnded: () => void;
  onBreakFreeze: (breakFreeze: boolean) => void;
  onPause: () => void;
  onResume: () => void;
  onAbandon: () => void;
  onVoiceVolume: (volume: number) => void;
  onMusicVolume: (volume: number) => void;
  onSfxVolume: (volume: number) => void;
  onFullscreen: () => void;
  onSkipNarration: () => void;
  onReactivateAudio: () => void;
  backgroundUrl?: string | null;
  logoUrl?: string | null;
}

function segmentLabel(state: GameState): string | null {
  if (!state.config.phasesEnabled) return null;
  if (state.phase === 'collective-opening') return 'Apertura colectiva';
  return state.segment === 'discovery' ? 'Descubrimiento' : 'Conquista';
}

export function GameScreen({
  state,
  controls,
  items,
  resultImage,
  remaining,
  elapsed,
  storageError,
  onSpin,
  onAdvance,
  onOpeningEnded,
  onBreakFreeze,
  onPause,
  onResume,
  onAbandon,
  onVoiceVolume,
  onMusicVolume,
  onSfxVolume,
  onFullscreen,
  onSkipNarration,
  onReactivateAudio,
  backgroundUrl = null,
  logoUrl = null,
}: GameScreenProps) {
  const [audioOpen, setAudioOpen] = useState(false);
  const spinning = state.phase === 'spinning';
  const opening = state.phase === 'collective-opening';
  const awaitingVoice =
    state.phase === 'intro' ||
    state.phase === 'narrating-main' ||
    opening;
  const resultName = spinning ? null : (state.result?.actionName ?? null);
  const resultAction = state.result
    ? (state.actions.find((action) => action.id === state.result?.actionId) ??
      null)
    : null;
  const resultDescription = spinning ? null : (resultAction?.description ?? null);
  const timerValue =
    state.config.completionMode === 'rounds'
      ? formatElapsed(elapsed)
      : formatRemaining(remaining);
  const timerLabel =
    state.config.completionMode === 'rounds' ? 'Tiempo jugado' : 'Tiempo restante';
  const segment = segmentLabel(state);
  const freezeRemaining = state.activeFreeze?.remaining ?? null;
  const directionLabel = state.direction === 1 ? 'Horario' : 'Antihorario';
  const finalStretch = finalStretchActive(state.finalStretchWarnings);
  const terminal = controls.terminal;

  return (
    <main className="screen screen--game" data-testid="game-screen">
      {backgroundUrl ? (
        <img
          className="stage-bg"
          src={backgroundUrl}
          alt=""
          aria-hidden="true"
          data-testid="game-background"
        />
      ) : null}
      <span className="stage-scrim" aria-hidden="true" />

      <header className="game__header">
        {logoUrl ? (
          <img
            className="game__logo"
            src={logoUrl}
            alt="Regalos del Destino"
            data-testid="game-logo"
          />
        ) : null}
        <div className="game__stats">
          <div className="stat">
            <span className="stat__label">Ronda</span>
            <strong className="stat__value">
              {state.round}/{state.config.rounds}
            </strong>
          </div>
          <div className="stat">
            <span className="stat__label">Progreso de ronda</span>
            <strong className="stat__value" data-testid="round-progress">
              {roundProgress(state.confirmedTurns, state.config.players)}/
              {state.config.players}
            </strong>
          </div>
          <div className="stat">
            <span className="stat__label">{timerLabel}</span>
            <strong className="stat__value" data-testid="timer">
              {timerValue}
            </strong>
          </div>
        </div>
        <div className="game__header-actions">
          <button
            type="button"
            className="button button--ghost"
            onClick={onFullscreen}
          >
            Pantalla completa
          </button>
          <button
            type="button"
            className="button button--ghost"
            onClick={onPause}
            disabled={!controls.canPause || state.paused}
            data-testid="pause-button"
          >
            Pausa
          </button>
          <div className="audio-toggle">
            <button
              type="button"
              className={`button button--ghost audio-toggle__button${
                audioOpen ? ' audio-toggle__button--open' : ''
              }`}
              aria-expanded={audioOpen}
              aria-controls="game-audio-settings"
              aria-label={
                audioOpen ? 'Ocultar ajustes de audio' : 'Mostrar ajustes de audio'
              }
              onClick={() => setAudioOpen((open) => !open)}
              data-testid="toggle-game-audio-settings"
            >
              <svg
                className="audio-toggle__icon"
                viewBox="0 0 24 24"
                aria-hidden="true"
                focusable="false"
                data-testid="audio-toggle-icon"
              >
                <path d="M4 9v6h4l5 4V5L8 9H4z" fill="currentColor" />
                <path
                  d="M16.5 8.5a5 5 0 0 1 0 7M19 6a8.5 8.5 0 0 1 0 12"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                />
              </svg>
            </button>
            {audioOpen ? (
              <div
                id="game-audio-settings"
                className="volumes audio-toggle__panel"
                aria-label="Volumen"
                data-testid="game-audio-settings"
              >
                <label>
                  Presentador
                  <input
                    type="range"
                    min={0}
                    max={1}
                    step={0.05}
                    value={state.config.voiceVolume}
                    onChange={(event) => onVoiceVolume(Number(event.target.value))}
                    aria-label="Volumen del presentador"
                  />
                </label>
                <label>
                  Música
                  <input
                    type="range"
                    min={0}
                    max={1}
                    step={0.05}
                    value={state.config.musicVolume}
                    onChange={(event) => onMusicVolume(Number(event.target.value))}
                    aria-label="Volumen de música"
                  />
                </label>
                <label>
                  Efectos
                  <input
                    type="range"
                    min={0}
                    max={1}
                    step={0.05}
                    value={state.config.sfxVolume}
                    onChange={(event) => onSfxVolume(Number(event.target.value))}
                    aria-label="Volumen de efectos"
                  />
                </label>
              </div>
            ) : null}
          </div>
        </div>
      </header>

      <div className="game__badges" aria-live="polite">
        {segment ? (
          <span className="badge badge--segment" data-testid="segment-badge">
            {segment}
          </span>
        ) : null}
        <span className="badge badge--direction" data-testid="direction">
          Sentido · {directionLabel}
        </span>
        {freezeRemaining !== null ? (
          <span className="badge badge--freeze" data-testid="freeze-badge">
            Congelado ({freezeRemaining})
          </span>
        ) : null}
        {finalStretch ? (
          <span
            className="badge badge--final-stretch"
            data-testid="final-stretch-badge"
          >
            Recta final
          </span>
        ) : null}
        {opening ? (
          <span className="visually-hidden">
            El temporizador está en pausa durante la apertura.
          </span>
        ) : null}
      </div>

      {state.pendingEnd ? (
        <p className="alert alert--warning" role="status">
          Se ha agotado el tiempo: la partida terminará cuando se cierre este
          turno.
        </p>
      ) : null}
      {state.error && !state.audioBlocked ? (
        <p className="alert alert--error" role="alert">
          {state.error}
        </p>
      ) : null}
      {state.audioBlocked ? (
        <p className="alert alert--warning" role="status">
          {state.error ?? 'El navegador bloqueó el audio.'}{' '}
          <button
            type="button"
            className="button button--ghost"
            onClick={onReactivateAudio}
            data-testid="reactivate-audio"
          >
            Reactivar audio
          </button>
        </p>
      ) : null}
      {storageError ? (
        <p className="alert alert--warning" role="alert">
          {storageError}
        </p>
      ) : null}

      <div className="game__stage">
        <Roller
          spinning={spinning}
          resultName={resultName}
          resultImage={resultImage}
          resultDescription={resultDescription}
          resultId={state.result?.actionId ?? null}
          items={items}
          spinDurationMs={state.config.spinDurationMs}
        />
      </div>

      {opening ? (
        <section className="opening-panel marquee-panel" data-testid="opening-panel">
          <h2>Apertura colectiva</h2>
          <p>Es el momento de abrir todos los regalos.</p>
          <p className="muted">
            El temporizador está en pausa durante la apertura.
          </p>
          <div className="opening-panel__actions">
            <button
              type="button"
              className="button button--play button--large"
              onClick={onOpeningEnded}
              data-testid="opening-continue"
            >
              Continuar
            </button>
            <button
              type="button"
              className="button button--secondary"
              onClick={onOpeningEnded}
              data-testid="opening-continue-silent"
            >
              Continuar sin voz
            </button>
          </div>
        </section>
      ) : null}

      {awaitingVoice && !opening ? (
        <div className="game__voice-fallback">
          <p className="muted">
            Si la locución no empieza, puedes continuar sin voz.
          </p>
          <button
            type="button"
            className="button button--secondary"
            onClick={onSkipNarration}
            data-testid="skip-narration"
          >
            Continuar sin voz
          </button>
        </div>
      ) : null}

      {!opening && terminal ? (
        <p className="muted courtesy-hint" data-testid="terminal-close-hint">
          La partida se cerrará sola al terminar la cortesía.
        </p>
      ) : null}
      {!opening && !terminal && state.phase === 'executing-action' && controls.canAdvance ? (
        <p className="muted courtesy-hint" data-testid="courtesy-hint">
          Usa «Siguiente jugador» para confirmar el turno. La última acción se
          cierra sola tras la cortesía.
        </p>
      ) : null}

      {!opening ? (
        <div className="game__controls">
          <button
            type="button"
            className="button button--spin button--huge"
            onClick={onSpin}
            disabled={!controls.canSpin}
            data-testid="spin-button"
          >
            GIRAR
          </button>
          {controls.canBreakFreeze ? (
            <div className="break-freeze" data-testid="break-freeze">
              <p className="break-freeze__question">¿Romper la congelación?</p>
              <div className="break-freeze__actions">
                <button
                  type="button"
                  className="button button--accent"
                  onClick={() => onBreakFreeze(true)}
                  data-testid="break-freeze-confirm"
                >
                  Sí, cancelar el contador
                </button>
                <button
                  type="button"
                  className="button button--secondary"
                  onClick={() => onBreakFreeze(false)}
                  data-testid="break-freeze-cancel"
                >
                  No, mantener la congelación
                </button>
              </div>
            </div>
          ) : (
            <button
              type="button"
              className="button button--play button--huge"
              onClick={onAdvance}
              disabled={!controls.canAdvance}
              data-testid="advance-button"
            >
              SIGUIENTE JUGADOR
            </button>
          )}
        </div>
      ) : null}

      {state.paused && !opening ? (
        <div className="pause-overlay" data-testid="pause-overlay">
          <div className="pause-overlay__card marquee-panel">
            <h2>Partida en pausa</h2>
            <p>El reloj y los comentarios están detenidos.</p>
            <div className="pause-overlay__actions">
              <button
                type="button"
                className="button button--play"
                onClick={onResume}
                data-testid="resume-button"
              >
                Reanudar
              </button>
              <button
                type="button"
                className="button button--danger"
                onClick={onAbandon}
                data-testid="abandon-button"
              >
                Abandonar partida
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </main>
  );
}
