import React, { useEffect, useMemo, useState } from 'react';
import JSZip from 'jszip';
import {
  Upload,
  Search,
  Download,
  FolderOutput,
  Save,
  ChevronLeft,
  FolderOpen,
  AlertTriangle,
  FileArchive,
  CheckSquare,
  Square,
  ShieldCheck,
  ShieldAlert,
  Box,
  X,
  FileText,
  Layers,
  MapPin,
  Copy,
  Check,
} from 'lucide-react';
import {
  DatArchiveEntry,
  GcaArchiveEntry,
  ParsedArchive,
} from '../engine/archiveTypes';
import {
  cloneArchiveWithReplacedEntry,
  parseArchiveAuto,
  rebuildModifiedArchive,
} from '../engine/archiveLoader';
import { buildIdxGcaContent, verifyGcaEntryChecksum } from '../engine/gcaEngine';
import { parsePmdModel } from '../engine/pmdEngine';
import { parseObjModel, parseSmdModel } from '../engine/modelTextParser';
import {
  ParsedScenarioSmd,
  extractScenarioPmdKey,
  resolveScenarioSmdFromFile,
} from '../engine/scenarioSmdEngine';
import { DecodedTgaImage, decodeTga } from '../engine/tgaDecoder';
import {
  Scene3DItem,
  exportRobloxGlbZip,
  exportScenePackageZip,
  extractTextureBasename,
} from '../engine/sceneExporter';
import { Loaded3DAsset, ModelViewer3D, SceneAssetEntry } from './ModelViewer3D';
import { formatBytes, formatHexOffset } from '../engine/re4Formats';
import { generateSampleDatFile, generateSampleGcaFile } from '../engine/sampleGenerator';
import { EntryInspector } from './EntryInspector';
import { findRoomMeta } from '../data/re4VillageMap';
import { Lang, TRANSLATIONS } from '../i18n';

export interface ArchiveStackFrame {
  archive: ParsedArchive;
  parentEntryId?: string;
}

interface ArchiveInspectorViewProps {
  stack: ArchiveStackFrame[];
  onSetStack: React.Dispatch<React.SetStateAction<ArchiveStackFrame[]>>;
  lang: Lang;
  onTriggerOpenFile: () => void;
  errorMsg: string | null;
  onSetError: (msg: string | null) => void;
  externalSearch?: { query: string; nonce: number } | null;
}

function triggerDownload(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}

