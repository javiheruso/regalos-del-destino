import type { GameState } from '../../engine/types';
import type { Controls } from '../../engine/types';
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
  const spinning = state.phase === 'spinning';
  const awaitingVoice =
    state.phase === 'intro' || state.phase === 'narrating-main';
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
            <span className="stat__label">Jugador</span>
            <strong className="stat__value">
              {state.player}/{state.config.players}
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
        </div>
      </header>

      {state.pendingEnd ? (
        <p className="alert alert--warning" role="status">
          Se ha agotado el tiempo: la partida terminará al confirmar este turno.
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

      {awaitingVoice ? (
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
        <button
          type="button"
          className="button button--play button--huge"
          onClick={onAdvance}
          disabled={!controls.canAdvance}
          data-testid="advance-button"
        >
          SIGUIENTE JUGADOR
        </button>
      </div>

      <div className="volumes" aria-label="Volumen">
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

      {state.paused ? (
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
