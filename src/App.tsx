import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Archive,
  Backpack,
  Brush,
  ChevronDown,
  ChevronUp,
  Code2,
  Compass,
  Dna,
  Download,
  FolderOpen,
  Gamepad2,
  GitBranch,
  Grid,
  Hand,
  Layers,
  Map as MapIcon,
  MapPin,
  Music,
  PackagePlus,
  PaintBucket,
  Palette,
  Pipette,
  Plus,
  Redo2,
  RotateCcw,
  Search,
  ShieldCheck,
  Sliders,
  Sparkles,
  Sprout,
  Square,
  Swords,
  Trash2,
  Undo2,
  User,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { AddNpcWizardModal } from './components/AddNpcWizardModal';
import { ArtStudioModal } from './components/ArtStudioModal';
import { CreateMapModal, type CreateMapRequest } from './components/CreateMapModal';
import { DecompSyncModal } from './components/DecompSyncModal';
import {
  DialoguePortraitWorkshopModal,
  type PortraitWorkshopTargetNpc,
} from './components/DialoguePortraitWorkshopModal';
import { EmulatorModal } from './components/EmulatorModal';
import { GlobalBackupModal } from './components/GlobalBackupModal';
import { GlobalSearchModal } from './components/GlobalSearchModal';
import { ItemWorkshopModal } from './components/ItemWorkshopModal';
import { ScriptEditorModal } from './components/ScriptEditorModal';
import { SelectedNpcInspector } from './components/SelectedNpcInspector';
import { SosChainWorkshopModal } from './components/SosChainWorkshopModal';
import { SourceCodeIdeModal } from './components/SourceCodeIdeModal';
import { SpeciesMoveWorkshopModal } from './components/SpeciesMoveWorkshopModal';
import { TileImportModal } from './components/TileImportModal';
import { TrainerWorkshopModal } from './components/TrainerWorkshopModal';
import { UiThemeWorkshopModal } from './components/UiThemeWorkshopModal';
import { WildEncounterPanel } from './components/WildEncounterPanel';
import { WorldToolsModal } from './components/WorldToolsModal';
import {
  exportDecompMapZip,
  npcBitmapToCanvas,
  packBlock,
  renderMetatileAtlas,
  unpackBlock,
} from './rom/canvasRenderer';
import {
  getMergedMusicOptions,
  getMusicCnLabel,
  MUSIC_CATEGORY_LABELS,
  type MusicCategory,
} from './rom/musicCatalog';
import {
  cloneSosConfig,
  DEFAULT_SOS_CONFIG,
  sanitizeSosConfig,
  sosConfigsEqual,
  type StudioSosConfig,
} from './rom/sosChainConfig';
import {
  applySnapshotToMap,
  attachDecompMetadataToMap,
  cloneDecodedTileset,
  cloneWildEncounters,
  createMapSnapshot,
  hasStudioAllocHeader,
  RhhRomEngine,
} from './rom/rhhRomEngine';
import {
  clearWorkingRomOnly,
  countBackupSnapshotsInDb,
  fetchChineseCharmap,
  fetchDecompScriptsBundle,
  fetchFlagsCatalog,
  fetchItemsList,
  fetchManifest,
  fetchMartsCatalog,
  fetchMovesAbilitiesCatalog,
  fetchSpeciesDataCatalog,
  fetchSpeciesList,
  fetchTrainersCatalog,
  fetchUiDefaults,
  getOrFetchCleanBaseRom,
  loadCleanBaseRomFromCache,
  loadWorkingBaseRomFromCache,
  loadWorkingDeltaSnapshotFromCache,
  loadWorkingRomFromCache,
  pruneAutoBackupSnapshotsInDb,
  saveBackupSnapshotToDb,
  saveWorkingBaseRomToCache,
  saveWorkingDeltaSnapshotToCache,
  saveWorkingRomToCache,
} from './rom/romStorage';
import {
  createGlobalBackupSnapshot,
  restoreGlobalBackupOntoBase,
  type GlobalBackupSnapshot,
  type GlobalBackupSummary,
} from './rom/globalBackup';
import {
  hydrateGitHubConfig,
  loadSavedGitHubConfig,
  parseCompiledBuildZip,
} from './rom/githubSync';
import {
  getMapTypeCnLabel,
  getObjGfxCnLabel,
  getWeatherCnLabel,
} from './rom/i18nCn';
import { setStudioChineseCharmap } from './rom/chineseCharmap';
import { DEFAULT_ITEM_CONFIG_FLAGS } from './rom/itemPresets';
import { buildUnifiedStudioPatch } from './rom/studioPatchBuilder';
import type { MultiTileStamp } from './rom/tileImporter';
import type {
  CustomSourceFile,
  DecompScriptsBundle,
  DialoguePortraitEntry,
  EditableMapState,
  EditableMovePatch,
  EditableSpeciesPatch,
  EditableTrainerData,
  FlagsCatalogData,
  ItemCatalogEntry,
  MapHistorySnapshot,
  MartsCatalogData,
  MovesAbilitiesCatalog,
  PokemartPatchEntry,
  RhhItemOption,
  RhhManifest,
  SpeciesDataCatalog,
  SpeciesEntry,
  StudioConfigFlags,
  StudioItemConfigFlags,
  StudioUiDefaultsCatalog,
  StudioUiThemePatch,
  TrainersCatalogData,
  WarpEventData,
} from './rom/types';

type EditLayer = 'metatile' | 'collision' | 'events' | 'wild' | 'header';
type MapTool = 'brush' | 'bucket' | 'rect' | 'picker' | 'pan';

interface MapHistoryQueues {
  undo: MapHistorySnapshot[];
  redo: MapHistorySnapshot[];
}

const MAX_UNDO_STEPS = 60;

const DEFAULT_STARTERS: [string, string, string] = [
  'SPECIES_TREECKO',
  'SPECIES_TORCHIC',
  'SPECIES_MUDKIP',
];

function getBaseStarters(mf: RhhManifest | null): [string, string, string] {
  if (mf?.activeStarters && mf.activeStarters.length === 3) {
    return [mf.activeStarters[0], mf.activeStarters[1], mf.activeStarters[2]];
  }
  return [DEFAULT_STARTERS[0], DEFAULT_STARTERS[1], DEFAULT_STARTERS[2]];
}

function mergePendingNewMapsIntoManifest(
  base: RhhManifest,
  maps: Map<string, EditableMapState>
): RhhManifest {
  const pending: EditableMapState[] = [];
  for (const m of maps.values()) {
    if (m.isNewMap) pending.push(m);
  }
  if (pending.length === 0) return base;
  const groups = base.groups.map((g) => {
    const extras = pending.filter(
      (p) => p.group === g.index && !g.maps.some((em) => em.num === p.num || em.name === p.name)
    );
    if (extras.length === 0) return g;
    return {
      ...g,
      maps: [
        ...g.maps,
        ...extras
          .sort((a, b) => a.num - b.num)
          .map((p) => ({
            group: p.group,
            num: p.num,
            id: p.id,
            name: p.name,
            label: p.label,
            headerOffset: -1,
          })),
      ],
    };
  });
  return { ...base, groups };
}

const DEFAULT_CONFIG_FLAGS: StudioConfigFlags = {
  OW_FOLLOWERS_ENABLED: false,
  OW_FOLLOWERS_BOBBING: true,
  OW_FOLLOWERS_POKEBALLS: true,
  OW_FOLLOWERS_WEATHER_FORMS: false,
  OW_FOLLOWERS_COPY_WILD_PKMN: false,
  OW_RUNNING_INDOORS: true,
  OW_TIME_OF_DAY_ENCOUNTERS: false,
  FNPC_ENABLE_NPC_FOLLOWERS: false,
  DEBUG_OVERWORLD_MENU: true,
  DEBUG_BATTLE_MENU: true,
  DEBUG_POKEMON_SPRITE_VISUALIZER: true,
};

