interface FinishScreenProps {
  onNewGame: () => void;
  backgroundUrl?: string | null;
}

export function FinishScreen({
  onNewGame,
  backgroundUrl = null,
}: FinishScreenProps) {
  return (
    <main className="screen screen--finish" data-testid="finish-screen">
      {backgroundUrl ? (
        <img
          className="stage-bg"
          src={backgroundUrl}
          alt=""
          aria-hidden="true"
          data-testid="finish-background"
        />
      ) : null}
      <span className="stage-scrim" aria-hidden="true" />

      <section className="finish__card marquee-panel">
        <p className="welcome__eyebrow">Fin de la partida</p>
        <h1>Gracias por jugar</h1>
        <p>
          Cada persona conserva el regalo que tenga. Si alguno sigue cerrado,
          este es el momento de abrirlo.
        </p>
        <button
          type="button"
          className="button button--play button--large"
          onClick={onNewGame}
          data-testid="new-game-button"
        >
          Volver a la bienvenida
        </button>
      </section>
    </main>
  );
}
