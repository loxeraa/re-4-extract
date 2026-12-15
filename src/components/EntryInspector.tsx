import React, { useEffect, useState } from 'react';
import {
  Download,
  FolderOpen,
  ShieldCheck,
  ShieldAlert,
  RefreshCw,
  Upload,
} from 'lucide-react';
import {
  DatArchiveEntry,
  GcaArchiveEntry,
  ParsedArchive,
} from '../engine/archiveTypes';
import {
  detectMagicSignature,
  formatBytes,
  formatHexOffset,
  getExtensionMeta,
} from '../engine/re4Formats';
import { formatFiletime } from '../engine/filetime';
import { verifyGcaEntryChecksum } from '../engine/gcaEngine';
import { parsePmdModel } from '../engine/pmdEngine';
import { parseObjModel, parseSmdModel } from '../engine/modelTextParser';
import {
  ParsedScenarioSmd,
  isBinaryScenarioSmd,
  parseBinaryScenarioSmd,
} from '../engine/scenarioSmdEngine';
import {
  DecodedTgaImage,
  decodeTga,
  tgaBytesToDataUrl,
  tgaBytesToPngBlob,
} from '../engine/tgaDecoder';
import { Loaded3DAsset, ModelViewer3D } from './ModelViewer3D';
import { HexViewer } from './HexViewer';
import { Lang, TRANSLATIONS } from '../i18n';

interface EntryInspectorProps {
  entry: DatArchiveEntry | GcaArchiveEntry | null;
  archive: ParsedArchive | null;
  lang: Lang;
  onExtractEntry: (entry: DatArchiveEntry | GcaArchiveEntry) => void;
  onOpenNested: (entry: DatArchiveEntry | GcaArchiveEntry) => void;
  onReplaceEntry: (entry: DatArchiveEntry | GcaArchiveEntry, file: File) => void;
  onUpdateCrcStatus: (entryId: string, status: 'valid' | 'mismatch') => void;
  onExpand3D?: (
    asset: Loaded3DAsset,
    textures: Map<string, DecodedTgaImage>,
    rawTgaMap?: Map<string, Uint8Array>
  ) => void;
}

