import { Modal } from '../components/Modal';

interface RecoveryDialogProps {
  round: number;
  player: number;
  players: number;
  confirmedTurns: number;
  savedAt: number;
  onResume: () => void;
  onDiscard: () => void;
}

export function RecoveryDialog({
  round,
  player,
  players,
  confirmedTurns,
  savedAt,
  onResume,
  onDiscard,
}: RecoveryDialogProps) {
  const saved = new Date(savedAt).toLocaleString('es-ES');
  return (
    <Modal title="Partida recuperable">
      <p>
        Se encontró una partida guardada el {saved}. Se recuperará en pausa y no
        se repetirá ningún sorteo.
      </p>
      <dl className="summary summary--compact">
        <div className="summary__item">
          <dt>Ronda</dt>
          <dd>{round}</dd>
        </div>
        <div className="summary__item">
          <dt>Jugador</dt>
          <dd>
            {player}/{players}
          </dd>
        </div>
        <div className="summary__item">
          <dt>Turnos confirmados</dt>
          <dd>{confirmedTurns}</dd>
        </div>
      </dl>
      <div className="modal__actions">
        <button
          type="button"
          className="button button--primary"
          onClick={onResume}
          data-testid="recover-resume"
        >
          Cargar partida
        </button>
        <button
          type="button"
          className="button button--danger"
          onClick={onDiscard}
          data-testid="recover-discard"
        >
          Descartar
        </button>
      </div>
    </Modal>
  );
}
