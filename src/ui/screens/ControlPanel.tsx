import { useEffect, useRef, useState } from 'react';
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

interface WeightInputProps {
  value: number;
  disabled: boolean;
  label: string;
  testId?: string;
  onChange: (value: number) => void;
}

/**
 * Numeric weight field that keeps the draft text under control.
 *
 * Selecting a `0` and typing `10` must replace the zero instead of producing
 * `010`, and an intentional `0` must still be possible. Normalizing on every
 * change (and clamping to 0..100) keeps the visible value in sync with the
 * integer weights the domain already validates.
 */
function WeightInput({
  value,
  disabled,
  label,
  testId,
  onChange,
}: WeightInputProps) {
  // While the user is editing we keep their normalized draft text; when the
  // field is idle the displayed value follows the controlled prop directly.
  const [draft, setDraft] = useState<string | null>(null);

  function commit(raw: string) {
    if (raw.trim() === '') {
      setDraft('');
      onChange(0);
      return;
    }
    const numeric = Number(raw);
    if (!Number.isFinite(numeric)) return;
    const clamped = Math.min(100, Math.max(0, Math.round(numeric)));
    setDraft(String(clamped));
    onChange(clamped);
  }

  return (
    <input
      type="number"
      inputMode="numeric"
      min={0}
      max={100}
      step={1}
      value={draft ?? String(value)}
      disabled={disabled}
      aria-label={label}
      data-testid={testId}
      onFocus={() => setDraft(String(value))}
      onChange={(event) => commit(event.target.value)}
      onBlur={() => setDraft(null)}
    />
  );
}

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
  // Audio settings start closed on the panel's main view; the explicit toggle
  // below is the only way to reveal them.
  const [audioOpen, setAudioOpen] = useState(false);
  const [editingActionId, setEditingActionId] = useState<string | null>(null);

  const detailBackRef = useRef<HTMLButtonElement>(null);
  const restoreFocusId = useRef<string | null>(null);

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
    setEditingActionId(null);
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

  function openActionDetails(id: string) {
    restoreFocusId.current = id;
    setEditingActionId(id);
  }

  function closeActionDetails() {
    setEditingActionId(null);
  }

  function handleDeleteAction(id: string) {
    setDraftActions((current) => deleteAction(current, id));
    setEditingActionId(null);
    setSaved(false);
  }

  function handleMoveAction(id: string, direction: -1 | 1) {
    setDraftActions((current) => moveAction(current, id, direction));
    setSaved(false);
  }

  const editingAction = editingActionId
    ? (draftActions.find((action) => action.id === editingActionId) ?? null)
    : null;
  const editingActionIndex = editingAction
    ? draftActions.findIndex((action) => action.id === editingAction.id)
    : -1;

  // Move focus into the detail view when it opens and give it back to the row
  // that triggered it when the user returns to the compact list.
  useEffect(() => {
    if (editingActionId) {
      detailBackRef.current?.focus();
      return;
    }
    const id = restoreFocusId.current;
    if (!id) return;
    restoreFocusId.current = null;
    document
      .querySelector<HTMLElement>(`[data-testid="open-action-${id}"]`)
      ?.focus();
  }, [editingActionId]);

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
                relativos; se normalizan sobre las acciones activas con peso y
                se editan en el detalle de cada acción.
              </p>
              <div className="weights__totals" aria-label="Totales de peso">
                <span>Totales</span>
                <span>
                  Descubrimiento{' '}
                  <strong data-testid="discovery-total">{discoveryTotal}</strong>
                </span>
                <span>
                  Conquista{' '}
                  <strong data-testid="conquest-total">{conquestTotal}</strong>
                </span>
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
        </section>

        <section className="panel-section">
          <div className="section-heading">
            <h3>Audio</h3>
            <button
              type="button"
              className="button button--ghost"
              aria-expanded={audioOpen}
              aria-controls="audio-settings"
              onClick={() => setAudioOpen((open) => !open)}
              data-testid="toggle-audio-settings"
            >
              {audioOpen ? 'Ocultar ajustes de audio' : 'Mostrar ajustes de audio'}
            </button>
          </div>
          <p className="muted">
            {audioOpen
              ? 'Ajusta el volumen de la voz, la música y los efectos.'
              : 'Los ajustes de audio están cerrados. Ábrelos para cambiar los volúmenes.'}
          </p>
          {audioOpen ? (
            <div id="audio-settings" className="field-grid" data-testid="audio-settings">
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
          ) : null}
        </section>

        <section className="panel-section">
          <div className="section-heading">
            <h3>Acciones</h3>
            {editingAction ? null : (
              <button type="button" className="button button--ghost" onClick={handleRestore}>
                Restaurar predeterminadas
              </button>
            )}
          </div>

          {uploadError ? (
            <p className="alert alert--error" role="alert">
              {uploadError}
            </p>
          ) : null}

          {editingAction ? (
            <div
              className="action-detail"
              data-testid={`action-detail-${editingAction.id}`}
              role="group"
              aria-labelledby={`action-detail-title-${editingAction.id}`}
            >
              <div className="action-detail__head">
                <button
                  ref={detailBackRef}
                  type="button"
                  className="button button--ghost"
                  onClick={closeActionDetails}
                  data-testid="action-detail-back"
                >
                  ← Volver a la lista
                </button>
                <h4 id={`action-detail-title-${editingAction.id}`}>
                  {editingAction.name || 'Acción sin nombre'}
                </h4>
              </div>

              <div className="action-detail__preview">
                {imageFor(editingAction) ? (
                  <img src={imageFor(editingAction) ?? undefined} alt={editingAction.name} />
                ) : (
                  <span className="action-row__fallback">{editingAction.name}</span>
                )}
              </div>

              <div className="action-row__fields">
                <label>
                  Nombre
                  <input
                    type="text"
                    value={editingAction.name}
                    onChange={(event) =>
                      patchAction(editingAction.id, { name: event.target.value })
                    }
                  />
                </label>
                <label>
                  Descripción
                  <input
                    type="text"
                    value={editingAction.description}
                    onChange={(event) =>
                      patchAction(editingAction.id, {
                        description: event.target.value,
                      })
                    }
                  />
                </label>
                <label>
                  Efecto
                  <input
                    type="text"
                    readOnly
                    value={EFFECT_LABELS[editingAction.effect]}
                    data-testid={`effect-${editingAction.id}`}
                  />
                </label>
                <label>
                  Tipo
                  <select
                    value={editingAction.type}
                    disabled={isEffectBearingFactory(editingAction)}
                    onChange={(event) =>
                      patchAction(editingAction.id, {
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
                    checked={editingAction.active}
                    onChange={(event) =>
                      patchAction(editingAction.id, {
                        active: event.target.checked,
                      })
                    }
                    data-testid={`toggle-active-${editingAction.id}`}
                  />
                  Activa
                </label>
                <label>
                  Imagen
                  <input
                    type="file"
                    accept="image/png,image/jpeg,image/webp"
                    onChange={(event) =>
                      void handleUpload(
                        editingAction.id,
                        'image',
                        event.target.files?.[0],
                      )
                    }
                  />
                </label>
                <label>
                  Audio principal
                  <input
                    type="file"
                    accept="audio/*"
                    onChange={(event) =>
                      void handleUpload(
                        editingAction.id,
                        'audio',
                        event.target.files?.[0],
                      )
                    }
                  />
                </label>
                {audioFor(editingAction) ? (
                  <audio
                    controls
                    preload="none"
                    src={audioFor(editingAction) ?? undefined}
                    className="audio-preview"
                  />
                ) : (
                  <p className="muted">Sin audio: se continuará sin locución.</p>
                )}
              </div>

              {draftConfig.phasesEnabled ? (
                <fieldset className="action-weights">
                  <legend>Pesos</legend>
                  <div className="action-weights__grid">
                    <div className="action-weights__field">
                      <span>Descubrimiento</span>
                      <WeightInput
                        key={`${editingAction.id}-discovery`}
                        value={editingAction.weights?.discovery ?? 0}
                        disabled={!editingAction.active}
                        label={`Peso de descubrimiento de ${editingAction.name}`}
                        onChange={(value) =>
                          patchWeights(editingAction, 'discovery', value)
                        }
                      />
                    </div>
                    <div className="action-weights__field">
                      <span>Conquista</span>
                      <WeightInput
                        key={`${editingAction.id}-conquest`}
                        value={editingAction.weights?.conquest ?? 0}
                        disabled={!editingAction.active}
                        label={`Peso de conquista de ${editingAction.name}`}
                        onChange={(value) =>
                          patchWeights(editingAction, 'conquest', value)
                        }
                      />
                    </div>
                  </div>
                  <p className="muted">
                    Pesos relativos; las acciones inactivas no participan en el
                    sorteo.
                  </p>
                </fieldset>
              ) : (
                <p className="muted">
                  Con las fases desactivadas el sorteo es uniforme entre las
                  acciones activas.
                </p>
              )}

              <div className="action-detail__tools">
                <button
                  type="button"
                  className="button button--ghost"
                  onClick={() => handleMoveAction(editingAction.id, -1)}
                  disabled={editingActionIndex === 0}
                  aria-label={`Subir ${editingAction.name}`}
                >
                  ↑ Subir
                </button>
                <button
                  type="button"
                  className="button button--ghost"
                  onClick={() => handleMoveAction(editingAction.id, 1)}
                  disabled={editingActionIndex === draftActions.length - 1}
                  aria-label={`Bajar ${editingAction.name}`}
                >
                  ↓ Bajar
                </button>
                {!editingAction.isFactory ? (
                  <button
                    type="button"
                    className="button button--danger"
                    onClick={() => handleDeleteAction(editingAction.id)}
                    aria-label={`Eliminar ${editingAction.name}`}
                  >
                    Eliminar
                  </button>
                ) : null}
              </div>
            </div>
          ) : (
            <>
              <ul className="action-list action-list--compact" aria-label="Lista de acciones">
                {draftActions.map((action) => {
                  const imageUrl = imageFor(action);
                  return (
                    <li
                      className="action-card"
                      key={action.id}
                      data-testid={`action-row-${action.id}`}
                    >
                      <button
                        type="button"
                        className="action-card__open"
                        onClick={() => openActionDetails(action.id)}
                        aria-label={`Abrir detalles de ${action.name}`}
                        data-testid={`open-action-${action.id}`}
                      >
                        <span className="action-card__preview">
                          {imageUrl ? (
                            <img src={imageUrl} alt={action.name} />
                          ) : (
                            <span className="action-card__fallback">
                              Sin imagen
                            </span>
                          )}
                        </span>
                        <span className="action-card__name">{action.name}</span>
                      </button>
                      <label className="checkbox action-card__toggle">
                        <input
                          type="checkbox"
                          checked={action.active}
                          onChange={(event) =>
                            patchAction(action.id, {
                              active: event.target.checked,
                            })
                          }
                          data-testid={`toggle-active-${action.id}`}
                          aria-label={`Activa ${action.name}`}
                        />
                      </label>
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
                <button
                  type="button"
                  className="button button--secondary"
                  onClick={handleAddAction}
                >
                  Añadir acción
                </button>
              </div>
            </>
          )}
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
