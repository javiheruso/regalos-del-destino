import { useState } from 'react';
import type { ActionDefinition, ActionType } from '../../domain/actions';
import { isEffectBearingFactory } from '../../domain/actions';
import {
  addCustomAction,
  deleteAction,
  EFFECT_LABELS,
  moveAction,
  restoreFactoryDefaults,
  updateAction,
  validateActionsForStart,
} from '../../domain/actionEditing';
import {
  validateConfig,
  type CompletionMode,
  type SessionConfig,
} from '../../domain/session';
import {
  resolveActionMedia,
  resolveMediaUrl,
  type MediaManifest,
} from '../../resources/manifest';
import { Modal } from '../components/Modal';
import type { AssetKind } from '../../persistence/types';

interface UploadResult {
  ref: string | null;
  url: string | null;
  error: string | null;
}

interface ControlPanelProps {
  config: SessionConfig;
  actions: ActionDefinition[];
  manifest: MediaManifest;
  assetUrls: Record<string, string>;
  baseUrl: string;
  storageError: string | null;
  onSave: (config: SessionConfig, actions: ActionDefinition[]) => Promise<void>;
  onClose: () => void;
  onUploadAsset: (file: File, kind: AssetKind) => Promise<UploadResult>;
}

const TYPE_LABELS: Record<ActionType, string> = {
  normal: 'Normal',
  repeat: 'Repetir turno',
  lose: 'Perder turno',
};