export function App() {
  const [manifest, setManifest] = useState<RhhManifest | null>(null);
  const [speciesList, setSpeciesList] = useState<SpeciesEntry[]>([]);
  const [itemsCatalog, setItemsCatalog] = useState<ItemCatalogEntry[]>([]);
  const [trainersCatalog, setTrainersCatalog] = useState<TrainersCatalogData | null>(null);
  const [movesAbilities, setMovesAbilities] = useState<MovesAbilitiesCatalog | null>(null);
  const [uiDefaults, setUiDefaults] = useState<StudioUiDefaultsCatalog | null>(null);
  const [speciesData, setSpeciesData] = useState<SpeciesDataCatalog | null>(null);
  const [martsCatalog, setMartsCatalog] = useState<MartsCatalogData | null>(null);
  const [flagsCatalog, setFlagsCatalog] = useState<FlagsCatalogData | null>(null);
  const builtInManifestRef = useRef<RhhManifest | null>(null);
  const builtInScriptsRef = useRef<DecompScriptsBundle | null>(null);
  const decompScriptsRef = useRef<DecompScriptsBundle | null>(null);
  // Clean unedited bytes of the currently mounted base ROM, used for lossless zero-residue backup restores
  const cleanWorkingBaseRomRef = useRef<Uint8Array | null>(null);
  const isBuiltInBaseRef = useRef<boolean>(true);
  const [isBuiltInBaseRom, setIsBuiltInBaseRom] = useState<boolean>(true);
  const [engine, setEngine] = useState<RhhRomEngine | null>(null);
  const [romSourceLabel, setRomSourceLabel] = useState<string>('');

  const [bootPhase, setBootPhase] = useState<string>('正在初始化引擎配置...');
  const [bootPct, setBootPct] = useState<number>(0);
  const [isDownloadingRom, setIsDownloadingRom] = useState<boolean>(false);
  const [bootError, setBootError] = useState<string>('');

  // Unified Decomp Project State (Config Toggles + Item Rules + Custom C/Pory Files + Touched Maps + v6 Data)
  const [configFlags, setConfigFlags] = useState<StudioConfigFlags>(DEFAULT_CONFIG_FLAGS);
  const [itemConfigFlags, setItemConfigFlags] = useState<StudioItemConfigFlags>(DEFAULT_ITEM_CONFIG_FLAGS);
  const [customFiles, setCustomFiles] = useState<CustomSourceFile[]>([]);
  const [editedTrainers, setEditedTrainers] = useState<Record<string, EditableTrainerData>>({});
  const [uiTheme, setUiTheme] = useState<StudioUiThemePatch>({
    swshIconMenu: false,
    dialogueStyle: 0,
    defaultFrame: 0,
  });
  const [uiThemeDirty, setUiThemeDirty] = useState<boolean>(false);
  const [sosBaseConfig, setSosBaseConfig] = useState<StudioSosConfig>(() =>
    cloneSosConfig(DEFAULT_SOS_CONFIG)
  );
  const [sosConfig, setSosConfig] = useState<StudioSosConfig>(() =>
    cloneSosConfig(DEFAULT_SOS_CONFIG)
  );
  const [sosConfigDirty, setSosConfigDirty] = useState<boolean>(false);
  const [starters, setStarters] = useState<[string, string, string]>(DEFAULT_STARTERS);
  const [startersDirty, setStartersDirty] = useState<boolean>(false);
  const [editedSpecies, setEditedSpecies] = useState<Record<string, EditableSpeciesPatch>>({});
  const [editedMoves, setEditedMoves] = useState<Record<string, EditableMovePatch>>({});
  const [editedMarts, setEditedMarts] = useState<Record<string, PokemartPatchEntry>>({});
  const [dialoguePortraits, setDialoguePortraits] = useState<Record<number, DialoguePortraitEntry>>({});
  const [deletedPortraitSlotIds, setDeletedPortraitSlotIds] = useState<number[]>([]);

  // Map Working States & Per-Map Undo/Redo History
  const [activeMap, setActiveMap] = useState<EditableMapState | null>(null);
  const modifiedMapsRef = useRef<Map<string, EditableMapState>>(new Map());
  const dirtyMapKeysRef = useRef<Set<string>>(new Set());
  const sessionTouchedMapKeysRef = useRef<Set<string>>(new Set());
  const historyMapRef = useRef<Map<string, MapHistoryQueues>>(new Map());
  const [historyUi, setHistoryUi] = useState<{
    undoCount: number;
    redoCount: number;
    lastUndoDesc: string;
    dirtyKeys: string[];
    touchedCount: number;
  }>({ undoCount: 0, redoCount: 0, lastUndoDesc: '', dirtyKeys: [], touchedCount: 0 });

  // UI & Tool State
  const [layer, setLayer] = useState<EditLayer>('metatile');
  const [tool, setTool] = useState<MapTool>('brush');
  const [zoom, setZoom] = useState<number>(2);
  const [showGrid, setShowGrid] = useState<boolean>(true);
  const [mapSearch, setMapSearch] = useState<string>('');
  const [bgmSearch, setBgmSearch] = useState<string>('');
  const [bgmCategory, setBgmCategory] = useState<MusicCategory | 'all'>('all');
  const [mobileMapDrawerOpen, setMobileMapDrawerOpen] = useState<boolean>(false);
  const [mobileSheetCollapsed, setMobileSheetCollapsed] = useState<boolean>(false);

  const allMusicOptions = useMemo(() => getMergedMusicOptions(manifest), [manifest]);
  const filteredMusicOptions = useMemo(() => {
    const q = bgmSearch.trim().toLowerCase();
    return allMusicOptions.filter((opt) => {
      if (bgmCategory !== 'all' && opt.category !== bgmCategory) return false;
      if (!q) return true;
      return (
        opt.cn.toLowerCase().includes(q) ||
        opt.macro.toLowerCase().includes(q) ||
        String(opt.id) === q
      );
    });
  }, [allMusicOptions, bgmCategory, bgmSearch]);

  // Active Stamp & Collision Brush
  const [stamp, setStamp] = useState<MultiTileStamp>({
    width: 1,
    height: 1,
    metatileIds: [1],
  });
  const [palSelRect, setPalSelRect] = useState<{ x0: number; y0: number; x1: number; y1: number }>({
    x0: 1,
    y0: 0,
    x1: 1,
    y1: 0,
  });
  const [selectedCollision, setSelectedCollision] = useState<number>(0);
  const [selectedElevation, setSelectedElevation] = useState<number>(3);
  const [hoverCell, setHoverCell] = useState<{ x: number; y: number } | null>(null);

  // Selected Event State
  const [selectedEvent, setSelectedEvent] = useState<{
    kind: 'npc' | 'warp' | 'coord' | 'bg';
    index: number;
  } | null>(null);

  // Modals & Toast
  const [showImportModal, setShowImportModal] = useState<boolean>(false);
  const [showRomManagerModal, setShowRomManagerModal] = useState<boolean>(false);
  const [showDecompSyncModal, setShowDecompSyncModal] = useState<boolean>(false);
  const [showAddNpcWizard, setShowAddNpcWizard] = useState<boolean>(false);
  const [showItemWorkshopModal, setShowItemWorkshopModal] = useState<boolean>(false);
  const [showTrainerWorkshopModal, setShowTrainerWorkshopModal] = useState<boolean>(false);
  const [showUiThemeWorkshopModal, setShowUiThemeWorkshopModal] = useState<boolean>(false);
  const [showSosWorkshopModal, setShowSosWorkshopModal] = useState<boolean>(false);
  const [portraitWorkshopLaunch, setPortraitWorkshopLaunch] = useState<{
    targetNpc?: PortraitWorkshopTargetNpc | null;
  } | null>(null);
  const [showSpeciesMoveModal, setShowSpeciesMoveModal] = useState<boolean>(false);
  const [showCreateMapModal, setShowCreateMapModal] = useState<boolean>(false);
  const [globalSearchSnapshot, setGlobalSearchSnapshot] = useState<{
    modifiedMaps: Map<string, EditableMapState>;
    decompScripts: DecompScriptsBundle | null;
  } | null>(null);
  const [worldToolsSnapshot, setWorldToolsSnapshot] = useState<{
    modifiedMaps: Map<string, EditableMapState>;
    decompScripts: DecompScriptsBundle | null;
  } | null>(null);
  const [showGlobalBackupModal, setShowGlobalBackupModal] = useState<boolean>(false);
  const [backupCount, setBackupCount] = useState<number>(0);
  const [currentBackupSummary, setCurrentBackupSummary] = useState<GlobalBackupSummary>({
    mapsCount: 0,
    tilesetsCount: 0,
    scriptsCount: 0,
    wildsCount: 0,
    itemsCount: 0,
    npcSpritesCount: 0,
    pokemonSpritesCount: 0,
    customFilesCount: 0,
    changedConfigCount: 0,
    changedItemConfigCount: 0,
    hasAnyChanges: false,
    mapNames: [],
  });
  const [sourceIdeLaunch, setSourceIdeLaunch] = useState<{
    filePath?: string;
    searchQuery?: string;
  } | null>(null);
  const [artStudioLaunch, setArtStudioLaunch] = useState<{
    tab: 'npc' | 'pokemon';
    npcGfxId?: number;
    speciesId?: number;
  } | null>(null);
  const [spriteRevision, setSpriteRevision] = useState<number>(0);
  const [itemRevision, setItemRevision] = useState<number>(0);
  const [hasGhToken, setHasGhToken] = useState<boolean>(() => Boolean(loadSavedGitHubConfig().token.trim()));
  const [decompSummary, setDecompSummary] = useState<{
    modifiedMaps: string[];
    modifiedTilesets: string[];
    modifiedScripts: string[];
    modifiedWilds: string[];
    modifiedNpcSprites: number;
    modifiedPokemonSprites: number;
    modifiedItems: number;
    changedItemConfigCount: number;
    modifiedTrainers: number;
    uiThemeChanged: boolean;
    swshIconMenuEnabled: boolean;
    startersChanged: boolean;
    modifiedSpecies: number;
    modifiedMoves: number;
    modifiedMarts: number;
    modifiedPortraits: number;
    sosConfigChanged: boolean;
    changedConfigCount: number;
  }>({
    modifiedMaps: [],
    modifiedTilesets: [],
    modifiedScripts: [],
    modifiedWilds: [],
    modifiedNpcSprites: 0,
    modifiedPokemonSprites: 0,
    modifiedItems: 0,
    changedItemConfigCount: 0,
    modifiedTrainers: 0,
    uiThemeChanged: false,
    swshIconMenuEnabled: false,
    startersChanged: false,
    modifiedSpecies: 0,
    modifiedMoves: 0,
    modifiedMarts: 0,
    modifiedPortraits: 0,
    sosConfigChanged: false,
    changedConfigCount: 0,
  });
  const [scriptEditorNpcIdx, setScriptEditorNpcIdx] = useState<number | null | undefined>(undefined);
  const [emulatorRomBytes, setEmulatorRomBytes] = useState<Uint8Array | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  // Refs for Canvas & Atomic Gesture Handling
  const mapCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const palCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const borderCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const canvasScrollRef = useRef<HTMLDivElement | null>(null);

  const activePointersRef = useRef<Map<number, { x: number; y: number }>>(new Map());
  const strokeSnapRef = useRef<MapHistorySnapshot | null>(null);
  const strokeMutatedRef = useRef<boolean>(false);
  const isDrawingRef = useRef<boolean>(false);
  const rectStartRef = useRef<{ x: number; y: number } | null>(null);
  const lastPaintedCellRef = useRef<{ x: number; y: number } | null>(null);
  const panStartRef = useRef<{
    clientX: number;
    clientY: number;
    scrollLeft: number;
    scrollTop: number;
  } | null>(null);
  const palDragStartRef = useRef<{ cx: number; cy: number } | null>(null);

  // Resize inputs
  const [resizeW, setResizeW] = useState<number>(20);
  const [resizeH, setResizeH] = useState<number>(20);

  const notify = useCallback((msg: string) => {
    setToast(msg);
  }, []);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 3500);
    return () => clearTimeout(t);
  }, [toast]);

  const getHistoryQueues = (mapKey: string): MapHistoryQueues => {
    let q = historyMapRef.current.get(mapKey);
    if (!q) {
      q = { undo: [], redo: [] };
      historyMapRef.current.set(mapKey, q);
    }
    return q;
  };

  const syncHistoryUi = useCallback((mapKey: string) => {
    const q = getHistoryQueues(mapKey);
    setHistoryUi({
      undoCount: q.undo.length,
      redoCount: q.redo.length,
      lastUndoDesc: q.undo.length > 0 ? q.undo[q.undo.length - 1].description : '',
      dirtyKeys: Array.from(sessionTouchedMapKeysRef.current),
      touchedCount: sessionTouchedMapKeysRef.current.size,
    });
  }, []);

  // 1. Initial Manifest + Species Dictionary + Decomp Scripts + Cached ROM Check + GitHub PAT Hydration
  useEffect(() => {
    let mounted = true;
    (async () => {
      try {
        const { config: hydratedGh, importedFromHash } = await hydrateGitHubConfig();
        if (mounted) {
          setHasGhToken(Boolean(hydratedGh.token.trim()));
          if (importedFromHash) {
            notify('✅ 已从专属书签自动导入并永久保存你的私有仓库访问令牌！');
          }
        }
        const [mf, spList, itList, scrBundle, cnMap, trCat, maCat, uiDef, spData, mtCat, flCat] =
          await Promise.all([
            fetchManifest(),
            fetchSpeciesList().catch(() => [] as SpeciesEntry[]),
            fetchItemsList().catch(() => [] as ItemCatalogEntry[]),
            fetchDecompScriptsBundle().catch(() => ({}) as DecompScriptsBundle),
            fetchChineseCharmap().catch(() => null),
            fetchTrainersCatalog().catch(() => null),
            fetchMovesAbilitiesCatalog().catch(() => null),
            fetchUiDefaults().catch(() => null),
            fetchSpeciesDataCatalog().catch(() => null),
            fetchMartsCatalog().catch(() => null),
            fetchFlagsCatalog().catch(() => null),
          ]);
        if (!mounted) return;
        if (cnMap) setStudioChineseCharmap(cnMap);
        builtInManifestRef.current = mf;
        builtInScriptsRef.current = scrBundle;
        setSpeciesList(spList);
        setItemsCatalog(itList);
        if (trCat) setTrainersCatalog(trCat);
        if (maCat) setMovesAbilities(maCat);
        if (uiDef) setUiDefaults(uiDef);
        if (spData) setSpeciesData(spData);
        if (mtCat) setMartsCatalog(mtCat);
        if (flCat) setFlagsCatalog(flCat);

        const [cached, savedBackupCount, savedDelta] = await Promise.all([
          loadWorkingRomFromCache(),
          countBackupSnapshotsInDb().catch(() => 0),
          loadWorkingDeltaSnapshotFromCache().catch(() => null),
        ]);
        if (!mounted) return;
        setBackupCount(savedBackupCount);
        if (cached) {
          try {
            const activeMf = cached.customManifest || mf;
            const activeScr = cached.customScripts || scrBundle;
            decompScriptsRef.current = activeScr;

            const cachedIsBuiltIn =
              typeof cached.isBuiltInBase === 'boolean'
                ? cached.isBuiltInBase
                : !cached.sourceLabel || cached.sourceLabel.includes('RHH 内置原版');
            isBuiltInBaseRef.current = cachedIsBuiltIn;
            setIsBuiltInBaseRom(cachedIsBuiltIn);

            const savedBase = await loadWorkingBaseRomFromCache();
            if (savedBase && savedBase.byteLength >= 8 * 1024 * 1024) {
              cleanWorkingBaseRomRef.current = new Uint8Array(savedBase);
            } else if (cachedIsBuiltIn) {
              const cleanBuiltIn = await loadCleanBaseRomFromCache();
              if (cleanBuiltIn) {
                cleanWorkingBaseRomRef.current = new Uint8Array(cleanBuiltIn);
              } else if (!hasStudioAllocHeader(cached.bytes, activeMf.freeSpaceStart)) {
                cleanWorkingBaseRomRef.current = new Uint8Array(cached.bytes);
              } else {
                cleanWorkingBaseRomRef.current = null;
              }
            } else if (!hasStudioAllocHeader(cached.bytes, activeMf.freeSpaceStart)) {
              cleanWorkingBaseRomRef.current = new Uint8Array(cached.bytes);
              void saveWorkingBaseRomToCache(cached.bytes);
            } else {
              // Legacy upgraded dirty external ROM: never taint working_base_rom_bytes with dirty bytes
              cleanWorkingBaseRomRef.current = null;
            }

            // CRITICAL-1 fix: if a persisted workspace delta snapshot exists alongside a clean base ROM,
            // replay it cleanly so page reloads preserve maps, scripts, sprites, items, flags & customFiles!
            let eng: RhhRomEngine;
            let initialMap: EditableMapState;
            let restoredFromDelta = false;
            if (savedDelta && cleanWorkingBaseRomRef.current) {
              try {
                const replayed = restoreGlobalBackupOntoBase({
                  snapshot: savedDelta,
                  baseRomBytes: cleanWorkingBaseRomRef.current,
                  baseManifest: activeMf,
                  decompScripts: activeScr,
                  attachDecompMetadata: attachDecompMetadataToMap,
                });
                eng = replayed.engine;
                setManifest(mergePendingNewMapsIntoManifest(eng.manifest, replayed.restoredMaps));
                setConfigFlags(replayed.configFlags);
                setItemConfigFlags(replayed.itemConfigFlags);
                setCustomFiles(replayed.customFiles);
                setEditedTrainers(replayed.restoredTrainers || {});
                if (replayed.restoredUiTheme) {
                  setUiTheme(replayed.restoredUiTheme);
                  setUiThemeDirty(true);
                } else {
                  setUiTheme({
                    swshIconMenu: Boolean(eng.manifest.activeUiTheme?.swshIconMenu),
                    dialogueStyle: eng.manifest.activeUiTheme?.dialogueStyle ?? 0,
                    defaultFrame: eng.manifest.activeUiTheme?.defaultFrame ?? 0,
                  });
                  setUiThemeDirty(false);
                }
                if (replayed.restoredStarters) {
                  setStarters(replayed.restoredStarters);
                  setStartersDirty(true);
                } else {
                  setStarters(getBaseStarters(eng.manifest));
                  setStartersDirty(false);
                }
                setEditedSpecies(replayed.restoredSpeciesEdits || {});
                setEditedMoves(replayed.restoredMoveEdits || {});
                setEditedMarts(replayed.restoredMarts || {});
                setDialoguePortraits(replayed.restoredDialoguePortraits || {});
                setDeletedPortraitSlotIds([]);
                const baseSosReplay = sanitizeSosConfig(
                  eng.manifest.activeSosConfig ?? DEFAULT_SOS_CONFIG
                );
                if (replayed.restoredSosConfig) {
                  setSosBaseConfig(baseSosReplay);
                  setSosConfig(replayed.restoredSosConfig);
                  setSosConfigDirty(!sosConfigsEqual(replayed.restoredSosConfig, baseSosReplay));
                } else {
                  const romSos = eng.readSosConfigFromRom() ?? baseSosReplay;
                  setSosBaseConfig(romSos);
                  setSosConfig(romSos);
                  setSosConfigDirty(false);
                }
                modifiedMapsRef.current = replayed.restoredMaps;
                sessionTouchedMapKeysRef.current = replayed.touchedKeys;
                dirtyMapKeysRef.current = new Set();

                let picked: EditableMapState | null = null;
                const keysToTry = [replayed.activeMapKey, '0:9'].filter(
                  (k): k is string => Boolean(k)
                );
                for (const k of keysToTry) {
                  const found = replayed.restoredMaps.get(k);
                  if (found) {
                    picked = found;
                    break;
                  }
                  const [gStr, nStr] = k.split(':');
                  const g = parseInt(gStr, 10);
                  const n = parseInt(nStr, 10);
                  if (!Number.isNaN(g) && !Number.isNaN(n)) {
                    try {
                      const raw = eng.readMap(g, n);
                      picked = attachDecompMetadataToMap(raw, activeScr[raw.name]);
                      replayed.restoredMaps.set(picked.key, picked);
                      break;
                    } catch {
                      // Fallback to default map
                    }
                  }
                }
                if (!picked) {
                  const raw = eng.readMap(0, 9);
                  picked = attachDecompMetadataToMap(raw, activeScr[raw.name]);
                  replayed.restoredMaps.set(picked.key, picked);
                }
                initialMap = picked;
                restoredFromDelta = true;
              } catch (deltaErr) {
                console.warn('[Boot delta snapshot replay fallback]', deltaErr);
              }
            }

            if (!restoredFromDelta) {
              setConfigFlags({ ...DEFAULT_CONFIG_FLAGS, ...(activeMf.activeConfigFlags || {}) });
              setItemConfigFlags({
                ...DEFAULT_ITEM_CONFIG_FLAGS,
                ...(activeMf.activeItemConfigFlags || {}),
              });
              setUiTheme({
                swshIconMenu: Boolean(activeMf.activeUiTheme?.swshIconMenu),
                dialogueStyle: activeMf.activeUiTheme?.dialogueStyle ?? 0,
                defaultFrame: activeMf.activeUiTheme?.defaultFrame ?? 0,
              });
              setUiThemeDirty(false);
              setStarters(getBaseStarters(activeMf));
              setStartersDirty(false);
              setEditedSpecies({});
              setEditedMoves({});
              setEditedMarts({});
              setDialoguePortraits({});
              setDeletedPortraitSlotIds([]);
              eng = new RhhRomEngine(cached.bytes, activeMf);
              const bootRomSos = eng.readSosConfigFromRom();
              const bootBaseSos = sanitizeSosConfig(
                activeMf.activeSosConfig ?? bootRomSos ?? DEFAULT_SOS_CONFIG
              );
              const bootSos = sanitizeSosConfig(bootRomSos ?? bootBaseSos);
              setSosBaseConfig(bootBaseSos);
              setSosConfig(bootSos);
              setSosConfigDirty(!sosConfigsEqual(bootSos, bootBaseSos));
              setManifest(eng.manifest);
              const rawMap = eng.readMap(0, 9); // LittlerootTown (0, 9)
              initialMap = attachDecompMetadataToMap(rawMap, activeScr[rawMap.name]);
              modifiedMapsRef.current.set(initialMap.key, initialMap);
            }

            setEngine(eng!);
            setRomSourceLabel(cached.sourceLabel);
            setActiveMap(initialMap!);
            setResizeW(initialMap!.width);
            setResizeH(initialMap!.height);
            syncHistoryUi(initialMap!.key);
          } catch (cacheErr: any) {
            await clearWorkingRomOnly();
            if (mounted) {
              decompScriptsRef.current = scrBundle;
              setManifest(mf);
              setBootPhase('准备就绪');
              setBootError(
                `上次缓存的外部 ROM 不兼容 (${cacheErr?.message || String(cacheErr)})，已自动清除损坏缓存。请直接点下方绿色按钮恢复内置 RHH 原版底座！`
              );
            }
          }
        } else {
          decompScriptsRef.current = scrBundle;
          setManifest(mf);
          if (mf.activeConfigFlags) {
            setConfigFlags({ ...DEFAULT_CONFIG_FLAGS, ...mf.activeConfigFlags });
          }
          if (mf.activeItemConfigFlags) {
            setItemConfigFlags({ ...DEFAULT_ITEM_CONFIG_FLAGS, ...mf.activeItemConfigFlags });
          }
          if (mf.activeUiTheme) {
            setUiTheme({
              swshIconMenu: Boolean(mf.activeUiTheme.swshIconMenu),
              dialogueStyle: mf.activeUiTheme.dialogueStyle ?? 0,
              defaultFrame: mf.activeUiTheme.defaultFrame ?? 0,
            });
          }
          setStarters(getBaseStarters(mf));
          setStartersDirty(false);
          setBootPhase('准备就绪');
        }
      } catch (err: any) {
        if (mounted) setBootError(err?.message || String(err));
      }
    })();
    return () => {
      mounted = false;
    };
  }, [notify, syncHistoryUi]);

  const buildCurrentBackupSnapshot = useCallback(
    (name: string, kind: 'manual' | 'auto' | 'imported'): GlobalBackupSnapshot | null => {
      if (!engine || !manifest) return null;
      return createGlobalBackupSnapshot({
        name,
        kind,
        engine,
        manifest,
        romSourceLabel: romSourceLabel || 'pokeemerald-rhh.gba',
        activeMap,
        modifiedMaps: modifiedMapsRef.current,
        sessionTouchedMapKeys: sessionTouchedMapKeysRef.current,
        configFlags,
        itemConfigFlags,
        customFiles,
        editedTrainers,
        uiTheme: uiThemeDirty ? uiTheme : null,
        starters: startersDirty ? starters : null,
        editedSpecies,
        editedMoves,
        editedMarts,
        dialoguePortraits,
        sosConfig: sosConfigDirty ? sosConfig : null,
      });
    },
    [
      activeMap,
      configFlags,
      customFiles,
      dialoguePortraits,
      editedMarts,
      editedMoves,
      editedSpecies,
      editedTrainers,
      engine,
      itemConfigFlags,
      manifest,
      romSourceLabel,
      sosConfig,
      sosConfigDirty,
      starters,
      startersDirty,
      uiTheme,
      uiThemeDirty,
    ]
  );

  const createAutoProtectBackup = useCallback(
    async (reasonLabel: string) => {
      try {
        const snap = buildCurrentBackupSnapshot(`[自动保护] ${reasonLabel}`, 'auto');
        if (!snap || !snap.summary.hasAnyChanges) return;
        await saveBackupSnapshotToDb(snap);
        await pruneAutoBackupSnapshotsInDb(8);
        const cnt = await countBackupSnapshotsInDb();
        setBackupCount(cnt);
      } catch {
        // Auto-protect is best-effort and must never block the primary user action
      }
    },
    [buildCurrentBackupSnapshot]
  );

  const autoProtectRef = useRef(createAutoProtectBackup);
  useEffect(() => {
    autoProtectRef.current = createAutoProtectBackup;
  }, [createAutoProtectBackup]);

  // Debounced persistence of lightweight workspace delta snapshot so browser reloads never lose tracking state
  useEffect(() => {
    if (!engine || !manifest) return;
    const timer = window.setTimeout(() => {
      try {
        const snap = buildCurrentBackupSnapshot('__working_session__', 'auto');
        if (!snap) return;
        void saveWorkingDeltaSnapshotToCache(snap.summary.hasAnyChanges ? snap : null);
      } catch {
        // Best-effort session persistence
      }
    }, 600);
    return () => window.clearTimeout(timer);
  }, [
    activeMap,
    buildCurrentBackupSnapshot,
    configFlags,
    customFiles,
    dialoguePortraits,
    editedMarts,
    editedMoves,
    editedSpecies,
    editedTrainers,
    engine,
    historyUi.touchedCount,
    historyUi.undoCount,
    itemConfigFlags,
    itemRevision,
    manifest,
    sosConfig,
    sosConfigDirty,
    spriteRevision,
    starters,
    startersDirty,
    uiTheme,
    uiThemeDirty,
  ]);

  const mountRomBuffer = useCallback(
    async (
      bytes: Uint8Array,
      label: string,
      persistCache = true,
      overrideManifest?: RhhManifest | null,
      overrideScripts?: DecompScriptsBundle | null,
      isBuiltInBaseFlag = false
    ) => {
      const targetMf = overrideManifest || manifest || builtInManifestRef.current;
      if (!targetMf) return;
      const targetScr =
        overrideScripts !== undefined
          ? overrideScripts || builtInScriptsRef.current || {}
          : decompScriptsRef.current || builtInScriptsRef.current || {};

      // Validate engine & map parsing BEFORE mutating any state or overwriting IndexedDB cache!
      const cleanBaseCopy = new Uint8Array(bytes);
      const eng = new RhhRomEngine(new Uint8Array(bytes), targetMf);
      const rawStart = eng.readMap(0, 9); // LittlerootTown
      const startMap = attachDecompMetadataToMap(rawStart, targetScr[rawStart.name]);

      // Best-effort automatic protection snapshot if replacing an active workspace with edits
      await autoProtectRef.current(`切换底座(${label.slice(0, 36)})前`);
      cleanWorkingBaseRomRef.current = cleanBaseCopy;
      isBuiltInBaseRef.current = isBuiltInBaseFlag;
      setIsBuiltInBaseRom(isBuiltInBaseFlag);

      setManifest(eng.manifest);
      setConfigFlags({
        ...DEFAULT_CONFIG_FLAGS,
        ...(eng.manifest.activeConfigFlags || {}),
      });
      setItemConfigFlags({
        ...DEFAULT_ITEM_CONFIG_FLAGS,
        ...(eng.manifest.activeItemConfigFlags || {}),
      });
      setCustomFiles([]);
      setEditedTrainers({});
      setUiTheme({
        swshIconMenu: Boolean(eng.manifest.activeUiTheme?.swshIconMenu),
        dialogueStyle: eng.manifest.activeUiTheme?.dialogueStyle ?? 0,
        defaultFrame: eng.manifest.activeUiTheme?.defaultFrame ?? 0,
      });
      setUiThemeDirty(false);
      setStarters(getBaseStarters(eng.manifest));
      setStartersDirty(false);
      setEditedSpecies({});
      setEditedMoves({});
      setEditedMarts({});
      setDialoguePortraits({});
      setDeletedPortraitSlotIds([]);
      const mountedSos = sanitizeSosConfig(
        eng.readSosConfigFromRom() ?? eng.manifest.activeSosConfig ?? DEFAULT_SOS_CONFIG
      );
      setSosBaseConfig(mountedSos);
      setSosConfig(mountedSos);
      setSosConfigDirty(false);
      decompScriptsRef.current = targetScr;

      modifiedMapsRef.current.clear();
      dirtyMapKeysRef.current.clear();
      sessionTouchedMapKeysRef.current.clear();
      historyMapRef.current.clear();
      setEngine(eng);
      setSpriteRevision((r) => r + 1);
      setItemRevision((r) => r + 1);
      setRomSourceLabel(label);
      setCurrentBackupSummary({
        mapsCount: 0,
        tilesetsCount: 0,
        scriptsCount: 0,
        wildsCount: 0,
        itemsCount: 0,
        npcSpritesCount: 0,
        pokemonSpritesCount: 0,
        customFilesCount: 0,
        changedConfigCount: 0,
        changedItemConfigCount: 0,
        hasAnyChanges: false,
        mapNames: [],
      });

      modifiedMapsRef.current.set(startMap.key, startMap);
      setActiveMap(startMap);
      setResizeW(startMap.width);
      setResizeH(startMap.height);
      setSelectedEvent(null);
      setShowRomManagerModal(false);
      setMobileMapDrawerOpen(false);
      syncHistoryUi(startMap.key);

      if (persistCache) {
        // Reuse KEY_CLEAN_BASE_ROM for the built-in base ROM to avoid duplicating 32MB in IndexedDB
        await saveWorkingBaseRomToCache(isBuiltInBaseFlag ? null : cleanBaseCopy);
        await saveWorkingDeltaSnapshotToCache(null);
        const manifestToPersist = isBuiltInBaseFlag
          ? eng.autoRelocatedTables
            ? eng.manifest
            : null
          : overrideManifest !== undefined
            ? eng.manifest
            : eng.autoRelocatedTables
              ? eng.manifest
              : null;
        const scriptsToPersist =
          overrideScripts === null || overrideScripts === builtInScriptsRef.current
            ? null
            : overrideScripts !== undefined
              ? overrideScripts
              : undefined;
        await saveWorkingRomToCache(
          eng.rom,
          label,
          manifestToPersist,
          scriptsToPersist,
          isBuiltInBaseFlag
        );
      }
      if (eng.autoRelocatedTables && !overrideScripts) {
        notify(
          `已读取重编译 ROM：${label} 并自动重定位全部 NPC 与宝可梦贴图！注：裸 .gba 不含源码 scripts.inc，如需同步你的新脚本请点「源码合体」→「载入新成品」`
        );
      } else {
        notify(`成功读取 ROM：${label} (${eng.getRomHeaderInfo().code})，共 518 张地图已就绪！`);
      }
    },
    [manifest, notify, syncHistoryUi]
  );

  const handleRestoreBuiltInBaseRom = async (forceRefetch = false) => {
    const baseMf = builtInManifestRef.current || manifest;
    if (!baseMf || isDownloadingRom) return;
    try {
      setBootError('');
      setIsDownloadingRom(true);
      setBootPct(5);
      setBootPhase(forceRefetch ? '正在重新拉取纯净 RHH 原版底座...' : '正在准备内置 RHH 原版底座...');
      const romBytes = await getOrFetchCleanBaseRom((phase, pct) => {
        setBootPhase(phase);
        setBootPct(pct);
      }, forceRefetch);
      await mountRomBuffer(
        romBytes,
        'pokeemerald-expansion (RHH 内置原版)',
        true,
        baseMf,
        builtInScriptsRef.current,
        true
      );
    } catch (err: any) {
      const msg = err?.message || String(err);
      setBootError(msg);
      notify(`恢复原版底座失败: ${msg}`);
    } finally {
      setIsDownloadingRom(false);
    }
  };

  const handleDownloadCleanBaseRom = async () => {
    if (isDownloadingRom) return;
    try {
      setBootError('');
      setIsDownloadingRom(true);
      setBootPct(5);
      setBootPhase('正在准备 32MB 纯净原版 RHH 底座 (.gba)...');
      const cleanBytes = await getOrFetchCleanBaseRom((phase, pct) => {
        setBootPhase(phase);
        setBootPct(pct);
      }, false);
      const copy = new Uint8Array(cleanBytes.byteLength);
      copy.set(cleanBytes);
      const url = URL.createObjectURL(new Blob([copy], { type: 'application/octet-stream' }));
      const a = document.createElement('a');
      a.href = url;
      a.download = 'pokeemerald-rhh-base.gba';
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1500);
      notify('已导出纯净 32MB 绿宝石 RHH 拓展版原版底座 (pokeemerald-rhh-base.gba)！');
    } catch (err: any) {
      const msg = err?.message || String(err);
      setBootError(msg);
      notify(`下载原版底座失败: ${msg}`);
    } finally {
      setIsDownloadingRom(false);
    }
  };

  const handleLocalRomFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !manifest) return;
    try {
      setBootError('');
      const arrayBuf = await file.arrayBuffer();
      if (file.name.toLowerCase().endsWith('.zip')) {
        const parsed = await parseCompiledBuildZip(arrayBuf);
        await mountRomBuffer(
          parsed.romBytes,
          `合体编译成品 (${file.name})`,
          true,
          parsed.manifest,
          parsed.decompScripts
        );
        return;
      }
      const buf = new Uint8Array(arrayBuf);
      await mountRomBuffer(buf, file.name, true, builtInManifestRef.current, null);
    } catch (err: any) {
      const msg = err?.message || String(err);
      setBootError(msg);
      notify(`读取 ROM 失败 (已保留当前底座): ${msg}`);
    }
  };

  // Switch Map preserving edits, scripts, wild encounters & Undo history per map
  const selectMap = useCallback(
    (group: number, num: number) => {
      if (!engine) return;
      const key = `${group}:${num}`;
      let next = modifiedMapsRef.current.get(key);
      if (!next) {
        try {
          const raw = engine.readMap(group, num);
          next = attachDecompMetadataToMap(raw, decompScriptsRef.current?.[raw.name]);
          modifiedMapsRef.current.set(key, next);
        } catch (err: any) {
          notify(
            `读取该地图失败（可能加载了非 RHH 底座 ROM）：${err?.message || String(err)}，可点顶部「恢复原版」切回内置底座！`
          );
          return;
        }
      }
      setActiveMap(next);
      setResizeW(next.width);
      setResizeH(next.height);
      setSelectedEvent(null);
      setMobileMapDrawerOpen(false);
      syncHistoryUi(key);
    },
    [engine, notify, syncHistoryUi]
  );

  // ==================== HISTORY (UNDO / REDO) ====================
  const pushSnapshotToUndo = useCallback(
    (mapKey: string, snap: MapHistorySnapshot) => {
      const q = getHistoryQueues(mapKey);
      q.undo.push(snap);
      if (q.undo.length > MAX_UNDO_STEPS) q.undo.shift();
      q.redo = [];
      dirtyMapKeysRef.current.add(mapKey);
      sessionTouchedMapKeysRef.current.add(mapKey);
      syncHistoryUi(mapKey);
    },
    [syncHistoryUi]
  );

  const applyAtomicMutation = useCallback(
    (
      description: string,
      mutator: (draft: EditableMapState) => void,
      newStamp?: MultiTileStamp,
      recommendedCollision?: number
    ) => {
      if (!activeMap) return;
      const before = createMapSnapshot(activeMap, description);
      const draft: EditableMapState = {
        ...activeMap,
        blockdata: new Uint16Array(activeMap.blockdata),
        border: new Uint16Array(activeMap.border),
        secondaryTileset: cloneDecodedTileset(activeMap.secondaryTileset),
        objectEvents: activeMap.objectEvents.map((x) => ({ ...x })),
        warps: activeMap.warps.map((x) => ({ ...x })),
        coordEvents: activeMap.coordEvents.map((x) => ({ ...x })),
        bgEvents: activeMap.bgEvents.map((x) => ({ ...x })),
        connections: activeMap.connections.map((x) => ({ ...x })),
        wildEncounters: cloneWildEncounters(activeMap.wildEncounters),
      };
      mutator(draft);
      pushSnapshotToUndo(activeMap.key, before);
      modifiedMapsRef.current.set(draft.key, draft);
      setActiveMap(draft);
      setResizeW(draft.width);
      setResizeH(draft.height);

      if (newStamp) {
        setStamp(newStamp);
        const firstId = newStamp.metatileIds[0] || 0;
        const x0 = firstId % 8;
        const y0 = Math.floor(firstId / 8);
        setPalSelRect({
          x0,
          y0,
          x1: Math.min(7, x0 + newStamp.width - 1),
          y1: y0 + newStamp.height - 1,
        });
        setLayer('metatile');
        setTool('brush');
      }
      if (typeof recommendedCollision === 'number') {
        setSelectedCollision(recommendedCollision);
      }
    },
    [activeMap, pushSnapshotToUndo]
  );

  const handleUndo = useCallback(() => {
    if (!activeMap) return;
    const q = getHistoryQueues(activeMap.key);
    if (q.undo.length === 0) return;
    const snap = q.undo.pop()!;
    q.redo.push(createMapSnapshot(activeMap, snap.description));
    const restored = applySnapshotToMap(activeMap, snap);
    dirtyMapKeysRef.current.add(restored.key);
    sessionTouchedMapKeysRef.current.add(restored.key);
    modifiedMapsRef.current.set(restored.key, restored);
    setActiveMap(restored);
    setResizeW(restored.width);
    setResizeH(restored.height);
    syncHistoryUi(restored.key);
    notify(`已撤销：${snap.description}`);
  }, [activeMap, notify, syncHistoryUi]);

  const handleRedo = useCallback(() => {
    if (!activeMap) return;
    const q = getHistoryQueues(activeMap.key);
    if (q.redo.length === 0) return;
    const snap = q.redo.pop()!;
    q.undo.push(createMapSnapshot(activeMap, snap.description));
    const restored = applySnapshotToMap(activeMap, snap);
    dirtyMapKeysRef.current.add(restored.key);
    sessionTouchedMapKeysRef.current.add(restored.key);
    modifiedMapsRef.current.set(restored.key, restored);
    setActiveMap(restored);
    setResizeW(restored.width);
    setResizeH(restored.height);
    syncHistoryUi(restored.key);
    notify(`已重做：${snap.description}`);
  }, [activeMap, notify, syncHistoryUi]);

  const openGlobalSearchModal = useCallback(() => {
    setGlobalSearchSnapshot({
      modifiedMaps: new Map(modifiedMapsRef.current),
      decompScripts: decompScriptsRef.current,
    });
  }, []);

  const applyDialogueScriptUpdate = useCallback(
    (
      group: number,
      num: number,
      nextScriptsInc: string,
      description: string
    ): boolean => {
      if (!engine) return false;
      const key = `${group}:${num}`;
      let target = modifiedMapsRef.current.get(key);
      if (!target) {
        try {
          const raw = engine.readMap(group, num);
          target = attachDecompMetadataToMap(raw, decompScriptsRef.current?.[raw.name]);
        } catch {
          return false;
        }
      }
      const before = createMapSnapshot(target, description);
      const updated: EditableMapState = {
        ...target,
        scriptsInc: nextScriptsInc,
        scriptsDirty: true,
      };
      modifiedMapsRef.current.set(key, updated);
      pushSnapshotToUndo(key, before);
      if (activeMap && activeMap.key === key) {
        setActiveMap(updated);
      }
      return true;
    },
    [activeMap, engine, pushSnapshotToUndo]
  );

  const handleUpdateMapDialogue = useCallback(
    (args: {
      group: number;
      num: number;
      mapName: string;
      nextScriptsInc: string;
      description: string;
    }) => {
      const ok = applyDialogueScriptUpdate(args.group, args.num, args.nextScriptsInc, args.description);
      if (!ok) {
        notify(`⚠️ 无法更新地图「${args.mapName}」的脚本，请检查底座 ROM 是否已载入。`);
        return;
      }
      setGlobalSearchSnapshot((prev) =>
        prev ? { ...prev, modifiedMaps: new Map(modifiedMapsRef.current) } : prev
      );
      notify(`✅ ${args.description}`);
    },
    [applyDialogueScriptUpdate, notify]
  );

  const handleBatchUpdateMapDialogues = useCallback(
    (
      updates: {
        group: number;
        num: number;
        mapName: string;
        nextScriptsInc: string;
      }[],
      description: string
    ) => {
      let appliedCount = 0;
      for (const u of updates) {
        if (applyDialogueScriptUpdate(u.group, u.num, u.nextScriptsInc, description)) {
          appliedCount++;
        }
      }
      setGlobalSearchSnapshot((prev) =>
        prev ? { ...prev, modifiedMaps: new Map(modifiedMapsRef.current) } : prev
      );
      if (appliedCount > 0) {
        notify(`⚡ ${description}（已更新 ${appliedCount} 张地图，可逐图 Ctrl+Z 撤销）`);
      } else {
        notify('⚠️ 未能写入任何地图对话，请重试。');
      }
    },
    [applyDialogueScriptUpdate, notify]
  );

  // Keyboard shortcuts: Ctrl+K (Global Search), Ctrl+Z / Ctrl+Y / Ctrl+Shift+Z
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const lowerKey = e.key.toLowerCase();
      if ((e.ctrlKey || e.metaKey) && lowerKey === 'k') {
        if (
          engine &&
          activeMap &&
          manifest &&
          !emulatorRomBytes &&
          !isDownloadingRom &&
          sourceIdeLaunch === null
        ) {
          e.preventDefault();
          setGlobalSearchSnapshot((prev) =>
            prev
              ? null
              : {
                  modifiedMaps: new Map(modifiedMapsRef.current),
                  decompScripts: decompScriptsRef.current,
                }
          );
        }
        return;
      }
      if (
        showImportModal ||
        showRomManagerModal ||
        showDecompSyncModal ||
        showAddNpcWizard ||
        showItemWorkshopModal ||
        showTrainerWorkshopModal ||
        showUiThemeWorkshopModal ||
        showSosWorkshopModal ||
        portraitWorkshopLaunch !== null ||
        showSpeciesMoveModal ||
        showCreateMapModal ||
        globalSearchSnapshot !== null ||
        worldToolsSnapshot !== null ||
        showGlobalBackupModal ||
        sourceIdeLaunch !== null ||
        artStudioLaunch !== null ||
        scriptEditorNpcIdx !== undefined ||
        emulatorRomBytes ||
        isDownloadingRom
      ) {
        return;
      }
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;

      if ((e.ctrlKey || e.metaKey) && lowerKey === 'z') {
        e.preventDefault();
        if (e.shiftKey) handleRedo();
        else handleUndo();
      } else if ((e.ctrlKey || e.metaKey) && lowerKey === 'y') {
        e.preventDefault();
        handleRedo();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    engine,
    activeMap,
    manifest,
    handleUndo,
    handleRedo,
    showImportModal,
    showRomManagerModal,
    showDecompSyncModal,
    showAddNpcWizard,
    showItemWorkshopModal,
    showTrainerWorkshopModal,
    showUiThemeWorkshopModal,
    showSosWorkshopModal,
    portraitWorkshopLaunch,
    showSpeciesMoveModal,
    showCreateMapModal,
    globalSearchSnapshot,
    worldToolsSnapshot,
    showGlobalBackupModal,
    sourceIdeLaunch,
    artStudioLaunch,
    scriptEditorNpcIdx,
    emulatorRomBytes,
    isDownloadingRom,
  ]);

  // v8.0 #6B: Create Blank Map or Clone Existing Map (with optional 2-way paired warp)
  const handleCreateMap = useCallback(
    (req: CreateMapRequest) => {
      if (!engine || !manifest || !activeMap) return;
      const targetGroup = manifest.groups.find((g) => g.index === req.groupIndex);
      if (!targetGroup) {
        notify('⚠️ 未找到所选地图组，请重新选择！');
        return;
      }
      const tplKey = `${req.templateGroup}:${req.templateNum}`;
      let tplMap = modifiedMapsRef.current.get(tplKey);
      if (!tplMap) {
        try {
          tplMap = engine.readMap(req.templateGroup, req.templateNum);
        } catch {
          tplMap = activeMap;
        }
      }
      const maxExistingNum = targetGroup.maps.reduce((mx, m) => Math.max(mx, m.num), -1);
      const nextNum = maxExistingNum + 1;
      const newKey = `${req.groupIndex}:${nextNum}`;

      const width = Math.max(10, Math.min(64, Math.round(req.width)));
      const height = Math.max(10, Math.min(64, Math.round(req.height)));
      const borderWidth = tplMap.borderWidth > 0 ? tplMap.borderWidth : 2;
      const borderHeight = tplMap.borderHeight > 0 ? tplMap.borderHeight : 2;
      const fillBlock = packBlock(req.fillMetatileId & 0x03ff, 0, 3);

      const blockdata = new Uint16Array(width * height);
      blockdata.fill(fillBlock);
      if (req.mode === 'clone') {
        const copyW = Math.min(width, tplMap.width);
        const copyH = Math.min(height, tplMap.height);
        for (let y = 0; y < copyH; y++) {
          for (let x = 0; x < copyW; x++) {
            blockdata[y * width + x] = tplMap.blockdata[y * tplMap.width + x];
          }
        }
      }

      const border = new Uint16Array(borderWidth * borderHeight);
      if (tplMap.border.length === border.length) {
        border.set(tplMap.border);
      } else {
        border.fill(req.fillMetatileId & 0x03ff);
      }

      const clonedObjects =
        req.mode === 'clone' && req.copyEvents
          ? tplMap.objectEvents
              .filter((ev) => ev.x >= 0 && ev.x < width && ev.y >= 0 && ev.y < height)
              .map((ev, i) => ({
                ...ev,
                localId: i + 1,
                origIndex: -1,
                localIdSymbol: undefined,
                scriptPtr: 0,
                scriptSymbol: undefined,
                flagId: 0,
                flagSymbol: undefined,
              }))
          : [];
      const clonedBg =
        req.mode === 'clone' && req.copyEvents
          ? tplMap.bgEvents
              .filter((bg) => bg.x >= 0 && bg.x < width && bg.y >= 0 && bg.y < height)
              .map((bg) => ({
                ...bg,
                origIndex: -1,
                payloadU32: 0,
                scriptSymbol: undefined,
              }))
          : [];

      const warps: WarpEventData[] = [];
      let pairedWarpNote = '';
      if (req.createPairedWarp) {
        const srcWarpIdx = activeMap.warps.length;
        const srcX = Math.max(0, Math.min(activeMap.width - 1, Math.round(req.activeMapWarpX)));
        const srcY = Math.max(0, Math.min(activeMap.height - 1, Math.round(req.activeMapWarpY)));
        const returnX = Math.floor(width / 2);
        const returnY = Math.max(0, height - 2);
        warps.push({
          x: returnX,
          y: returnY,
          elevation: 0,
          destWarpId: srcWarpIdx,
          destMapNum: activeMap.num,
          destMapGroup: activeMap.group,
        });

        const srcBefore = createMapSnapshot(activeMap, `添加前往新地图「${req.name}」的传送门`);
        const updatedSrc: EditableMapState = {
          ...activeMap,
          warps: [
            ...activeMap.warps.map((w) => ({ ...w })),
            {
              x: srcX,
              y: srcY,
              elevation: 0,
              destWarpId: 0,
              destMapNum: nextNum,
              destMapGroup: req.groupIndex,
            },
          ],
        };
        engine.writeMapToRom(updatedSrc);
        modifiedMapsRef.current.set(updatedSrc.key, updatedSrc);
        pushSnapshotToUndo(updatedSrc.key, srcBefore);
        pairedWarpNote = `，并已在「${activeMap.label}」(${srcX},${srcY}) 建立双向传送门`;
      }

      const displayLabel =
        req.cnLabel.trim() && req.cnLabel.trim() !== req.name
          ? `${req.cnLabel.trim()} · ${req.name}`
          : req.name;

      const newMap: EditableMapState = {
        key: newKey,
        group: req.groupIndex,
        num: nextNum,
        id: req.id,
        name: req.name,
        label: displayLabel,
        headerOffset: -1,
        layoutOffset: -1,
        width,
        height,
        borderWidth,
        borderHeight,
        isFrlg: false,
        music: req.musicId,
        weather: req.weatherId,
        mapType: req.mapTypeId,
        regionMapSectionId: tplMap.regionMapSectionId,
        floorNumber: 0,
        nightMusic: req.musicId,
        flagsByte: req.flagsByte & 0xff,
        battleType: tplMap.battleType,
        mapScriptsPtr: 0,
        blockdata,
        border,
        primaryTileset: cloneDecodedTileset(tplMap.primaryTileset),
        secondaryTileset: cloneDecodedTileset(tplMap.secondaryTileset),
        secondaryTilesetDirty: false,
        objectEvents: clonedObjects,
        warps,
        coordEvents: [],
        bgEvents: clonedBg,
        connections: [],
        scriptsInc: `${req.name}_MapScripts::\n\t.byte 0\n`,
        scriptsDirty: true,
        wildEncounters: null,
        wildEncountersDirty: false,
        isNewMap: true,
        newMapMeta: {
          layoutId: req.layoutId,
          groupName: req.groupName,
          primaryTilesetName: tplMap.primaryTileset.name,
          regionMapSection: req.regionMapSection || 'MAPSEC_LITTLEROOT_TOWN',
          battleScene: req.battleScene || 'MAP_BATTLE_SCENE_NORMAL',
          requiresFlash: Boolean(req.requiresFlash),
          sourceMapName: req.mode === 'clone' ? req.templateMapName : undefined,
        },
      };

      modifiedMapsRef.current.set(newKey, newMap);
      dirtyMapKeysRef.current.add(newKey);
      sessionTouchedMapKeysRef.current.add(newKey);
      setManifest(mergePendingNewMapsIntoManifest(engine.manifest, modifiedMapsRef.current));
      setActiveMap(newMap);
      setResizeW(width);
      setResizeH(height);
      setSelectedEvent(null);
      setLayer('metatile');
      syncHistoryUi(newKey);
      setShowCreateMapModal(false);
      notify(
        `✨ 已${req.mode === 'clone' ? '克隆' : '新建'}地图「${displayLabel}」(${width}×${height})${pairedWarpNote}！推送「源码合体」后即可实机进入！`
      );
    },
    [activeMap, engine, manifest, notify, pushSnapshotToUndo, syncHistoryUi]
  );

  const handleDeleteDraftNewMap = useCallback(
    (target: EditableMapState) => {
      if (!engine || !target.isNewMap) return;
      if (
        !window.confirm(
          `确定删除新建草稿地图「${target.label}」吗？\n（仅删除本次未云编译的新建草稿；若之前在其他地图放过指向它的传送门，请记得一并清理。）`
        )
      ) {
        return;
      }
      modifiedMapsRef.current.delete(target.key);
      dirtyMapKeysRef.current.delete(target.key);
      sessionTouchedMapKeysRef.current.delete(target.key);
      historyMapRef.current.delete(target.key);
      const nextManifest = mergePendingNewMapsIntoManifest(engine.manifest, modifiedMapsRef.current);
      setManifest(nextManifest);
      const fallback = nextManifest.groups[0]?.maps.find((m) => m.num === 9) || nextManifest.groups[0]?.maps[0];
      if (fallback) {
        selectMap(fallback.group, fallback.num);
      }
      notify(`🗑️ 已删除新建草稿地图「${target.label}」`);
    },
    [engine, notify, selectMap]
  );

  const handleCreateManualBackup = useCallback(
    async (name: string): Promise<GlobalBackupSnapshot> => {
      const snap = buildCurrentBackupSnapshot(name, 'manual');
      if (!snap) throw new Error('引擎尚未就绪，请稍后再保存备份');
      await saveBackupSnapshotToDb(snap);
      const cnt = await countBackupSnapshotsInDb();
      setBackupCount(cnt);
      return snap;
    },
    [buildCurrentBackupSnapshot]
  );

  const handleRestoreLocalBackup = useCallback(
    async (snapshot: GlobalBackupSnapshot) => {
      if (!engine || !manifest) throw new Error('引擎尚未就绪，无法恢复备份');

      // 1. Auto-save current workspace before restoring so the restore itself is 100% reversible
      await createAutoProtectBackup(`恢复「${snapshot.name.slice(0, 24)}」前`);

      // 2. Resolve clean unedited base ROM bytes for zero-residue restore (never silently use dirty ROM!)
      let baseBytes = cleanWorkingBaseRomRef.current;
      if (!baseBytes) {
        if (isBuiltInBaseRef.current) {
          baseBytes =
            (await loadCleanBaseRomFromCache()) ||
            (await loadWorkingBaseRomFromCache()) ||
            (await getOrFetchCleanBaseRom(() => undefined, false).catch(() => null));
        } else {
          baseBytes = await loadWorkingBaseRomFromCache();
        }
      }
      if (!baseBytes) {
        const romIsDirty = hasStudioAllocHeader(engine.rom, manifest.freeSpaceStart);
        if (romIsDirty) {
          const proceedAnyway = window.confirm(
            '⚠️ 检测到当前外部 ROM 是老版本缓存，缺少纯净初始底座副本。\n\n若继续恢复，该备份之前写入 ROM 的旧二进制修改可能会有残留。建议先通过「读取ROM」或「源码合体 → 载入成品」重新载入一次底座，再来读取备份！\n\n确定仍要直接覆盖恢复吗？'
          );
          if (!proceedAnyway) {
            throw new Error('已取消恢复：请先重新载入一次纯净底座后再读取备份以保证零残留。');
          }
        }
        baseBytes = new Uint8Array(engine.rom);
      } else {
        cleanWorkingBaseRomRef.current = new Uint8Array(baseBytes);
      }

      // 3. Replay snapshot cleanly onto fresh RhhRomEngine
      const restored = restoreGlobalBackupOntoBase({
        snapshot,
        baseRomBytes: baseBytes,
        baseManifest: manifest,
        decompScripts: decompScriptsRef.current,
        attachDecompMetadata: attachDecompMetadataToMap,
      });
      if (snapshot.payload.maps.length > 0 && restored.restoredMaps.size === 0) {
        throw new Error(
          `该备份中的 ${snapshot.payload.maps.length} 张地图全部恢复失败，已中止恢复以保护当前工作台：${restored.warnings.slice(0, 2).join('；')}`
        );
      }

      // 4. Pick active map (prefer snapshot's activeMapKey, fallback to current map or LittlerootTown 0:9)
      let nextActiveMap: EditableMapState | null = null;
      const tryKeys = [
        restored.activeMapKey,
        activeMap?.key ?? null,
        '0:9',
      ].filter((k): k is string => Boolean(k));
      for (const k of tryKeys) {
        const existing = restored.restoredMaps.get(k);
        if (existing) {
          nextActiveMap = existing;
          break;
        }
        const [gStr, nStr] = k.split(':');
        const g = parseInt(gStr, 10);
        const n = parseInt(nStr, 10);
        if (!Number.isNaN(g) && !Number.isNaN(n)) {
          try {
            const raw = restored.engine.readMap(g, n);
            nextActiveMap = attachDecompMetadataToMap(raw, decompScriptsRef.current?.[raw.name]);
            restored.restoredMaps.set(nextActiveMap.key, nextActiveMap);
            break;
          } catch {
            // Try next fallback key
          }
        }
      }
      if (!nextActiveMap) {
        const raw = restored.engine.readMap(0, 9);
        nextActiveMap = attachDecompMetadataToMap(raw, decompScriptsRef.current?.[raw.name]);
        restored.restoredMaps.set(nextActiveMap.key, nextActiveMap);
      }

      // 5. Commit restored state atomically into React + refs + IndexedDB working ROM
      modifiedMapsRef.current = restored.restoredMaps;
      sessionTouchedMapKeysRef.current = restored.touchedKeys;
      dirtyMapKeysRef.current = new Set();
      historyMapRef.current.clear();

      setEngine(restored.engine);
      setManifest(mergePendingNewMapsIntoManifest(restored.engine.manifest, restored.restoredMaps));
      setConfigFlags(restored.configFlags);
      setItemConfigFlags(restored.itemConfigFlags);
      setCustomFiles(restored.customFiles);
      setEditedTrainers(restored.restoredTrainers || {});
      if (restored.restoredUiTheme) {
        setUiTheme(restored.restoredUiTheme);
        setUiThemeDirty(true);
      } else {
        setUiTheme({
          swshIconMenu: Boolean(restored.engine.manifest.activeUiTheme?.swshIconMenu),
          dialogueStyle: restored.engine.manifest.activeUiTheme?.dialogueStyle ?? 0,
          defaultFrame: restored.engine.manifest.activeUiTheme?.defaultFrame ?? 0,
        });
        setUiThemeDirty(false);
      }
      if (restored.restoredStarters) {
        setStarters(restored.restoredStarters);
        setStartersDirty(true);
      } else {
        setStarters(getBaseStarters(restored.engine.manifest));
        setStartersDirty(false);
      }
      setEditedSpecies(restored.restoredSpeciesEdits || {});
      setEditedMoves(restored.restoredMoveEdits || {});
      setEditedMarts(restored.restoredMarts || {});
      setDialoguePortraits(restored.restoredDialoguePortraits || {});
      setDeletedPortraitSlotIds([]);
      const baseSosAfterRestore = sanitizeSosConfig(
        restored.engine.manifest.activeSosConfig ?? DEFAULT_SOS_CONFIG
      );
      setSosBaseConfig(baseSosAfterRestore);
      if (restored.restoredSosConfig) {
        setSosConfig(restored.restoredSosConfig);
        setSosConfigDirty(!sosConfigsEqual(restored.restoredSosConfig, baseSosAfterRestore));
      } else {
        const fromRom = restored.engine.readSosConfigFromRom() ?? baseSosAfterRestore;
        setSosBaseConfig(fromRom);
        setSosConfig(fromRom);
        setSosConfigDirty(false);
      }
      setActiveMap(nextActiveMap);
      setResizeW(nextActiveMap.width);
      setResizeH(nextActiveMap.height);
      setSelectedEvent(null);
      setStamp({ width: 1, height: 1, metatileIds: [1] });
      setPalSelRect({ x0: 1, y0: 0, x1: 1, y1: 0 });
      setSpriteRevision((r) => r + 1);
      setItemRevision((r) => r + 1);
      syncHistoryUi(nextActiveMap.key);

      const restoredSessionSnap = createGlobalBackupSnapshot({
        name: '__working_session__',
        kind: 'auto',
        engine: restored.engine,
        manifest: restored.engine.manifest,
        romSourceLabel: romSourceLabel || 'pokeemerald-rhh.gba',
        activeMap: nextActiveMap,
        modifiedMaps: restored.restoredMaps,
        sessionTouchedMapKeys: restored.touchedKeys,
        configFlags: restored.configFlags,
        itemConfigFlags: restored.itemConfigFlags,
        customFiles: restored.customFiles,
        editedTrainers: restored.restoredTrainers,
        uiTheme: restored.restoredUiTheme,
        starters: restored.restoredStarters,
        editedSpecies: restored.restoredSpeciesEdits,
        editedMoves: restored.restoredMoveEdits,
        editedMarts: restored.restoredMarts,
        dialoguePortraits: restored.restoredDialoguePortraits,
      });
      setCurrentBackupSummary(restoredSessionSnap.summary);

      await Promise.all([
        saveWorkingRomToCache(restored.engine.rom, romSourceLabel || 'pokeemerald-rhh.gba'),
        saveWorkingDeltaSnapshotToCache(
          restoredSessionSnap.summary.hasAnyChanges ? restoredSessionSnap : null
        ),
      ]);

      if (restored.warnings.length > 0) {
        console.warn('[GlobalBackup restore warnings]', restored.warnings);
      }
      const warnPreview =
        restored.warnings.length > 0
          ? ` ⚠️ 兼容提示(${restored.warnings.length})：${restored.warnings.slice(0, 2).join('；')}`
          : '';
      notify(
        `✅ 已恢复全局备份「${snapshot.name}」：${restored.touchedKeys.size} 张地图 / ${restored.engine.editedItems.size} 个道具 / ${restored.engine.editedNpcSprites.size + restored.engine.editedPokemonSprites.size} 套贴图，已热写回 32MB ROM！${warnPreview}`
      );
    },
    [activeMap?.key, createAutoProtectBackup, engine, manifest, notify, romSourceLabel, syncHistoryUi]
  );

  // Compute live workspace change summary right when opening GlobalBackupModal (avoids reading refs in render)
  const openGlobalBackupModal = useCallback(() => {
    if (!engine || !manifest) return;
    const mapNames: string[] = [];
    const tiles = new Set<string>();
    let scriptsCount = 0;
    let wildsCount = 0;
    for (const k of sessionTouchedMapKeysRef.current) {
      const m = modifiedMapsRef.current.get(k);
      if (!m) continue;
      mapNames.push(m.name);
      if (m.secondaryTilesetDirty || m.secondaryTileset.isCustomAllocated) {
        tiles.add(m.secondaryTileset.name);
      }
      if (m.scriptsDirty) scriptsCount++;
      if (m.wildEncountersDirty) wildsCount++;
    }
    const baseCfg = { ...DEFAULT_CONFIG_FLAGS, ...(manifest.activeConfigFlags || {}) };
    let changedConfigCount = 0;
    for (const key of Object.keys(DEFAULT_CONFIG_FLAGS) as (keyof StudioConfigFlags)[]) {
      if (configFlags[key] !== baseCfg[key]) changedConfigCount++;
    }
    const baseItemCfg = { ...DEFAULT_ITEM_CONFIG_FLAGS, ...(manifest.activeItemConfigFlags || {}) };
    let changedItemConfigCount = 0;
    for (const key of Object.keys(DEFAULT_ITEM_CONFIG_FLAGS) as (keyof StudioItemConfigFlags)[]) {
      if (itemConfigFlags[key] !== baseItemCfg[key]) changedItemConfigCount++;
    }
    const itemsCount = engine.editedItems.size;
    const npcSpritesCount = engine.editedNpcSprites.size;
    const pokemonSpritesCount = engine.editedPokemonSprites.size;
    const customFilesCount = customFiles.length;
    const trainersCount = Object.keys(editedTrainers).length;
    const speciesEditsCount = Object.keys(editedSpecies).length;
    const moveEditsCount = Object.keys(editedMoves).length;
    const martsCount = Object.keys(editedMarts).length;
    const dialoguePortraitsCount = Object.values(dialoguePortraits).filter((p) => p?.enabled).length;
    setCurrentBackupSummary({
      mapsCount: mapNames.length,
      tilesetsCount: tiles.size,
      scriptsCount,
      wildsCount,
      itemsCount,
      npcSpritesCount,
      pokemonSpritesCount,
      customFilesCount,
      changedConfigCount,
      changedItemConfigCount,
      trainersCount,
      hasUiThemeChanges: uiThemeDirty,
      startersChanged: startersDirty,
      speciesEditsCount,
      moveEditsCount,
      martsCount,
      dialoguePortraitsCount,
      hasAnyChanges:
        mapNames.length > 0 ||
        itemsCount > 0 ||
        npcSpritesCount > 0 ||
        pokemonSpritesCount > 0 ||
        customFilesCount > 0 ||
        changedConfigCount > 0 ||
        changedItemConfigCount > 0 ||
        trainersCount > 0 ||
        uiThemeDirty ||
        sosConfigDirty ||
        startersDirty ||
        speciesEditsCount > 0 ||
        moveEditsCount > 0 ||
        martsCount > 0 ||
        dialoguePortraitsCount > 0,
      mapNames,
    });
    setShowGlobalBackupModal(true);
  }, [
    configFlags,
    customFiles.length,
    dialoguePortraits,
    editedMarts,
    editedMoves,
    editedSpecies,
    editedTrainers,
    engine,
    itemConfigFlags,
    manifest,
    sosConfigDirty,
    startersDirty,
    uiThemeDirty,
  ]);

  // Unified helper so every entry point computes live summary counts before opening DecompSyncModal
  const openDecompSyncModal = useCallback((overrides?: { sosConfigDirty?: boolean }) => {
    if (!engine || !manifest) return;
    const effectiveSosDirty =
      overrides?.sosConfigDirty !== undefined ? overrides.sosConfigDirty : sosConfigDirty;
    const modMaps: string[] = [];
    const modTiles = new Set<string>();
    const modScripts: string[] = [];
    const modWilds: string[] = [];
    for (const k of sessionTouchedMapKeysRef.current) {
      const m = modifiedMapsRef.current.get(k);
      if (!m) continue;
      modMaps.push(m.name);
      if (m.secondaryTilesetDirty || m.secondaryTileset.isCustomAllocated) {
        modTiles.add(m.secondaryTileset.name);
      }
      if (m.scriptsDirty) modScripts.push(m.name);
      if (m.wildEncountersDirty) modWilds.push(m.name);
    }
    const baseFlags = {
      ...DEFAULT_CONFIG_FLAGS,
      ...(manifest.activeConfigFlags || {}),
    };
    let changedCfg = 0;
    for (const key of Object.keys(DEFAULT_CONFIG_FLAGS) as (keyof StudioConfigFlags)[]) {
      if (configFlags[key] !== baseFlags[key]) changedCfg++;
    }
    const baseItemFlags = {
      ...DEFAULT_ITEM_CONFIG_FLAGS,
      ...(manifest.activeItemConfigFlags || {}),
    };
    let changedItemCfg = 0;
    for (const key of Object.keys(DEFAULT_ITEM_CONFIG_FLAGS) as (keyof StudioItemConfigFlags)[]) {
      if (itemConfigFlags[key] !== baseItemFlags[key]) changedItemCfg++;
    }
    setDecompSummary({
      modifiedMaps: modMaps,
      modifiedTilesets: Array.from(modTiles),
      modifiedScripts: modScripts,
      modifiedWilds: modWilds,
      modifiedNpcSprites: engine.editedNpcSprites.size,
      modifiedPokemonSprites: engine.editedPokemonSprites.size,
      modifiedItems: engine.editedItems.size,
      changedItemConfigCount: changedItemCfg,
      modifiedTrainers: Object.keys(editedTrainers).length,
      uiThemeChanged: uiThemeDirty,
      swshIconMenuEnabled: Boolean(uiTheme.swshIconMenu),
      startersChanged: startersDirty,
      modifiedSpecies: Object.keys(editedSpecies).length,
      modifiedMoves: Object.keys(editedMoves).length,
      modifiedMarts: Object.keys(editedMarts).length,
      modifiedPortraits: Object.values(dialoguePortraits).filter((p) => p?.enabled).length,
      sosConfigChanged: effectiveSosDirty,
      changedConfigCount: changedCfg + (effectiveSosDirty ? 1 : 0),
    });
    setShowDecompSyncModal(true);
  }, [
    configFlags,
    dialoguePortraits,
    editedMarts,
    editedMoves,
    editedSpecies,
    editedTrainers,
    engine,
    itemConfigFlags,
    manifest,
    sosConfigDirty,
    startersDirty,
    uiTheme.swshIconMenu,
    uiThemeDirty,
  ]);

  const openWorldToolsModal = useCallback(() => {
    if (!martsCatalog || !flagsCatalog) {
      notify('商店与旗标词库仍在加载中，请稍候 1 秒再点哦~');
      return;
    }
    setWorldToolsSnapshot({
      modifiedMaps: new Map(modifiedMapsRef.current),
      decompScripts: decompScriptsRef.current,
    });
  }, [flagsCatalog, martsCatalog, notify]);

  const handleCreatePairedReturnWarp = useCallback(
    (args: {
      destGroup: number;
      destNum: number;
      destX: number;
      destY: number;
      returnGroup: number;
      returnNum: number;
      returnWarpIndex: number;
    }): number | void => {
      if (!engine || !activeMap) return;
      const destKey = `${args.destGroup}:${args.destNum}`;
      try {
        let baseDest = modifiedMapsRef.current.get(destKey);
        if (!baseDest) {
          const raw = engine.readMap(args.destGroup, args.destNum);
          baseDest = attachDecompMetadataToMap(raw, decompScriptsRef.current?.[raw.name]);
        }
        const nextWarps = baseDest.warps.map((w) => ({ ...w }));
        const existingIdx = nextWarps.findIndex((w) => w.x === args.destX && w.y === args.destY);
        let pairedIdx: number;
        if (existingIdx >= 0) {
          nextWarps[existingIdx] = {
            ...nextWarps[existingIdx],
            destMapGroup: args.returnGroup,
            destMapNum: args.returnNum,
            destWarpId: args.returnWarpIndex,
          };
          pairedIdx = existingIdx;
        } else {
          pairedIdx = nextWarps.length;
          nextWarps.push({
            x: args.destX,
            y: args.destY,
            elevation: 0,
            destMapGroup: args.returnGroup,
            destMapNum: args.returnNum,
            destWarpId: args.returnWarpIndex,
          });
        }
        const nextDest: EditableMapState = {
          ...baseDest,
          warps: nextWarps,
        };
        modifiedMapsRef.current.set(destKey, nextDest);
        dirtyMapKeysRef.current.add(destKey);
        sessionTouchedMapKeysRef.current.add(destKey);
        try {
          engine.writeMapToRom(nextDest);
          void saveWorkingRomToCache(engine.rom, romSourceLabel || 'pokeemerald-rhh.gba');
        } catch (romErr: any) {
          console.warn('[Paired return warp ROM write]', romErr);
        }
        syncHistoryUi(activeMap.key);
        setWorldToolsSnapshot((prev) =>
          prev ? { ...prev, modifiedMaps: new Map(modifiedMapsRef.current) } : prev
        );
        notify(
          existingIdx >= 0
            ? `✅ 已将目标地图「${nextDest.label}」的 Warp #${pairedIdx} (${args.destX},${args.destY}) 返程对齐回本图 Warp #${args.returnWarpIndex}！`
            : `✅ 已在目标地图「${nextDest.label}」(${args.destX},${args.destY}) 新增返程传送门 Warp #${pairedIdx}，双向配对完成！`
        );
        return pairedIdx;
      } catch (err: any) {
        notify(`生成返程传送门失败：${err?.message || String(err)}`);
      }
    },
    [activeMap, engine, notify, romSourceLabel, syncHistoryUi]
  );

  // Unified trainers list for AddNpcWizardModal (live edited custom BOSS names + all 862 trainers!)
  const effectiveTrainersList = useMemo<EditableTrainerData[]>(() => {
    if (!trainersCatalog) return Object.values(editedTrainers);
    return trainersCatalog.trainers.map((t) => editedTrainers[t.macro] || t);
  }, [editedTrainers, trainersCatalog]);

  // Unified items list for AddNpcWizard & ScriptEditor: 16 custom global items first (with live custom names!), then featured staples, then all 870+ items!
  const effectiveItemsList = useMemo<RhhItemOption[]>(() => {
    void itemRevision;
    const out: RhhItemOption[] = [];
    const seen = new Set<string>();

    // 1. Custom global item slots 1..16 (highlighted at top!)
    for (let slot = 1; slot <= 16; slot++) {
      const macro = `ITEM_STUDIO_CUSTOM_${slot}`;
      const id = engine ? engine.getCustomItemSlotId(slot) : 873 + slot;
      const edited = engine?.editedItems.get(id);
      const fromMf = manifest?.constants.items?.find((x) => x.name === macro);
      const label = edited?.name
        ? `★ ${edited.name} (原创#${slot})`
        : fromMf?.cn || `★ 原创全局道具 ${slot}`;
      out.push({ id, name: macro, cn: label });
      seen.add(macro);
    }

    // 2. Featured items from manifest (popular balls, candies, potions, charms)
    for (const it of manifest?.constants.items || []) {
      if (seen.has(it.name)) continue;
      const edited = engine?.editedItems.get(it.id);
      out.push({
        id: it.id,
        name: it.name,
        cn: edited?.nameDirty ? `${edited.name} (${it.cn})` : it.cn,
      });
      seen.add(it.name);
    }

    // 3. Full 870+ bilingual item catalog
    for (const it of itemsCatalog) {
      if (seen.has(it.macro)) continue;
      const edited = engine?.editedItems.get(it.id);
      out.push({
        id: it.id,
        name: it.macro,
        cn: edited?.nameDirty ? `${edited.name} (${it.cn})` : it.cn,
      });
      seen.add(it.macro);
    }

    return out;
  }, [engine, itemRevision, itemsCatalog, manifest]);

  // ==================== REBUILD ATLAS & RENDER PALETTE / BORDER / MAP ====================
  const primaryTileset = activeMap?.primaryTileset ?? null;
  const secondaryTileset = activeMap?.secondaryTileset ?? null;
  const atlasInfo = useMemo(() => {
    if (!primaryTileset || !secondaryTileset) return null;
    return renderMetatileAtlas(primaryTileset, secondaryTileset);
  }, [primaryTileset, secondaryTileset]);

  // Render Palette Canvas & Border Preview
  useEffect(() => {
    const palCanvas = palCanvasRef.current;
    if (!palCanvas || !atlasInfo || !activeMap) return;

    const scale = 2; // 8 * 32 = 256px
    palCanvas.width = atlasInfo.canvas.width * scale;
    palCanvas.height = atlasInfo.canvas.height * scale;
    const ctx = palCanvas.getContext('2d')!;
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(atlasInfo.canvas, 0, 0, palCanvas.width, palCanvas.height);

    // Draw divider line between Primary (0..511) and Secondary (512+)
    const secStartY = Math.floor(atlasInfo.numPrimary / 8) * 32;
    ctx.strokeStyle = 'rgba(245, 158, 11, 0.75)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(0, secStartY);
    ctx.lineTo(palCanvas.width, secStartY);
    ctx.stroke();

    // Highlight active stamp selection box
    const minX = Math.min(palSelRect.x0, palSelRect.x1);
    const maxX = Math.max(palSelRect.x0, palSelRect.x1);
    const minY = Math.min(palSelRect.y0, palSelRect.y1);
    const maxY = Math.max(palSelRect.y0, palSelRect.y1);
    ctx.strokeStyle = '#29e39a';
    ctx.lineWidth = 2.5;
    ctx.strokeRect(
      minX * 32 + 1,
      minY * 32 + 1,
      (maxX - minX + 1) * 32 - 2,
      (maxY - minY + 1) * 32 - 2
    );

    // Render 2x2 Border Canvas if mounted
    const bCanvas = borderCanvasRef.current;
    if (bCanvas) {
      const bw = activeMap.borderWidth || 2;
      const bh = activeMap.borderHeight || 2;
      bCanvas.width = bw * 32;
      bCanvas.height = bh * 32;
      const bCtx = bCanvas.getContext('2d')!;
      bCtx.imageSmoothingEnabled = false;
      for (let by = 0; by < bh; by++) {
        for (let bx = 0; bx < bw; bx++) {
          const mId = activeMap.border[by * bw + bx] & 0x03ff;
          bCtx.drawImage(
            atlasInfo.canvas,
            (mId % 8) * 16,
            Math.floor(mId / 8) * 16,
            16,
            16,
            bx * 32,
            by * 32,
            32,
            32
          );
        }
      }
    }
  }, [activeMap, atlasInfo, palSelRect, layer, mobileSheetCollapsed]);

  // Render Main Map Canvas (including Real ROM NPC Sprites & Stamp Ghost!)
  useEffect(() => {
    const canvas = mapCanvasRef.current;
    if (!canvas || !atlasInfo || !activeMap || !engine) return;

    const w = activeMap.width;
    const h = activeMap.height;
    const tilePx = 16 * zoom;
    canvas.width = w * tilePx;
    canvas.height = h * tilePx;

    const ctx = canvas.getContext('2d')!;
    ctx.imageSmoothingEnabled = false;
    ctx.fillStyle = '#070b0a';
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    // 1. Draw Map Metatiles & Collision Overlay
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const word = activeMap.blockdata[y * w + x] || 0;
        const u = unpackBlock(word);
        const ax = (u.metatileId % 8) * 16;
        const ay = Math.floor(u.metatileId / 8) * 16;
        ctx.drawImage(atlasInfo.canvas, ax, ay, 16, 16, x * tilePx, y * tilePx, tilePx, tilePx);

        if (layer === 'collision') {
          ctx.fillStyle =
            u.collision === 0 ? 'rgba(34, 197, 126, 0.25)' : 'rgba(239, 68, 68, 0.56)';
          ctx.fillRect(x * tilePx, y * tilePx, tilePx, tilePx);
          if (zoom >= 2) {
            ctx.fillStyle = '#fff';
            ctx.font = `600 ${Math.max(9, zoom * 5)}px JetBrains Mono, monospace`;
            ctx.fillText(String(u.elevation), x * tilePx + 3, y * tilePx + tilePx - 3);
          }
        }
      }
    }

    // 2. Grid Overlay
    if (showGrid) {
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.13)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      for (let x = 0; x <= w; x++) {
        ctx.moveTo(x * tilePx + 0.5, 0);
        ctx.lineTo(x * tilePx + 0.5, canvas.height);
      }
      for (let y = 0; y <= h; y++) {
        ctx.moveTo(0, y * tilePx + 0.5);
        ctx.lineTo(canvas.width, y * tilePx + 0.5);
      }
      ctx.stroke();
    }

    // 3. Real GBA Sprites & Event Markers
    const showEventsFull = layer === 'events';
    if (showEventsFull || zoom >= 2) {
      ctx.save();
      ctx.globalAlpha = showEventsFull ? 0.96 : 0.78;

      // Warps
      activeMap.warps.forEach((wp, idx) => {
        const isSel = selectedEvent?.kind === 'warp' && selectedEvent.index === idx;
        ctx.fillStyle = 'rgba(217, 119, 6, 0.85)';
        ctx.fillRect(wp.x * tilePx + 2, wp.y * tilePx + 2, tilePx - 4, tilePx - 4);
        ctx.strokeStyle = isSel ? '#ffffff' : '#fbbf24';
        ctx.lineWidth = isSel ? 2.5 : 1;
        ctx.strokeRect(wp.x * tilePx + 2, wp.y * tilePx + 2, tilePx - 4, tilePx - 4);
        ctx.fillStyle = '#fff';
        ctx.font = `700 ${Math.max(9, zoom * 5)}px JetBrains Mono, monospace`;
        ctx.fillText('W', wp.x * tilePx + tilePx * 0.34, wp.y * tilePx + tilePx * 0.68);
      });

      // Coord Triggers
      activeMap.coordEvents.forEach((ce, idx) => {
        const isSel = selectedEvent?.kind === 'coord' && selectedEvent.index === idx;
        ctx.fillStyle = 'rgba(22, 163, 74, 0.82)';
        ctx.fillRect(ce.x * tilePx + 2, ce.y * tilePx + 2, tilePx - 4, tilePx - 4);
        if (isSel) {
          ctx.strokeStyle = '#fff';
          ctx.lineWidth = 2.5;
          ctx.strokeRect(ce.x * tilePx + 2, ce.y * tilePx + 2, tilePx - 4, tilePx - 4);
        }
        ctx.fillStyle = '#fff';
        ctx.font = `700 ${Math.max(9, zoom * 5)}px JetBrains Mono, monospace`;
        ctx.fillText('T', ce.x * tilePx + tilePx * 0.35, ce.y * tilePx + tilePx * 0.68);
      });

      // BG Signs / Hidden Items
      activeMap.bgEvents.forEach((bg, idx) => {
        const isSel = selectedEvent?.kind === 'bg' && selectedEvent.index === idx;
        ctx.fillStyle = 'rgba(14, 165, 233, 0.82)';
        ctx.fillRect(bg.x * tilePx + 2, bg.y * tilePx + 2, tilePx - 4, tilePx - 4);
        if (isSel) {
          ctx.strokeStyle = '#fff';
          ctx.lineWidth = 2.5;
          ctx.strokeRect(bg.x * tilePx + 2, bg.y * tilePx + 2, tilePx - 4, tilePx - 4);
        }
        ctx.fillStyle = '#fff';
        ctx.font = `700 ${Math.max(9, zoom * 5)}px JetBrains Mono, monospace`;
        ctx.fillText('S', bg.x * tilePx + tilePx * 0.35, bg.y * tilePx + tilePx * 0.68);
      });

      // Real Pixel-Accurate NPC Overworld Sprites!
      const enabledPortraits = Object.values(dialoguePortraits).filter((p) => p?.enabled);
      activeMap.objectEvents.forEach((ev, idx) => {
        const isSel = selectedEvent?.kind === 'npc' && selectedEvent.index === idx;
        let bmp = engine.decodeNpcSprite(ev.graphicsId, ev.movementType);
        // Fallback preview for dynamic variable sprites (e.g. Rival VAR_0)
        if (!bmp && ev.graphicsId >= 240) {
          bmp = engine.decodeNpcSprite(0, ev.movementType);
        }
        if (bmp) {
          const spCanvas = npcBitmapToCanvas(bmp);
          const drawW = bmp.width * zoom;
          const drawH = bmp.height * zoom;
          // Anchor bottom-center of sprite to bottom-center of the 16x16 map tile!
          const dx = ev.x * tilePx + (tilePx - drawW) / 2;
          const dy = ev.y * tilePx + tilePx - drawH;
          ctx.drawImage(spCanvas, dx, dy, drawW, drawH);
        } else {
          ctx.fillStyle = 'rgba(220, 38, 38, 0.85)';
          ctx.fillRect(ev.x * tilePx + 2, ev.y * tilePx + 2, tilePx - 4, tilePx - 4);
        }

        // v7.1: Show subtle portrait badge on NPCs with an active dialogue portrait/nameplate
        const npcLocalId = ev.localId || idx + 1;
        const hasExactPortrait = enabledPortraits.some(
          (p) =>
            typeof p.boundMapGroup === 'number' &&
            typeof p.boundMapNum === 'number' &&
            typeof p.boundLocalId === 'number' &&
            p.boundMapGroup === activeMap.group &&
            p.boundMapNum === activeMap.num &&
            p.boundLocalId === npcLocalId
        );
        const hasGlobalPortrait =
          !hasExactPortrait &&
          enabledPortraits.some(
            (p) =>
              p.boundMapGroup == null &&
              p.boundMapNum == null &&
              p.boundLocalId == null &&
              p.boundGraphicsId !== null &&
              p.boundGraphicsId === ev.graphicsId
          );
        if (hasExactPortrait || hasGlobalPortrait) {
          const badgeR = Math.max(3, Math.min(5, zoom * 1.9));
          const bx = ev.x * tilePx + tilePx - badgeR - 1;
          const by = ev.y * tilePx + badgeR + 1;
          ctx.save();
          ctx.beginPath();
          ctx.arc(bx, by, badgeR + 1, 0, Math.PI * 2);
          ctx.fillStyle = 'rgba(9, 13, 20, 0.9)';
          ctx.fill();
          ctx.beginPath();
          ctx.arc(bx, by, badgeR, 0, Math.PI * 2);
          ctx.fillStyle = hasExactPortrait ? '#c084fc' : '#34d399';
          ctx.fill();
          ctx.restore();
        }

        if (isSel || showEventsFull) {
          ctx.strokeStyle = isSel ? '#29e39a' : 'rgba(255, 255, 255, 0.55)';
          ctx.lineWidth = isSel ? 2.5 : 1;
          ctx.strokeRect(ev.x * tilePx + 1, ev.y * tilePx + 1, tilePx - 2, tilePx - 2);
        }
      });

      ctx.restore();
    }

    // 4. Stamp Ghost Preview on Hover
    if (hoverCell && layer === 'metatile' && (tool === 'brush' || tool === 'rect')) {
      ctx.save();
      ctx.globalAlpha = 0.65;
      for (let sy = 0; sy < stamp.height; sy++) {
        for (let sx = 0; sx < stamp.width; sx++) {
          const tx = hoverCell.x + sx;
          const ty = hoverCell.y + sy;
          if (tx >= w || ty >= h) continue;
          const mId = stamp.metatileIds[sy * stamp.width + sx] ?? stamp.metatileIds[0] ?? 0;
          ctx.drawImage(
            atlasInfo.canvas,
            (mId % 8) * 16,
            Math.floor(mId / 8) * 16,
            16,
            16,
            tx * tilePx,
            ty * tilePx,
            tilePx,
            tilePx
          );
        }
      }
      ctx.globalAlpha = 1;
      ctx.strokeStyle = '#29e39a';
      ctx.lineWidth = 2;
      ctx.strokeRect(
        hoverCell.x * tilePx + 1,
        hoverCell.y * tilePx + 1,
        Math.min(stamp.width, w - hoverCell.x) * tilePx - 2,
        Math.min(stamp.height, h - hoverCell.y) * tilePx - 2
      );
      ctx.restore();
    } else if (hoverCell) {
      ctx.strokeStyle = '#29e39a';
      ctx.lineWidth = 2;
      ctx.strokeRect(hoverCell.x * tilePx + 1, hoverCell.y * tilePx + 1, tilePx - 2, tilePx - 2);
    }
    void spriteRevision;
  }, [activeMap, atlasInfo, engine, zoom, showGrid, layer, tool, stamp, selectedEvent, hoverCell, spriteRevision, dialoguePortraits]);

  // ==================== MAP CANVAS POINTER / TOUCH INTERACTION ====================
  const getMapCellFromClient = (clientX: number, clientY: number) => {
    const canvas = mapCanvasRef.current;
    if (!canvas || !activeMap) return null;
    const rect = canvas.getBoundingClientRect();
    const x = Math.floor(((clientX - rect.left) / rect.width) * activeMap.width);
    const y = Math.floor(((clientY - rect.top) / rect.height) * activeMap.height);
    if (x < 0 || y < 0 || x >= activeMap.width || y >= activeMap.height) return null;
    return { x, y };
  };

  const paintStampAt = (blocks: Uint16Array, mapW: number, mapH: number, gx: number, gy: number): boolean => {
    let mutated = false;
    if (layer === 'metatile') {
      for (let sy = 0; sy < stamp.height; sy++) {
        for (let sx = 0; sx < stamp.width; sx++) {
          const tx = gx + sx;
          const ty = gy + sy;
          if (tx < 0 || ty < 0 || tx >= mapW || ty >= mapH) continue;
          const idx = ty * mapW + tx;
          const cur = unpackBlock(blocks[idx]);
          const newMeta = stamp.metatileIds[sy * stamp.width + sx] ?? stamp.metatileIds[0] ?? 0;
          const packed = packBlock(newMeta, cur.collision, cur.elevation);
          if (blocks[idx] !== packed) {
            blocks[idx] = packed;
            mutated = true;
          }
        }
      }
    } else if (layer === 'collision') {
      const idx = gy * mapW + gx;
      const cur = unpackBlock(blocks[idx]);
      const packed = packBlock(cur.metatileId, selectedCollision, selectedElevation);
      if (blocks[idx] !== packed) {
        blocks[idx] = packed;
        mutated = true;
      }
    }
    return mutated;
  };

  const runFloodFill = (startX: number, startY: number) => {
    if (!activeMap) return;
    const w = activeMap.width;
    const h = activeMap.height;
    const startU = unpackBlock(activeMap.blockdata[startY * w + startX]);
    const fillMeta = stamp.metatileIds[0] ?? 0;

    const targetKey =
      layer === 'metatile'
        ? startU.metatileId
        : (startU.collision << 4) | startU.elevation;
    const replaceKey =
      layer === 'metatile'
        ? fillMeta
        : (selectedCollision << 4) | selectedElevation;

    if (targetKey === replaceKey) return;

    const before = createMapSnapshot(activeMap, '油漆桶区域填充');
    const nextBlocks = new Uint16Array(activeMap.blockdata);
    const queue: [number, number][] = [[startX, startY]];
    const visited = new Uint8Array(w * h);

    while (queue.length > 0) {
      const [cx, cy] = queue.shift()!;
      const idx = cy * w + cx;
      if (visited[idx]) continue;
      visited[idx] = 1;

      const u = unpackBlock(nextBlocks[idx]);
      const k = layer === 'metatile' ? u.metatileId : (u.collision << 4) | u.elevation;
      if (k !== targetKey) continue;

      nextBlocks[idx] =
        layer === 'metatile'
          ? packBlock(fillMeta, u.collision, u.elevation)
          : packBlock(u.metatileId, selectedCollision, selectedElevation);

      if (cx > 0) queue.push([cx - 1, cy]);
      if (cx < w - 1) queue.push([cx + 1, cy]);
      if (cy > 0) queue.push([cx, cy - 1]);
      if (cy < h - 1) queue.push([cx, cy + 1]);
    }

    pushSnapshotToUndo(activeMap.key, before);
    const updated = { ...activeMap, blockdata: nextBlocks };
    modifiedMapsRef.current.set(updated.key, updated);
    setActiveMap(updated);
  };

  const handleCanvasPointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!activeMap) return;
    activePointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });

    // Multi-touch safety: if second finger lands, rollback accidental 1st-finger dot immediately!
    if (activePointersRef.current.size >= 2) {
      if (isDrawingRef.current && strokeSnapRef.current) {
        const rolledBack = applySnapshotToMap(activeMap, strokeSnapRef.current);
        modifiedMapsRef.current.set(rolledBack.key, rolledBack);
        setActiveMap(rolledBack);
      }
      isDrawingRef.current = false;
      strokeSnapRef.current = null;
      strokeMutatedRef.current = false;
      rectStartRef.current = null;
      return;
    }

    // Pan tool
    if (tool === 'pan' || e.button === 1) {
      const scroller = canvasScrollRef.current;
      if (scroller) {
        panStartRef.current = {
          clientX: e.clientX,
          clientY: e.clientY,
          scrollLeft: scroller.scrollLeft,
          scrollTop: scroller.scrollTop,
        };
        e.currentTarget.setPointerCapture(e.pointerId);
      }
      return;
    }

    const pt = getMapCellFromClient(e.clientX, e.clientY);
    if (!pt) return;
    setHoverCell(pt);

    // Right click OR Eyedropper Picker
    if (e.button === 2 || tool === 'picker') {
      const u = unpackBlock(activeMap.blockdata[pt.y * activeMap.width + pt.x]);
      setStamp({ width: 1, height: 1, metatileIds: [u.metatileId] });
      setPalSelRect({
        x0: u.metatileId % 8,
        y0: Math.floor(u.metatileId / 8),
        x1: u.metatileId % 8,
        y1: Math.floor(u.metatileId / 8),
      });
      setSelectedCollision(u.collision);
      setSelectedElevation(u.elevation);
      if (tool === 'picker') setTool('brush');
      notify(`已吸取图块 0x${u.metatileId.toString(16).toUpperCase().padStart(3, '0')} (碰撞:${u.collision}, 海拔:${u.elevation})`);
      return;
    }

    // Events Layer: Select & Drag NPC / Warp / Trigger / Sign
    if (layer === 'events') {
      const npcIdx = activeMap.objectEvents.findIndex((ev) => ev.x === pt.x && ev.y === pt.y);
      if (npcIdx >= 0) {
        setSelectedEvent({ kind: 'npc', index: npcIdx });
        strokeSnapRef.current = createMapSnapshot(activeMap, `移动 NPC #${npcIdx + 1}`);
        strokeMutatedRef.current = false;
        isDrawingRef.current = true;
        e.currentTarget.setPointerCapture(e.pointerId);
        return;
      }
      const warpIdx = activeMap.warps.findIndex((wp) => wp.x === pt.x && wp.y === pt.y);
      if (warpIdx >= 0) {
        setSelectedEvent({ kind: 'warp', index: warpIdx });
        strokeSnapRef.current = createMapSnapshot(activeMap, `移动传送点 #${warpIdx + 1}`);
        strokeMutatedRef.current = false;
        isDrawingRef.current = true;
        e.currentTarget.setPointerCapture(e.pointerId);
        return;
      }
      const coordIdx = activeMap.coordEvents.findIndex((ce) => ce.x === pt.x && ce.y === pt.y);
      if (coordIdx >= 0) {
        setSelectedEvent({ kind: 'coord', index: coordIdx });
        strokeSnapRef.current = createMapSnapshot(activeMap, `移动触发器 #${coordIdx + 1}`);
        strokeMutatedRef.current = false;
        isDrawingRef.current = true;
        e.currentTarget.setPointerCapture(e.pointerId);
        return;
      }
      const bgIdx = activeMap.bgEvents.findIndex((bg) => bg.x === pt.x && bg.y === pt.y);
      if (bgIdx >= 0) {
        setSelectedEvent({ kind: 'bg', index: bgIdx });
        strokeSnapRef.current = createMapSnapshot(activeMap, `移动告示牌 #${bgIdx + 1}`);
        strokeMutatedRef.current = false;
        isDrawingRef.current = true;
        e.currentTarget.setPointerCapture(e.pointerId);
        return;
      }
      setSelectedEvent(null);
      return;
    }

    if (layer !== 'metatile' && layer !== 'collision') return;

    if (tool === 'bucket') {
      runFloodFill(pt.x, pt.y);
      return;
    }

    e.currentTarget.setPointerCapture(e.pointerId);
    isDrawingRef.current = true;
    strokeMutatedRef.current = false;

    if (tool === 'rect') {
      strokeSnapRef.current = createMapSnapshot(activeMap, '矩形区域绘制');
      rectStartRef.current = pt;
      const nextBlocks = new Uint16Array(activeMap.blockdata);
      if (paintStampAt(nextBlocks, activeMap.width, activeMap.height, pt.x, pt.y)) {
        strokeMutatedRef.current = true;
        const updated = { ...activeMap, blockdata: nextBlocks };
        modifiedMapsRef.current.set(updated.key, updated);
        setActiveMap(updated);
      }
      return;
    }

    // Brush stroke
    strokeSnapRef.current = createMapSnapshot(
      activeMap,
      layer === 'collision' ? '涂刷通行碰撞' : '画笔绘制图块'
    );
    lastPaintedCellRef.current = pt;
    const nextBlocks = new Uint16Array(activeMap.blockdata);
    if (paintStampAt(nextBlocks, activeMap.width, activeMap.height, pt.x, pt.y)) {
      strokeMutatedRef.current = true;
      const updated = { ...activeMap, blockdata: nextBlocks };
      modifiedMapsRef.current.set(updated.key, updated);
      setActiveMap(updated);
    }
  };

  const handleCanvasPointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (activePointersRef.current.has(e.pointerId)) {
      activePointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    }
    if (activePointersRef.current.size >= 2) return;

    if (panStartRef.current && canvasScrollRef.current) {
      const dx = e.clientX - panStartRef.current.clientX;
      const dy = e.clientY - panStartRef.current.clientY;
      canvasScrollRef.current.scrollLeft = panStartRef.current.scrollLeft - dx;
      canvasScrollRef.current.scrollTop = panStartRef.current.scrollTop - dy;
      return;
    }

    const pt = getMapCellFromClient(e.clientX, e.clientY);
    setHoverCell(pt);
    if (!pt || !activeMap || !isDrawingRef.current) return;

    // Read latest synchronous state so rapid 120Hz touch/mouse moves never drop intermediate cells
    const latestMap = modifiedMapsRef.current.get(activeMap.key) || activeMap;

    if (layer === 'events' && selectedEvent) {
      const { kind, index } = selectedEvent;
      if (kind === 'npc' && latestMap.objectEvents[index]) {
        const cur = latestMap.objectEvents[index];
        if (cur.x !== pt.x || cur.y !== pt.y) {
          const list = latestMap.objectEvents.map((it, i) =>
            i === index ? { ...it, x: pt.x, y: pt.y } : it
          );
          strokeMutatedRef.current = true;
          const updated = { ...latestMap, objectEvents: list };
          modifiedMapsRef.current.set(updated.key, updated);
          setActiveMap(updated);
        }
      } else if (kind === 'warp' && latestMap.warps[index]) {
        const cur = latestMap.warps[index];
        if (cur.x !== pt.x || cur.y !== pt.y) {
          const list = latestMap.warps.map((it, i) =>
            i === index ? { ...it, x: pt.x, y: pt.y } : it
          );
          strokeMutatedRef.current = true;
          const updated = { ...latestMap, warps: list };
          modifiedMapsRef.current.set(updated.key, updated);
          setActiveMap(updated);
        }
      } else if (kind === 'coord' && latestMap.coordEvents[index]) {
        const cur = latestMap.coordEvents[index];
        if (cur.x !== pt.x || cur.y !== pt.y) {
          const list = latestMap.coordEvents.map((it, i) =>
            i === index ? { ...it, x: pt.x, y: pt.y } : it
          );
          strokeMutatedRef.current = true;
          const updated = { ...latestMap, coordEvents: list };
          modifiedMapsRef.current.set(updated.key, updated);
          setActiveMap(updated);
        }
      } else if (kind === 'bg' && latestMap.bgEvents[index]) {
        const cur = latestMap.bgEvents[index];
        if (cur.x !== pt.x || cur.y !== pt.y) {
          const list = latestMap.bgEvents.map((it, i) =>
            i === index ? { ...it, x: pt.x, y: pt.y } : it
          );
          strokeMutatedRef.current = true;
          const updated = { ...latestMap, bgEvents: list };
          modifiedMapsRef.current.set(updated.key, updated);
          setActiveMap(updated);
        }
      }
      return;
    }

    if (tool === 'rect' && rectStartRef.current && strokeSnapRef.current) {
      const baseBlocks = new Uint16Array(strokeSnapRef.current.blockdata);
      const x0 = Math.min(rectStartRef.current.x, pt.x);
      const x1 = Math.max(rectStartRef.current.x, pt.x);
      const y0 = Math.min(rectStartRef.current.y, pt.y);
      const y1 = Math.max(rectStartRef.current.y, pt.y);

      let changed = false;
      for (let y = y0; y <= y1; y++) {
        for (let x = x0; x <= x1; x++) {
          const idx = y * latestMap.width + x;
          const cur = unpackBlock(baseBlocks[idx]);
          let packed: number;
          if (layer === 'metatile') {
            const sx = (x - x0) % stamp.width;
            const sy = (y - y0) % stamp.height;
            const mId = stamp.metatileIds[sy * stamp.width + sx] ?? stamp.metatileIds[0] ?? 0;
            packed = packBlock(mId, cur.collision, cur.elevation);
          } else {
            packed = packBlock(cur.metatileId, selectedCollision, selectedElevation);
          }
          if (baseBlocks[idx] !== packed) {
            baseBlocks[idx] = packed;
            changed = true;
          }
        }
      }
      strokeMutatedRef.current = changed;
      const updated = { ...latestMap, blockdata: baseBlocks };
      modifiedMapsRef.current.set(updated.key, updated);
      setActiveMap(updated);
      return;
    }

    if (tool === 'brush') {
      const nextBlocks = new Uint16Array(latestMap.blockdata);
      let anyMutated = false;

      // Interpolate continuous Bresenham line for 1x1 brushes so fast finger swipes leave zero gaps
      const prev = lastPaintedCellRef.current;
      if (prev && stamp.width === 1 && stamp.height === 1) {
        let cx = prev.x;
        let cy = prev.y;
        const dx = Math.abs(pt.x - cx);
        const dy = Math.abs(pt.y - cy);
        const sx = cx < pt.x ? 1 : -1;
        const sy = cy < pt.y ? 1 : -1;
        let err = dx - dy;
        while (true) {
          if (paintStampAt(nextBlocks, latestMap.width, latestMap.height, cx, cy)) {
            anyMutated = true;
          }
          if (cx === pt.x && cy === pt.y) break;
          const e2 = 2 * err;
          if (e2 > -dy) {
            err -= dy;
            cx += sx;
          }
          if (e2 < dx) {
            err += dx;
            cy += sy;
          }
        }
      } else {
        anyMutated = paintStampAt(nextBlocks, latestMap.width, latestMap.height, pt.x, pt.y);
      }
      lastPaintedCellRef.current = pt;

      if (anyMutated) {
        strokeMutatedRef.current = true;
        const updated = { ...latestMap, blockdata: nextBlocks };
        modifiedMapsRef.current.set(updated.key, updated);
        setActiveMap(updated);
      }
    }
  };

  const finishCanvasPointer = (e: React.PointerEvent<HTMLCanvasElement>) => {
    activePointersRef.current.delete(e.pointerId);
    panStartRef.current = null;

    if (isDrawingRef.current && activeMap) {
      if (strokeMutatedRef.current && strokeSnapRef.current) {
        pushSnapshotToUndo(activeMap.key, strokeSnapRef.current);
      }
      isDrawingRef.current = false;
      strokeSnapRef.current = null;
      strokeMutatedRef.current = false;
      rectStartRef.current = null;
      lastPaintedCellRef.current = null;
    }
  };

  // ==================== PALETTE MULTI-TILE STAMP SELECTION ====================
  const palCellFromClient = (clientX: number, clientY: number) => {
    const palCanvas = palCanvasRef.current;
    if (!palCanvas || !atlasInfo) return null;
    const rect = palCanvas.getBoundingClientRect();
    const totalRows = Math.ceil(atlasInfo.totalMetatiles / 8);
    const cx = Math.max(0, Math.min(7, Math.floor(((clientX - rect.left) / rect.width) * 8)));
    const cy = Math.max(
      0,
      Math.min(totalRows - 1, Math.floor(((clientY - rect.top) / rect.height) * totalRows))
    );
    return { cx, cy };
  };

  const updateStampFromPalRect = (r: { x0: number; y0: number; x1: number; y1: number }) => {
    if (!atlasInfo) return;
    const minX = Math.min(r.x0, r.x1);
    const maxX = Math.max(r.x0, r.x1);
    const minY = Math.min(r.y0, r.y1);
    const maxY = Math.max(r.y0, r.y1);
    const ids: number[] = [];
    for (let y = minY; y <= maxY; y++) {
      for (let x = minX; x <= maxX; x++) {
        const id = Math.min(atlasInfo.totalMetatiles - 1, y * 8 + x);
        ids.push(id);
      }
    }
    setStamp({
      width: maxX - minX + 1,
      height: maxY - minY + 1,
      metatileIds: ids,
    });
  };

  // ==================== COMMIT ALL DIRTY MAPS TO ROM & EXPORT / TEST ====================
  const commitAllEditsToRom = async (): Promise<Uint8Array | null> => {
    if (!engine) return null;
    for (const key of dirtyMapKeysRef.current) {
      const m = modifiedMapsRef.current.get(key);
      if (m) {
        engine.writeMapToRom(m);
      }
    }
    dirtyMapKeysRef.current.clear();
    if (activeMap) {
      syncHistoryUi(activeMap.key);
    }
    await saveWorkingRomToCache(engine.rom, romSourceLabel || 'pokeemerald-rhh.gba');
    return engine.rom;
  };

  const handleExportGbaRom = async () => {
    try {
      const romBytes = await commitAllEditsToRom();
      if (!romBytes) return;
      const copy = new Uint8Array(romBytes.byteLength);
      copy.set(romBytes);
      const url = URL.createObjectURL(new Blob([copy], { type: 'application/octet-stream' }));
      const a = document.createElement('a');
      a.href = url;
      a.download = 'pokeemerald-rhh-edited.gba';
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1500);
      notify('已将全部修改写入并导出 32MB pokeemerald-rhh-edited.gba！');
    } catch (err: any) {
      notify(`导出 ROM 失败: ${err?.message || String(err)}`);
    }
  };

  const handleLaunchEmulator = async () => {
    try {
      const romBytes = await commitAllEditsToRom();
      if (!romBytes) return;
      setEmulatorRomBytes(new Uint8Array(romBytes));
    } catch (err: any) {
      notify(`准备测试 ROM 失败: ${err?.message || String(err)}`);
    }
  };

  const handleExportDecompZip = async () => {
    if (!activeMap || !manifest) return;
    const blob = await exportDecompMapZip(activeMap, manifest);
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${activeMap.name}-decomp-patch.zip`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1500);
    notify(`已导出 ${activeMap.name} 标准反编译源码包 (.zip)！`);
  };

  // Filtered Map Groups
  const filteredGroups = useMemo(() => {
    if (!manifest) return [];
    const q = mapSearch.trim().toLowerCase();
    if (!q) return manifest.groups;
    return manifest.groups
      .map((g) => ({
        ...g,
        maps: g.maps.filter(
          (m) =>
            m.label.toLowerCase().includes(q) ||
            m.name.toLowerCase().includes(q) ||
            m.id.toLowerCase().includes(q)
        ),
      }))
      .filter((g) => g.maps.length > 0);
  }, [manifest, mapSearch]);

  // ==================== RENDER WELCOME / ROM LOADER SCREEN ====================
  if (!engine || !activeMap || !manifest) {
    return (
      <div className="app-shell">
        <header className="topbar">
          <div className="brand-row">
            <div className="brand-logo">RHH</div>
            <h1 className="brand-name">RHH Emerald Map Studio</h1>
          </div>
          <span className="rom-pill">pokeemerald-expansion · 方案A公网版</span>
        </header>

        <div className="welcome-wrap">
          <div className="welcome-card">
            <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
              <div className="brand-logo" style={{ width: 42, height: 42, fontSize: 14 }}>
                RHH
              </div>
              <div>
                <h2 style={{ margin: 0, fontSize: 18, fontWeight: 700 }}>
                  绿宝石 RHH 拓展版 · 网页地图与图块改版引擎
                </h2>
                <div style={{ fontSize: 12.5, color: 'var(--text-secondary)', marginTop: 2 }}>
                  真实二进制读写 <code>pokeemerald-expansion</code> 32MB ROM · 多步撤销重做 · 跨集/PNG图块导入
                </div>
              </div>
            </div>

            <div
              style={{
                padding: 12,
                borderRadius: 8,
                background: 'var(--bg-input)',
                border: '1px solid var(--border-default)',
                fontSize: 12.5,
                color: 'var(--text-secondary)',
                lineHeight: 1.6,
              }}
            >
              <div>• <b>内置预编译基底</b>：已内置我们第一次对话选定的最新 <b>绿宝石 RHH 拓展版 (`pokeemerald-expansion`)</b> 完整 32MB ROM（首次载入后自动缓存于浏览器，下次秒开）。</div>
              <div>• <b>支持读取任意本地 ROM</b>：随时可打开你之前导出的 <code>.gba</code> 接着编辑，所有导入的自定义图块与地图修改 100% 无损回读。</div>
            </div>

            {isDownloadingRom ? (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12 }}>
                  <span>{bootPhase}</span>
                  <span className="mono">{bootPct}%</span>
                </div>
                <div className="progress-track">
                  <div className="progress-fill" style={{ width: `${bootPct}%` }} />
                </div>
              </div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                <button
                  className="btn btn-primary"
                  id="btn-load-builtin-rhh"
                  style={{ height: 44, fontSize: 14 }}
                  disabled={!manifest}
                  onClick={() => void handleRestoreBuiltInBaseRom(false)}
                >
                  <Gamepad2 size={18} />
                  {manifest ? '一键载入内置绿宝石 RHH 拓展版原版底座 (推荐)' : '正在连接引擎清单...'}
                </button>

                <button
                  className="btn btn-amber"
                  id="btn-download-clean-base"
                  style={{ height: 40, fontSize: 13 }}
                  disabled={!manifest}
                  onClick={() => void handleDownloadCleanBaseRom()}
                >
                  <Download size={16} />
                  下载 32MB 纯净原版 RHH 底座 (.gba) 到手机/电脑
                </button>

                <label
                  className="btn"
                  style={{ height: 40, fontSize: 13, cursor: 'pointer' }}
                >
                  <FolderOpen size={16} />
                  从手机/电脑读取本地 .gba ROM 文件...
                  <input
                    type="file"
                    accept=".gba,.zip,application/octet-stream,application/zip"
                    style={{ display: 'none' }}
                    onChange={handleLocalRomFile}
                  />
                </label>
              </div>
            )}

            {bootError && (
              <div
                style={{
                  padding: 10,
                  borderRadius: 6,
                  background: 'var(--accent-danger-soft)',
                  border: '1px solid var(--accent-danger)',
                  color: 'var(--accent-danger)',
                  fontSize: 12,
                }}
              >
                {bootError}
              </div>
            )}
          </div>
        </div>
        {toast && <div className="toast-float">{toast}</div>}
      </div>
    );
  }

  const selectedMetatileId = stamp.metatileIds[0] ?? 0;
  const isExternalRom = Boolean(romSourceLabel && !isBuiltInBaseRom);

  return (
    <div className="app-shell">
      {/* ==================== TOP COMMAND BAR ==================== */}
      <header className="topbar">
        <div className="brand-row">
          <div className="brand-logo">RHH</div>
          <div>
            <h1 className="brand-name">RHH 地图改版引擎</h1>
          </div>
          <span className="rom-pill desktop-only" title={romSourceLabel}>
            {engine.getRomHeaderInfo().code} · 剩余空间{' '}
            {(engine.getRomHeaderInfo().freeRemainingBytes / 1024 / 1024).toFixed(2)} MB
          </span>
        </div>

        <div className="action-cluster">
          {/* Atomic Undo / Redo */}
          <button
            className="btn btn-sm"
            id="btn-undo"
            disabled={historyUi.undoCount === 0}
            onClick={handleUndo}
            title={
              historyUi.undoCount > 0
                ? `撤销: ${historyUi.lastUndoDesc} (Ctrl+Z)`
                : '暂无可撤销操作'
            }
          >
            <Undo2 size={14} />
            撤销{historyUi.undoCount > 0 ? ` (${historyUi.undoCount})` : ''}
          </button>

          <button
            className="btn btn-sm"
            id="btn-redo"
            disabled={historyUi.redoCount === 0}
            onClick={handleRedo}
            title="重做 (Ctrl+Y)"
          >
            <Redo2 size={14} />
            重做{historyUi.redoCount > 0 ? ` (${historyUi.redoCount})` : ''}
          </button>

          {/* Global Search & Quick Cross-Map Dialogue Replace (Ctrl+K) */}
          <button
            className="btn btn-sm"
            id="btn-open-global-search"
            onClick={openGlobalSearchModal}
            title="全局搜索 & 对话快改 (Ctrl+K)：跨全地图搜中文台词并原地快改/批量替换、搜地图/NPC/定点精灵/脚本标签/旗标/训练家/精灵/道具"
            style={{
              borderColor: 'hsla(198, 90%, 58%, 0.45)',
              color: '#38bdf8',
            }}
          >
            <Search size={14} /> 全局搜索
          </button>

          {/* Art Studio: 4-Direction NPC & Gen 1-9 Pokémon Sprite Workshop */}
          <button
            className="btn btn-sm btn-amber"
            id="btn-open-art-studio"
            onClick={() => setArtStudioLaunch({ tab: 'npc' })}
            title="人物四向行走图工坊 & 1~9世代宝可梦正反图/队伍小图标/闪光色板编辑器"
          >
            <Palette size={14} /> 美术工坊
            {engine.editedNpcSprites.size + engine.editedPokemonSprites.size > 0
              ? ` (${engine.editedNpcSprites.size + engine.editedPokemonSprites.size})`
              : ''}
          </button>

          {/* Global Item Workshop: 16 Custom Global Items + 870+ Item Editor + Global Item Rules */}
          <button
            className="btn btn-sm btn-amber"
            id="btn-open-item-workshop"
            onClick={() => setShowItemWorkshopModal(true)}
            title="全局道具工坊：16个原创神器槽（随身医疗/PC/商店/传送石）+ 870+道具属性与24×24图标 + 无限TM/全队学习装置开关"
          >
            <Backpack size={14} /> 道具工坊
            {engine.editedItems.size > 0 ? ` (${engine.editedItems.size})` : ''}
          </button>

          {/* Trainer & Gym Leader / Boss Party Workshop */}
          <button
            className="btn btn-sm btn-amber"
            id="btn-open-trainer-workshop"
            onClick={() => {
              if (!trainersCatalog || !movesAbilities) {
                notify('训练家与招式词库仍在加载中，请稍候 1 秒再点哦~');
                return;
              }
              setShowTrainerWorkshopModal(true);
            }}
            title="训练家与馆主配队工坊：8个原创BOSS槽 + 854名原版道馆馆主/四天王/冠军/劲敌1~6只宝可梦配队、招式、特性、太晶与AI难度定制"
          >
            <Swords size={14} /> 训练家
            {Object.keys(editedTrainers).length > 0 ? ` (${Object.keys(editedTrainers).length})` : ''}
          </button>

          {/* Species, Evolutions, Moves & Starters Workshop */}
          <button
            className="btn btn-sm btn-amber"
            id="btn-open-species-move-workshop"
            onClick={() => {
              if (!speciesData || !movesAbilities) {
                notify('精灵与招式数据库仍在加载中，请稍候 1 秒再点哦~');
                return;
              }
              setShowSpeciesMoveModal(true);
            }}
            title="精灵与招式工坊：替换开局3只御三家（全1~9世代1573只）+ 编辑1572只宝可梦种族值/属性/特性/进化（一键去通讯进化）/升级招式表 + 847招式威力/命中/PP/物特分类"
          >
            <Dna size={14} /> 精灵与招式
            {(startersDirty ? 1 : 0) +
              Object.keys(editedSpecies).length +
              Object.keys(editedMoves).length >
            0
              ? ` (${
                  (startersDirty ? 1 : 0) +
                  Object.keys(editedSpecies).length +
                  Object.keys(editedMoves).length
                })`
              : ''}
          </button>

          {/* World & Story Tools: Story Script Blocks + Visual Warp Pairing + Connections + Poké Marts + Flag Conflict Auditor */}
          <button
            className="btn btn-sm btn-amber"
            id="btn-open-world-tools"
            onClick={openWorldToolsModal}
            title="剧情与世界工坊：可视化地图点选踩格触发/绑定NPC/新放NPC的6套中文剧情积木 + 传送门缩略图可视化配对与地图无缝连接 + 27家丰缘商店货架编辑 + 全局Flag冲突检测"
          >
            <Compass size={14} /> 剧情与世界
            {Object.keys(editedMarts).length > 0 ? ` (${Object.keys(editedMarts).length})` : ''}
          </button>

          {/* Borderless Character PNG Portrait & Speaker Nameplate Workshop */}
          <button
            className="btn btn-sm"
            id="btn-open-portrait-workshop"
            onClick={() => setPortraitWorkshopLaunch({})}
            title="立绘与姓名牌工坊：上传64×64无边框透明PNG角色头像悬浮于对话框上方，旁边自动紧贴显示中文人物姓名小UI，支持点选地图单个NPC精确绑定或全图外观自动触发！"
            style={{
              borderColor:
                Object.values(dialoguePortraits).some((p) => p?.enabled)
                  ? 'var(--accent-jade-bright)'
                  : 'hsla(38, 92%, 56%, 0.45)',
              color:
                Object.values(dialoguePortraits).some((p) => p?.enabled)
                  ? 'var(--accent-jade-bright)'
                  : 'var(--accent-amber)',
            }}
          >
            <User size={14} /> 立绘与姓名
            {(() => {
              const cnt = Object.values(dialoguePortraits).filter((p) => p?.enabled).length;
              return cnt > 0 ? ` (${cnt})` : '';
            })()}
          </button>

          {/* SwSh Icon Start Menu & Dialogue Box UI Theme Workshop */}
          <button
            className="btn btn-sm"
            id="btn-open-ui-theme-workshop"
            onClick={() => {
              if (!uiDefaults) {
                notify('界面主题素材仍在加载中，请稍候 1 秒再点哦~');
                return;
              }
              setShowUiThemeWorkshopModal(true);
            }}
            title="界面与主题工坊：一键开启剑盾风彩色图标开始菜单（10枚16×16图标可自定义）+ 4套对话框皮肤主题 + 实时GBA画面预览"
            style={{
              borderColor: uiThemeDirty || uiTheme.swshIconMenu ? 'var(--accent-jade-bright)' : undefined,
              color: uiThemeDirty || uiTheme.swshIconMenu ? 'var(--accent-jade-bright)' : undefined,
            }}
          >
            <Sparkles size={14} /> 界面主题
            {uiTheme.swshIconMenu ? ' · 剑盾' : ''}
          </button>

          {/* Sun/Moon SOS Battle Chaining & Adrenaline Orb System Workshop */}
          <button
            className="btn btn-sm"
            id="btn-open-sos-workshop"
            onClick={() => setShowSosWorkshopModal(true)}
            title="日月 SOS 连锁 & 胆怯果系统工坊：打残野生精灵后用胆怯果呼唤同种/同进化链同伴，自由调节呼唤率、出闪概率（支持5连100%必闪测试）、保底V与梦特，支持直接写入 ROM 与反编译同步！"
            style={{
              borderColor: sosConfigDirty
                ? 'var(--accent-amber)'
                : 'hsla(48, 96%, 58%, 0.45)',
              color: sosConfigDirty ? 'var(--accent-amber)' : '#fde047',
            }}
          >
            <Sparkles size={14} /> 日月连锁
            {sosConfigDirty ? ' *' : ''}
          </button>

          {/* Free In-Browser Decomp Source Code IDE (Browse & Edit ANY C/H/Script in Repo!) */}
          <button
            className="btn btn-sm"
            id="btn-open-source-ide"
            onClick={() => setSourceIdeLaunch({})}
            title="自由源码工坊：直连私有仓库浏览、搜索、手机分段编辑任意 C / H / 脚本源码并打包原子提交"
          >
            <Code2 size={14} /> 源码工坊
          </button>

          {/* Global Backup & Cloud Time Machine */}
          <button
            className="btn btn-sm"
            id="btn-open-global-backup"
            onClick={openGlobalBackupModal}
            title="全局备份与时光机：一键保存当前所有改版进度、导出/导入备份文件，改错了随时读回，还支持云端仓库一键全仓回滚！"
            style={{
              borderColor: 'hsla(156, 68%, 48%, 0.45)',
              color: 'var(--accent-jade-bright)',
            }}
          >
            <ShieldCheck size={14} /> 全局备份
            {backupCount > 0 ? ` (${backupCount})` : ''}
          </button>

          {/* Import Other Map Tiles */}
          <button
            className="btn btn-sm btn-amber"
            id="btn-open-import-tiles"
            onClick={() => setShowImportModal(true)}
          >
            <PackagePlus size={14} /> 导入其他图块
          </button>

          {/* Read Another ROM */}
          <label className="btn btn-sm" style={{ cursor: 'pointer' }} title="读取手机/电脑本地 .gba ROM 文件">
            <FolderOpen size={14} /> 读取ROM
            <input
              type="file"
              accept=".gba,.zip,application/octet-stream,application/zip"
              style={{ display: 'none' }}
              onChange={handleLocalRomFile}
            />
          </label>

          {/* Restore Clean Base ROM / Base ROM Manager (Always visible on mobile & desktop!) */}
          <button
            className={`btn btn-sm ${isExternalRom ? 'btn-danger' : ''}`}
            id="btn-rom-manager"
            onClick={() => setShowRomManagerModal(true)}
            title="恢复内置 RHH 原版底座 ROM 或下载纯净原版底座 .gba"
          >
            <RotateCcw size={14} /> 恢复原版
          </button>

          {/* Unified Decomp Sync & Cloud Build (Maps + Tilesets + Scripts + Wilds + Sprites + Items + Trainers + UI + Portraits + Species/Moves/Marts + Followers/C Systems) */}
          <button
            className="btn btn-sm btn-primary"
            id="btn-decomp-sync"
            onClick={() => openDecompSyncModal()}
            title="将地图、图块、NPC脚本、全局道具、人物四向图、宝可梦贴图、野生精灵、训练家、立绘与姓名牌、UI主题、御三家、精灵数值/进化/招式、城镇商店与精灵跟随/C新系统合体同步到私有反编译仓并云编译"
          >
            <GitBranch size={14} /> 源码合体
            {hasGhToken && (
              <span
                title="已配置私有仓库访问令牌"
                style={{
                  width: 7,
                  height: 7,
                  borderRadius: '50%',
                  background: 'var(--accent-jade-bright)',
                  display: 'inline-block',
                }}
              />
            )}
            {(() => {
              const pendingSyncCount =
                historyUi.touchedCount +
                engine.editedNpcSprites.size +
                engine.editedPokemonSprites.size +
                engine.editedItems.size +
                Object.keys(editedTrainers).length +
                (uiThemeDirty ? 1 : 0) +
                (sosConfigDirty ? 1 : 0) +
                (startersDirty ? 1 : 0) +
                Object.keys(editedSpecies).length +
                Object.keys(editedMoves).length +
                Object.keys(editedMarts).length +
                Object.values(dialoguePortraits).filter((p) => p?.enabled).length;
              return pendingSyncCount > 0 ? ` (${pendingSyncCount})` : '';
            })()}
          </button>

          {/* Test in Built-in mGBA */}
          <button
            className="btn btn-sm btn-primary"
            id="btn-play-mgba"
            onClick={() => void handleLaunchEmulator()}
          >
            <Gamepad2 size={14} /> 实机运行
          </button>

          {/* Export Modified .gba ROM */}
          <button
            className="btn btn-sm"
            id="btn-export-gba"
            onClick={() => void handleExportGbaRom()}
            title="写入所有地图修改并下载 32MB .gba ROM"
          >
            <Download size={14} /> 导出 .gba
          </button>

          <button
            className="btn btn-sm desktop-only"
            onClick={() => void handleExportDecompZip()}
            title="导出当前地图标准反编译源码包 (.zip)"
          >
            <Archive size={14} /> 源码包
          </button>
        </div>
      </header>

      {/* ==================== SUB-TOOLBAR (MAP SWITCHER, LAYERS, TOOLS, ZOOM) ==================== */}
      <div className="subbar">
        <div className="tool-strip">
          <button
            className="btn btn-sm mobile-only"
            onClick={() => setMobileMapDrawerOpen(true)}
          >
            <MapIcon size={13} />
            {activeMap.label.split(' · ')[0]} ▾
          </button>

          <button
            className={`btn btn-sm ${layer === 'metatile' ? 'active' : ''}`}
            onClick={() => setLayer('metatile')}
          >
            <Layers size={13} /> 图块
          </button>
          <button
            className={`btn btn-sm ${layer === 'collision' ? 'active' : ''}`}
            onClick={() => setLayer('collision')}
          >
            碰撞墙
          </button>
          <button
            className={`btn btn-sm ${layer === 'events' ? 'active' : ''}`}
            onClick={() => setLayer('events')}
          >
            <MapPin size={13} /> NPC与脚本({activeMap.objectEvents.length})
          </button>
          <button
            className={`btn btn-sm ${layer === 'wild' ? 'active' : ''}`}
            onClick={() => setLayer('wild')}
          >
            <Sprout size={13} /> 野生精灵
          </button>
          <button
            className={`btn btn-sm ${layer === 'header' ? 'active' : ''}`}
            onClick={() => setLayer('header')}
          >
            <Sliders size={13} /> 尺寸与属性
          </button>

          {layer !== 'header' && layer !== 'wild' && (
            <>
              <div className="sep-v" />
              {layer !== 'events' && (
                <>
                  <button
                    className={`btn btn-sm btn-icon ${tool === 'brush' ? 'active' : ''}`}
                    onClick={() => setTool('brush')}
                    title="画笔涂刷 (右键吸取)"
                  >
                    <Brush size={14} />
                  </button>
                  <button
                    className={`btn btn-sm btn-icon ${tool === 'bucket' ? 'active' : ''}`}
                    onClick={() => setTool('bucket')}
                    title="油漆桶填充"
                  >
                    <PaintBucket size={14} />
                  </button>
                  <button
                    className={`btn btn-sm btn-icon ${tool === 'rect' ? 'active' : ''}`}
                    onClick={() => setTool('rect')}
                    title="矩形框选铺设"
                  >
                    <Square size={14} />
                  </button>
                  <button
                    className={`btn btn-sm btn-icon ${tool === 'picker' ? 'active' : ''}`}
                    onClick={() => setTool('picker')}
                    title="吸管吸取图块"
                  >
                    <Pipette size={14} />
                  </button>
                </>
              )}
              <button
                className={`btn btn-sm ${tool === 'pan' ? 'active' : ''}`}
                onClick={() => setTool(tool === 'pan' ? 'brush' : 'pan')}
                title="手抓拖动画布模式（手机单指安全滑动不误涂）"
              >
                <Hand size={14} /> 拖动
              </button>

              <div className="sep-v" />
              <button
                className={`btn btn-sm btn-icon ${showGrid ? 'active' : ''}`}
                onClick={() => setShowGrid(!showGrid)}
                title="显示/隐藏网格"
              >
                <Grid size={14} />
              </button>
              <button
                className="btn btn-sm btn-icon"
                onClick={() => setZoom((z) => Math.max(1, z - 1))}
              >
                <ZoomOut size={14} />
              </button>
              <span className="badge">{zoom}x</span>
              <button
                className="btn btn-sm btn-icon"
                onClick={() => setZoom((z) => Math.min(4, z + 1))}
              >
                <ZoomIn size={14} />
              </button>
            </>
          )}
        </div>

        <div className="tool-strip desktop-only">
          {hoverCell && (
            <span className="badge">
              坐标 ({hoverCell.x}, {hoverCell.y})
            </span>
          )}
          <span className="badge">
            {activeMap.width}×{activeMap.height} · {activeMap.secondaryTileset.name.replace('gTileset_', '')}
          </span>
        </div>
      </div>

      {/* ==================== MAIN 3-COLUMN WORKSPACE ==================== */}
      <div className="studio-main">
        {/* LEFT SIDEBAR: ALL 518 HOENN MAPS IN ROM */}
        <aside className={`sidebar-left ${mobileMapDrawerOpen ? '' : 'mobile-hidden'}`}>
          <div className="panel-head">
            <span>ROM 全地图目录 (518张)</span>
            <button
              className="btn btn-sm mobile-only"
              onClick={() => setMobileMapDrawerOpen(false)}
            >
              关闭
            </button>
          </div>
          <div style={{ padding: 8, borderBottom: '1px solid var(--border-subtle)', display: 'flex', flexDirection: 'column', gap: 6 }}>
            <div style={{ position: 'relative' }}>
              <Search
                size={13}
                style={{ position: 'absolute', left: 8, top: 9, color: 'var(--text-muted)' }}
              />
              <input
                className="input"
                style={{ paddingLeft: 26 }}
                placeholder="搜中文或英文 (未白镇 / 101 / Sootopolis)"
                value={mapSearch}
                onChange={(e) => setMapSearch(e.target.value)}
              />
            </div>
            <button
              className="btn btn-sm btn-primary"
              id="btn-open-create-map"
              style={{ width: '100%', justifyContent: 'center' }}
              onClick={() => {
                setMobileMapDrawerOpen(false);
                setShowCreateMapModal(true);
              }}
              title="新建空白地图（城镇/道路/室内/洞窟预设）或克隆现有地图，并可一键放双向传送门"
            >
              <Plus size={13} /> 新建 / 克隆地图
            </button>
          </div>

          <div className="panel-body">
            {filteredGroups.map((grp) => (
              <div key={grp.index} style={{ marginBottom: 10 }}>
                <div
                  style={{
                    fontSize: 11,
                    fontWeight: 600,
                    color: 'var(--text-muted)',
                    padding: '3px 6px',
                  }}
                >
                  {grp.label} ({grp.maps.length})
                </div>
                {grp.maps.map((m) => {
                  const k = `${m.group}:${m.num}`;
                  const isDirty = historyUi.dirtyKeys.includes(k);
                  const isPendingNew = m.headerOffset < 0;
                  return (
                    <button
                      key={k}
                      className={`map-tree-btn ${activeMap.key === k ? 'active' : ''}`}
                      onClick={() => selectMap(m.group, m.num)}
                    >
                      <span
                        style={{
                          overflow: 'hidden',
                          textOverflow: 'ellipsis',
                          whiteSpace: 'nowrap',
                        }}
                      >
                        {m.label}
                      </span>
                      {isPendingNew ? (
                        <span
                          className="badge"
                          style={{ color: 'var(--accent-jade-bright)', borderColor: 'var(--accent-jade)' }}
                        >
                          新建
                        </span>
                      ) : isDirty ? (
                        <span
                          className="badge"
                          style={{ color: 'var(--accent-amber)', borderColor: 'var(--accent-amber)' }}
                        >
                          已改
                        </span>
                      ) : null}
                    </button>
                  );
                })}
              </div>
            ))}
          </div>

          <div
            style={{
              padding: 8,
              borderTop: '1px solid var(--border-subtle)',
              display: 'flex',
              justifyContent: 'space-between',
            }}
          >
            <button
              className="btn btn-sm btn-amber"
              style={{ width: '100%' }}
              onClick={() => {
                setMobileMapDrawerOpen(false);
                setShowRomManagerModal(true);
              }}
            >
              <RotateCcw size={12} /> 恢复原版底座 / 下载底座 ROM
            </button>
          </div>
        </aside>

        {/* CENTER STAGE: WILD POKEMON, MAP HEADER SETTINGS, OR MAP CANVAS */}
        <main className="canvas-stage">
          {layer === 'wild' ? (
            <WildEncounterPanel
              map={activeMap}
              speciesList={speciesList}
              onApplyMapMutation={(desc, fn) => applyAtomicMutation(desc, fn)}
              onOpenPokemonArt={(spId) => setArtStudioLaunch({ tab: 'pokemon', speciesId: spId })}
              onNotify={notify}
            />
          ) : layer === 'header' ? (
            <div className="panel-body" style={{ padding: 18, maxWidth: 780, margin: '0 auto', width: '100%' }}>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
                {activeMap.isNewMap && (
                  <div
                    className="card-box"
                    style={{
                      borderColor: 'hsla(38, 92%, 56%, 0.55)',
                      background: 'hsla(38, 92%, 56%, 0.08)',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: 10,
                      flexWrap: 'wrap',
                    }}
                  >
                    <div style={{ fontSize: 12, lineHeight: 1.5, color: 'var(--text-primary)', flex: '1 1 260px' }}>
                      <b style={{ color: 'var(--accent-amber)' }}>✨ 新建草稿地图（尚未云编译进底座 ROM）</b>
                      <br />
                      现在即可直接画地形、改 BGM、放 NPC/定点神兽、绑头像与写中文脚本；点击顶部
                      <b>「源码合体」</b>完成云编译后，即可在实机模拟器里走进这张新地图！
                      <span className="mono" style={{ display: 'block', fontSize: 11, color: 'var(--text-muted)', marginTop: 2 }}>
                        {activeMap.id} · {activeMap.newMapMeta?.layoutId} · {activeMap.newMapMeta?.groupName}
                      </span>
                    </div>
                    <button
                      className="btn btn-sm"
                      style={{ color: '#f87171', borderColor: 'rgba(248, 113, 113, 0.45)' }}
                      onClick={() => handleDeleteDraftNewMap(activeMap)}
                    >
                      <Trash2 size={12} /> 删除此新建草稿
                    </button>
                  </div>
                )}
                <div className="card-box">
                  <div style={{ fontWeight: 600, fontSize: 14 }}>
                    地图尺寸与边界块 ({activeMap.label})
                  </div>
                  <div className="field-grid-2">
                    <div>
                      <label className="field-lbl">地图宽度 (格, 1..120)</label>
                      <input
                        type="number"
                        className="input mono"
                        value={resizeW}
                        onChange={(e) => setResizeW(parseInt(e.target.value, 10) || 1)}
                      />
                    </div>
                    <div>
                      <label className="field-lbl">地图高度 (格, 1..120)</label>
                      <input
                        type="number"
                        className="input mono"
                        value={resizeH}
                        onChange={(e) => setResizeH(parseInt(e.target.value, 10) || 1)}
                      />
                    </div>
                  </div>
                  <button
                    className="btn btn-primary"
                    onClick={() => {
                      const nw = Math.max(1, Math.min(120, resizeW));
                      const nh = Math.max(1, Math.min(120, resizeH));
                      if (nw * nh > 10240) {
                        notify('GBA 硬件单张地图最大块数不能超过 10,240 (如 100×100)！');
                        return;
                      }
                      applyAtomicMutation(`调整地图尺寸为 ${nw}×${nh}`, (draft) => {
                        const next = new Uint16Array(nw * nh);
                        const fillWord = draft.border[0] || 1;
                        next.fill(fillWord);
                        for (let y = 0; y < Math.min(draft.height, nh); y++) {
                          for (let x = 0; x < Math.min(draft.width, nw); x++) {
                            next[y * nw + x] = draft.blockdata[y * draft.width + x];
                          }
                        }
                        draft.width = nw;
                        draft.height = nh;
                        draft.blockdata = next;
                      });
                      notify(`地图尺寸已更新为 ${nw}×${nh}（可随时撤销）`);
                    }}
                  >
                    应用新地图尺寸
                  </button>
                </div>

                <div className="card-box">
                  <div style={{ fontWeight: 600, fontSize: 14 }}>环境音乐 (BGM)、天气、类型与地图连接</div>
                  <div
                    style={{
                      display: 'flex',
                      flexDirection: 'column',
                      gap: 6,
                      padding: '8px 10px',
                      borderRadius: 7,
                      background: 'var(--bg-elevated)',
                      border: '1px solid var(--border-subtle)',
                    }}
                  >
                    <div
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: 6,
                        flexWrap: 'wrap',
                      }}
                    >
                      <label
                        className="field-lbl"
                        style={{ display: 'inline-flex', alignItems: 'center', gap: 5, margin: 0 }}
                      >
                        <Music size={12} style={{ color: 'var(--accent-jade-bright)' }} /> 背景音乐 (BGM)
                      </label>
                      <span
                        className="mono"
                        style={{ fontSize: 10.5, color: 'var(--accent-jade-bright)' }}
                      >
                        #{activeMap.music}
                      </span>
                    </div>
                    <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                      <input
                        className="input"
                        style={{ flex: '1 1 120px', minWidth: 0, fontSize: 12, padding: '4px 8px' }}
                        placeholder="搜中文曲名或 MUS_（如 未白 / 琉璃 / 洞窟 / 真新镇）"
                        value={bgmSearch}
                        onChange={(e) => setBgmSearch(e.target.value)}
                      />
                      <select
                        className="select"
                        style={{ width: 96, fontSize: 11.5, padding: '4px 6px' }}
                        value={bgmCategory}
                        onChange={(e) => setBgmCategory(e.target.value as MusicCategory | 'all')}
                        aria-label="筛选 BGM 分类"
                      >
                        {(Object.keys(MUSIC_CATEGORY_LABELS) as (MusicCategory | 'all')[]).map(
                          (cat) => (
                            <option key={cat} value={cat}>
                              {MUSIC_CATEGORY_LABELS[cat]}
                            </option>
                          )
                        )}
                      </select>
                    </div>
                    <select
                      className="select mono"
                      id="select-map-header-bgm"
                      value={activeMap.music}
                      onChange={(e) => {
                        const val = parseInt(e.target.value, 10);
                        if (Number.isNaN(val)) return;
                        const label = getMusicCnLabel(val, manifest);
                        applyAtomicMutation(`修改地图 BGM 为 ${label}`, (d) => {
                          if (d.nightMusic === d.music || d.nightMusic === 0) {
                            d.nightMusic = val;
                          }
                          d.music = val;
                        });
                        notify(`🎵 地图 BGM 已设为：${label}`);
                      }}
                    >
                      {!filteredMusicOptions.some((o) => o.id === activeMap.music) && (
                        <option value={activeMap.music}>
                          当前：{getMusicCnLabel(activeMap.music, manifest)}
                        </option>
                      )}
                      {filteredMusicOptions.map((opt) => (
                        <option key={opt.id} value={opt.id}>
                          {opt.cn} · {opt.macro}
                        </option>
                      ))}
                    </select>
                    <div style={{ fontSize: 10.5, color: 'var(--text-muted)' }}>
                      💡 含丰缘 &amp; 火红叶绿经典曲库（共 {allMusicOptions.length} 首），实机模拟即时生效，推送源码同步写入 map.json。
                    </div>
                  </div>
                  <div className="field-grid-2">
                    <div>
                      <label className="field-lbl">天气 (Weather)</label>
                      <select
                        className="select mono"
                        value={activeMap.weather}
                        onChange={(e) => {
                          const val = parseInt(e.target.value, 10);
                          applyAtomicMutation('修改地图天气', (d) => {
                            d.weather = val;
                          });
                        }}
                      >
                        {manifest.constants.weather.map((w) => (
                          <option key={w.id} value={w.id}>
                            {getWeatherCnLabel(w.name)}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="field-lbl">区域类型</label>
                      <select
                        className="select"
                        value={activeMap.mapType}
                        onChange={(e) => {
                          const val = parseInt(e.target.value, 10);
                          applyAtomicMutation('修改地图类型', (d) => {
                            d.mapType = val;
                          });
                        }}
                      >
                        {manifest.constants.mapTypes.map((mt) => (
                          <option key={mt.id} value={mt.id}>
                            {getMapTypeCnLabel(mt.name)}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>

                  <div style={{ display: 'flex', gap: 14, flexWrap: 'wrap', fontSize: 12.5, paddingTop: 4 }}>
                    {[
                      [1, '允许骑自行车'],
                      [2, '允许穿洞绳/挖洞'],
                      [4, '允许按B键跑步'],
                      [8, '进图弹出地名框'],
                    ].map(([bit, lbl]) => (
                      <label key={bit} style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
                        <input
                          type="checkbox"
                          checked={(activeMap.flagsByte & Number(bit)) !== 0}
                          onChange={(e) => {
                            const mask = Number(bit);
                            applyAtomicMutation(`切换 ${lbl}`, (d) => {
                              d.flagsByte = e.target.checked
                                ? d.flagsByte | mask
                                : d.flagsByte & ~mask;
                            });
                          }}
                        />
                        {lbl}
                      </label>
                    ))}
                  </div>
                </div>

                {/* Seamless Neighbor Map Connections */}
                <div className="card-box">
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <span style={{ fontWeight: 600 }}>无缝邻接地图 (Map Connections: {activeMap.connections.length})</span>
                    <button
                      className="btn btn-sm"
                      onClick={() =>
                        applyAtomicMutation('新增地图连接', (d) => {
                          d.connections.push({ direction: 2, offset: 0, mapGroup: 0, mapNum: 16 });
                        })
                      }
                    >
                      <Plus size={12} /> 新增连接
                    </button>
                  </div>
                  {activeMap.connections.map((cn, idx) => {
                    const targetMap = manifest.groups
                      .find((g) => g.index === cn.mapGroup)
                      ?.maps.find((m) => m.num === cn.mapNum);
                    return (
                      <div
                        key={idx}
                        style={{
                          display: 'flex',
                          gap: 6,
                          alignItems: 'center',
                          flexWrap: 'wrap',
                          background: 'var(--bg-input)',
                          padding: 8,
                          borderRadius: 6,
                        }}
                      >
                        <select
                          className="select"
                          style={{ width: 110 }}
                          value={cn.direction}
                          onChange={(e) => {
                            const dir = parseInt(e.target.value, 10);
                            applyAtomicMutation('修改地图连接方向', (d) => {
                              d.connections[idx].direction = dir;
                            });
                          }}
                        >
                          <option value={2}>↑ 北 (Up)</option>
                          <option value={1}>↓ 南 (Down)</option>
                          <option value={3}>← 西 (Left)</option>
                          <option value={4}>→ 东 (Right)</option>
                          <option value={5}>潜水 (Dive)</option>
                          <option value={6}>浮出 (Emerge)</option>
                        </select>
                        <span className="badge" style={{ flex: 1 }}>
                          目标: {targetMap ? targetMap.label : `(${cn.mapGroup}, ${cn.mapNum})`} · 偏移:{' '}
                          {cn.offset}
                        </span>
                        {targetMap && (
                          <button
                            className="btn btn-sm"
                            onClick={() => selectMap(cn.mapGroup, cn.mapNum)}
                          >
                            跳转该地图 →
                          </button>
                        )}
                        <button
                          className="btn btn-sm btn-danger btn-icon"
                          onClick={() =>
                            applyAtomicMutation('删除地图连接', (d) => {
                              d.connections.splice(idx, 1);
                            })
                          }
                        >
                          <Trash2 size={12} />
                        </button>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
          ) : (
            <div className="canvas-scroll" ref={canvasScrollRef}>
              <div className="canvas-frame">
                <canvas
                  ref={mapCanvasRef}
                  id="rhh-map-canvas"
                  className="pixelated"
                  style={{
                    display: 'block',
                    cursor: tool === 'pan' ? 'grab' : 'crosshair',
                    touchAction: tool === 'pan' ? 'pan-x pan-y' : 'none',
                  }}
                  onContextMenu={(e) => e.preventDefault()}
                  onPointerDown={handleCanvasPointerDown}
                  onPointerMove={handleCanvasPointerMove}
                  onPointerUp={finishCanvasPointer}
                  onPointerCancel={finishCanvasPointer}
                  onPointerLeave={() => setHoverCell(null)}
                />
              </div>
            </div>
          )}
        </main>

        {/* RIGHT / BOTTOM INSPECTOR: METATILE STAMP PALETTE / COLLISION / EVENTS */}
        <aside className={`sidebar-right ${mobileSheetCollapsed ? 'sheet-collapsed' : ''}`}>
          <div
            className="panel-head"
            style={{ cursor: 'pointer' }}
            onClick={() => setMobileSheetCollapsed(!mobileSheetCollapsed)}
          >
            <span>
              {layer === 'collision'
                ? '通行碰撞与海拔画笔'
                : layer === 'events'
                  ? 'NPC 删除与源码脚本检查器'
                  : layer === 'wild'
                    ? '野生精灵遇敌说明'
                    : `图块印章盘 (${stamp.width}×${stamp.height} · 0x${selectedMetatileId.toString(16).toUpperCase().padStart(3, '0')})`}
            </span>
            <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
              <button
                className="btn btn-sm btn-amber"
                style={{ height: 23, padding: '0 6px', fontSize: 11 }}
                onClick={(e) => {
                  e.stopPropagation();
                  setShowImportModal(true);
                }}
              >
                + 导入图块
              </button>
              <span className="mobile-only">
                {mobileSheetCollapsed ? <ChevronUp size={15} /> : <ChevronDown size={15} />}
              </span>
            </div>
          </div>

          {!mobileSheetCollapsed && (
            <div className="panel-body">
              {layer === 'wild' && (
                <div className="card-box" style={{ fontSize: 12, color: 'var(--text-secondary)', lineHeight: 1.65 }}>
                  <div style={{ fontWeight: 600, color: 'var(--text-primary)' }}>
                    🌿 双轨实时生效提示
                  </div>
                  <div>• <b>秒级预览</b>：在左侧改完任意槽位后，直接点顶部绿色 <b>「实机运行」</b>，进该地图草丛/水面立刻就能碰到新配的宝可梦！</div>
                  <div>• <b>永久合体进源码</b>：改完地图和野怪后点顶部 <b>「源码合体」</b>，自动写入 <code>src/data/wild_encounters.json</code> 与 C 源码一起编译，永不丢失！</div>
                  <div>• <b>支持撤销</b>：每改一个槽位或等级，都可随时点顶部 <b>「撤销 / 重做」</b> 回退。</div>
                </div>
              )}

              {(layer === 'metatile' || layer === 'header') && (
                <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 10 }}>
                  <div
                    style={{
                      width: '100%',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      fontSize: 11.5,
                      color: 'var(--text-secondary)',
                    }}
                  >
                    <span>点选或拖拽框选多格组合印章:</span>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                      <span>边界块:</span>
                      <canvas
                        ref={borderCanvasRef}
                        className="pixelated"
                        title="点击将当前选中图块写入地图边界块 (Border)"
                        style={{
                          width: 32,
                          height: 32,
                          border: '1px solid var(--border-strong)',
                          cursor: 'pointer',
                        }}
                        onClick={() => {
                          applyAtomicMutation('更新地图边界图块 (Border)', (d) => {
                            for (let i = 0; i < d.border.length; i++) {
                              d.border[i] = stamp.metatileIds[i % stamp.metatileIds.length] ?? 1;
                            }
                          });
                          notify('已将当前印章设为地图外围边界图块！');
                        }}
                      />
                    </div>
                  </div>

                  <canvas
                    ref={palCanvasRef}
                    id="rhh-palette-canvas"
                    className="pixelated"
                    style={{
                      border: '1px solid var(--border-strong)',
                      cursor: 'pointer',
                      touchAction: 'none',
                    }}
                    onPointerDown={(e) => {
                      e.currentTarget.setPointerCapture(e.pointerId);
                      const pt = palCellFromClient(e.clientX, e.clientY);
                      if (!pt) return;
                      palDragStartRef.current = pt;
                      const nextRect = { x0: pt.cx, y0: pt.cy, x1: pt.cx, y1: pt.cy };
                      setPalSelRect(nextRect);
                      updateStampFromPalRect(nextRect);
                      if (tool === 'pan' || tool === 'picker') setTool('brush');
                    }}
                    onPointerMove={(e) => {
                      if (!palDragStartRef.current) return;
                      const pt = palCellFromClient(e.clientX, e.clientY);
                      if (!pt) return;
                      const nextRect = {
                        x0: palDragStartRef.current.cx,
                        y0: palDragStartRef.current.cy,
                        x1: pt.cx,
                        y1: pt.cy,
                      };
                      setPalSelRect(nextRect);
                      updateStampFromPalRect(nextRect);
                    }}
                    onPointerUp={() => {
                      palDragStartRef.current = null;
                    }}
                    onPointerCancel={() => {
                      palDragStartRef.current = null;
                    }}
                  />
                </div>
              )}

              {layer === 'collision' && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                  <div className="card-box">
                    <div className="field-lbl">通行状态 (Collision)</div>
                    <div className="field-grid-2">
                      <button
                        className={`btn ${selectedCollision === 0 ? 'btn-primary' : ''}`}
                        onClick={() => setSelectedCollision(0)}
                      >
                        0 · 可通行 (绿)
                      </button>
                      <button
                        className={`btn ${selectedCollision === 1 ? 'btn-danger' : ''}`}
                        onClick={() => setSelectedCollision(1)}
                      >
                        1 · 不可通行墙 (红)
                      </button>
                    </div>
                  </div>

                  <div className="card-box">
                    <div className="field-lbl">海拔高度层 (Elevation: {selectedElevation})</div>
                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 5 }}>
                      {Array.from({ length: 16 }, (_, i) => (
                        <button
                          key={i}
                          className={`btn btn-sm ${selectedElevation === i ? 'active' : ''}`}
                          onClick={() => setSelectedElevation(i)}
                        >
                          {i === 0 ? '0过渡' : i === 1 ? '1冲浪' : i === 3 ? '3地面' : i}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
              )}

              {layer === 'events' && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                  <div className="field-grid-2">
                    <button
                      className="btn btn-sm btn-primary"
                      id="btn-open-add-npc-wizard"
                      onClick={() => setShowAddNpcWizard(true)}
                    >
                      <Plus size={12} /> 添加/上传 NPC
                    </button>
                    <button
                      className="btn btn-sm"
                      onClick={() => {
                        applyAtomicMutation('新增地图传送点', (d) => {
                          d.warps.push({
                            x: Math.min(d.width - 1, 6),
                            y: Math.min(d.height - 1, 6),
                            elevation: 0,
                            destWarpId: 0,
                            destMapGroup: 1,
                            destMapNum: 0,
                          });
                        });
                        setSelectedEvent({ kind: 'warp', index: activeMap.warps.length });
                      }}
                    >
                      <Plus size={12} /> 新增传送门
                    </button>
                  </div>

                  <button
                    className="btn btn-sm"
                    style={{ width: '100%' }}
                    onClick={() => setScriptEditorNpcIdx(null)}
                  >
                    <Code2 size={13} /> 编辑整张地图源码 scripts.inc
                    {activeMap.scriptsDirty ? ' (已改)' : ''}
                  </button>

                  {engine.autoRelocatedTables && (
                    <div
                      style={{
                        padding: 8,
                        borderRadius: 6,
                        background: 'var(--accent-amber-soft)',
                        border: '1px solid hsla(38, 92%, 56%, 0.45)',
                        color: 'var(--accent-amber)',
                        fontSize: 11.5,
                        display: 'flex',
                        flexDirection: 'column',
                        gap: 6,
                      }}
                    >
                      <div>
                        💡 当前加载的是本地裸 <code>.gba</code>（已自动重定位全部 NPC 与宝可梦贴图）。因为 <code>.gba</code> 文件里不含人类可读的 <code>scripts.inc</code> 源码，想看到你云编译新增的自定义脚本，请点下方按钮一键同步云端最新成品与源码：
                      </div>
                      <button
                        className="btn btn-sm btn-primary"
                        onClick={() => openDecompSyncModal()}
                      >
                        <GitBranch size={12} /> 打开「源码合体」一键载入最新成品与源码
                      </button>
                    </div>
                  )}

                  {selectedEvent?.kind === 'npc' && activeMap.objectEvents[selectedEvent.index] && (
                    <SelectedNpcInspector
                      engine={engine}
                      manifest={manifest}
                      map={activeMap}
                      npcIndex={selectedEvent.index}
                      speciesList={speciesList}
                      spriteRevision={spriteRevision}
                      onApplyMapMutation={(desc, fn) => applyAtomicMutation(desc, fn)}
                      onSelectNpcIndex={(idx) =>
                        setSelectedEvent(idx === null ? null : { kind: 'npc', index: idx })
                      }
                      onOpenScriptEditor={(npcIdx) => setScriptEditorNpcIdx(npcIdx)}
                      onOpenNpcArtStudio={(gid) =>
                        setArtStudioLaunch({ tab: 'npc', npcGfxId: gid })
                      }
                      onOpenPokemonArtStudio={(spId) =>
                        setArtStudioLaunch({ tab: 'pokemon', speciesId: spId })
                      }
                      dialoguePortraits={dialoguePortraits}
                      onOpenNpcPortraitWorkshop={(npcIdx) => {
                        const ev = activeMap.objectEvents[npcIdx];
                        if (!ev) return;
                        setPortraitWorkshopLaunch({
                          targetNpc: {
                            mapGroup: activeMap.group,
                            mapNum: activeMap.num,
                            localId: ev.localId || npcIdx + 1,
                            npcIndex: npcIdx,
                            graphicsId: ev.graphicsId,
                            mapLabel: activeMap.label || activeMap.name,
                          },
                        });
                      }}
                      onNotify={notify}
                    />
                  )}

                  {selectedEvent?.kind === 'warp' && activeMap.warps[selectedEvent.index] && (
                    <div className="card-box">
                      {(() => {
                        const idx = selectedEvent.index;
                        const wp = activeMap.warps[idx];
                        const destMap = manifest.groups
                          .find((g) => g.index === wp.destMapGroup)
                          ?.maps.find((m) => m.num === wp.destMapNum);
                        return (
                          <>
                            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                              <span style={{ fontWeight: 600 }}>
                                传送门 #{idx} ({wp.x}, {wp.y})
                              </span>
                              <button
                                className="btn btn-sm btn-danger"
                                onClick={() => {
                                  applyAtomicMutation('删除传送门', (d) => {
                                    d.warps.splice(idx, 1);
                                  });
                                  setSelectedEvent(null);
                                }}
                              >
                                <Trash2 size={12} /> 删除
                              </button>
                            </div>

                            <div>
                              <label className="field-lbl">传送目标地图分组 (Group)</label>
                              <select
                                className="select"
                                value={wp.destMapGroup}
                                onChange={(e) => {
                                  const g = parseInt(e.target.value, 10);
                                  applyAtomicMutation('修改传送目标组', (d) => {
                                    d.warps[idx].destMapGroup = g;
                                    d.warps[idx].destMapNum = 0;
                                  });
                                }}
                              >
                                {manifest.groups.map((g) => (
                                  <option key={g.index} value={g.index}>
                                    {g.label}
                                  </option>
                                ))}
                              </select>
                            </div>

                            <div>
                              <label className="field-lbl">传送目标地图</label>
                              <select
                                className="select"
                                value={wp.destMapNum}
                                onChange={(e) => {
                                  const n = parseInt(e.target.value, 10);
                                  applyAtomicMutation('修改传送目标地图', (d) => {
                                    d.warps[idx].destMapNum = n;
                                  });
                                }}
                              >
                                {(
                                  manifest.groups.find((g) => g.index === wp.destMapGroup)?.maps ||
                                  []
                                ).map((m) => (
                                  <option key={m.num} value={m.num}>
                                    {m.label}
                                  </option>
                                ))}
                              </select>
                            </div>

                            <div>
                              <label className="field-lbl">目标入口编号 (Dest Warp ID)</label>
                              <input
                                type="number"
                                className="input mono"
                                value={wp.destWarpId}
                                onChange={(e) => {
                                  const wid = parseInt(e.target.value, 10) || 0;
                                  applyAtomicMutation('修改目标传送点序号', (d) => {
                                    d.warps[idx].destWarpId = wid;
                                  });
                                }}
                              />
                            </div>

                            {destMap && (
                              <button
                                className="btn btn-primary btn-sm"
                                onClick={() => selectMap(wp.destMapGroup, wp.destMapNum)}
                              >
                                进门编辑目标地图 ({destMap.label.split(' · ')[0]}) →
                              </button>
                            )}
                          </>
                        );
                      })()}
                    </div>
                  )}

                  {selectedEvent?.kind === 'coord' && activeMap.coordEvents[selectedEvent.index] && (
                    <div className="card-box">
                      {(() => {
                        const idx = selectedEvent.index;
                        const ce = activeMap.coordEvents[idx];
                        return (
                          <>
                            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 6 }}>
                              <span style={{ fontWeight: 600, color: '#38bdf8' }}>
                                🎯 踩点剧情触发 #{idx + 1} ({ce.x}, {ce.y})
                              </span>
                              <button
                                className="btn btn-sm btn-danger"
                                onClick={() => {
                                  applyAtomicMutation('删除踩点剧情触发器', (d) => {
                                    d.coordEvents.splice(idx, 1);
                                  });
                                  setSelectedEvent(null);
                                }}
                              >
                                <Trash2 size={12} /> 删除
                              </button>
                            </div>

                            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
                              <div>
                                <label className="field-lbl">触发格 X</label>
                                <input
                                  type="number"
                                  className="input mono"
                                  min={0}
                                  max={Math.max(0, activeMap.width - 1)}
                                  value={ce.x}
                                  onChange={(e) => {
                                    const nx = Math.max(0, Math.min(activeMap.width - 1, parseInt(e.target.value, 10) || 0));
                                    applyAtomicMutation('调整踩点触发器 X 坐标', (d) => {
                                      d.coordEvents[idx].x = nx;
                                    });
                                  }}
                                />
                              </div>
                              <div>
                                <label className="field-lbl">触发格 Y</label>
                                <input
                                  type="number"
                                  className="input mono"
                                  min={0}
                                  max={Math.max(0, activeMap.height - 1)}
                                  value={ce.y}
                                  onChange={(e) => {
                                    const ny = Math.max(0, Math.min(activeMap.height - 1, parseInt(e.target.value, 10) || 0));
                                    applyAtomicMutation('调整踩点触发器 Y 坐标', (d) => {
                                      d.coordEvents[idx].y = ny;
                                    });
                                  }}
                                />
                              </div>
                            </div>

                            <div>
                              <label className="field-lbl">触发判断变量 & 触发值</label>
                              <div className="badge mono" style={{ display: 'inline-block', maxWidth: '100%', wordBreak: 'break-all' }}>
                                {ce.varSymbol || `0x${ce.triggerVar.toString(16)}`} == {ce.triggerValue}
                              </div>
                            </div>

                            <div>
                              <label className="field-lbl">绑定脚本入口 (Script)</label>
                              <div className="badge mono" style={{ display: 'inline-block', maxWidth: '100%', wordBreak: 'break-all' }}>
                                {ce.scriptSymbol || `0x${ce.scriptPtr.toString(16)}`}
                              </div>
                            </div>

                            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                              <button
                                className="btn btn-sm btn-primary"
                                onClick={() => setScriptEditorNpcIdx(null)}
                              >
                                <Code2 size={13} /> 编辑本图脚本
                              </button>
                              <button
                                className="btn btn-sm"
                                onClick={() => setSelectedEvent(null)}
                              >
                                返回列表
                              </button>
                            </div>
                          </>
                        );
                      })()}
                    </div>
                  )}

                  {!selectedEvent && (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                      <div style={{ fontSize: 12, color: 'var(--text-muted)', padding: '2px 4px' }}>
                        在地图上直接点击/拖动 NPC 或踩点触发器，或点下方列表快速选中：
                      </div>
                      {activeMap.objectEvents.map((ev, idx) => {
                        let roleCn: string;
                        if (ev.graphicsId & 0x4000) {
                          const spId = ev.graphicsId & 0x0fff;
                          const sp = speciesList.find((s) => s.id === spId);
                          roleCn = `🐾 ${sp ? sp.cn : `宝可梦#${spId}`}${ev.graphicsId & 0x2000 ? '✨' : ''}`;
                        } else if (ev.graphicsId >= 500 && ev.graphicsId < 516) {
                          roleCn = `★ 原创角色 #${ev.graphicsId - 500 + 1}`;
                        } else {
                          const gfxConst = manifest.constants.objectGfx.find((g) => g.id === ev.graphicsId);
                          roleCn = gfxConst
                            ? getObjGfxCnLabel(gfxConst.id, gfxConst.name).replace(/^#\d+\s+/, '')
                            : `外观#${ev.graphicsId}`;
                        }
                        return (
                          <button
                            key={idx}
                            className="map-tree-btn"
                            onClick={() => setSelectedEvent({ kind: 'npc', index: idx })}
                          >
                            <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                              NPC #{idx + 1} · {roleCn}
                            </span>
                            <span className="badge">
                              ({ev.x},{ev.y})
                            </span>
                          </button>
                        );
                      })}
                      {activeMap.coordEvents.length > 0 && (
                        <>
                          <div style={{ fontSize: 11.5, color: '#38bdf8', padding: '6px 4px 2px', fontWeight: 600 }}>
                            🎯 踩点自动触发剧情 ({activeMap.coordEvents.length})
                          </div>
                          {activeMap.coordEvents.map((ce, idx) => (
                            <button
                              key={`coord-${idx}`}
                              className="map-tree-btn"
                              onClick={() => setSelectedEvent({ kind: 'coord', index: idx })}
                            >
                              <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                                踩点 #{idx + 1} · {ce.scriptSymbol || ce.varSymbol || `Var 0x${ce.triggerVar.toString(16)}`}
                              </span>
                              <span className="badge">
                                ({ce.x},{ce.y})
                              </span>
                            </button>
                          ))}
                        </>
                      )}
                    </div>
                  )}
                </div>
              )}
            </div>
          )}
        </aside>
      </div>

      {/* ==================== MODALS & TOAST ==================== */}
      {showImportModal && (
        <TileImportModal
          engine={engine}
          manifest={manifest}
          currentMap={activeMap}
          selectedMetatileId={selectedMetatileId}
          onApplyMapMutation={applyAtomicMutation}
          onNotify={notify}
          onClose={() => setShowImportModal(false)}
        />
      )}

      {showRomManagerModal && (
        <div
          className="modal-overlay"
          onClick={() => {
            if (!isDownloadingRom) setShowRomManagerModal(false);
          }}
        >
          <div
            className="modal-window"
            style={{ width: 'min(520px, 100%)' }}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="panel-head" style={{ height: 44, padding: '0 14px' }}>
              <span
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 8,
                  color: 'var(--text-primary)',
                  fontSize: 13.5,
                }}
              >
                <ShieldCheck size={16} color="var(--accent-jade-bright)" />
                原版底座 ROM 恢复与下载管理
              </span>
              <button
                className="btn btn-sm btn-icon"
                disabled={isDownloadingRom}
                onClick={() => setShowRomManagerModal(false)}
                aria-label="关闭"
              >
                <X size={15} />
              </button>
            </div>

            <div
              className="panel-body"
              style={{ padding: 14, display: 'flex', flexDirection: 'column', gap: 12 }}
            >
              <div className="card-box">
                <div style={{ fontSize: 12, color: 'var(--text-secondary)' }}>当前正在编辑的 ROM：</div>
                <div style={{ fontWeight: 600, fontSize: 13.5, wordBreak: 'break-all' }}>
                  {romSourceLabel || 'pokeemerald-expansion (RHH 内置原版)'}
                </div>
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                  <span className="badge">游戏代号: {engine.getRomHeaderInfo().code || 'BPEE'}</span>
                  <span className="badge">
                    剩余可写空间: {(engine.getRomHeaderInfo().freeRemainingBytes / 1024 / 1024).toFixed(2)} MB
                  </span>
                </div>
                {!romSourceLabel.includes('RHH 内置原版') && (
                  <div
                    style={{
                      padding: 8,
                      borderRadius: 6,
                      background: 'var(--accent-amber-soft)',
                      border: '1px solid hsla(38, 92%, 56%, 0.45)',
                      color: 'var(--accent-amber)',
                      fontSize: 12,
                    }}
                  >
                    检测到当前加载的是外部本地 ROM；如果是不小心选错或显示异常，点下方绿色按钮即可秒速切回纯净的内置绿宝石 RHH 拓展版原版底座！
                  </div>
                )}
              </div>

              <div className="card-box" style={{ gap: 10 }}>
                <button
                  className="btn btn-primary"
                  id="btn-confirm-restore-base"
                  style={{ height: 42, fontSize: 13.5 }}
                  disabled={isDownloadingRom}
                  onClick={() => void handleRestoreBuiltInBaseRom(false)}
                >
                  <RotateCcw size={16} /> 一键恢复内置绿宝石 RHH 原版底座
                </button>
                <div style={{ fontSize: 11.5, color: 'var(--text-muted)', marginTop: -4 }}>
                  会清空当前误加载的其他 ROM 或未导出修改，直接恢复回干净完整的 518 张丰缘原版地图（若本地已有纯净副本可秒恢复，不耗流量）。
                </div>

                <button
                  className="btn btn-amber"
                  id="btn-modal-download-base"
                  style={{ height: 40, fontSize: 13 }}
                  disabled={isDownloadingRom}
                  onClick={() => void handleDownloadCleanBaseRom()}
                >
                  <Download size={16} /> 下载纯净原版 RHH 底座 (.gba · 32MB) 到本地
                </button>
                <div style={{ fontSize: 11.5, color: 'var(--text-muted)', marginTop: -4 }}>
                  没有原版底座文件？点这里直接把干净未修改的 <code>pokeemerald-rhh-base.gba</code> 保存到手机/电脑，不影响当前画布上的编辑进度。
                </div>

                <label
                  className="btn"
                  style={{ height: 38, fontSize: 13, cursor: 'pointer' }}
                >
                  <FolderOpen size={15} /> 读取手机/电脑本地 .gba 文件...
                  <input
                    type="file"
                    accept=".gba,.zip,application/octet-stream,application/zip"
                    style={{ display: 'none' }}
                    onChange={handleLocalRomFile}
                  />
                </label>

                <button
                  className="btn btn-sm btn-danger"
                  disabled={isDownloadingRom}
                  onClick={() => void handleRestoreBuiltInBaseRom(true)}
                >
                  强制清空全部缓存并从云端重新下载原版底座
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {isDownloadingRom && (
        <div className="modal-overlay" style={{ zIndex: 700 }}>
          <div
            className="modal-window"
            style={{ width: 'min(440px, 100%)', padding: 20, gap: 12 }}
          >
            <div style={{ fontWeight: 600, fontSize: 14 }}>
              正在处理绿宝石 RHH 原版底座 ROM...
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12 }}>
              <span>{bootPhase}</span>
              <span className="mono">{bootPct}%</span>
            </div>
            <div className="progress-track">
              <div className="progress-fill" style={{ width: `${bootPct}%` }} />
            </div>
          </div>
        </div>
      )}

      {scriptEditorNpcIdx !== undefined && (
        <ScriptEditorModal
          map={activeMap}
          npcIndex={scriptEditorNpcIdx}
          speciesList={speciesList}
          itemsList={effectiveItemsList}
          onSaveScript={({ newScriptsInc, npcIndex, newScriptSymbol }) => {
            applyAtomicMutation(
              npcIndex !== null ? `修改 NPC #${npcIndex + 1} 脚本源码` : `修改 ${activeMap.name} 整图脚本`,
              (draft) => {
                draft.scriptsInc = newScriptsInc;
                draft.scriptsDirty = true;
                if (npcIndex !== null && newScriptSymbol && draft.objectEvents[npcIndex]) {
                  draft.objectEvents[npcIndex].scriptSymbol = newScriptSymbol;
                }
              }
            );
            notify('已保存反编译脚本修改（支持撤销，点「源码合体」即可合体编译进 ROM！）');
          }}
          onNotify={notify}
          onClose={() => setScriptEditorNpcIdx(undefined)}
        />
      )}

      {showAddNpcWizard && (
        <AddNpcWizardModal
          engine={engine}
          manifest={manifest}
          map={activeMap}
          speciesList={speciesList}
          itemsList={effectiveItemsList}
          trainersList={effectiveTrainersList}
          onCreateNpc={({ newEvent, appendedScriptSnippet, description, uploadedCustomSheet }) => {
            if (uploadedCustomSheet) {
              engine.applyNpcSpriteSheet(uploadedCustomSheet);
              setSpriteRevision((r) => r + 1);
              void saveWorkingRomToCache(engine.rom, romSourceLabel || 'pokeemerald-rhh.gba');
            }
            const nextIdx = activeMap.objectEvents.length;
            applyAtomicMutation(description, (draft) => {
              draft.objectEvents.push(newEvent);
              const existing = (draft.scriptsInc || '').trimEnd();
              draft.scriptsInc = existing
                ? `${existing}\n\n${appendedScriptSnippet}\n`
                : `${appendedScriptSnippet}\n`;
              draft.scriptsDirty = true;
            });
            setSelectedEvent({ kind: 'npc', index: nextIdx });
            notify(
              `✅ 已创建并放置 NPC #${nextIdx + 1}（联动脚本已自动写入，现在可在右侧直接修改对话或点「实机运行」/「源码合体」！）`
            );
          }}
          onClose={() => setShowAddNpcWizard(false)}
        />
      )}

      {artStudioLaunch && (
        <ArtStudioModal
          engine={engine}
          manifest={manifest}
          speciesList={speciesList}
          initialTab={artStudioLaunch.tab}
          initialNpcGfxId={artStudioLaunch.npcGfxId}
          initialSpeciesId={artStudioLaunch.speciesId}
          onSpritesUpdated={() => {
            setSpriteRevision((r) => r + 1);
            void saveWorkingRomToCache(engine.rom, romSourceLabel || 'pokeemerald-rhh.gba');
          }}
          onNotify={notify}
          onClose={() => setArtStudioLaunch(null)}
        />
      )}

      {showItemWorkshopModal && (
        <ItemWorkshopModal
          engine={engine}
          manifest={manifest}
          itemsCatalog={itemsCatalog}
          speciesList={speciesList}
          itemConfigFlags={itemConfigFlags}
          onChangeItemConfigFlags={setItemConfigFlags}
          onItemsUpdated={() => {
            setItemRevision((r) => r + 1);
            void saveWorkingRomToCache(engine.rom, romSourceLabel || 'pokeemerald-rhh.gba');
          }}
          onOpenSourceIde={(filePath, searchQuery) => {
            setShowItemWorkshopModal(false);
            setSourceIdeLaunch({ filePath, searchQuery });
          }}
          onNotify={notify}
          onClose={() => setShowItemWorkshopModal(false)}
        />
      )}

      {showTrainerWorkshopModal && trainersCatalog && movesAbilities && (
        <TrainerWorkshopModal
          trainersCatalog={trainersCatalog}
          movesAbilities={movesAbilities}
          speciesList={speciesList}
          itemsList={effectiveItemsList}
          editedTrainers={editedTrainers}
          onSaveTrainer={(tr) => {
            setEditedTrainers((prev) => ({ ...prev, [tr.macro]: tr }));
          }}
          onResetTrainer={(macro) => {
            setEditedTrainers((prev) => {
              const next = { ...prev };
              delete next[macro];
              return next;
            });
          }}
          onOpenSourceIde={(filePath, searchQuery) => {
            setShowTrainerWorkshopModal(false);
            setSourceIdeLaunch({ filePath, searchQuery });
          }}
          onNotify={notify}
          onClose={() => setShowTrainerWorkshopModal(false)}
        />
      )}

      {showSosWorkshopModal && (
        <SosChainWorkshopModal
          config={sosConfig}
          baseConfig={sosBaseConfig}
          romSupportsLivePatch={engine.findSosConfigOffset() >= 0}
          romPatchOffset={engine.findSosConfigOffset()}
          shinyCharmExtraRolls={itemConfigFlags.I_SHINY_CHARM_ADDITIONAL_ROLLS ?? 2}
          onSaveConfig={(next, opts) => {
            const clean = sanitizeSosConfig(next);
            const wroteRom = engine.writeSosConfigToRom(clean);
            const dirty = !sosConfigsEqual(clean, sosBaseConfig);
            setSosConfig(clean);
            setSosConfigDirty(dirty);
            setShowSosWorkshopModal(false);
            if (wroteRom) {
              notify(
                '⚡ 日月 SOS 连锁配置已直接写入当前 ROM（68 字节）！可立即开模拟器测试，推送源码时也会同步写入反编译！'
              );
            } else {
              notify(
                '💾 日月 SOS 连锁配置已保存（含全局备份）！请先点「源码合体」编译/载入新版 ROM 即可实机生效并支持热写！'
              );
            }
            if (opts?.launchEmulator) {
              void handleLaunchEmulator();
            } else if (opts?.openDecompSync) {
              openDecompSyncModal({ sosConfigDirty: dirty });
            }
          }}
          onOpenSourceIde={(filePath, searchQuery) => {
            setShowSosWorkshopModal(false);
            setSourceIdeLaunch({ filePath, searchQuery });
          }}
          onNotify={notify}
          onClose={() => setShowSosWorkshopModal(false)}
        />
      )}

      {showUiThemeWorkshopModal && uiDefaults && (
        <UiThemeWorkshopModal
          uiDefaults={uiDefaults}
          uiTheme={uiTheme}
          uiThemeDirty={uiThemeDirty}
          chineseFontEnabled={Boolean(manifest.chineseFontEnabled ?? true)}
          onSaveUiTheme={(next) => {
            setUiTheme(next);
            setUiThemeDirty(true);
          }}
          onResetUiTheme={() => {
            setUiTheme({
              swshIconMenu: false,
              dialogueStyle: 0,
              defaultFrame: 0,
            });
            setUiThemeDirty(true);
          }}
          onOpenSourceIde={(filePath, searchQuery) => {
            setShowUiThemeWorkshopModal(false);
            setSourceIdeLaunch({ filePath, searchQuery });
          }}
          onNotify={notify}
          onClose={() => setShowUiThemeWorkshopModal(false)}
        />
      )}

      {showSpeciesMoveModal && speciesData && movesAbilities && (
        <SpeciesMoveWorkshopModal
          speciesList={speciesList}
          speciesData={speciesData}
          movesAbilities={movesAbilities}
          itemsList={effectiveItemsList}
          starters={starters}
          startersDirty={startersDirty}
          editedSpecies={editedSpecies}
          editedMoves={editedMoves}
          onSaveStarters={(next) => {
            setStarters(next);
            const base = getBaseStarters(manifest);
            setStartersDirty(
              next[0] !== base[0] || next[1] !== base[1] || next[2] !== base[2]
            );
          }}
          onSaveSpeciesEdit={(edit) => {
            setEditedSpecies((prev) => ({ ...prev, [edit.speciesMacro]: edit }));
          }}
          onResetSpeciesEdit={(speciesMacro) => {
            setEditedSpecies((prev) => {
              const next = { ...prev };
              delete next[speciesMacro];
              return next;
            });
          }}
          onSaveMoveEdit={(edit) => {
            setEditedMoves((prev) => ({ ...prev, [edit.moveMacro]: edit }));
          }}
          onResetMoveEdit={(moveMacro) => {
            setEditedMoves((prev) => {
              const next = { ...prev };
              delete next[moveMacro];
              return next;
            });
          }}
          onOpenSourceIde={(filePath, searchQuery) => {
            setShowSpeciesMoveModal(false);
            setSourceIdeLaunch({ filePath, searchQuery });
          }}
          onNotify={notify}
          onClose={() => setShowSpeciesMoveModal(false)}
        />
      )}

      {portraitWorkshopLaunch && (
        <DialoguePortraitWorkshopModal
          manifest={manifest}
          activeMap={activeMap}
          engine={engine}
          initialTargetNpc={portraitWorkshopLaunch.targetNpc ?? null}
          uiDefaults={uiDefaults}
          uiTheme={uiTheme}
          portraits={dialoguePortraits}
          onSavePortrait={(entry) => {
            setDialoguePortraits((prev) => ({ ...prev, [entry.slotId]: entry }));
            setDeletedPortraitSlotIds((prev) => prev.filter((id) => id !== entry.slotId));
          }}
          onDeletePortrait={(slotId) => {
            setDialoguePortraits((prev) => {
              const next = { ...prev };
              delete next[slotId];
              return next;
            });
            setDeletedPortraitSlotIds((prev) => (prev.includes(slotId) ? prev : [...prev, slotId]));
          }}
          onOpenSourceIde={(filePath, searchQuery) => {
            setPortraitWorkshopLaunch(null);
            setSourceIdeLaunch({ filePath, searchQuery });
          }}
          onNotify={notify}
          onClose={() => setPortraitWorkshopLaunch(null)}
        />
      )}

      {worldToolsSnapshot && martsCatalog && flagsCatalog && (
        <WorldToolsModal
          engine={engine}
          manifest={manifest}
          activeMap={activeMap}
          modifiedMaps={worldToolsSnapshot.modifiedMaps}
          decompScripts={worldToolsSnapshot.decompScripts}
          itemConfigFlags={itemConfigFlags}
          speciesList={speciesList}
          itemsList={effectiveItemsList}
          martsCatalog={martsCatalog}
          flagsCatalog={flagsCatalog}
          editedMarts={editedMarts}
          selectedNpcIndex={selectedEvent?.kind === 'npc' ? selectedEvent.index : null}
          dialoguePortraits={dialoguePortraits}
          onOpenPortraitWorkshop={() => {
            setWorldToolsSnapshot(null);
            setPortraitWorkshopLaunch({});
          }}
          onPlaceCoordTriggerOnActiveMap={({
            scriptSnippet,
            scriptLabel,
            x,
            y,
            varSymbol,
            triggerVar,
            triggerValue,
            description,
          }) => {
            const nextCoordIdx = activeMap.coordEvents.length;
            applyAtomicMutation(description, (draft) => {
              const existing = (draft.scriptsInc || '').trimEnd();
              draft.scriptsInc = existing
                ? `${existing}\n\n${scriptSnippet}\n`
                : `${scriptSnippet}\n`;
              draft.scriptsDirty = true;
              draft.coordEvents.push({
                x: Math.max(0, Math.min(draft.width - 1, x)),
                y: Math.max(0, Math.min(draft.height - 1, y)),
                elevation: 0,
                triggerVar,
                triggerValue,
                scriptPtr: 0,
                origIndex: -1,
                varSymbol,
                scriptSymbol: scriptLabel,
              });
            });
            setLayer('events');
            setSelectedEvent({ kind: 'coord', index: nextCoordIdx });
            setWorldToolsSnapshot((prev) =>
              prev ? { ...prev, modifiedMaps: new Map(modifiedMapsRef.current) } : prev
            );
          }}
          onSpawnNpcWithScriptOnActiveMap={({
            scriptSnippet,
            scriptLabel,
            x,
            y,
            graphicsId,
            flagSymbol,
            description,
          }) => {
            const nextNpcIdx = activeMap.objectEvents.length;
            applyAtomicMutation(description, (draft) => {
              const existing = (draft.scriptsInc || '').trimEnd();
              draft.scriptsInc = existing
                ? `${existing}\n\n${scriptSnippet}\n`
                : `${scriptSnippet}\n`;
              draft.scriptsDirty = true;
              const maxLocalId = draft.objectEvents.reduce(
                (mx, ev) => (ev.localId > mx ? ev.localId : mx),
                0
              );
              const matchedFlag = flagSymbol
                ? flagsCatalog.unusedFlags.find((f) => f.name === flagSymbol)
                : undefined;
              draft.objectEvents.push({
                localId: maxLocalId + 1,
                graphicsId,
                kind: 0,
                x: Math.max(0, Math.min(draft.width - 1, x)),
                y: Math.max(0, Math.min(draft.height - 1, y)),
                elevation: 3,
                movementType: 8, // MOVEMENT_TYPE_FACE_DOWN
                movementRangeX: 0,
                movementRangeY: 0,
                trainerType: 0,
                trainerRangeOrBerryId: 0,
                scriptPtr: 0,
                flagId: matchedFlag ? matchedFlag.id : 0,
                origIndex: -1,
                scriptSymbol: scriptLabel,
                flagSymbol: flagSymbol || undefined,
              });
            });
            setLayer('events');
            setSelectedEvent({ kind: 'npc', index: nextNpcIdx });
            setWorldToolsSnapshot((prev) =>
              prev ? { ...prev, modifiedMaps: new Map(modifiedMapsRef.current) } : prev
            );
          }}
          onBindScriptToMapNpc={({
            scriptSnippet,
            scriptLabel,
            npcIndex,
            npcFlagToSet,
            description,
          }) => {
            applyAtomicMutation(description, (draft) => {
              const existing = (draft.scriptsInc || '').trimEnd();
              draft.scriptsInc = existing
                ? `${existing}\n\n${scriptSnippet}\n`
                : `${scriptSnippet}\n`;
              draft.scriptsDirty = true;
              if (draft.objectEvents[npcIndex]) {
                draft.objectEvents[npcIndex].scriptSymbol = scriptLabel;
                if (npcFlagToSet) {
                  draft.objectEvents[npcIndex].flagSymbol = npcFlagToSet;
                  const matchedFlag = flagsCatalog.unusedFlags.find(
                    (f) => f.name === npcFlagToSet
                  );
                  if (matchedFlag) {
                    draft.objectEvents[npcIndex].flagId = matchedFlag.id;
                  }
                }
              }
            });
            setLayer('events');
            setSelectedEvent({ kind: 'npc', index: npcIndex });
            setWorldToolsSnapshot((prev) =>
              prev ? { ...prev, modifiedMaps: new Map(modifiedMapsRef.current) } : prev
            );
          }}
          onAppendScriptToActiveMap={({
            scriptSnippet,
            scriptLabel,
            bindToSelectedNpc,
            npcFlagToSet,
            description,
          }) => {
            applyAtomicMutation(description, (draft) => {
              const existing = (draft.scriptsInc || '').trimEnd();
              draft.scriptsInc = existing
                ? `${existing}\n\n${scriptSnippet}\n`
                : `${scriptSnippet}\n`;
              draft.scriptsDirty = true;
              if (
                bindToSelectedNpc &&
                selectedEvent?.kind === 'npc' &&
                draft.objectEvents[selectedEvent.index]
              ) {
                draft.objectEvents[selectedEvent.index].scriptSymbol = scriptLabel;
                if (npcFlagToSet) {
                  draft.objectEvents[selectedEvent.index].flagSymbol = npcFlagToSet;
                  const matchedFlag = flagsCatalog.unusedFlags.find(
                    (f) => f.name === npcFlagToSet
                  );
                  if (matchedFlag) {
                    draft.objectEvents[selectedEvent.index].flagId = matchedFlag.id;
                  }
                }
              }
            });
            setWorldToolsSnapshot((prev) =>
              prev ? { ...prev, modifiedMaps: new Map(modifiedMapsRef.current) } : prev
            );
          }}
          onUpdateActiveMapWarps={(nextWarps, description) => {
            applyAtomicMutation(description, (draft) => {
              draft.warps = nextWarps.map((w) => ({ ...w }));
            });
            setWorldToolsSnapshot((prev) =>
              prev ? { ...prev, modifiedMaps: new Map(modifiedMapsRef.current) } : prev
            );
            notify(`✅ ${description}`);
          }}
          onCreatePairedReturnWarp={handleCreatePairedReturnWarp}
          onUpdateActiveMapConnections={(nextConnections, description) => {
            applyAtomicMutation(description, (draft) => {
              draft.connections = nextConnections.map((c) => ({ ...c }));
            });
            setWorldToolsSnapshot((prev) =>
              prev ? { ...prev, modifiedMaps: new Map(modifiedMapsRef.current) } : prev
            );
            notify(`✅ ${description}`);
          }}
          onSaveMart={(mart) => {
            const key = `${mart.mapName}::${mart.label}`;
            setEditedMarts((prev) => ({ ...prev, [key]: mart }));
          }}
          onResetMart={(key) => {
            setEditedMarts((prev) => {
              const next = { ...prev };
              delete next[key];
              return next;
            });
          }}
          onJumpToMap={(group, num) => {
            selectMap(group, num);
            setWorldToolsSnapshot(null);
          }}
          onOpenSourceIde={(filePath, searchQuery) => {
            setWorldToolsSnapshot(null);
            setSourceIdeLaunch({ filePath, searchQuery });
          }}
          onNotify={notify}
          onClose={() => setWorldToolsSnapshot(null)}
        />
      )}

      {showGlobalBackupModal && (
        <GlobalBackupModal
          romSourceLabel={romSourceLabel}
          activeMapLabel={activeMap.label}
          currentSummary={currentBackupSummary}
          onCreateManualBackup={handleCreateManualBackup}
          onBuildCurrentExportSnapshot={(name) => {
            const snap = buildCurrentBackupSnapshot(name, 'manual');
            if (!snap) throw new Error('引擎尚未就绪，无法打包导出');
            return snap;
          }}
          onRestoreLocalBackup={handleRestoreLocalBackup}
          onHotLoadCompiledBuild={async ({ romBytes, manifest: newMf, decompScripts, label }) => {
            await mountRomBuffer(romBytes, label, true, newMf, decompScripts);
          }}
          onBackupsChanged={setBackupCount}
          onOpenDecompSync={openDecompSyncModal}
          onNotify={notify}
          onClose={() => setShowGlobalBackupModal(false)}
        />
      )}

      {sourceIdeLaunch && (
        <SourceCodeIdeModal
          initialFilePath={sourceIdeLaunch.filePath}
          initialSearchQuery={sourceIdeLaunch.searchQuery}
          onOpenDecompSync={openDecompSyncModal}
          onNotify={notify}
          onClose={() => setSourceIdeLaunch(null)}
        />
      )}

      {showDecompSyncModal && (
        <DecompSyncModal
          configFlags={configFlags}
          onChangeConfigFlags={setConfigFlags}
          customFiles={customFiles}
          onChangeCustomFiles={setCustomFiles}
          summary={decompSummary}
          onOpenSourceIde={() => setSourceIdeLaunch({})}
          onBeforePushToCloud={async () => {
            await createAutoProtectBackup('推送源码合体云编译前');
          }}
          buildPatch={() => {
            const touched: EditableMapState[] = [];
            for (const key of sessionTouchedMapKeysRef.current) {
              const m = modifiedMapsRef.current.get(key);
              if (m) touched.push(m);
            }
            const portraitPatchList: DialoguePortraitEntry[] = Object.values(dialoguePortraits);
            for (const deletedId of deletedPortraitSlotIds) {
              if (!dialoguePortraits[deletedId]) {
                portraitPatchList.push({
                  slotId: deletedId,
                  enabled: false,
                  speakerName: '',
                  boundGraphicsId: null,
                  side: 'left',
                  hFlip: false,
                  yOffset: 0,
                  hasPortrait: false,
                });
              }
            }
            return buildUnifiedStudioPatch({
              mapsToExport: touched,
              manifest,
              speciesList,
              builtInScripts: builtInScriptsRef.current,
              configFlags,
              itemConfigFlags,
              customFiles,
              editedNpcSprites: Array.from(engine.editedNpcSprites.values()),
              editedPokemonSprites: Array.from(engine.editedPokemonSprites.values()),
              editedItems: Array.from(engine.editedItems.values()),
              editedTrainers: Object.values(editedTrainers),
              uiTheme: uiThemeDirty ? uiTheme : undefined,
              starters: startersDirty ? starters : undefined,
              speciesEdits: Object.values(editedSpecies),
              moveEdits: Object.values(editedMoves),
              marts: Object.values(editedMarts),
              dialoguePortraits: portraitPatchList.length > 0 ? portraitPatchList : undefined,
              sosConfig: sosConfigDirty ? sosConfig : undefined,
              monIconPalettes: engine.readMonIconPalettes(),
            });
          }}
          onHotLoadCompiledBuild={async ({ romBytes, manifest: newMf, decompScripts, label }) => {
            await mountRomBuffer(romBytes, label, true, newMf, decompScripts);
          }}
          onTokenConfiguredChange={setHasGhToken}
          onNotify={notify}
          onClose={() => setShowDecompSyncModal(false)}
        />
      )}

      {globalSearchSnapshot && (
        <GlobalSearchModal
          manifest={manifest}
          activeMapKey={activeMap.key}
          modifiedMaps={globalSearchSnapshot.modifiedMaps}
          decompScripts={globalSearchSnapshot.decompScripts}
          speciesList={speciesList}
          itemsList={effectiveItemsList}
          trainersCatalog={trainersCatalog}
          onJumpToMap={(group, num, opts) => {
            selectMap(group, num);
            if (opts && typeof opts.selectNpcIndex === 'number' && opts.selectNpcIndex >= 0) {
              setLayer('events');
              setSelectedEvent({ kind: 'npc', index: opts.selectNpcIndex });
            }
            setGlobalSearchSnapshot(null);
          }}
          onUpdateMapDialogue={handleUpdateMapDialogue}
          onBatchUpdateMapDialogues={handleBatchUpdateMapDialogues}
          onOpenSourceIde={(filePath, searchQuery) => {
            setGlobalSearchSnapshot(null);
            setSourceIdeLaunch({ filePath, searchQuery });
          }}
          onOpenWorkshop={(kind) => {
            setGlobalSearchSnapshot(null);
            if (kind === 'species') {
              if (!speciesData || !movesAbilities) {
                notify('精灵与招式数据库仍在加载中，请稍候 1 秒再试~');
                return;
              }
              setShowSpeciesMoveModal(true);
            } else if (kind === 'items') {
              setShowItemWorkshopModal(true);
            } else if (kind === 'trainers') {
              if (!trainersCatalog || !movesAbilities) {
                notify('训练家数据库仍在加载中，请稍候 1 秒再试~');
                return;
              }
              setShowTrainerWorkshopModal(true);
            }
          }}
          onNotify={notify}
          onClose={() => setGlobalSearchSnapshot(null)}
        />
      )}

      {showCreateMapModal && (
        <CreateMapModal
          engine={engine}
          manifest={manifest}
          activeMap={activeMap}
          existingMapNames={manifest.groups.flatMap((g) => g.maps.map((m) => m.name))}
          existingMapIds={manifest.groups.flatMap((g) => g.maps.map((m) => m.id))}
          onCreateMap={handleCreateMap}
          onClose={() => setShowCreateMapModal(false)}
        />
      )}

      {emulatorRomBytes && (
        <EmulatorModal
          patchedRomBytes={emulatorRomBytes}
          activeMapLabel={activeMap.label}
          activeMapGroup={activeMap.group}
          activeMapNum={activeMap.num}
          debugFlags={{
            DEBUG_OVERWORLD_MENU: configFlags.DEBUG_OVERWORLD_MENU ?? true,
            DEBUG_BATTLE_MENU: configFlags.DEBUG_BATTLE_MENU ?? true,
            DEBUG_POKEMON_SPRITE_VISUALIZER: configFlags.DEBUG_POKEMON_SPRITE_VISUALIZER ?? true,
          }}
          onToggleDebugFlag={(key, value) => {
            setConfigFlags((prev) => ({ ...prev, [key]: value }));
            notify(
              `${value ? '✅ 已开启' : '🔒 已关闭'} ${key}（点击顶部「源码合体」云编译后生效）`
            );
          }}
          onNotify={notify}
          onClose={() => setEmulatorRomBytes(null)}
        />
      )}

      {toast && <div className="toast-float">{toast}</div>}
    </div>
  );
}

export default App;