export const ArchiveInspectorView: React.FC<ArchiveInspectorViewProps> = ({
  stack,
  onSetStack,
  lang,
  onTriggerOpenFile,
  errorMsg,
  onSetError,
  externalSearch,
}) => {
  const t = TRANSLATIONS[lang];
  const currentFrame = stack[stack.length - 1] ?? null;
  const archive = currentFrame?.archive ?? null;

  const [selectedEntryId, setSelectedEntryId] = useState<string | null>(null);
  const [checkedIds, setCheckedIds] = useState<Set<string>>(new Set());
  const [search, setSearch] = useState('');
  const [extFilter, setExtFilter] = useState<string>('ALL');
  const [isDragging, setIsDragging] = useState(false);
  const [busyMessage, setBusyMessage] = useState<string | null>(null);
  const [expanded3D, setExpanded3D] = useState<{
    asset: Loaded3DAsset;
    textures: Map<string, DecodedTgaImage>;
    rawTgaMap?: Map<string, Uint8Array>;
  } | null>(null);
  const [scenarioSmd, setScenarioSmd] = useState<ParsedScenarioSmd | null>(null);
  const [smdLoadError, setSmdLoadError] = useState<string | null>(null);
  const [robloxAlignBanner, setRobloxAlignBanner] = useState<{
    command: string;
    batches: number;
    copied: boolean;
  } | null>(null);

  useEffect(() => {
    if (!archive) {
      setSelectedEntryId(null);
      setCheckedIds(new Set());
      setExtFilter('ALL');
      setSearch('');
      return;
    }
    if (externalSearch?.query) {
      const q = externalSearch.query.trim().toLowerCase();
      const hasRoomPmds = archive.entries.some(
        (entry) =>
          !(entry.kind === 'gca' && entry.isDirectory) &&
          entry.ext.toUpperCase() === 'PMD' &&
          entry.name.toLowerCase().startsWith(`${q}_`)
      );
      setCheckedIds(new Set());
      setScenarioSmd(null);
      setSmdLoadError(null);
      setSearch(hasRoomPmds ? `${q}_` : externalSearch.query);
      setExtFilter(hasRoomPmds ? 'PMD' : 'ALL');
      const match = archive.entries.find((entry) => {
        if (entry.kind === 'gca' && entry.isDirectory) return false;
        const text =
          entry.kind === 'dat'
            ? `${entry.name} ${entry.ext} ${entry.index}`
            : `${entry.normalizedPath} ${entry.ext} ${entry.index}`;
        return text.toLowerCase().includes(hasRoomPmds ? `${q}_` : q);
      });
      if (match) {
        setSelectedEntryId(match.id);
        return;
      }
    }
    setSelectedEntryId((prev) =>
      prev && archive.entries.some((e) => e.id === prev)
        ? prev
        : archive.entries[0]?.id ?? null
    );
  }, [archive, externalSearch]);

  const selectedEntry = useMemo(() => {
    if (!archive || !selectedEntryId) return null;
    return archive.entries.find((e) => e.id === selectedEntryId) ?? null;
  }, [archive, selectedEntryId]);

  const extensionCounts = useMemo(() => {
    if (!archive) return [];
    const map = new Map<string, number>();
    for (const entry of archive.entries) {
      if (entry.kind === 'gca' && entry.isDirectory) continue;
      const ext = entry.ext || 'NONE';
      map.set(ext, (map.get(ext) ?? 0) + 1);
    }
    return Array.from(map.entries()).sort((a, b) => b[1] - a[1]);
  }, [archive]);

  const filteredEntries = useMemo(() => {
    if (!archive) return [];
    const q = search.trim().toLowerCase();
    return archive.entries.filter((entry) => {
      if (entry.kind === 'gca' && entry.isDirectory) return false;
      if (extFilter !== 'ALL' && (entry.ext || 'NONE') !== extFilter) return false;
      if (!q) return true;
      if (entry.kind === 'dat') {
        return (
          entry.name.toLowerCase().includes(q) ||
          entry.ext.toLowerCase().includes(q) ||
          String(entry.index).includes(q)
        );
      }
      return (
        entry.normalizedPath.toLowerCase().includes(q) ||
        entry.ext.toLowerCase().includes(q) ||
        String(entry.index).includes(q)
      );
    });
  }, [archive, search, extFilter]);

  const checked3DEntries = useMemo(() => {
    if (!archive) return [];
    return archive.entries.filter((entry) => {
      if (!checkedIds.has(entry.id)) return false;
      if (entry.kind === 'gca' && entry.isDirectory) return false;
      const ext = entry.ext.toUpperCase();
      return ext === 'PMD' || ext === 'OBJ' || ext === 'SMD';
    });
  }, [archive, checkedIds]);

  const filtered3DEntries = useMemo(() => {
    return filteredEntries.filter((entry) => {
      if (entry.kind === 'gca' && entry.isDirectory) return false;
      const ext = entry.ext.toUpperCase();
      return ext === 'PMD' || ext === 'OBJ' || ext === 'SMD';
    });
  }, [filteredEntries]);

  const detectedRooms = useMemo(() => {
    if (!archive) return [];
    const map = new Map<string, number>();
    for (const entry of archive.entries) {
      if (entry.kind === 'gca' && entry.isDirectory) continue;
      if (entry.ext.toUpperCase() !== 'PMD') continue;
      const key = extractScenarioPmdKey(entry.name);
      if (!key) continue;
      map.set(key.roomPrefix, (map.get(key.roomPrefix) ?? 0) + 1);
    }
    return Array.from(map.entries())
      .sort((a, b) => a[0].localeCompare(b[0]))
      .map(([roomId, count]) => {
        const meta = findRoomMeta(roomId);
        return { roomId, count, meta };
      });
  }, [archive]);

  const activeRoomMatch = useMemo(() => {
    const q = search.trim().toLowerCase();
    const match = q.match(/^(r[0-9a-f]{3})_?$/i);
    return match ? match[1].toLowerCase() : '';
  }, [search]);

  const detectRoomPrefixFromEntries = (entries: Array<DatArchiveEntry | GcaArchiveEntry>): string | null => {
    for (const e of entries) {
      const k = extractScenarioPmdKey(e.name);
      if (k) return k.roomPrefix;
    }
    return null;
  };

  const handleSelectRoomFilter = (roomId: string) => {
    setCheckedIds(new Set());
    setScenarioSmd(null);
    setSmdLoadError(null);
    onSetError(null);
    if (!roomId) {
      setSearch('');
      setExtFilter('ALL');
      return;
    }
    setSearch(`${roomId}_`);
    setExtFilter('PMD');
  };

  const handleLoadScenarioSmdFile = async (
    file: File,
    preferredRoomPrefix?: string | null
  ) => {
    setSmdLoadError(null);
    setBusyMessage(
      lang === 'pt'
        ? `Extraindo posicionamento .SMD de ${file.name}...`
        : `Extracting Scenario .SMD from ${file.name}...`
    );
    try {
      const prefix =
        preferredRoomPrefix ??
        (activeRoomMatch ||
          detectRoomPrefixFromEntries(
            checked3DEntries.length > 0 ? checked3DEntries : filtered3DEntries
          ));
      const res = await resolveScenarioSmdFromFile(file, file.name, prefix);
      if (!res.ok) {
        setSmdLoadError(lang === 'pt' ? res.reasonPt : res.reasonEn);
        return;
      }
      setScenarioSmd(res.smd);
    } catch (err) {
      setSmdLoadError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusyMessage(null);
    }
  };

  const tryAutoResolveSmdInOpenArchive = async (
    roomPrefix: string | null
  ): Promise<ParsedScenarioSmd | null> => {
    if (!archive || !roomPrefix) return null;
    const roomDat = archive.entries.find(
      (e) =>
        !(e.kind === 'gca' && e.isDirectory) &&
        e.ext.toUpperCase() === 'DAT' &&
        e.name.toLowerCase().startsWith(roomPrefix.toLowerCase())
    );
    if (!roomDat) return null;
    const res = await resolveScenarioSmdFromFile(
      roomDat.provider.asBlob(),
      roomDat.name,
      roomPrefix
    );
    return res.ok ? res.smd : null;
  };

  const load3DSceneBundle = async (entriesToLoad: Array<DatArchiveEntry | GcaArchiveEntry>) => {
    if (!archive || entriesToLoad.length === 0) return null;
    const sceneEntries: SceneAssetEntry[] = [];
    const sceneItems: Scene3DItem[] = [];
    const neededTextures = new Set<string>();

    for (let i = 0; i < entriesToLoad.length; i++) {
      const entry = entriesToLoad[i];
      const name = entry.kind === 'dat' ? entry.name : entry.name;
      const ext = entry.ext.toUpperCase();
      setBusyMessage(
        lang === 'pt'
          ? `Decodificando modelo 3D (${i + 1}/${entriesToLoad.length}): ${name}`
          : `Decoding 3D model (${i + 1}/${entriesToLoad.length}): ${name}`
      );
      const bytes = await entry.provider.readAll();

      if (ext === 'PMD') {
        const pmd = parsePmdModel(bytes);
        if (!pmd) continue;
        for (const m of pmd.materials) {
          const base = extractTextureBasename(m.textureName);
          if (base) neededTextures.add(base);
        }
        sceneEntries.push({ id: entry.id, name, asset: { kind: 'pmd', name, pmd } });
        sceneItems.push({ id: entry.id, name, kind: 'pmd', pmd });
      } else if (ext === 'OBJ' || ext === 'SMD') {
        const text = new TextDecoder('utf-8', { fatal: false }).decode(bytes);
        const model = ext === 'OBJ' ? parseObjModel(text) : parseSmdModel(text);
        if (!model) continue;
        for (const grp of model.groups) {
          const base = extractTextureBasename(grp.materialName);
          if (base) neededTextures.add(base);
        }
        sceneEntries.push({ id: entry.id, name, asset: { kind: 'text', name, model } });
        sceneItems.push({ id: entry.id, name, kind: 'text', model });
      }
    }

    if (sceneEntries.length === 0) {
      return null;
    }

    let activeSmd = scenarioSmd;
    if (!activeSmd) {
      const roomPrefix = detectRoomPrefixFromEntries(entriesToLoad);
      activeSmd = await tryAutoResolveSmdInOpenArchive(roomPrefix);
      if (activeSmd) {
        setScenarioSmd(activeSmd);
      }
    }

    const textures = new Map<string, DecodedTgaImage>();
    const rawTgaMap = new Map<string, Uint8Array>();

    if (neededTextures.size > 0) {
      const tgaCandidates = archive.entries.filter((cand) => {
        if (cand.kind === 'gca' && cand.isDirectory) return false;
        if (cand.ext.toUpperCase() !== 'TGA') return false;
        const candName = (cand.kind === 'dat' ? cand.name : cand.name).toLowerCase();
        return neededTextures.has(candName);
      });

      for (let i = 0; i < tgaCandidates.length; i++) {
        const cand = tgaCandidates[i];
        const candName = (cand.kind === 'dat' ? cand.name : cand.name).toLowerCase();
        if (textures.has(candName)) continue;
        setBusyMessage(
          lang === 'pt'
            ? `Carregando textura (${i + 1}/${tgaCandidates.length}): ${candName}`
            : `Loading texture (${i + 1}/${tgaCandidates.length}): ${candName}`
        );
        const tgaBytes = await cand.provider.readAll();
        const decoded = decodeTga(tgaBytes);
        if (decoded) {
          textures.set(candName, decoded);
          rawTgaMap.set(candName, tgaBytes);
        }
      }
    }

    return { sceneEntries, sceneItems, textures, rawTgaMap, activeSmd };
  };

  const handlePreviewSelected3D = async (entriesToLoad: Array<DatArchiveEntry | GcaArchiveEntry>) => {
    if (!archive || entriesToLoad.length === 0) return;
    onSetError(null);
    setSmdLoadError(null);
    try {
      const bundle = await load3DSceneBundle(entriesToLoad);
      if (!bundle) {
        onSetError(
          lang === 'pt'
            ? 'Nenhum dos arquivos selecionados pôde ser decodificado como malha 3D válida.'
            : 'None of the selected files could be decoded as valid 3D meshes.'
        );
        return;
      }

      const baseLabel = archive.filename.replace(/\.[^.]+$/, '');
      const asset: Loaded3DAsset =
        bundle.sceneEntries.length === 1
          ? bundle.sceneEntries[0].asset
          : {
              kind: 'scene',
              name: `${baseLabel}_scene_${bundle.sceneEntries.length}objs`,
              items: bundle.sceneEntries,
            };

      setExpanded3D({
        asset,
        textures: bundle.textures,
        rawTgaMap: bundle.rawTgaMap,
      });
    } finally {
      setBusyMessage(null);
    }
  };

  const handleExportSceneZip = async (entriesToExport: Array<DatArchiveEntry | GcaArchiveEntry>) => {
    if (!archive || entriesToExport.length === 0) return;
    onSetError(null);
    try {
      const bundle = await load3DSceneBundle(entriesToExport);
      if (!bundle) {
        onSetError(
          lang === 'pt'
            ? 'Nenhuma malha 3D válida encontrada para exportar.'
            : 'No valid 3D meshes found to export.'
        );
        return;
      }

      const zipBlob = await exportScenePackageZip(
        bundle.sceneItems,
        bundle.textures,
        bundle.rawTgaMap,
        (msg) => setBusyMessage(msg),
        bundle.activeSmd
      );
      const baseLabel = archive.filename.replace(/\.[^.]+$/, '');
      triggerDownload(zipBlob, `${baseLabel}_3d_${bundle.sceneItems.length}objs.zip`);
    } finally {
      setBusyMessage(null);
    }
  };

  const handleExportRobloxZip = async (entriesToExport: Array<DatArchiveEntry | GcaArchiveEntry>) => {
    if (!archive || entriesToExport.length === 0) return;
    onSetError(null);
    try {
      const bundle = await load3DSceneBundle(entriesToExport);
      if (!bundle) {
        onSetError(
          lang === 'pt'
            ? 'Nenhuma malha 3D válida encontrada para exportar.'
            : 'No valid 3D meshes found to export.'
        );
        return;
      }

      const roomPrefix =
        activeRoomMatch ||
        detectRoomPrefixFromEntries(entriesToExport) ||
        archive.filename.replace(/\.[^.]+$/, '');
      const { blob, batchCount, alignCommand } = await exportRobloxGlbZip(
        bundle.sceneItems,
        bundle.textures,
        (msg) => setBusyMessage(msg),
        bundle.activeSmd,
        { roomLabel: roomPrefix, scaleToStuds: true }
      );
      triggerDownload(blob, `${roomPrefix}_roblox_glb_lotes.zip`);
      setRobloxAlignBanner({ command: alignCommand, batches: batchCount, copied: false });
    } finally {
      setBusyMessage(null);
    }
  };

  const openBlobOrFile = async (blob: Blob, filename: string) => {
    onSetError(null);
    setScenarioSmd(null);
    setSmdLoadError(null);
    setBusyMessage(lang === 'pt' ? `Analisando ${filename}...` : `Parsing ${filename}...`);
    try {
      const res = await parseArchiveAuto(blob, filename);
      if (!res.ok) {
        onSetError(lang === 'pt' ? res.reasonPt : res.reasonEn);
        setBusyMessage(null);
        return;
      }
      onSetStack([{ archive: res.archive }]);
      setSelectedEntryId(res.archive.entries[0]?.id ?? null);
      setCheckedIds(new Set());
      setExtFilter('ALL');
      setSearch('');
    } catch (err) {
      onSetError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusyMessage(null);
    }
  };

  const handleDrop = async (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(false);
    const file = e.dataTransfer.files?.[0];
    if (file) {
      await openBlobOrFile(file, file.name);
    }
  };

  const handleLoadSample = async (type: 'gca' | 'dat') => {
    setBusyMessage(lang === 'pt' ? 'Gerando amostra binária...' : 'Generating binary sample...');
    const sample = type === 'gca' ? await generateSampleGcaFile() : await generateSampleDatFile();
    await openBlobOrFile(sample.blob, sample.filename);
  };

  const handleOpenNested = async (entry: DatArchiveEntry | GcaArchiveEntry) => {
    const name = entry.kind === 'dat' ? entry.name : entry.name;
    setBusyMessage(lang === 'pt' ? `Abrindo ${name}...` : `Opening ${name}...`);
    onSetError(null);
    try {
      const res = await parseArchiveAuto(entry.provider.asBlob(), name);
      if (!res.ok) {
        onSetError(lang === 'pt' ? res.reasonPt : res.reasonEn);
        setBusyMessage(null);
        return;
      }
      onSetStack((prev) => [...prev, { archive: res.archive, parentEntryId: entry.id }]);
      setSelectedEntryId(res.archive.entries[0]?.id ?? null);
      setCheckedIds(new Set());
      setExtFilter('ALL');
      setSearch('');
    } finally {
      setBusyMessage(null);
    }
  };

  const handlePopStack = (targetIndex: number) => {
    if (targetIndex < 0 || targetIndex >= stack.length - 1) return;
    onSetStack((prev) => prev.slice(0, targetIndex + 1));
    const target = stack[targetIndex];
    setSelectedEntryId(target.archive.entries[0]?.id ?? null);
    setCheckedIds(new Set());
    setExtFilter('ALL');
    setSearch('');
  };

  const handleExtractSingle = (entry: DatArchiveEntry | GcaArchiveEntry) => {
    const filename = entry.kind === 'dat' ? entry.name : entry.name;
    triggerDownload(entry.provider.asBlob(), filename);
  };

  const handleReplaceEntry = async (entry: DatArchiveEntry | GcaArchiveEntry, file: File) => {
    if (!archive) return;
    const buf = new Uint8Array(await file.arrayBuffer());
    const updated = cloneArchiveWithReplacedEntry(archive, entry.id, buf, file.name);
    onSetStack((prev) => {
      const copy = [...prev];
      copy[copy.length - 1] = { ...copy[copy.length - 1], archive: updated };
      return copy;
    });
  };

  const handleUpdateCrcStatus = (entryId: string, status: 'valid' | 'mismatch') => {
    if (!archive || archive.format !== 'gca') return;
    const updated: ParsedArchive = {
      ...archive,
      entries: archive.entries.map((e) =>
        e.id === entryId ? { ...e, checksumStatus: status } : e
      ),
    };
    onSetStack((prev) => {
      const copy = [...prev];
      copy[copy.length - 1] = { ...copy[copy.length - 1], archive: updated };
      return copy;
    });
  };

  const handleVerifyAllCrc = async () => {
    if (!archive || archive.format !== 'gca') return;
    const nonDir = archive.entries.filter((e) => !e.isDirectory);
    const results = new Map<string, 'valid' | 'mismatch'>();
    for (let i = 0; i < nonDir.length; i++) {
      const entry = nonDir[i];
      setBusyMessage(
        lang === 'pt'
          ? `Verificando CRC32 (${i + 1}/${nonDir.length}): ${entry.name}`
          : `Verifying CRC32 (${i + 1}/${nonDir.length}): ${entry.name}`
      );
      const ok = await verifyGcaEntryChecksum(entry);
      results.set(entry.id, ok ? 'valid' : 'mismatch');
    }
    const updated: ParsedArchive = {
      ...archive,
      entries: archive.entries.map((e) =>
        results.has(e.id) ? { ...e, checksumStatus: results.get(e.id) } : e
      ),
    };
    onSetStack((prev) => {
      const copy = [...prev];
      copy[copy.length - 1] = { ...copy[copy.length - 1], archive: updated };
      return copy;
    });
    setBusyMessage(null);
  };

  const handleExtractZip = async (onlySelected: boolean) => {
    if (!archive) return;
    const list = onlySelected
      ? archive.entries.filter((e) => checkedIds.has(e.id) && !(e.kind === 'gca' && e.isDirectory))
      : archive.entries.filter((e) => !(e.kind === 'gca' && e.isDirectory));

    if (list.length === 0) return;

    const totalBytes = list.reduce(
      (acc, e) => acc + (e.kind === 'dat' ? e.size : e.datasize),
      0
    );
    if (totalBytes > 750 * 1024 * 1024) {
      onSetError(
        lang === 'pt'
          ? 'Seleção excede 750 MB para compactação ZIP em memória. Use "Extrair para Pasta (Disco)" ou extraia arquivos/pastas em lotes menores.'
          : 'Selection exceeds 750 MB for in-memory ZIP packaging. Use "Extract to Disk Folder" or extract in smaller batches.'
      );
      return;
    }

    const zip = new JSZip();
    const baseFolderName = archive.filename.replace(/\.dat$/i, '');

    for (let i = 0; i < list.length; i++) {
      const entry = list[i];
      const entryName = entry.kind === 'dat' ? `${baseFolderName}/${entry.name}` : entry.normalizedPath;
      setBusyMessage(
        lang === 'pt'
          ? `Extraindo (${i + 1}/${list.length}): ${entryName}`
          : `Extracting (${i + 1}/${list.length}): ${entryName}`
      );
      const bytes = await entry.provider.readAll();
      zip.file(entryName, bytes);
    }

    setBusyMessage(lang === 'pt' ? 'Gerando arquivo .ZIP...' : 'Compressing .ZIP archive...');
    const zipBlob = await zip.generateAsync({ type: 'blob' });
    triggerDownload(zipBlob, `${baseFolderName}_extracted.zip`);
    setBusyMessage(null);
  };

  const handleExtractToDiskFolder = async () => {
    if (!archive) return;
    const picker = (window as unknown as { showDirectoryPicker?: () => Promise<FileSystemDirectoryHandle> }).showDirectoryPicker;
    if (!picker) {
      onSetError(
        lang === 'pt'
          ? 'Seu navegador/ambiente não permite acesso direto a pastas locais neste frame. Use "Extrair Tudo (.ZIP)".'
          : 'Direct disk folder access is unavailable in this browser frame. Use "Extract All (.ZIP)".'
      );
      return;
    }

    try {
      const rootDir = await picker();
      const baseFolderName = archive.filename.replace(/\.dat$/i, '');
      const targetRoot =
        archive.format === 'dat'
          ? await rootDir.getDirectoryHandle(baseFolderName, { create: true })
          : rootDir;

      const list = archive.entries.filter((e) => !(e.kind === 'gca' && e.isDirectory));
      for (let i = 0; i < list.length; i++) {
        const entry = list[i];
        const relPath = entry.kind === 'dat' ? entry.name : entry.normalizedPath;
        setBusyMessage(
          lang === 'pt'
            ? `Gravando no disco (${i + 1}/${list.length}): ${relPath}`
            : `Writing to disk (${i + 1}/${list.length}): ${relPath}`
        );

        const parts = relPath.split('/').filter(Boolean);
        let dirHandle = targetRoot;
        for (let p = 0; p < parts.length - 1; p++) {
          dirHandle = await dirHandle.getDirectoryHandle(parts[p], { create: true });
        }
        const fileHandle = await dirHandle.getFileHandle(parts[parts.length - 1], { create: true });
        const writable = await fileHandle.createWritable();
        await writable.write(entry.provider.asBlob());
        await writable.close();
      }
      setBusyMessage(null);
    } catch (err) {
      setBusyMessage(null);
      if (err instanceof Error && err.name === 'AbortError') return;
      onSetError(
        lang === 'pt'
          ? 'Acesso direto bloqueado pelo sandbox do navegador; usando exportação .ZIP como alternativa.'
          : 'Direct folder write blocked by browser sandbox; falling back to .ZIP export.'
      );
      await handleExtractZip(false);
    }
  };

  const handleSaveModified = async () => {
    if (!archive) return;
    setBusyMessage(
      lang === 'pt'
        ? `Reempacotando ${archive.filename}...`
        : `Repacking ${archive.filename}...`
    );
    const res = await rebuildModifiedArchive(archive, (done, total, currentName) => {
      setBusyMessage(
        lang === 'pt'
          ? `Calculando CRC32 (${done}/${total}): ${currentName}`
          : `Hashing CRC32 (${done}/${total}): ${currentName}`
      );
    });

    // If inside a nested archive, also offer propagating back to parent!
    if (stack.length > 1) {
      const parentIdx = stack.length - 2;
      const parent = stack[parentIdx].archive;
      const parentEntryId = currentFrame?.parentEntryId;
      if (parentEntryId) {
        const rebuiltBytes = new Uint8Array(await res.blob.arrayBuffer());
        const updatedParent = cloneArchiveWithReplacedEntry(parent, parentEntryId, rebuiltBytes);
        onSetStack((prev) => {
          const copy = [...prev];
          copy[parentIdx] = { ...copy[parentIdx], archive: updatedParent };
          copy[copy.length - 1] = {
            ...copy[copy.length - 1],
            archive: { ...archive, dirty: false },
          };
          return copy;
        });
      }
    }

    triggerDownload(res.blob, archive.filename);
    setBusyMessage(null);
  };

  const toggleChecked = (id: string) => {
    setCheckedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const allFilteredChecked =
    filteredEntries.length > 0 && filteredEntries.every((e) => checkedIds.has(e.id));

  const toggleAllFiltered = () => {
    if (allFilteredChecked) {
      setCheckedIds((prev) => {
        const next = new Set(prev);
        for (const e of filteredEntries) next.delete(e.id);
        return next;
      });
    } else {
      setCheckedIds((prev) => {
        const next = new Set(prev);
        for (const e of filteredEntries) next.add(e.id);
        return next;
      });
    }
  };

  if (!archive) {
    return (
      <div
        onDragOver={(e) => {
          e.preventDefault();
          setIsDragging(true);
        }}
        onDragLeave={() => setIsDragging(false)}
        onDrop={handleDrop}
        className="flex-1 flex flex-col items-center justify-center p-8"
      >
        <div
          className={`w-full max-w-3xl border border-dashed rounded-lg p-10 text-center transition-colors ${
            isDragging
              ? 'border-red-500 bg-red-950/15'
              : 'border-[#2A3346] bg-[#12161F]'
          }`}
        >
          <div className="w-12 h-12 mx-auto mb-5 rounded-lg bg-[#1A202C] border border-[#2A3346] flex items-center justify-center text-red-500">
            <FileArchive className="w-6 h-6" />
          </div>
          <h2 className="text-xl font-display font-semibold text-slate-100 text-balance">
            {t.dropTitle}
          </h2>
          <p className="mt-2.5 text-sm text-slate-400 max-w-xl mx-auto leading-relaxed">
            {t.dropSub}
          </p>

          {errorMsg && (
            <div className="mt-5 p-3.5 rounded bg-red-950/40 border border-red-800/60 text-xs text-red-200 flex items-start gap-2.5 text-left max-w-xl mx-auto">
              <AlertTriangle className="w-4 h-4 text-red-400 shrink-0 mt-0.5" />
              <span>{errorMsg}</span>
            </div>
          )}

          {busyMessage && (
            <div className="mt-5 text-xs font-mono-tabular text-amber-300">
              {busyMessage}
            </div>
          )}

          <div className="mt-7 flex flex-wrap items-center justify-center gap-3">
            <button
              type="button"
              onClick={onTriggerOpenFile}
              className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-medium bg-red-600 hover:bg-red-500 text-white rounded-md transition-colors whitespace-nowrap shrink-0"
            >
              <Upload className="w-4 h-4" />
              <span>{t.chooseFile}</span>
            </button>

            <button
              type="button"
              onClick={() => handleLoadSample('gca')}
              className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-medium bg-[#1B2230] hover:bg-[#232C3E] text-slate-200 border border-[#2D3648] rounded-md transition-colors whitespace-nowrap shrink-0"
            >
              <span>{t.loadSampleGca}</span>
            </button>

            <button
              type="button"
              onClick={() => handleLoadSample('dat')}
              className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-medium bg-[#1B2230] hover:bg-[#232C3E] text-slate-200 border border-[#2D3648] rounded-md transition-colors whitespace-nowrap shrink-0"
            >
              <span>{t.loadSampleDat}</span>
            </button>
          </div>

          <div className="mt-8 pt-6 border-t border-[#1E2532] grid grid-cols-1 md:grid-cols-3 gap-4 text-left text-xs text-slate-400">
            <div>
              <div className="font-medium text-slate-200 mb-1">GCA (RE4 2007 PC)</div>
              <div>
                xfile.dat, xscr.dat, st1.dat–st5.dat, ss.dat, ogg.dat (GCAX/GCA3 com CRC32).
              </div>
            </div>
            <div>
              <div className="font-medium text-slate-200 mb-1">DAT Little Endian</div>
              <div>
                Salas rXXX.dat (PC 2007 / PS2) com alinhamento de 32 bytes e extensões 3sx.
              </div>
            </div>
            <div>
              <div className="font-medium text-slate-200 mb-1">DAT Big Endian</div>
              <div>
                Detecção automática de cabeçalho GameCube / Wii (0x01000000 threshold).
              </div>
            </div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div
      onDragOver={(e) => {
        e.preventDefault();
        setIsDragging(true);
      }}
      onDragLeave={() => setIsDragging(false)}
      onDrop={handleDrop}
      className="flex-1 flex min-h-0 overflow-hidden relative"
    >
      {isDragging && (
        <div className="absolute inset-0 z-30 bg-[#0B0E14]/85 border-2 border-dashed border-red-500 flex items-center justify-center pointer-events-none">
          <div className="text-base font-display font-semibold text-slate-100">
            {t.dropTitle}
          </div>
        </div>
      )}

      {/* Left Sidebar (260px) */}
      <aside className="w-[260px] shrink-0 border-r border-[#232A38] bg-[#0F131A] flex flex-col overflow-y-auto">
        {/* Stack / Nested Hierarchy */}
        <div className="p-4 border-b border-[#232A38] space-y-2">
          <div className="text-xs font-medium text-slate-400">{t.archiveStack}</div>
          <div className="space-y-1">
            {stack.map((frame, idx) => {
              const isLast = idx === stack.length - 1;
              return (
                <button
                  key={`${frame.archive.filename}-${idx}`}
                  type="button"
                  onClick={() => handlePopStack(idx)}
                  disabled={isLast}
                  className={`w-full flex items-center justify-between px-2.5 py-1.5 text-xs rounded text-left transition-colors ${
                    isLast
                      ? 'bg-[#1A212E] text-slate-100 font-medium'
                      : 'text-slate-400 hover:text-slate-200 hover:bg-[#151A23]'
                  }`}
                >
                  <span className="truncate font-mono-tabular">
                    {idx > 0 ? '↳ ' : ''}
                    {frame.archive.filename}
                  </span>
                  <span className="text-[11px] text-slate-500 ml-2 shrink-0">
                    {frame.archive.format.toUpperCase()}
                  </span>
                </button>
              );
            })}
          </div>
          {stack.length > 1 && (
            <button
              type="button"
              onClick={() => handlePopStack(stack.length - 2)}
              className="w-full inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs text-amber-300 hover:bg-[#151A23] rounded transition-colors"
            >
              <ChevronLeft className="w-3.5 h-3.5" />
              <span>{t.backParent}</span>
            </button>
          )}
        </div>

        {/* Summary Key-Value */}
        <div className="p-4 border-b border-[#232A38] space-y-2.5">
          <div className="flex items-center justify-between text-xs">
            <span className="text-slate-400">{t.summaryFormat}</span>
            <span className="font-mono-tabular text-slate-100 font-medium">
              {archive.format === 'gca' ? 'GCAX / GCA3' : 'RE4 DAT'}
            </span>
          </div>
          <div className="flex items-center justify-between text-xs">
            <span className="text-slate-400">{t.summaryEndian}</span>
            <span className="font-mono-tabular text-slate-200">
              {archive.format === 'gca'
                ? 'Little Endian'
                : archive.endianness === 'little'
                ? 'Little Endian'
                : 'Big Endian'}
            </span>
          </div>
          <div className="flex items-center justify-between text-xs">
            <span className="text-slate-400">{t.summaryEntries}</span>
            <span className="font-mono-tabular text-slate-200">{archive.fileCount}</span>
          </div>
          <div className="flex items-center justify-between text-xs">
            <span className="text-slate-400">{t.summarySize}</span>
            <span className="font-mono-tabular text-slate-200">{formatBytes(archive.filesize)}</span>
          </div>

          {archive.format === 'dat' ? (
            <div className="flex items-center justify-between text-xs">
              <span className="text-slate-400">{t.summaryHeader}</span>
              <span className="font-mono-tabular text-slate-200">
                {formatHexOffset(archive.headerSize, 4)} / 32B
              </span>
            </div>
          ) : (
            <>
              <div className="flex items-center justify-between text-xs">
                <span className="text-slate-400">{t.summaryFiletable}</span>
                <span className="font-mono-tabular text-slate-200">
                  {formatHexOffset(archive.offsetFiletable)}
                </span>
              </div>
              <div className="flex items-center justify-between text-xs pt-1">
                <span className="text-slate-400">GCA3 CRC32</span>
                {archive.filetableChecksumValid ? (
                  <span className="inline-flex items-center gap-1 text-emerald-400 font-medium">
                    <ShieldCheck className="w-3.5 h-3.5" />
                    <span>{t.summaryCrcValid}</span>
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1 text-amber-400 font-medium">
                    <ShieldAlert className="w-3.5 h-3.5" />
                    <span>{t.summaryCrcInvalid}</span>
                  </span>
                )}
              </div>
              <button
                type="button"
                onClick={handleVerifyAllCrc}
                className="w-full mt-2 px-3 py-1.5 text-xs font-medium bg-[#181E29] hover:bg-[#202837] text-slate-200 border border-[#283142] rounded transition-colors"
              >
                {t.verifyCrc} (Todos)
              </button>
              <button
                type="button"
                onClick={() => {
                  const idxContent = buildIdxGcaContent(archive.entries);
                  const baseName = archive.filename.replace(/\.[^.]+$/, '');
                  triggerDownload(new Blob([idxContent], { type: 'text/plain' }), `${baseName}.idxgca`);
                }}
                className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-[#181E29] hover:bg-[#202837] text-slate-300 border border-[#283142] rounded transition-colors"
              >
                <FileText className="w-3.5 h-3.5" />
                <span>{lang === 'pt' ? 'Exportar .idxgca' : 'Export .idxgca'}</span>
              </button>
            </>
          )}
        </div>

        {/* Extension Filter */}
        <div className="p-4 space-y-1.5">
          <div className="text-xs font-medium text-slate-400 mb-2">{t.filterExt}</div>
          <button
            type="button"
            onClick={() => setExtFilter('ALL')}
            className={`w-full flex items-center justify-between px-2.5 py-1.5 text-xs rounded transition-colors ${
              extFilter === 'ALL'
                ? 'bg-red-600/15 text-red-300 font-medium'
                : 'text-slate-400 hover:text-slate-200 hover:bg-[#151A23]'
            }`}
          >
            <span>{t.filterAll}</span>
            <span className="font-mono-tabular">{archive.fileCount}</span>
          </button>
          {extensionCounts.map(([ext, count]) => (
            <button
              key={ext}
              type="button"
              onClick={() => setExtFilter(ext)}
              className={`w-full flex items-center justify-between px-2.5 py-1.5 text-xs rounded transition-colors ${
                extFilter === ext
                  ? 'bg-red-600/15 text-red-300 font-medium'
                  : 'text-slate-400 hover:text-slate-200 hover:bg-[#151A23]'
              }`}
            >
              <span className="font-mono-tabular">.{ext}</span>
              <span className="font-mono-tabular">{count}</span>
            </button>
          ))}
        </div>
      </aside>

      {/* Center Table Viewport */}
      <main className="flex-1 flex flex-col min-w-0 bg-[#0B0E14]">
        {/* Toolbar */}
        <div className="p-3 border-b border-[#232A38] bg-[#10141C] flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex flex-wrap items-center gap-2 flex-1 min-w-[260px]">
            <div className="relative flex-1 min-w-[200px] max-w-sm">
              <Search className="w-4 h-4 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder={t.searchPlaceholder}
                className="w-full pl-9 pr-3 py-1.5 text-xs bg-[#0B0E14] border border-[#232A38] rounded text-slate-200 placeholder:text-slate-500 focus:outline-none focus:border-red-500"
              />
            </div>

            {detectedRooms.length > 0 && (
              <select
                value={activeRoomMatch}
                onChange={(e) => handleSelectRoomFilter(e.target.value)}
                className="max-w-[290px] px-2.5 py-1.5 text-xs bg-[#0B0E14] border border-[#2D3648] rounded text-amber-300 focus:outline-none focus:border-red-500"
                title={
                  lang === 'pt'
                    ? 'Filtrar apenas os arquivos .PMD de uma única sala'
                    : 'Filter .PMD chunks for a single room'
                }
              >
                <option value="">
                  {lang === 'pt'
                    ? `Escolher Sala (${detectedRooms.length} mapas)...`
                    : `Pick Room (${detectedRooms.length} maps)...`}
                </option>
                {detectedRooms.map((r) => (
                  <option key={r.roomId} value={r.roomId}>
                    {r.roomId} ({r.count} PMDs)
                    {r.meta
                      ? ` — ${lang === 'pt' ? r.meta.namePt : r.meta.nameEn}`
                      : ''}
                  </option>
                ))}
              </select>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {checkedIds.size > 0 && (
              <>
                <button
                  type="button"
                  onClick={() => handleExtractZip(true)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-[#1B2230] hover:bg-[#232C3E] text-slate-100 border border-[#2D3648] rounded transition-colors whitespace-nowrap shrink-0"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>
                    {t.extractSelectedZip} ({checkedIds.size})
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => setCheckedIds(new Set())}
                  title={lang === 'pt' ? 'Limpar seleção' : 'Clear selection'}
                  className="inline-flex items-center gap-1 px-2 py-1.5 text-xs bg-[#1B2230] hover:bg-[#232C3E] text-slate-400 hover:text-slate-100 border border-[#2D3648] rounded transition-colors shrink-0"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </>
            )}

            <button
              type="button"
              onClick={() => handleExtractZip(false)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-red-600 hover:bg-red-500 text-white rounded transition-colors whitespace-nowrap shrink-0"
            >
              <Download className="w-3.5 h-3.5" />
              <span>{t.extractAllZip}</span>
            </button>

            <button
              type="button"
              onClick={handleExtractToDiskFolder}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-[#1B2230] hover:bg-[#232C3E] text-slate-200 border border-[#2D3648] rounded transition-colors whitespace-nowrap shrink-0"
            >
              <FolderOutput className="w-3.5 h-3.5" />
              <span>{t.extractToFolder}</span>
            </button>

            {(checked3DEntries.length > 0 || filtered3DEntries.length > 0) && (
              <label className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-[#1B2230] hover:bg-[#232C3E] text-slate-200 border border-[#2D3648] rounded transition-colors cursor-pointer whitespace-nowrap shrink-0">
                <MapPin
                  className={`w-3.5 h-3.5 ${
                    scenarioSmd ? 'text-emerald-400' : 'text-amber-400'
                  }`}
                />
                <span>
                  {scenarioSmd
                    ? `SMD: ${scenarioSmd.count} pos`
                    : lang === 'pt'
                    ? 'Aplicar .SMD / st1.dat'
                    : 'Apply .SMD / st1.dat'}
                </span>
                <input
                  type="file"
                  accept=".smd,.dat"
                  className="hidden"
                  onChange={async (e) => {
                    const f = e.target.files?.[0];
                    if (f) await handleLoadScenarioSmdFile(f);
                    e.target.value = '';
                  }}
                />
              </label>
            )}

            {checked3DEntries.length > 0 && (
              <>
                <button
                  type="button"
                  onClick={() => {
                    if (checked3DEntries.length > 350) {
                      onSetError(
                        lang === 'pt'
                          ? `Você marcou ${checked3DEntries.length} arquivos 3D de várias salas! Limpe a seleção e escolha apenas UMA sala no seletor (ex.: r100) antes de abrir o 3D.`
                          : `${checked3DEntries.length} 3D files selected across multiple rooms! Clear selection and filter a single room (e.g. r100) first.`
                      );
                      return;
                    }
                    handlePreviewSelected3D(checked3DEntries);
                  }}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-emerald-600 hover:bg-emerald-500 text-white rounded transition-colors whitespace-nowrap shrink-0"
                >
                  <Layers className="w-3.5 h-3.5" />
                  <span>
                    {lang === 'pt'
                      ? `Ver Cena 3D (${checked3DEntries.length})`
                      : `View 3D Scene (${checked3DEntries.length})`}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => handleExportRobloxZip(checked3DEntries)}
                  title={
                    lang === 'pt'
                      ? 'Exporta lotes .GLB com texturas PNG embutidas (SurfaceAppearance automático no Roblox Studio), <=18k tris/malha e escala Studs'
                      : 'Exports .GLB batches with embedded PNG textures (auto SurfaceAppearance in Roblox Studio), <=18k tris/mesh & Studs scale'
                  }
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-[#1B2230] hover:bg-[#232C3E] text-emerald-300 border border-emerald-500/40 rounded transition-colors whitespace-nowrap shrink-0"
                >
                  <Box className="w-3.5 h-3.5" />
                  <span>{lang === 'pt' ? 'Roblox (.GLB Lotes)' : 'Roblox (.GLB Batches)'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => handleExportSceneZip(checked3DEntries)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-[#1B2230] hover:bg-[#232C3E] text-amber-300 border border-[#2D3648] rounded transition-colors whitespace-nowrap shrink-0"
                >
                  <Box className="w-3.5 h-3.5" />
                  <span>
                    {lang === 'pt'
                      ? `Exportar Cena 3D (.ZIP)`
                      : `Export 3D Scene (.ZIP)`}
                  </span>
                </button>
              </>
            )}

            {checked3DEntries.length === 0 &&
              filtered3DEntries.length > 0 &&
              (filtered3DEntries.length <= 250 || activeRoomMatch !== '') && (
                <>
                  {filtered3DEntries.length > 1 && (
                    <button
                      type="button"
                      onClick={() => handlePreviewSelected3D(filtered3DEntries)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-[#1B2230] hover:bg-[#232C3E] text-emerald-300 border border-[#2D3648] rounded transition-colors whitespace-nowrap shrink-0"
                    >
                      <Layers className="w-3.5 h-3.5" />
                      <span>
                        {lang === 'pt'
                          ? activeRoomMatch
                            ? `Montar Sala ${activeRoomMatch} (${filtered3DEntries.length})`
                            : `Montar Filtrados 3D (${filtered3DEntries.length})`
                          : activeRoomMatch
                          ? `Mount Room ${activeRoomMatch} (${filtered3DEntries.length})`
                          : `Mount Filtered 3D (${filtered3DEntries.length})`}
                      </span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => handleExportRobloxZip(filtered3DEntries)}
                    title={
                      lang === 'pt'
                        ? 'Exporta lotes .GLB com texturas PNG embutidas (SurfaceAppearance automático no Roblox Studio), <=18k tris/malha e escala Studs'
                        : 'Exports .GLB batches with embedded PNG textures (auto SurfaceAppearance in Roblox Studio), <=18k tris/mesh & Studs scale'
                    }
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-[#1B2230] hover:bg-[#232C3E] text-emerald-300 border border-emerald-500/40 rounded transition-colors whitespace-nowrap shrink-0"
                  >
                    <Box className="w-3.5 h-3.5" />
                    <span>
                      {lang === 'pt'
                        ? `Roblox ${activeRoomMatch || 'Filtrados'} (.GLB)`
                        : `Roblox ${activeRoomMatch || 'Filtered'} (.GLB)`}
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleExportSceneZip(filtered3DEntries)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-[#1B2230] hover:bg-[#232C3E] text-amber-300 border border-[#2D3648] rounded transition-colors whitespace-nowrap shrink-0"
                  >
                    <Box className="w-3.5 h-3.5" />
                    <span>
                      {lang === 'pt'
                        ? `Exportar ${activeRoomMatch || 'Filtrados'} → ZIP 3D`
                        : `Export ${activeRoomMatch || 'Filtered'} → 3D ZIP`}
                    </span>
                  </button>
                </>
              )}

            {checked3DEntries.length === 0 &&
              filtered3DEntries.length > 250 &&
              activeRoomMatch === '' && (
                <span className="text-[11px] text-amber-300 px-2 py-1 bg-amber-950/30 border border-amber-500/30 rounded whitespace-nowrap">
                  {lang === 'pt'
                    ? `${filtered3DEntries.length} PMDs no arquivo — escolha uma sala acima (ex.: r100)`
                    : `${filtered3DEntries.length} PMDs loaded — pick one room above (e.g. r100)`}
                </span>
              )}

            {archive.dirty && (
              <button
                type="button"
                onClick={handleSaveModified}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-emerald-600 hover:bg-emerald-500 text-white rounded transition-colors whitespace-nowrap shrink-0"
              >
                <Save className="w-3.5 h-3.5" />
                <span>{t.saveModified}</span>
              </button>
            )}
          </div>
        </div>

        {(errorMsg || busyMessage) && (
          <div className="px-4 py-2 border-b border-[#232A38] bg-[#131822] flex items-center justify-between text-xs">
            {errorMsg ? (
              <span className="text-red-300 flex items-center gap-2">
                <AlertTriangle className="w-3.5 h-3.5 text-red-400 shrink-0" />
                <span>{errorMsg}</span>
              </span>
            ) : (
              <span className="text-amber-300 font-mono-tabular">{busyMessage}</span>
            )}
            {errorMsg && (
              <button
                type="button"
                onClick={() => onSetError(null)}
                className="text-slate-400 hover:text-slate-200 text-xs"
              >
                OK
              </button>
            )}
          </div>
        )}

        {robloxAlignBanner && (
          <div className="px-4 py-2.5 border-b border-emerald-500/30 bg-emerald-950/25 flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="min-w-0 flex-1 text-emerald-100 leading-snug">
              <span className="font-semibold text-emerald-300">
                {lang === 'pt'
                  ? `Pacote Roblox gerado (${robloxAlignBanner.batches} lote${robloxAlignBanner.batches > 1 ? 's' : ''}): `
                  : `Roblox package ready (${robloxAlignBanner.batches} batch${robloxAlignBanner.batches > 1 ? 'es' : ''}): `}
              </span>
              {lang === 'pt'
                ? 'Ative "Insert Using Scene Position" + "Studs" no Import 3D. Se os AuxScene ainda ficarem desalinhados, cole o comando na Command Bar do Roblox Studio:'
                : 'Enable "Insert Using Scene Position" + "Studs" in Import 3D. If AuxScene batches are misaligned, paste this into Roblox Studio Command Bar:'}
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={async () => {
                  try {
                    await navigator.clipboard.writeText(robloxAlignBanner.command);
                    setRobloxAlignBanner((prev) => (prev ? { ...prev, copied: true } : null));
                  } catch {
                    // Fallback ignored if clipboard blocked
                  }
                }}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium bg-emerald-600 hover:bg-emerald-500 text-white rounded transition-colors whitespace-nowrap"
              >
                {robloxAlignBanner.copied ? (
                  <Check className="w-3.5 h-3.5" />
                ) : (
                  <Copy className="w-3.5 h-3.5" />
                )}
                <span>
                  {robloxAlignBanner.copied
                    ? lang === 'pt'
                      ? 'Comando Copiado!'
                      : 'Command Copied!'
                    : lang === 'pt'
                    ? 'Copiar Comando Command Bar'
                    : 'Copy Command Bar Script'}
                </span>
              </button>
              <button
                type="button"
                onClick={() => setRobloxAlignBanner(null)}
                className="p-1 text-slate-400 hover:text-slate-100 rounded"
                title="Close"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        )}

        {/* High-Density Data Grid */}
        <div className="flex-1 overflow-auto">
          <table className="w-full border-collapse text-xs">
            <thead className="sticky top-0 bg-[#121721] border-b border-[#232A38] z-10 text-slate-400">
              <tr className="h-9">
                <th className="w-9 px-3 text-left">
                  <button
                    type="button"
                    onClick={toggleAllFiltered}
                    className="text-slate-400 hover:text-slate-200 flex items-center"
                    aria-label="Toggle select all"
                  >
                    {allFilteredChecked ? (
                      <CheckSquare className="w-3.5 h-3.5 text-red-400" />
                    ) : (
                      <Square className="w-3.5 h-3.5" />
                    )}
                  </button>
                </th>
                <th className="w-14 px-2 text-left font-medium">{t.colIndex}</th>
                <th className="px-2 text-left font-medium">{t.colName}</th>
                <th className="w-20 px-2 text-left font-medium">{t.colExt}</th>
                <th className="w-28 px-2 text-right font-medium">{t.colOffset}</th>
                <th className="w-28 px-2 text-right font-medium">{t.colSize}</th>
                {archive.format === 'gca' && (
                  <th className="w-28 px-2 text-right font-medium">{t.colCrc}</th>
                )}
                <th className="w-32 px-3 text-right font-medium">{t.colActions}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#181E29]">
              {filteredEntries.map((entry) => {
                const isSelected = entry.id === selectedEntryId;
                const isChecked = checkedIds.has(entry.id);
                const size = entry.kind === 'dat' ? entry.size : entry.datasize;
                const displayName =
                  entry.kind === 'dat' ? entry.name : entry.normalizedPath;
                const isLikelyDat = entry.ext === 'DAT';

                return (
                  <tr
                    key={entry.id}
                    onClick={() => setSelectedEntryId(entry.id)}
                    className={`h-9 cursor-pointer transition-colors ${
                      isSelected
                        ? 'bg-red-950/25 text-slate-100'
                        : 'hover:bg-[#131822] text-slate-300'
                    }`}
                  >
                    <td
                      className="px-3"
                      onClick={(e) => {
                        e.stopPropagation();
                        toggleChecked(entry.id);
                      }}
                    >
                      {isChecked ? (
                        <CheckSquare className="w-3.5 h-3.5 text-red-400" />
                      ) : (
                        <Square className="w-3.5 h-3.5 text-slate-600 hover:text-slate-400" />
                      )}
                    </td>
                    <td className="px-2 font-mono-tabular text-slate-500">
                      {entry.index}
                    </td>
                    <td className="px-2 font-mono-tabular truncate max-w-[320px]">
                      <span title={displayName}>{displayName}</span>
                      {entry.modified && (
                        <span className="ml-2 text-[11px] text-emerald-400">
                          · {t.modifiedBadge}
                        </span>
                      )}
                    </td>
                    <td className="px-2 font-mono-tabular text-slate-400">
                      {entry.ext || '—'}
                    </td>
                    <td className="px-2 text-right font-mono-tabular text-slate-400">
                      {formatHexOffset(entry.offset)}
                    </td>
                    <td className="px-2 text-right font-mono-tabular text-slate-200">
                      {formatBytes(size)}
                    </td>
                    {archive.format === 'gca' && entry.kind === 'gca' && (
                      <td
                        className={`px-2 text-right font-mono-tabular ${
                          entry.checksumStatus === 'valid'
                            ? 'text-emerald-400'
                            : entry.checksumStatus === 'mismatch'
                            ? 'text-red-400'
                            : 'text-slate-400'
                        }`}
                      >
                        {(entry.checksum >>> 0)
                          .toString(16)
                          .toUpperCase()
                          .padStart(8, '0')}
                      </td>
                    )}
                    <td
                      className="px-3 text-right"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <div className="inline-flex items-center justify-end gap-1.5">
                        {isLikelyDat && (
                          <button
                            type="button"
                            onClick={() => handleOpenNested(entry)}
                            className="p-1 text-amber-400 hover:bg-[#1F2736] rounded transition-colors"
                            title={t.actionOpenNested}
                          >
                            <FolderOpen className="w-3.5 h-3.5" />
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => handleExtractSingle(entry)}
                          className="p-1 text-slate-400 hover:text-slate-100 hover:bg-[#1F2736] rounded transition-colors"
                          title={t.actionExtractOne}
                        >
                          <Download className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>

          {filteredEntries.length === 0 && (
            <div className="py-12 text-center text-xs text-slate-500">
              {lang === 'pt'
                ? 'Nenhuma entrada corresponde ao filtro atual.'
                : 'No entries match the current filter.'}
            </div>
          )}
        </div>
      </main>

      {/* Right Contextual Inspector (380px) */}
      <aside className="w-[380px] shrink-0 border-l border-[#232A38] bg-[#10141C] flex flex-col min-h-0">
        <EntryInspector
          entry={selectedEntry}
          archive={archive}
          lang={lang}
          onExtractEntry={handleExtractSingle}
          onOpenNested={handleOpenNested}
          onReplaceEntry={handleReplaceEntry}
          onUpdateCrcStatus={handleUpdateCrcStatus}
          onExpand3D={(asset, textures, rawTgaMap) =>
            setExpanded3D({ asset, textures, rawTgaMap })
          }
        />
      </aside>

      {/* Expanded 3D Viewport Modal */}
      {expanded3D && (
        <div className="fixed inset-0 z-50 bg-[#07090D]/90 flex items-center justify-center p-6">
          <div className="w-full max-w-6xl bg-[#10141C] border border-[#2A3346] rounded-lg overflow-hidden shadow-2xl">
            <div className="px-4 py-3 border-b border-[#232A38] flex items-center justify-between">
              <div className="text-sm font-display font-semibold text-slate-100 font-mono-tabular">
                {expanded3D.asset.name}
              </div>
              <button
                type="button"
                onClick={() => setExpanded3D(null)}
                className="p-1.5 text-slate-400 hover:text-slate-100 hover:bg-[#1B2230] rounded transition-colors"
                aria-label="Close 3D Viewer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-4">
              <ModelViewer3D
                asset={expanded3D.asset}
                resolvedTextures={expanded3D.textures}
                rawTgaMap={expanded3D.rawTgaMap}
                scenarioSmd={scenarioSmd}
                onLoadScenarioSmd={(f) => handleLoadScenarioSmdFile(f)}
                onClearScenarioSmd={() => {
                  setScenarioSmd(null);
                  setSmdLoadError(null);
                }}
                smdLoadError={smdLoadError}
                lang={lang}
                heightClass="h-[68vh]"
              />
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
