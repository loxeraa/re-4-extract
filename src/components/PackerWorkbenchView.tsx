import React, { useMemo, useRef, useState } from 'react';
import {
  FolderPlus,
  FilePlus,
  Trash2,
  ArrowUp,
  ArrowDown,
  Package,
  ArrowUpDown,
  AlertCircle,
  CheckCircle2,
} from 'lucide-react';
import { packDatBlob, DAT_ALIGNMENT, DAT_HEADER_SIZE } from '../engine/datEngine';
import { packGcaBlob, GCA_HEADER_SIZE } from '../engine/gcaEngine';
import { formatBytes, formatHexOffset } from '../engine/re4Formats';
import { Lang, TRANSLATIONS } from '../i18n';

type PackFormat = 'dat-little' | 'dat-big' | 'gca';

interface QueuedPackItem {
  id: string;
  file: File;
  relativePath: string;
  ext: string;
  preserveNullExt: boolean;
  numericOrder: number | null;
}

interface PackerWorkbenchViewProps {
  lang: Lang;
}

function parseNumericBasename(filename: string): number | null {
  const base = filename.split('/').pop()?.split('\\').pop() ?? filename;
  const stem = base.includes('.') ? base.slice(0, base.lastIndexOf('.')) : base;
  if (!/^\d+$/.test(stem)) return null;
  const n = parseInt(stem, 10);
  return Number.isFinite(n) ? n : null;
}

