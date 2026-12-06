import { useCallback, useEffect, useMemo, useReducer, useState } from 'react';
import { AmbientDirector } from './audio/director';
import { HtmlAudioVoice } from './audio/htmlVoice';
import { HtmlMusicPlayer } from './audio/music';
import { AudioPresenter } from './audio/presenter';
import { browserScheduler } from './audio/scheduler';
import { HtmlSfxPlayer } from './audio/sfx';
import type {
  MusicPort,
  Scheduler,
  SfxPort,
  VoicePort,
} from './audio/types';
import {
  activeActions,
  createFactoryActions,
  eligibleActions,
  type ActionDefinition,
} from './domain/actions';
import { validateActionsForStart } from './domain/actionEditing';
import { DEFAULT_CONFIG, validateConfig, type SessionConfig } from './domain/session';
import {
  createInitialState,
  elapsedForDisplay,
  gameReducer,
  remainingForDisplay,
  selectControls,
} from './engine/reducer';
import type { GameState } from './engine/types';
import { IndexedDbGameRepository } from './persistence/indexeddb';
import { isRecoverableSnapshot } from './persistence/snapshot';
import type {
  AssetKind,
  GameRepository,
  GameSnapshot,
} from './persistence/types';
import {
  collectReferencedAssetIds,
  unreferencedAssetIds,
} from './persistence/assetRefs';
import { seedFactoryActionsForMigratedV1 } from './persistence/validation';
import {
  createFallbackManifest,
  loadManifest,
  resolveActionMedia,
  resolveMediaUrl,
  resolveUiMedia,
  type MediaManifest,
} from './resources/manifest';
import { newAssetId, validateMediaFile } from './app/mediaFile';
import { useAssetUrls } from './app/useAssetUrls';
import { useAudioDriver } from './app/useAudioDriver';
import { useCourtesyTimer } from './app/useCourtesyTimer';
import { useGameTimer } from './app/useGameTimer';
import { useSnapshotPersistence } from './app/useSnapshotPersistence';
import { useSettingsPersistence } from './app/useSettingsPersistence';
import { ControlPanel } from './ui/screens/ControlPanel';
import { FinishScreen } from './ui/screens/FinishScreen';
import { GameScreen } from './ui/screens/GameScreen';
import { RecoveryDialog } from './ui/screens/RecoveryDialog';
import { WelcomeScreen } from './ui/screens/WelcomeScreen';

const BASE_URL = import.meta.env.BASE_URL;

function actionForState(state: GameState): ActionDefinition | null {
  const result = state.result;
  if (!result) return null;
  return (
    state.actions.find((action) => action.id === result.actionId) ?? {
      id: result.actionId,
      name: result.actionName,
      description: '',
      type: result.actionType,
      effect: result.actionEffect,
      weights: { discovery: 1, conquest: 1 },
      order: 0,
      active: true,
      isFactory: false,
      image: result.image,
      audio: result.audio,
      specific: result.specific,
    }
  );
}

export interface AppDependencies {
  repository?: GameRepository;
  voice?: VoicePort;
  music?: MusicPort;
  sfx?: SfxPort;
  scheduler?: Scheduler;
}