export function ControlPanel({
  config,
  actions,
  manifest,
  assetUrls,
  baseUrl,
  storageError,
  onSave,
  onClose,
  onUploadAsset,
}: ControlPanelProps) {
  const [draftConfig, setDraftConfig] = useState<SessionConfig>(config);
  const [draftActions, setDraftActions] = useState<ActionDefinition[]>(actions);
  const [newName, setNewName] = useState('');
  const [errors, setErrors] = useState<string[]>([]);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);

  function patchConfig(patch: Partial<SessionConfig>) {
    setDraftConfig((current) => ({ ...current, ...patch }));
    setSaved(false);
  }

  function patchAction(id: string, patch: Parameters<typeof updateAction>[2]) {
    setDraftActions((current) => updateAction(current, id, patch));
    setSaved(false);
  }

  async function handleUpload(actionId: string, kind: AssetKind, file: File | undefined) {
    if (!file) return;
    const result = await onUploadAsset(file, kind);
    if (result.error || !result.ref) {
      setUploadError(result.error ?? 'No se pudo guardar el archivo.');
      return;
    }
    setUploadError(null);
    // Previews resolve from the shared asset-URL map instead of caching a URL:
    // the map revokes and recreates object URLs on every refresh, so a cached
    // copy could point at a revoked URL.
    patchAction(actionId, kind === 'image' ? { image: result.ref } : { audio: result.ref });
  }

  async function handleSave() {
    const configCheck = validateConfig(draftConfig);
    const actionCheck = validateActionsForStart(draftActions, draftConfig);
    const nextErrors = [...configCheck.errors, ...actionCheck.errors];
    if (nextErrors.length > 0) {
      setErrors(nextErrors);
      return;
    }
    setErrors([]);
    setSaving(true);
    try {
      await onSave(draftConfig, draftActions);
      setSaved(true);
    } catch (error) {
      setErrors([error instanceof Error ? error.message : 'No se pudo guardar.']);
    } finally {
      setSaving(false);
    }
  }

  function handleAddAction() {
    if (newName.trim().length === 0) return;
    setDraftActions((current) => addCustomAction(current, { name: newName.trim() }));
    setNewName('');
    setSaved(false);
  }

  function handleRestore() {
    if (!window.confirm('¿Restaurar las acciones predeterminadas y borrar las personalizadas?')) {
      return;
    }
    setDraftActions(restoreFactoryDefaults());
    setSaved(false);
  }

  function imageFor(action: ActionDefinition): string | null {
    const media = resolveActionMedia(action, manifest);
    return resolveMediaUrl(baseUrl, media.image, assetUrls);
  }

  function audioFor(action: ActionDefinition): string | null {
    const media = resolveActionMedia(action, manifest);
    return resolveMediaUrl(baseUrl, media.audio, assetUrls);
  }

  const activeDrafts = draftActions.filter((action) => action.active);
  const discoveryTotal = activeDrafts.reduce(
    (total, action) => total + (action.weights?.discovery ?? 0),
    0,
  );
  const conquestTotal = activeDrafts.reduce(
    (total, action) => total + (action.weights?.conquest ?? 0),
    0,
  );

  function patchWeights(
    action: ActionDefinition,
    segment: 'discovery' | 'conquest',
    value: number,
  ) {
    patchAction(action.id, {
      weights: { ...action.weights, [segment]: value },
    });
  }

  return (
    <Modal title="Ajustes y acciones" onClose={onClose}>
      <div className="control-panel" data-testid="control-panel">
        <section className="panel-section">
          <h3>Partida</h3>
          <div className="field-grid">
            <label>
              Jugadores
              <input
                type="number"
                min={2}
                value={draftConfig.players}
                onChange={(event) => patchConfig({ players: Number(event.target.value) })}
              />
            </label>
            <label>
              Rondas
              <input
                type="number"
                min={1}
                value={draftConfig.rounds}
                onChange={(event) => patchConfig({ rounds: Number(event.target.value) })}
              />
            </label>
            <label>
              Duración (min)
              <input
                type="number"
                min={1}
                value={draftConfig.durationMinutes}
                onChange={(event) =>
                  patchConfig({ durationMinutes: Number(event.target.value) })
                }
              />
            </label>
            <label>
              Finalización
              <select
                value={draftConfig.completionMode}
                onChange={(event) =>
                  patchConfig({
                    completionMode: event.target.value as CompletionMode,
                  })
                }
              >
                <option value="rounds">Rondas</option>
                <option value="time">Tiempo</option>
                <option value="first">Lo que ocurra primero</option>
              </select>
            </label>
          </div>
        </section>

        <section className="panel-section">
          <h3>Fases</h3>
          <div className="field-grid">
            <label className="checkbox">
              <input
                type="checkbox"
                checked={draftConfig.phasesEnabled}
                onChange={(event) =>
                  patchConfig({ phasesEnabled: event.target.checked })
                }
                data-testid="toggle-phases"
              />
              Activar fases (descubrimiento y conquista)
            </label>
            <label>
              Congelación (turnos efectivos)
              <input
                type="number"
                min={1}
                max={10}
                value={draftConfig.freezeTurns}
                onChange={(event) =>
                  patchConfig({ freezeTurns: Number(event.target.value) })
                }
              />
            </label>
          </div>
          {!draftConfig.phasesEnabled ? (
            <p
              className="alert alert--warning"
              role="status"
              data-testid="phases-off-warning"
            >
              Con las fases desactivadas no se producirá la apertura colectiva
              al 40%.
            </p>
          ) : null}
          {draftConfig.phasesEnabled ? (
            <>
              <p className="muted">
                Reparto fijo 40% descubrimiento / 60% conquista. Los pesos son
                relativos; se normalizan sobre las acciones activas con peso.
              </p>
              <div className="weights">
                <div className="weights__head">
                  <span>Acción</span>
                  <span>Descubrimiento</span>
                  <span>Conquista</span>
                </div>
                {draftActions.map((action) => (
                  <div className="weights__row" key={action.id}>
                    <span className="weights__name">{action.name}</span>
                    <input
                      type="number"
                      min={0}
                      max={100}
                      value={action.weights?.discovery ?? 0}
                      disabled={!action.active}
                      onChange={(event) =>
                        patchWeights(
                          action,
                          'discovery',
                          Number(event.target.value),
                        )
                      }
                      aria-label={`Peso de descubrimiento de ${action.name}`}
                    />
                    <input
                      type="number"
                      min={0}
                      max={100}
                      value={action.weights?.conquest ?? 0}
                      disabled={!action.active}
                      onChange={(event) =>
                        patchWeights(
                          action,
                          'conquest',
                          Number(event.target.value),
                        )
                      }
                      aria-label={`Peso de conquista de ${action.name}`}
                    />
                  </div>
                ))}
                <div className="weights__totals">
                  <span>Totales</span>
                  <strong data-testid="discovery-total">{discoveryTotal}</strong>
                  <strong data-testid="conquest-total">{conquestTotal}</strong>
                </div>
              </div>
            </>
          ) : (
            <p className="muted">
              Se usará un sorteo uniforme entre las acciones activas.
            </p>
          )}
        </section>

        <section className="panel-section">
          <h3>Tiempos y comentarios</h3>
          <div className="field-grid">
            <label>
              Duración del giro (s)
              <input
                type="number"
                min={1}
                step={0.5}
                value={draftConfig.spinDurationMs / 1000}
                onChange={(event) =>
                  patchConfig({ spinDurationMs: Number(event.target.value) * 1000 })
                }
              />
            </label>
            <label>
              Comentario específico (s)
              <input
                type="number"
                min={0}
                value={draftConfig.specificDelayMs / 1000}
                onChange={(event) =>
                  patchConfig({ specificDelayMs: Number(event.target.value) * 1000 })
                }
              />
            </label>
            <label>
              Comentarios genéricos (s)
              <input
                type="number"
                min={0}
                value={draftConfig.genericDelayMs / 1000}
                onChange={(event) =>
                  patchConfig({ genericDelayMs: Number(event.target.value) * 1000 })
                }
              />
            </label>
          </div>
          <div className="checkbox-row">
            {(['spin', 'specific', 'generic'] as const).map((key) => (
              <label key={key} className="checkbox">
                <input
                  type="checkbox"
                  checked={draftConfig.comments[key]}
                  onChange={(event) =>
                    patchConfig({
                      comments: { ...draftConfig.comments, [key]: event.target.checked },
                    })
                  }
                />
                {key === 'spin'
                  ? 'Comentarios de giro'
                  : key === 'specific'
                    ? 'Comentarios específicos'
                    : 'Comentarios genéricos'}
              </label>
            ))}
          </div>
          <div className="field-grid">
            <label>
              Volumen del presentador
              <input
                type="range"
                min={0}
                max={1}
                step={0.05}
                value={draftConfig.voiceVolume}
                onChange={(event) => patchConfig({ voiceVolume: Number(event.target.value) })}
              />
            </label>
            <label>
              Volumen de música
              <input
                type="range"
                min={0}
                max={1}
                step={0.05}
                value={draftConfig.musicVolume}
                onChange={(event) => patchConfig({ musicVolume: Number(event.target.value) })}
              />
            </label>
            <label>
              Volumen de efectos
              <input
                type="range"
                min={0}
                max={1}
                step={0.05}
                value={draftConfig.sfxVolume}
                onChange={(event) => patchConfig({ sfxVolume: Number(event.target.value) })}
              />
            </label>
          </div>
        </section>

        <section className="panel-section">
          <div className="section-heading">
            <h3>Acciones</h3>
            <button type="button" className="button button--ghost" onClick={handleRestore}>
              Restaurar predeterminadas
            </button>
          </div>

          {uploadError ? (
            <p className="alert alert--error" role="alert">
              {uploadError}
            </p>
          ) : null}

          <ul className="action-list">
            {draftActions.map((action, index) => {
              const imageUrl = imageFor(action);
              const audioUrl = audioFor(action);
              return (
                <li className="action-row" key={action.id} data-testid={`action-row-${action.id}`}>
                  <div className="action-row__preview">
                    {imageUrl ? (
                      <img src={imageUrl} alt={action.name} />
                    ) : (
                      <span className="action-row__fallback">{action.name}</span>
                    )}
                  </div>
                  <div className="action-row__fields">
                    <label>
                      Nombre
                      <input
                        type="text"
                        value={action.name}
                        onChange={(event) =>
                          patchAction(action.id, { name: event.target.value })
                        }
                      />
                    </label>
                    <label>
                      Descripción
                      <input
                        type="text"
                        value={action.description}
                        onChange={(event) =>
                          patchAction(action.id, { description: event.target.value })
                        }
                      />
                    </label>
                    <label>
                      Efecto
                      <input
                        type="text"
                        readOnly
                        value={EFFECT_LABELS[action.effect]}
                        data-testid={`effect-${action.id}`}
                      />
                    </label>
                    <label>
                      Tipo
                      <select
                        value={action.type}
                        disabled={isEffectBearingFactory(action)}
                        onChange={(event) =>
                          patchAction(action.id, {
                            type: event.target.value as ActionType,
                          })
                        }
                      >
                        {Object.entries(TYPE_LABELS).map(([value, label]) => (
                          <option value={value} key={value}>
                            {label}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label className="checkbox">
                      <input
                        type="checkbox"
                        checked={action.active}
                        onChange={(event) =>
                          patchAction(action.id, { active: event.target.checked })
                        }
                        data-testid={`toggle-active-${action.id}`}
                      />
                      Activa
                    </label>
                    <label>
                      Imagen
                      <input
                        type="file"
                        accept="image/png,image/jpeg,image/webp"
                        onChange={(event) =>
                          void handleUpload(action.id, 'image', event.target.files?.[0])
                        }
                      />
                    </label>
                    <label>
                      Audio principal
                      <input
                        type="file"
                        accept="audio/*"
                        onChange={(event) =>
                          void handleUpload(action.id, 'audio', event.target.files?.[0])
                        }
                      />
                    </label>
                    {audioUrl ? (
                      <audio controls preload="none" src={audioUrl} className="audio-preview" />
                    ) : (
                      <p className="muted">Sin audio: se continuará sin locución.</p>
                    )}
                  </div>
                  <div className="action-row__tools">
                    <button
                      type="button"
                      className="button button--ghost"
                      onClick={() =>
                        setDraftActions((current) => moveAction(current, action.id, -1))
                      }
                      disabled={index === 0}
                      aria-label={`Subir ${action.name}`}
                    >
                      ↑
                    </button>
                    <button
                      type="button"
                      className="button button--ghost"
                      onClick={() =>
                        setDraftActions((current) => moveAction(current, action.id, 1))
                      }
                      disabled={index === draftActions.length - 1}
                      aria-label={`Bajar ${action.name}`}
                    >
                      ↓
                    </button>
                    {!action.isFactory ? (
                      <button
                        type="button"
                        className="button button--danger"
                        onClick={() =>
                          setDraftActions((current) => deleteAction(current, action.id))
                        }
                        aria-label={`Eliminar ${action.name}`}
                      >
                        Eliminar
                      </button>
                    ) : null}
                  </div>
                </li>
              );
            })}
          </ul>

          <div className="add-action">
            <label>
              Nueva acción
              <input
                type="text"
                value={newName}
                onChange={(event) => setNewName(event.target.value)}
                placeholder="Nombre de la acción"
              />
            </label>
            <button type="button" className="button button--secondary" onClick={handleAddAction}>
              Añadir acción
            </button>
          </div>
        </section>

        {errors.length > 0 ? (
          <ul className="alert alert--error" role="alert">
            {errors.map((error) => (
              <li key={error}>{error}</li>
            ))}
          </ul>
        ) : null}
        {storageError ? (
          <p className="alert alert--warning" role="alert">
            {storageError}
          </p>
        ) : null}
        {saved ? (
          <p className="alert alert--success" role="status">
            Cambios guardados.
          </p>
        ) : null}

        <div className="modal__actions">
          <button
            type="button"
            className="button button--primary"
            onClick={() => void handleSave()}
            disabled={saving}
            data-testid="save-settings"
          >
            {saving ? 'Guardando…' : 'Guardar'}
          </button>
          <button type="button" className="button button--ghost" onClick={onClose}>
            Cerrar
          </button>
        </div>
      </div>
    </Modal>
  );
}