function extractExtension(filename: string): string {
  const base = filename.split('/').pop()?.split('\\').pop() ?? filename;
  const dot = base.lastIndexOf('.');
  if (dot <= 0) return 'BIN';
  return base.slice(dot + 1).toUpperCase().slice(0, 3) || 'BIN';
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

export const PackerWorkbenchView: React.FC<PackerWorkbenchViewProps> = ({ lang }) => {
  const t = TRANSLATIONS[lang];
  const [format, setFormat] = useState<PackFormat>('dat-little');
  const [items, setItems] = useState<QueuedPackItem[]>([]);
  const [outputName, setOutputName] = useState('r100_packed.dat');
  const [building, setBuilding] = useState(false);
  const [progressText, setProgressText] = useState<string | null>(null);
  const [isDragging, setIsDragging] = useState(false);

  const filesInputRef = useRef<HTMLInputElement>(null);
  const folderInputRef = useRef<HTMLInputElement>(null);

  const appendFiles = (fileList: FileList | File[]) => {
    const incoming: QueuedPackItem[] = [];
    const arr = Array.from(fileList);

    // Strip common root folder when picking a folder via webkitdirectory
    let commonPrefix = '';
    if (arr.length > 0 && arr[0].webkitRelativePath) {
      const firstSlash = arr[0].webkitRelativePath.indexOf('/');
      if (firstSlash > 0) {
        const candidate = arr[0].webkitRelativePath.slice(0, firstSlash + 1);
        if (arr.every((f) => f.webkitRelativePath.startsWith(candidate))) {
          commonPrefix = candidate;
        }
      }
    }

    for (const file of arr) {
      const rawRel = file.webkitRelativePath || file.name;
      const cleanRel = commonPrefix ? rawRel.slice(commonPrefix.length) : rawRel;
      const ext = extractExtension(file.name);
      incoming.push({
        id: `${Date.now()}-${Math.random().toString(36).slice(2, 9)}`,
        file,
        relativePath: cleanRel || file.name,
        ext,
        preserveNullExt: ext === 'DMY',
        numericOrder: parseNumericBasename(file.name),
      });
    }

    setItems((prev) => {
      const combined = [...prev, ...incoming];
      if (format !== 'gca') {
        return [...combined].sort((a, b) => {
          if (a.numericOrder !== null && b.numericOrder !== null) {
            return a.numericOrder - b.numericOrder;
          }
          if (a.numericOrder !== null) return -1;
          if (b.numericOrder !== null) return 1;
          return a.relativePath.localeCompare(b.relativePath);
        });
      }
      return combined;
    });
  };

  const handleDrop = async (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(false);
    if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      appendFiles(e.dataTransfer.files);
    }
  };

  const handleAutoSortNumeric = () => {
    setItems((prev) =>
      [...prev].sort((a, b) => {
        if (a.numericOrder !== null && b.numericOrder !== null) {
          return a.numericOrder - b.numericOrder;
        }
        if (a.numericOrder !== null) return -1;
        if (b.numericOrder !== null) return 1;
        return a.relativePath.localeCompare(b.relativePath);
      })
    );
  };

  const moveItem = (index: number, delta: -1 | 1) => {
    const target = index + delta;
    if (target < 0 || target >= items.length) return;
    setItems((prev) => {
      const copy = [...prev];
      const [removed] = copy.splice(index, 1);
      copy.splice(target, 0, removed);
      return copy;
    });
  };

  const updateExt = (id: string, nextExt: string) => {
    setItems((prev) =>
      prev.map((item) =>
        item.id === id
          ? {
              ...item,
              ext: nextExt.replace(/[^a-zA-Z0-9_-]/g, '').toUpperCase().slice(0, 3),
              preserveNullExt: false,
            }
          : item
      )
    );
  };

  const toggleNullExt = (id: string) => {
    setItems((prev) =>
      prev.map((item) =>
        item.id === id ? { ...item, preserveNullExt: !item.preserveNullExt } : item
      )
    );
  };

  const layoutPreview = useMemo(() => {
    if (items.length === 0) {
      return { offsets: [] as number[], totalSize: 0, headerSize: 0 };
    }
    if (format === 'gca') {
      let pos = GCA_HEADER_SIZE;
      const offsets: number[] = [];
      for (const item of items) {
        offsets.push(pos);
        pos += item.file.size;
      }
      return { offsets, totalSize: pos, headerSize: GCA_HEADER_SIZE };
    }

    const rawHeader = DAT_HEADER_SIZE + items.length * 8;
    const headerSize = Math.ceil(rawHeader / DAT_ALIGNMENT) * DAT_ALIGNMENT;
    let pos = headerSize;
    const offsets: number[] = [];
    for (let i = 0; i < items.length; i++) {
      offsets.push(pos);
      pos = Math.ceil((pos + items[i].file.size) / DAT_ALIGNMENT) * DAT_ALIGNMENT;
    }
    const lastSize = items[items.length - 1].file.size;
    const totalSize = offsets[offsets.length - 1] + lastSize;
    return { offsets, totalSize, headerSize };
  }, [items, format]);

  const hasNonNumericInDat =
    format !== 'gca' && items.some((item) => item.numericOrder === null);

  const handleBuild = async () => {
    if (items.length === 0) return;
    setBuilding(true);
    setProgressText(lang === 'pt' ? 'Iniciando empacotamento...' : 'Starting archive build...');
    try {
      const safeFilename = outputName.trim() || 'output.dat';
      const finalName = safeFilename.toLowerCase().endsWith('.dat')
        ? safeFilename
        : `${safeFilename}.dat`;

      if (format === 'gca') {
        const res = await packGcaBlob(
          items.map((item) => ({
            relativePath: item.relativePath,
            data: item.file,
            lastModified: item.file.lastModified,
          })),
          (done, total, current) => {
            setProgressText(`${done}/${total} · ${current}`);
          }
        );
        triggerDownload(res.blob, finalName);
      } else {
        const res = await packDatBlob(
          items.map((item) => ({
            ext: item.ext,
            data: item.file,
            preserveNullExt: item.preserveNullExt,
          })),
          format === 'dat-big' ? 'big' : 'little'
        );
        triggerDownload(res.blob, finalName);
      }
      setProgressText(null);
    } finally {
      setBuilding(false);
    }
  };

  return (
    <div
      onDragOver={(e) => {
        e.preventDefault();
        setIsDragging(true);
      }}
      onDragLeave={() => setIsDragging(false)}
      onDrop={handleDrop}
      className="flex-1 overflow-y-auto bg-[#0B0E14] p-6"
    >
      <div className="max-w-6xl mx-auto space-y-6">
        {/* Header & Format Selector */}
        <div className="flex flex-wrap items-start justify-between gap-4 pb-5 border-b border-[#232A38]">
          <div>
            <h1 className="text-xl font-display font-semibold text-slate-100 text-balance">
              {t.packerTitle}
            </h1>
            <p className="text-sm text-slate-400 mt-1 max-w-2xl">{t.packerSubtitle}</p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <input
              ref={filesInputRef}
              type="file"
              multiple
              className="hidden"
              onChange={(e) => {
                if (e.target.files) appendFiles(e.target.files);
                e.target.value = '';
              }}
            />
            <input
              ref={folderInputRef}
              type="file"
              multiple
              webkitdirectory=""
              className="hidden"
              onChange={(e) => {
                if (e.target.files) appendFiles(e.target.files);
                e.target.value = '';
              }}
            />

            <button
              type="button"
              onClick={() => filesInputRef.current?.click()}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium bg-[#1B2230] hover:bg-[#232C3E] text-slate-100 border border-[#2D3648] rounded transition-colors whitespace-nowrap shrink-0"
            >
              <FilePlus className="w-3.5 h-3.5" />
              <span>{t.packerAddFiles}</span>
            </button>

            <button
              type="button"
              onClick={() => folderInputRef.current?.click()}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium bg-[#1B2230] hover:bg-[#232C3E] text-slate-100 border border-[#2D3648] rounded transition-colors whitespace-nowrap shrink-0"
            >
              <FolderPlus className="w-3.5 h-3.5" />
              <span>{t.packerAddFolder}</span>
            </button>

            {items.length > 0 && (
              <button
                type="button"
                onClick={() => setItems([])}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium bg-[#151A23] hover:bg-[#1E2533] text-slate-300 border border-[#232A38] rounded transition-colors whitespace-nowrap shrink-0"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>{t.packerClear}</span>
              </button>
            )}
          </div>
        </div>

        {/* Config Strip */}
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 p-4 bg-[#10141C] border border-[#232A38] rounded-lg">
          <div className="lg:col-span-2 space-y-2">
            <div className="text-xs font-medium text-slate-400">{t.packerFormatLabel}</div>
            <div className="flex flex-wrap items-center gap-1 p-1 bg-[#0B0E14] border border-[#1E2532] rounded-md w-fit">
              <button
                type="button"
                onClick={() => setFormat('dat-little')}
                className={`px-3 py-1.5 text-xs font-medium rounded transition-colors whitespace-nowrap ${
                  format === 'dat-little'
                    ? 'bg-red-600 text-white'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                DAT (Little Endian · PC/PS2)
              </button>
              <button
                type="button"
                onClick={() => setFormat('dat-big')}
                className={`px-3 py-1.5 text-xs font-medium rounded transition-colors whitespace-nowrap ${
                  format === 'dat-big'
                    ? 'bg-red-600 text-white'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                DAT (Big Endian · GC/Wii)
              </button>
              <button
                type="button"
                onClick={() => setFormat('gca')}
                className={`px-3 py-1.5 text-xs font-medium rounded transition-colors whitespace-nowrap ${
                  format === 'gca'
                    ? 'bg-red-600 text-white'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                GCA (GCAX/GCA3 · 2007 Stage)
              </button>
            </div>
          </div>

          <div className="space-y-2">
            <label className="block text-xs font-medium text-slate-400">
              {t.packerFilenameLabel}
            </label>
            <div className="flex items-center gap-2">
              <input
                type="text"
                value={outputName}
                onChange={(e) => setOutputName(e.target.value)}
                className="flex-1 px-3 py-1.5 text-xs font-mono-tabular bg-[#0B0E14] border border-[#232A38] rounded text-slate-100 focus:outline-none focus:border-red-500"
              />
              <button
                type="button"
                onClick={handleBuild}
                disabled={items.length === 0 || building}
                className="inline-flex items-center gap-1.5 px-4 py-1.5 text-xs font-medium bg-red-600 hover:bg-red-500 disabled:opacity-40 text-white rounded transition-colors whitespace-nowrap shrink-0"
              >
                <Package className="w-3.5 h-3.5" />
                <span>{building ? t.packerBuilding : t.packerBuildBtn}</span>
              </button>
            </div>
          </div>
        </div>

        {/* Status / Validation Bar */}
        {items.length > 0 && (
          <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-2.5 bg-[#10141C] border border-[#232A38] rounded text-xs">
            <div className="flex items-center gap-2">
              {hasNonNumericInDat ? (
                <>
                  <AlertCircle className="w-4 h-4 text-amber-400 shrink-0" />
                  <span className="text-amber-300">{t.packerValidationNonNumeric}</span>
                </>
              ) : (
                <>
                  <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                  <span className="text-emerald-300">{t.packerValidationOk}</span>
                </>
              )}
            </div>

            <div className="flex items-center gap-4 font-mono-tabular text-slate-300">
              {progressText && <span className="text-amber-300">{progressText}</span>}
              <span>{items.length} arquivos</span>
              <span aria-hidden="true">·</span>
              <span>~{formatBytes(layoutPreview.totalSize)}</span>
              {format !== 'gca' && (
                <button
                  type="button"
                  onClick={handleAutoSortNumeric}
                  className="inline-flex items-center gap-1 px-2.5 py-1 bg-[#1B2230] hover:bg-[#232C3E] text-slate-200 border border-[#2A3346] rounded transition-colors font-sans"
                >
                  <ArrowUpDown className="w-3 h-3" />
                  <span>{t.packerAutoSort}</span>
                </button>
              )}
            </div>
          </div>
        )}

        {/* Queue Table or Dropzone */}
        {items.length === 0 ? (
          <div
            className={`border border-dashed rounded-lg p-12 text-center transition-colors ${
              isDragging
                ? 'border-red-500 bg-red-950/15'
                : 'border-[#2A3346] bg-[#10141C]'
            }`}
          >
            <p className="text-sm text-slate-300 font-medium">
              {lang === 'pt'
                ? 'Arraste arquivos (0.TPL, 1.ESL, 2.ETM...) ou selecione uma pasta extraída para empacotar.'
                : 'Drag files (0.TPL, 1.ESL, 2.ETM...) or select an extracted folder to pack.'}
            </p>
            <p className="text-xs text-slate-500 mt-1.5">
              {lang === 'pt'
                ? 'Os offsets de 32 bytes (DAT) e checksums CRC32 / FILETIME (GCA) são calculados automaticamente.'
                : '32-byte aligned offsets (DAT) and CRC32 / FILETIME headers (GCA) are calculated automatically.'}
            </p>
          </div>
        ) : (
          <div className="border border-[#232A38] rounded-lg overflow-hidden bg-[#10141C]">
            <table className="w-full border-collapse text-xs">
              <thead className="bg-[#141924] border-b border-[#232A38] text-slate-400">
                <tr className="h-9">
                  <th className="w-14 px-3 text-left font-medium">#</th>
                  <th className="px-3 text-left font-medium">
                    {format === 'gca' ? 'Caminho Relativo (GCA)' : 'Arquivo Origem'}
                  </th>
                  {format !== 'gca' && (
                    <th className="w-36 px-3 text-left font-medium">Extensão 3sx</th>
                  )}
                  <th className="w-28 px-3 text-right font-medium">Offset Previsto</th>
                  <th className="w-28 px-3 text-right font-medium">Tamanho</th>
                  <th className="w-28 px-3 text-right font-medium">Ordem / Remover</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#181E29]">
                {items.map((item, idx) => (
                  <tr key={item.id} className="h-10 hover:bg-[#141A24] text-slate-200">
                    <td className="px-3 font-mono-tabular text-slate-400">{idx}</td>
                    <td className="px-3 font-mono-tabular truncate max-w-[340px]">
                      {item.relativePath}
                    </td>
                    {format !== 'gca' && (
                      <td className="px-3">
                        <div className="flex items-center gap-1.5">
                          <input
                            type="text"
                            maxLength={3}
                            value={item.preserveNullExt ? '0x0' : item.ext}
                            disabled={item.preserveNullExt}
                            onChange={(e) => updateExt(item.id, e.target.value)}
                            className="w-14 px-2 py-0.5 text-xs font-mono-tabular uppercase bg-[#0B0E14] border border-[#232A38] rounded text-slate-100 disabled:opacity-45"
                          />
                          <button
                            type="button"
                            onClick={() => toggleNullExt(item.id)}
                            title="Alternar bytes nulos 0x000000 (DMY)"
                            className={`px-1.5 py-0.5 text-[11px] font-mono-tabular rounded border transition-colors ${
                              item.preserveNullExt
                                ? 'bg-amber-950/40 border-amber-700/60 text-amber-300'
                                : 'bg-[#0B0E14] border-[#232A38] text-slate-500 hover:text-slate-300'
                            }`}
                          >
                            DMY
                          </button>
                        </div>
                      </td>
                    )}
                    <td className="px-3 text-right font-mono-tabular text-slate-400">
                      {formatHexOffset(layoutPreview.offsets[idx] ?? 0)}
                    </td>
                    <td className="px-3 text-right font-mono-tabular text-slate-200">
                      {formatBytes(item.file.size)}
                    </td>
                    <td className="px-3 text-right">
                      <div className="inline-flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => moveItem(idx, -1)}
                          disabled={idx === 0}
                          className="p-1 text-slate-400 hover:text-slate-100 disabled:opacity-25"
                          aria-label="Move up"
                        >
                          <ArrowUp className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => moveItem(idx, 1)}
                          disabled={idx === items.length - 1}
                          className="p-1 text-slate-400 hover:text-slate-100 disabled:opacity-25"
                          aria-label="Move down"
                        >
                          <ArrowDown className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            setItems((prev) => prev.filter((x) => x.id !== item.id))
                          }
                          className="p-1 text-slate-400 hover:text-red-400"
                          aria-label="Remove item"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
};
