import { roundProgress } from '../../domain/turnOrder';
import { Modal } from '../components/Modal';

interface RecoveryDialogProps {
  round: number;
  players: number;
  confirmedTurns: number;
  savedAt: number;
  segment?: 'discovery' | 'conquest' | null;
  freezeRemaining?: number | null;
  onResume: () => void;
  onDiscard: () => void;
}

export function RecoveryDialog({
  round,
  players,
  confirmedTurns,
  savedAt,
  segment = null,
  freezeRemaining = null,
  onResume,
  onDiscard,
}: RecoveryDialogProps) {
  const saved = new Date(savedAt).toLocaleString('es-ES');
  const progress = roundProgress(confirmedTurns, players);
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
          <dt>Progreso de ronda</dt>
          <dd>
            {progress}/{players}
          </dd>
        </div>
        <div className="summary__item">
          <dt>Turnos efectivos</dt>
          <dd>{confirmedTurns}</dd>
        </div>
        {segment ? (
          <div className="summary__item">
            <dt>Fase</dt>
            <dd>{segment === 'discovery' ? 'Descubrimiento' : 'Conquista'}</dd>
          </div>
        ) : null}
        {freezeRemaining !== null ? (
          <div className="summary__item">
            <dt>Congelado</dt>
            <dd>{freezeRemaining} turnos</dd>
          </div>
        ) : null}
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