export const EntryInspector: React.FC<EntryInspectorProps> = ({
  entry,
  archive,
  lang,
  onExtractEntry,
  onOpenNested,
  onReplaceEntry,
  onUpdateCrcStatus,
  onExpand3D,
}) => {
  const t = TRANSLATIONS[lang];
  const [activeTab, setActiveTab] = useState<'overview' | 'hex' | 'preview'>('overview');
  const [magic, setMagic] = useState<ReturnType<typeof detectMagicSignature>>(null);
  const [verifying, setVerifying] = useState(false);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [previewText, setPreviewText] = useState<string | null>(null);
  const [previewKind, setPreviewKind] = useState<'audio' | 'image' | 'tga' | 'text' | '3d' | 'scenario-smd' | 'none'>('none');
  const [loaded3D, setLoaded3D] = useState<Loaded3DAsset | null>(null);
  const [scenarioSmdPreview, setScenarioSmdPreview] = useState<ParsedScenarioSmd | null>(null);
  const [resolvedTextures, setResolvedTextures] = useState<Map<string, DecodedTgaImage>>(new Map());
  const [resolvedRawTgas, setResolvedRawTgas] = useState<Map<string, Uint8Array>>(new Map());
  const [tgaRawBytes, setTgaRawBytes] = useState<Uint8Array | null>(null);

  useEffect(() => {
    let active = true;
    let createdUrl: string | null = null;

    setMagic(null);
    setPreviewUrl(null);
    setPreviewText(null);
    setPreviewKind('none');
    setLoaded3D(null);
    setScenarioSmdPreview(null);
    setResolvedTextures(new Map());
    setResolvedRawTgas(new Map());
    setTgaRawBytes(null);

    if (!entry) return;

    const ext = entry.ext.toUpperCase();
    const size = entry.kind === 'dat' ? entry.size : entry.datasize;
    const entryName = entry.kind === 'dat' ? entry.name : entry.name;

    entry.provider.readSlice(0, Math.min(256, size)).then(async (head) => {
      if (!active) return;
      const detected = detectMagicSignature(head);
      setMagic(detected);

      const is3D = ext === 'PMD' || ext === 'OBJ' || ext === 'SMD';
      const isTga = ext === 'TGA';
      const isOgg = ext === 'OGG' || detected?.isAudioOgg;
      const isImg =
        ext === 'BMP' ||
        ext === 'PNG' ||
        ext === 'JPG' ||
        detected?.isImageBmp ||
        detected?.isImagePng ||
        detected?.isImageJpg;
      const isText = ext === 'TXT' || ext === 'INI' || ext === 'ETM' || ext === 'XML' || ext === 'BAT';

      if (is3D && size > 0 && size <= 64 * 1024 * 1024) {
        const bytes = await entry.provider.readAll();
        if (!active) return;

        // Check if .SMD is actually a binary RE4 Scenario Placement SMD (0x0040 / 0x0031)
        if (ext === 'SMD' && isBinaryScenarioSmd(bytes)) {
          const parsedSmd = parseBinaryScenarioSmd(bytes, entryName);
          if (parsedSmd && active) {
            setScenarioSmdPreview(parsedSmd);
            setPreviewKind('scenario-smd');
            setActiveTab('preview');
            return;
          }
        }

        let parsedAsset: Loaded3DAsset | null = null;
        if (ext === 'PMD') {
          const pmd = parsePmdModel(bytes);
          if (pmd) parsedAsset = { kind: 'pmd', name: entryName, pmd };
        } else if (ext === 'OBJ') {
          const text = new TextDecoder('utf-8', { fatal: false }).decode(bytes);
          const obj = parseObjModel(text);
          if (obj) parsedAsset = { kind: 'text', name: entryName, model: obj };
        } else if (ext === 'SMD') {
          const text = new TextDecoder('utf-8', { fatal: false }).decode(bytes);
          const smd = parseSmdModel(text);
          if (smd) parsedAsset = { kind: 'text', name: entryName, model: smd };
        }

        if (parsedAsset && active) {
          // Resolve any matching TGA textures inside the open archive
          const texMap = new Map<string, DecodedTgaImage>();
          const rawMap = new Map<string, Uint8Array>();
          if (archive && parsedAsset.kind === 'pmd') {
            const needed = new Set(
              parsedAsset.pmd.materials
                .map((m) => m.textureName.toLowerCase().split('/').pop()?.split('\\').pop() ?? '')
                .filter(Boolean)
            );
            for (const cand of archive.entries) {
              if (cand.kind === 'gca' && cand.isDirectory) continue;
              const candName = (cand.kind === 'dat' ? cand.name : cand.name).toLowerCase();
              if (needed.has(candName) && cand.ext.toUpperCase() === 'TGA') {
                const tgaBytes = await cand.provider.readAll();
                const decoded = decodeTga(tgaBytes);
                if (decoded) {
                  texMap.set(candName, decoded);
                  rawMap.set(candName, tgaBytes);
                }
              }
            }
          }
          if (active) {
            setResolvedTextures(texMap);
            setResolvedRawTgas(rawMap);
            setLoaded3D(parsedAsset);
            setPreviewKind('3d');
            setActiveTab('preview');
          }
        }
      } else if (isTga && size > 18 && size <= 32 * 1024 * 1024) {
        const bytes = await entry.provider.readAll();
        if (!active) return;
        const url = tgaBytesToDataUrl(bytes);
        if (url && active) {
          setTgaRawBytes(bytes);
          setPreviewUrl(url);
          setPreviewKind('tga');
          setActiveTab('preview');
        }
      } else if (isOgg && size > 0 && size <= 50 * 1024 * 1024) {
        const blob = new Blob([entry.provider.asBlob()], { type: 'audio/ogg' });
        createdUrl = URL.createObjectURL(blob);
        if (active) {
          setPreviewUrl(createdUrl);
          setPreviewKind('audio');
        }
      } else if (isImg && size > 0 && size <= 25 * 1024 * 1024) {
        createdUrl = URL.createObjectURL(entry.provider.asBlob());
        if (active) {
          setPreviewUrl(createdUrl);
          setPreviewKind('image');
        }
      } else if (isText && size > 0 && size <= 256 * 1024) {
        const bytes = await entry.provider.readAll();
        if (active) {
          const decoded = new TextDecoder('utf-8', { fatal: false }).decode(bytes);
          setPreviewText(decoded);
          setPreviewKind('text');
        }
      }
    });

    return () => {
      active = false;
      if (createdUrl) URL.revokeObjectURL(createdUrl);
    };
  }, [entry, archive]);

  if (!entry) {
    return (
      <div className="h-full flex items-center justify-center p-6 text-center text-sm text-slate-500">
        {t.noSelection}
      </div>
    );
  }

  const extMeta = getExtensionMeta(entry.ext);
  const entrySize = entry.kind === 'dat' ? entry.size : entry.datasize;
  const canOpenNested =
    (entry.ext === 'DAT' || magic?.isNestedDat || magic?.isGca) &&
    !(entry.kind === 'gca' && entry.isDirectory);

  const handleVerifyCrc = async () => {
    if (entry.kind !== 'gca') return;
    setVerifying(true);
    const ok = await verifyGcaEntryChecksum(entry);
    onUpdateCrcStatus(entry.id, ok ? 'valid' : 'mismatch');
    setVerifying(false);
  };

  const handleDownloadTgaAsPng = async () => {
    if (!tgaRawBytes) return;
    const blob = await tgaBytesToPngBlob(tgaRawBytes);
    if (!blob) return;
    const base = (entry.kind === 'dat' ? entry.name : entry.name).replace(/\.[^.]+$/, '');
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${base}.png`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 4000);
  };

  return (
    <div className="flex flex-col h-full">
      {/* Header summary */}
      <div className="p-4 border-b border-[#232A38] space-y-3">
        <div className="min-w-0">
          <div className="text-xs text-slate-400 font-mono-tabular flex items-center gap-2">
            <span>#{entry.index}</span>
            <span aria-hidden="true">·</span>
            <span>{entry.ext || 'FILE'}</span>
            <span aria-hidden="true">·</span>
            <span>{formatBytes(entrySize)}</span>
          </div>
          <h3
            className="text-base font-display font-semibold text-slate-100 truncate mt-0.5"
            title={entry.kind === 'dat' ? entry.name : entry.normalizedPath}
          >
            {entry.kind === 'dat' ? entry.name : entry.name}
          </h3>
          {entry.kind === 'gca' && entry.directory && (
            <p className="text-xs text-slate-400 font-mono-tabular truncate">
              {entry.directory}
            </p>
          )}
        </div>

        {/* Action buttons */}
        <div className="flex flex-wrap items-center gap-2">
          {!(entry.kind === 'gca' && entry.isDirectory) && (
            <button
              type="button"
              onClick={() => onExtractEntry(entry)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-red-600 hover:bg-red-500 text-white rounded transition-colors whitespace-nowrap shrink-0"
            >
              <Download className="w-3.5 h-3.5" />
              <span>{t.actionExtractOne}</span>
            </button>
          )}

          {canOpenNested && (
            <button
              type="button"
              onClick={() => onOpenNested(entry)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-[#1B2230] hover:bg-[#232C3E] text-slate-100 border border-[#2D3648] rounded transition-colors whitespace-nowrap shrink-0"
            >
              <FolderOpen className="w-3.5 h-3.5 text-amber-400" />
              <span>{t.actionOpenNested}</span>
            </button>
          )}

          {!(entry.kind === 'gca' && entry.isDirectory) && (
            <label className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-[#1B2230] hover:bg-[#232C3E] text-slate-200 border border-[#2D3648] rounded transition-colors cursor-pointer whitespace-nowrap shrink-0">
              <Upload className="w-3.5 h-3.5" />
              <span>{t.actionReplaceOne}</span>
              <input
                type="file"
                className="hidden"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) onReplaceEntry(entry, f);
                  e.target.value = '';
                }}
              />
            </label>
          )}
        </div>

        {/* Segmented tabs */}
        <div className="flex items-center gap-1 p-1 bg-[#0B0E14] border border-[#1E2532] rounded-md">
          <button
            type="button"
            onClick={() => setActiveTab('overview')}
            className={`flex-1 px-2.5 py-1.5 text-xs font-medium rounded transition-colors whitespace-nowrap ${
              activeTab === 'overview'
                ? 'bg-[#1C2331] text-slate-100'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            {t.tabOverview}
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('hex')}
            className={`flex-1 px-2.5 py-1.5 text-xs font-medium rounded transition-colors whitespace-nowrap ${
              activeTab === 'hex'
                ? 'bg-[#1C2331] text-slate-100'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            {t.tabHex}
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('preview')}
            className={`flex-1 px-2.5 py-1.5 text-xs font-medium rounded transition-colors whitespace-nowrap ${
              activeTab === 'preview'
                ? 'bg-[#1C2331] text-slate-100'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            {previewKind === '3d'
              ? '3D / Export'
              : previewKind === 'scenario-smd'
              ? 'Scenario SMD'
              : t.tabPreview}
          </button>
        </div>
      </div>

      {/* Tab Body */}
      <div className="flex-1 overflow-y-auto p-4 space-y-4">
        {activeTab === 'overview' && (
          <div className="space-y-4">
            <div className="divide-y divide-[#1E2532] border border-[#232A38] rounded bg-[#0F131A]">
              <div className="flex items-center justify-between px-3 py-2 text-xs">
                <span className="text-slate-400">Offset</span>
                <span className="font-mono-tabular text-slate-200">{formatHexOffset(entry.offset)}</span>
              </div>
              <div className="flex items-center justify-between px-3 py-2 text-xs">
                <span className="text-slate-400">{t.colSize}</span>
                <span className="font-mono-tabular text-slate-200">
                  {entrySize.toLocaleString()} bytes ({formatBytes(entrySize)})
                </span>
              </div>
              {entry.kind === 'dat' && (
                <div className="flex items-center justify-between px-3 py-2 text-xs">
                  <span className="text-slate-400">Padding 32B</span>
                  <span className="font-mono-tabular text-slate-200">
                    {formatHexOffset(entry.paddedEnd)} ({entry.paddedEnd - (entry.offset + entry.size)} B)
                  </span>
                </div>
              )}
              {entry.kind === 'gca' && (
                <>
                  <div className="flex items-center justify-between px-3 py-2 text-xs">
                    <span className="text-slate-400">CRC32</span>
                    <span className="font-mono-tabular text-slate-200">
                      0x{(entry.checksum >>> 0).toString(16).toUpperCase().padStart(8, '0')}
                    </span>
                  </div>
                  <div className="flex items-center justify-between px-3 py-2 text-xs">
                    <span className="text-slate-400">FILETIME</span>
                    <span className="font-mono-tabular text-slate-200">
                      {formatFiletime(entry.filetime, lang === 'pt' ? 'pt-BR' : 'en-US')}
                    </span>
                  </div>
                  <div className="flex items-center justify-between px-3 py-2 text-xs">
                    <span className="text-slate-400">Attributes</span>
                    <span className="font-mono-tabular text-slate-200">
                      0x{entry.attributes.toString(16).toUpperCase().padStart(2, '0')}
                      {entry.compressed !== 0 ? ` · Comp: ${entry.compressed}` : ''}
                    </span>
                  </div>
                </>
              )}
            </div>

            {entry.kind === 'gca' && !entry.isDirectory && (
              <div className="flex items-center justify-between p-3 border border-[#232A38] rounded bg-[#0F131A]">
                <div className="flex items-center gap-2 text-xs">
                  {entry.checksumStatus === 'valid' && (
                    <>
                      <ShieldCheck className="w-4 h-4 text-emerald-500" />
                      <span className="text-emerald-400 font-medium">{t.crcOk}</span>
                    </>
                  )}
                  {entry.checksumStatus === 'mismatch' && (
                    <>
                      <ShieldAlert className="w-4 h-4 text-red-500" />
                      <span className="text-red-400 font-medium">{t.crcFail}</span>
                    </>
                  )}
                  {(!entry.checksumStatus || entry.checksumStatus === 'unchecked') && (
                    <span className="text-slate-400">{t.crcUnchecked}</span>
                  )}
                </div>
                <button
                  type="button"
                  onClick={handleVerifyCrc}
                  disabled={verifying}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium bg-[#1B2230] hover:bg-[#232C3E] text-slate-200 border border-[#2A3346] rounded transition-colors whitespace-nowrap shrink-0"
                >
                  <RefreshCw className={`w-3 h-3 ${verifying ? 'animate-spin' : ''}`} />
                  <span>{verifying ? t.crcChecking : t.verifyCrc}</span>
                </button>
              </div>
            )}

            <div className="p-3 border border-[#232A38] rounded bg-[#0F131A] space-y-1.5">
              <div className="text-xs font-medium text-slate-200">
                {extMeta ? (lang === 'pt' ? extMeta.labelPt : extMeta.labelEn) : `Formato .${entry.ext || 'BIN'}`}
              </div>
              <p className="text-xs text-slate-400 leading-relaxed">
                {extMeta
                  ? lang === 'pt'
                    ? extMeta.descriptionPt
                    : extMeta.descriptionEn
                  : lang === 'pt'
                  ? 'Arquivo binário interno do Resident Evil 4.'
                  : 'Resident Evil 4 internal binary asset.'}
              </p>
              {magic && (
                <div className="pt-2 mt-2 border-t border-[#1E2532] text-xs font-mono-tabular text-amber-300">
                  Magic: {magic.label}
                </div>
              )}
            </div>
          </div>
        )}

        {activeTab === 'hex' && (
          <HexViewer provider={entry.provider} baseOffset={entry.offset} />
        )}

        {activeTab === 'preview' && (
          <div className="space-y-3">
            {previewKind === '3d' && loaded3D && (
              <>
                <ModelViewer3D
                  asset={loaded3D}
                  resolvedTextures={resolvedTextures}
                  rawTgaMap={resolvedRawTgas}
                  lang={lang}
                  onExpandFull={
                    onExpand3D
                      ? () => onExpand3D(loaded3D, resolvedTextures, resolvedRawTgas)
                      : undefined
                  }
                />
                {loaded3D.kind === 'pmd' && loaded3D.pmd.materials.length > 0 && (
                  <div className="p-3 border border-[#232A38] rounded bg-[#0F131A] space-y-1.5">
                    <div className="text-xs font-medium text-slate-300">
                      {lang === 'pt' ? 'Texturas Referenciadas (PMD)' : 'Referenced Textures (PMD)'}
                    </div>
                    <div className="space-y-1 text-[11px] font-mono-tabular">
                      {loaded3D.pmd.materials.map((m, idx) => {
                        const baseTex = m.textureName.toLowerCase().split('/').pop()?.split('\\').pop() ?? '';
                        const found = resolvedTextures.has(baseTex);
                        return (
                          <div key={idx} className="flex items-center justify-between text-slate-400">
                            <span className="truncate">{m.textureName || `(Material ${idx})`}</span>
                            <span className={found ? 'text-emerald-400' : 'text-slate-500'}>
                              {found ? 'TGA OK' : '—'}
                            </span>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}
              </>
            )}

            {(previewKind === 'image' || previewKind === 'tga') && previewUrl && (
              <div className="p-3 border border-[#232A38] rounded bg-[#0B0E14] flex flex-col items-center gap-3">
                <img
                  src={previewUrl}
                  alt={entry.kind === 'dat' ? entry.name : entry.name}
                  className="max-w-full max-h-80 object-contain rounded"
                />
                {previewKind === 'tga' && (
                  <button
                    type="button"
                    onClick={handleDownloadTgaAsPng}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-[#1B2230] hover:bg-[#232C3E] text-slate-100 border border-[#2D3648] rounded transition-colors"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>{lang === 'pt' ? 'Converter e Baixar .PNG' : 'Convert & Download .PNG'}</span>
                  </button>
                )}
              </div>
            )}

            {previewKind === 'audio' && previewUrl && (
              <div className="p-4 border border-[#232A38] rounded bg-[#0F131A] space-y-2">
                <div className="text-xs text-slate-300 font-medium">Audio Player (Ogg Vorbis)</div>
                <audio controls src={previewUrl} className="w-full" />
              </div>
            )}

            {previewKind === 'text' && previewText !== null && (
              <pre className="p-3 border border-[#232A38] rounded bg-[#0B0E14] text-xs font-mono-tabular text-slate-300 whitespace-pre-wrap break-words max-h-96 overflow-y-auto">
                {previewText}
              </pre>
            )}

            {previewKind === 'scenario-smd' && scenarioSmdPreview && (
              <div className="space-y-3">
                <div className="p-3 border border-[#232A38] rounded bg-[#0F131A] space-y-2 text-xs">
                  <div className="flex items-center justify-between">
                    <span className="font-medium text-emerald-300">
                      {lang === 'pt' ? 'Scenario SMD Binário (RE4 2007)' : 'Binary Scenario SMD (RE4 2007)'}
                    </span>
                    <span className="font-mono-tabular text-slate-400">
                      Magic 0x{scenarioSmdPreview.magic.toString(16).toUpperCase().padStart(4, '0')}
                    </span>
                  </div>
                  <p className="text-[11px] text-slate-400 leading-relaxed">
                    {lang === 'pt'
                      ? `Contém ${scenarioSmdPreview.count} transformações (posição, rotação e escala) que posicionam os arquivos rXXX_000..${String(Math.max(0, scenarioSmdPreview.count - 1)).padStart(3, '0')}.pmd do xscr.dat no mapa.`
                      : `Contains ${scenarioSmdPreview.count} world placements mapping xscr.dat PMDs (000..${String(Math.max(0, scenarioSmdPreview.count - 1)).padStart(3, '0')}) into the room.`}
                  </p>
                </div>

                <div className="border border-[#232A38] rounded bg-[#0B0E14] max-h-72 overflow-auto">
                  <table className="w-full text-[11px] font-mono-tabular border-collapse">
                    <thead className="sticky top-0 bg-[#121721] text-slate-400 border-b border-[#232A38]">
                      <tr className="h-7">
                        <th className="px-2 text-left">PMD ID</th>
                        <th className="px-2 text-right">Pos X, Y, Z (m)</th>
                        <th className="px-2 text-right">Rot Y (°)</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#181E29]">
                      {scenarioSmdPreview.entries.slice(0, 200).map((row) => (
                        <tr key={row.index} className="h-7 text-slate-300">
                          <td className="px-2 text-amber-300">
                            _{String(row.index).padStart(3, '0')}.pmd
                          </td>
                          <td className="px-2 text-right">
                            {row.worldPosition.x.toFixed(1)}, {row.worldPosition.y.toFixed(1)},{' '}
                            {row.worldPosition.z.toFixed(1)}
                          </td>
                          <td className="px-2 text-right text-slate-400">
                            {((row.angle.y * 180) / Math.PI).toFixed(1)}°
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            {previewKind === 'none' && (
              <div className="p-6 text-center text-xs text-slate-500 border border-[#1E2532] rounded bg-[#0F131A]">
                {canOpenNested
                  ? lang === 'pt'
                    ? 'Este item é um contêiner DAT/GCA aninhado. Clique em "Abrir DAT" acima para explorar os arquivos internos.'
                    : 'This item is a nested DAT/GCA container. Click "Open DAT" above to inspect its contents.'
                  : lang === 'pt'
                  ? 'Pré-visualização visual não disponível para esta estrutura binária. Use o Inspetor Hex para analisar os bytes.'
                  : 'Visual preview is unavailable for this binary structure. Use the Hex Inspector tab to inspect raw bytes.'}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