export function App({
  repository: repositoryProp,
  voice: voiceProp,
  music: musicProp,
  sfx: sfxProp,
  scheduler,
}: AppDependencies = {}) {
  const repository = useMemo(
    () => repositoryProp ?? new IndexedDbGameRepository(),
    [repositoryProp],
  );
  const voice = useMemo(() => voiceProp ?? new HtmlAudioVoice(), [voiceProp]);
  const music = useMemo(() => musicProp ?? new HtmlMusicPlayer(), [musicProp]);
  const sfx = useMemo(() => sfxProp ?? new HtmlSfxPlayer(), [sfxProp]);
  const director = useMemo(
    () =>
      new AmbientDirector({
        music,
        sfx,
        manifest: createFallbackManifest(),
        baseUrl: BASE_URL,
        config: DEFAULT_CONFIG,
      }),
    [music, sfx],
  );
  const presenter = useMemo(
    () =>
      new AudioPresenter({
        voice,
        scheduler: scheduler ?? browserScheduler,
        manifest: createFallbackManifest(),
        baseUrl: BASE_URL,
        config: DEFAULT_CONFIG,
        onVoiceActivity: (active) => director.setDucked(active),
      }),
    [voice, scheduler, director],
  );

  const [state, dispatch] = useReducer(gameReducer, undefined, () =>
    createInitialState(),
  );
  const [config, setConfig] = useState<SessionConfig>(DEFAULT_CONFIG);
  const [actions, setActions] = useState<ActionDefinition[]>(createFactoryActions);
  const [manifest, setManifest] = useState<MediaManifest>(createFallbackManifest);
  const [ready, setReady] = useState(false);
  const [bootstrapError, setBootstrapError] = useState<string | null>(null);
  const [manifestNotice, setManifestNotice] = useState<string | null>(null);
  const [storageError, setStorageError] = useState<string | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [snapshotOffer, setSnapshotOffer] = useState<GameSnapshot | null>(null);
  const [migratedFromV1, setMigratedFromV1] = useState(false);

  const { urls: assetUrls, refresh: refreshAssets, error: assetError } =
    useAssetUrls(repository);

  useEffect(() => {
    let cancelled = false;
    async function boot() {
      try {
        const [manifestResult, storedSettings, storedActions, snapshot] =
          await Promise.all([
            loadManifest(fetch, BASE_URL),
            repository.loadSettingsWithMeta(),
            repository.loadActions(),
            repository.loadSnapshot(),
          ]);
        if (cancelled) return;
        setManifest(manifestResult.manifest);
        if (manifestResult.error) setManifestNotice(manifestResult.error);
        if (manifestResult.warnings.length > 0) {
          console.warn('[manifest]', manifestResult.warnings.join(' '));
        }
        const migratedSettings = storedSettings?.migratedFromV1 ?? false;
        const nextConfig = storedSettings?.config ?? DEFAULT_CONFIG;
        let nextActions: ActionDefinition[];
        if (storedActions) {
          // V1 action records are migrated in memory; the next save writes v2.
          nextActions = storedActions;
        } else if (migratedSettings) {
          // V1 settings but no actions record: keep the original ten active so
          // the uniform draw pool does not silently grow (decision A8).
          nextActions = seedFactoryActionsForMigratedV1();
          await repository.saveActions(nextActions);
        } else {
          nextActions = createFactoryActions();
        }
        if (cancelled) return;
        setConfig(nextConfig);
        setActions(nextActions);
        setMigratedFromV1(migratedSettings);
        if (isRecoverableSnapshot(snapshot)) setSnapshotOffer(snapshot);
        setReady(true);
      } catch (error) {
        if (cancelled) return;
        setBootstrapError(
          error instanceof Error
            ? error.message
            : 'No se pudo iniciar la aplicación.',
        );
        setReady(true);
      }
    }
    void boot();
    return () => {
      cancelled = true;
    };
  }, [repository]);

  const handlePersistError = useCallback((error: unknown) => {
    setStorageError(
      error instanceof Error ? error.message : 'No se pudo guardar la partida.',
    );
  }, []);

  useAudioDriver({
    presenter,
    director,
    state,
    dispatch,
    manifest,
    baseUrl: BASE_URL,
    assetUrls,
    enabled: ready && snapshotOffer === null,
  });
  useGameTimer(state, dispatch, ready && snapshotOffer === null);
  useCourtesyTimer(state, dispatch, ready && snapshotOffer === null);
  useSnapshotPersistence({
    repository,
    presenter,
    state,
    enabled: ready && snapshotOffer === null,
    onError: handlePersistError,
  });
  useSettingsPersistence({
    repository,
    config,
    enabled: ready && snapshotOffer === null,
    onError: handlePersistError,
  });

  // Apply volume edits made from the welcome settings before a game exists.
  useEffect(() => {
    director.updateConfig(config);
  }, [director, config]);

  // Prime music and effects on the first explicit interaction. Welcome music
  // may have been refused on load by the autoplay policy; this is the path that
  // retries it without ever restarting a track that is already playing.
  useEffect(() => {
    let unlocked = false;
    const handleInteraction = () => {
      if (unlocked) return;
      unlocked = true;
      director.unlock();
    };
    window.addEventListener('pointerdown', handleInteraction, { once: true });
    window.addEventListener('keydown', handleInteraction, { once: true });
    return () => {
      window.removeEventListener('pointerdown', handleInteraction);
      window.removeEventListener('keydown', handleInteraction);
    };
  }, [director]);

  const modalOpen = settingsOpen || snapshotOffer !== null;
  const displayedStorageError = storageError ?? assetError;
  const controls = selectControls(state);
  const resolvedAction = actionForState(state);
  const uiMedia = useMemo(() => resolveUiMedia(manifest, BASE_URL), [manifest]);
  const resultImage = resolvedAction
    ? resolveMediaUrl(
        BASE_URL,
        resolveActionMedia(resolvedAction, manifest).image,
        assetUrls,
      )
    : null;
  const rollerItems = useMemo(() => {
    const source = state.config.phasesEnabled
      ? eligibleActions(state.actions, state.segment)
      : activeActions(state.actions);
    return source.map((action) => ({
      id: action.id,
      name: action.name,
      imageUrl: resolveMediaUrl(
        BASE_URL,
        resolveActionMedia(action, manifest).image,
        assetUrls,
      ),
    }));
  }, [state.actions, state.segment, state.config.phasesEnabled, manifest, assetUrls]);

  // Preload the action artwork and UI backgrounds so a spin or screen change
  // never waits on a first decode. The browser deduplicates these requests.
  const preloadKey = useMemo(() => {
    const urls = new Set<string>();
    for (const item of rollerItems) {
      if (item.imageUrl) urls.add(item.imageUrl);
    }
    for (const url of Object.values(uiMedia)) {
      if (url) urls.add(url);
    }
    return [...urls].join('\n');
  }, [rollerItems, uiMedia]);

  useEffect(() => {
    if (typeof Image === 'undefined' || preloadKey === '') return;
    for (const url of preloadKey.split('\n')) {
      const image = new Image();
      image.src = url;
    }
  }, [preloadKey]);

  const configErrors = validateConfig(config).errors;
  const actionErrors = validateActionsForStart(actions, config).errors;
  const startErrors = [...configErrors, ...actionErrors];

  function handleStart() {
    // Never start while the recovery dialog is open or settings are invalid.
    if (snapshotOffer !== null || startErrors.length > 0) return;
    // Unlock audio synchronously inside this gesture so the intro and ambient
    // music that start after the state transition are allowed to play.
    presenter.unlock();
    director.unlock();
    dispatch({ type: 'START_GAME', config, actions });
  }

  function handleSpin() {
    dispatch({ type: 'SPIN_REQUESTED', random: Math.random() });
  }

  function handleSkipNarration() {
    presenter.cancelTurn();
    if (state.phase === 'intro') {
      dispatch({ type: 'INTRO_COMPLETE' });
    } else if (state.phase === 'narrating-main') {
      dispatch({ type: 'MAIN_NARRATION_ENDED', turnToken: state.turnToken });
    } else if (state.phase === 'collective-opening') {
      handleOpeningEnded();
    }
  }

  function handleOpeningEnded() {
    // Cancel the opening narration (natural end already resolved it) and let the
    // reducer move into conquest and resume the timer/background music.
    presenter.cancelTurn();
    dispatch({ type: 'COLLECTIVE_OPENING_ENDED' });
  }

  function handleBreakFreeze(breakFreeze: boolean) {
    dispatch({ type: 'ADVANCE_TURN', breakFreeze });
  }

  async function handleReactivateAudio() {
    director.unlock();
    const outcome = await presenter.reactivate();
    if (outcome === 'blocked') {
      dispatch({
        type: 'AUDIO_BLOCKED',
        message:
          'El navegador sigue bloqueando el audio. La partida continúa sin voz.',
      });
    } else {
      dispatch({ type: 'AUDIO_REACTIVATED' });
    }
  }

  async function pruneUnreferencedAssets(referenced: Set<string>) {
    const assets = await repository.listAssets();
    const stale = unreferencedAssetIds(assets, referenced);
    for (const id of stale) {
      await repository.deleteAsset(id);
    }
    if (stale.length > 0) await refreshAssets();
  }

  async function handleSaveSettings(
    nextConfig: SessionConfig,
    nextActions: ActionDefinition[],
  ) {
    await repository.saveSettings(nextConfig);
    await repository.saveActions(nextActions);
    setConfig(nextConfig);
    setActions(nextActions);
    setStorageError(null);
    // Once settings are saved explicitly they are a v2 record: the migration
    // provenance no longer applies, but the phases-off warning still shows when
    // the toggle stayed off.
    setMigratedFromV1(false);
    setSettingsOpen(false);
    // Assets referenced by the live game or the selected result must survive.
    const referenced = collectReferencedAssetIds(nextActions, [
      state.result?.image,
      state.result?.audio,
      ...(state.result?.specific ?? []),
    ]);
    for (const id of collectReferencedAssetIds(state.actions)) referenced.add(id);
    try {
      await pruneUnreferencedAssets(referenced);
    } catch (error) {
      handlePersistError(error);
    }
  }

  async function handleUploadAsset(
    file: File,
    kind: AssetKind,
  ): Promise<{ ref: string | null; url: string | null; error: string | null }> {
    const validation = await validateMediaFile(file, kind);
    if (validation) return { ref: null, url: null, error: validation };
    const id = newAssetId();
    try {
      await repository.putAsset({
        id,
        kind,
        mime: file.type,
        blob: file,
        createdAt: Date.now(),
      });
    } catch (error) {
      return {
        ref: null,
        url: null,
        error:
          error instanceof Error ? error.message : 'No se pudo guardar el archivo.',
      };
    }
    const urls = await refreshAssets();
    return { ref: `asset:${id}`, url: urls[id] ?? null, error: null };
  }

  function handleRecover() {
    if (!snapshotOffer) return;
    presenter.setCursors(snapshotOffer.cursors);
    dispatch({ type: 'RESTORE', state: snapshotOffer.state });
    setSnapshotOffer(null);
  }

  async function handleDiscard() {
    await repository.clearSnapshot().catch(handlePersistError);
    setSnapshotOffer(null);
  }

  async function handleAbandon() {
    if (!window.confirm('¿Abandonar la partida en curso?')) return;
    presenter.cancelTurn();
    presenter.resetCursors();
    await repository.clearSnapshot().catch(handlePersistError);
    dispatch({ type: 'NEW_GAME' });
  }

  function handleNewGame() {
    presenter.resetCursors();
    dispatch({ type: 'NEW_GAME' });
  }

  function handleFullscreen() {
    if (document.fullscreenElement) {
      void document.exitFullscreen().catch(() => undefined);
      return;
    }
    void document.documentElement.requestFullscreen?.().catch(() => undefined);
  }

  if (!ready) {
    return (
      <main className="screen screen--loading">
        <p>Cargando Regalos del Destino…</p>
      </main>
    );
  }

  const showGame =
    state.phase !== 'welcome' && state.phase !== 'finished';

  return (
    <>
      <div
        className="app-shell"
        data-testid="app-shell"
        inert={modalOpen || undefined}
      >
        {bootstrapError ? (
          <p className="banner banner--error" role="alert">
            {bootstrapError}
          </p>
        ) : null}
        {manifestNotice && state.phase === 'welcome' ? (
          <p className="banner banner--warning" role="status">
            {manifestNotice}
          </p>
        ) : null}
        {displayedStorageError ? (
          <p className="banner banner--warning" role="alert">
            {displayedStorageError}
          </p>
        ) : null}

        {state.phase === 'welcome' ? (
          <WelcomeScreen
            config={config}
            actions={actions}
            errors={startErrors}
            phasesOff={!config.phasesEnabled}
            migratedFromV1={migratedFromV1}
            onStart={handleStart}
            onOpenSettings={() => setSettingsOpen(true)}
            backgroundUrl={uiMedia.welcome}
          />
        ) : null}

        {showGame ? (
          <GameScreen
            state={state}
            controls={controls}
            items={rollerItems}
            resultImage={resultImage}
            remaining={remainingForDisplay(state)}
            elapsed={elapsedForDisplay(state)}
            storageError={displayedStorageError}
            onSpin={handleSpin}
            onAdvance={() => dispatch({ type: 'ADVANCE_TURN' })}
            onOpeningEnded={handleOpeningEnded}
            onBreakFreeze={handleBreakFreeze}
            onPause={() => dispatch({ type: 'PAUSE' })}
            onResume={() => dispatch({ type: 'RESUME' })}
            onAbandon={() => void handleAbandon()}
            onVoiceVolume={(volume) => {
              dispatch({ type: 'SET_VOICE_VOLUME', volume });
              setConfig((current) => ({ ...current, voiceVolume: volume }));
            }}
            onMusicVolume={(volume) => {
              dispatch({ type: 'SET_MUSIC_VOLUME', volume });
              setConfig((current) => ({ ...current, musicVolume: volume }));
            }}
            onSfxVolume={(volume) => {
              dispatch({ type: 'SET_SFX_VOLUME', volume });
              setConfig((current) => ({ ...current, sfxVolume: volume }));
            }}
            onFullscreen={handleFullscreen}
            onSkipNarration={handleSkipNarration}
            onReactivateAudio={() => void handleReactivateAudio()}
            backgroundUrl={uiMedia.stage}
            logoUrl={uiMedia.logo}
          />
        ) : null}

        {state.phase === 'finished' ? (
          <FinishScreen
            onNewGame={handleNewGame}
            backgroundUrl={uiMedia.finish}
          />
        ) : null}
      </div>

      {snapshotOffer ? (
        <RecoveryDialog
          round={snapshotOffer.state.round}
          players={snapshotOffer.state.config.players}
          confirmedTurns={snapshotOffer.state.confirmedTurns}
          savedAt={snapshotOffer.savedAt}
          segment={
            snapshotOffer.state.config.phasesEnabled
              ? snapshotOffer.state.segment
              : null
          }
          freezeRemaining={snapshotOffer.state.activeFreeze?.remaining ?? null}
          onResume={handleRecover}
          onDiscard={() => void handleDiscard()}
        />
      ) : null}

      {settingsOpen ? (
        <ControlPanel
          config={config}
          actions={actions}
          manifest={manifest}
          assetUrls={assetUrls}
          baseUrl={BASE_URL}
          storageError={displayedStorageError}
          onSave={handleSaveSettings}
          onClose={() => setSettingsOpen(false)}
          onUploadAsset={handleUploadAsset}
        />
      ) : null}
    </>
  );
}
