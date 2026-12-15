import React, { useState } from 'react';
import JSZip from 'jszip';
import {
  ArrowLeftRight,
  Download,
  Terminal,
  Upload,
  CheckCircle2,
  AlertTriangle,
} from 'lucide-react';
import { parseDatArchive, packDatBlob } from '../engine/datEngine';
import { isGcaArchive, parseGcaArchive } from '../engine/gcaEngine';
import { downloadWindowsSendToBundle } from '../engine/pythonBundle';
import { formatBytes } from '../engine/re4Formats';
import { Lang, TRANSLATIONS } from '../i18n';

interface BatchConvertViewProps {
  lang: Lang;
}

interface ConversionLogItem {
  filename: string;
  status: 'ok' | 'error';
  detail: string;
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

export const BatchConvertView: React.FC<BatchConvertViewProps> = ({ lang }) => {
  const t = TRANSLATIONS[lang];
  const [targetEndian, setTargetEndian] = useState<'auto-flip' | 'little' | 'big'>('auto-flip');
  const [logs, setLogs] = useState<ConversionLogItem[]>([]);
  const [busy, setBusy] = useState(false);

  const handleBatchConvertDat = async (files: FileList) => {
    setBusy(true);
    const nextLogs: ConversionLogItem[] = [];
    const zip = new JSZip();
    let convertedCount = 0;

    for (const file of Array.from(files)) {
      if (await isGcaArchive(file)) {
        nextLogs.push({
          filename: file.name,
          status: 'error',
          detail:
            lang === 'pt'
              ? 'É um contêiner GCAX (não possui endianness Big/Little). Use o Extrator para abrir DATs internos.'
              : 'File is a GCAX container (use the Unpacker to access inner DAT files).',
        });
        continue;
      }

      const parsed = await parseDatArchive(file, file.name);
      if (!parsed.ok || parsed.archive.format !== 'dat') {
        nextLogs.push({
          filename: file.name,
          status: 'error',
          detail: !parsed.ok
            ? lang === 'pt'
              ? parsed.reasonPt
              : parsed.reasonEn
            : 'Invalid DAT',
        });
        continue;
      }

      const src = parsed.archive;
      const outEndian =
        targetEndian === 'auto-flip'
          ? src.endianness === 'little'
            ? 'big'
            : 'little'
          : targetEndian;

      const packed = await packDatBlob(
        src.entries.map((e) => ({
          ext: e.ext,
          data: e.provider.asBlob(),
          preserveNullExt: e.isDummyExt,
        })),
        outEndian
      );

      if (files.length === 1) {
        triggerDownload(packed.blob, file.name);
      } else {
        zip.file(file.name, packed.blob);
      }

      convertedCount++;
      nextLogs.push({
        filename: file.name,
        status: 'ok',
        detail: `${src.endianness.toUpperCase()} → ${outEndian.toUpperCase()} (${src.fileCount} entradas · ${formatBytes(packed.totalSize)})`,
      });
    }

    if (files.length > 1 && convertedCount > 0) {
      const zipBlob = await zip.generateAsync({ type: 'blob' });
      triggerDownload(zipBlob, 're4_converted_dats.zip');
    }

    setLogs(nextLogs);
    setBusy(false);
  };

  const handleBatchUnpackNestedGca = async (file: File) => {
    setBusy(true);
    const nextLogs: ConversionLogItem[] = [];
    const parsed = await parseGcaArchive(file, file.name);
    if (!parsed.ok || parsed.archive.format !== 'gca') {
      setLogs([
        {
          filename: file.name,
          status: 'error',
          detail: !parsed.ok
            ? lang === 'pt'
              ? parsed.reasonPt
              : parsed.reasonEn
            : 'Not a GCAX file',
        },
      ]);
      setBusy(false);
      return;
    }

    const zip = new JSZip();
    let unpackedNested = 0;

    for (const entry of parsed.archive.entries) {
      if (entry.isDirectory) continue;
      const baseFolder = entry.normalizedPath.replace(/\.dat$/i, '');

      if (entry.ext === 'DAT') {
        const inner = await parseDatArchive(entry.provider.asBlob(), entry.name);
        if (inner.ok && inner.archive.format === 'dat') {
          for (const sub of inner.archive.entries) {
            zip.file(`${baseFolder}/${sub.name}`, sub.provider.asBlob());
          }
          unpackedNested++;
          nextLogs.push({
            filename: entry.normalizedPath,
            status: 'ok',
            detail: `${inner.archive.fileCount} arquivos extraídos (${inner.archive.endianness})`,
          });
          continue;
        }
      }

      zip.file(entry.normalizedPath, entry.provider.asBlob());
    }

    const outBlob = await zip.generateAsync({ type: 'blob' });
    triggerDownload(outBlob, `${file.name.replace(/\.dat$/i, '')}_deep_extracted.zip`);
    if (unpackedNested === 0) {
      nextLogs.push({
        filename: file.name,
        status: 'ok',
        detail:
          lang === 'pt'
            ? 'Arquivo GCA extraído (nenhum sub-DAT encontrado).'
            : 'GCA extracted (no nested DAT files found).',
      });
    }
    setLogs(nextLogs);
    setBusy(false);
  };

  const handleDownloadScripts = async () => {
    const blob = await downloadWindowsSendToBundle();
    triggerDownload(blob, 'RE4-Universal-DAT-SendTo-Fixed.zip');
  };

  return (
    <div className="flex-1 overflow-y-auto bg-[#0B0E14] p-6">
      <div className="max-w-5xl mx-auto space-y-6">
        <div className="pb-5 border-b border-[#232A38]">
          <h1 className="text-xl font-display font-semibold text-slate-100">{t.batchTitle}</h1>
          <p className="text-sm text-slate-400 mt-1">{t.batchSubtitle}</p>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          {/* Endianness Converter */}
          <div className="p-5 bg-[#10141C] border border-[#232A38] rounded-lg space-y-4">
            <div className="flex items-center gap-2.5 text-slate-100 font-display font-medium">
              <ArrowLeftRight className="w-4 h-4 text-red-500" />
              <span>{t.batchEndianTarget}</span>
            </div>
            <p className="text-xs text-slate-400 leading-relaxed">{t.batchDropConvert}</p>

            <div className="flex items-center gap-1 p-1 bg-[#0B0E14] border border-[#1E2532] rounded-md w-fit">
              <button
                type="button"
                onClick={() => setTargetEndian('auto-flip')}
                className={`px-2.5 py-1 text-xs rounded transition-colors ${
                  targetEndian === 'auto-flip'
                    ? 'bg-[#1D2535] text-slate-100 font-medium'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                Inverter (LE ↔ BE)
              </button>
              <button
                type="button"
                onClick={() => setTargetEndian('little')}
                className={`px-2.5 py-1 text-xs rounded transition-colors ${
                  targetEndian === 'little'
                    ? 'bg-[#1D2535] text-slate-100 font-medium'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                Forçar Little
              </button>
              <button
                type="button"
                onClick={() => setTargetEndian('big')}
                className={`px-2.5 py-1 text-xs rounded transition-colors ${
                  targetEndian === 'big'
                    ? 'bg-[#1D2535] text-slate-100 font-medium'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                Forçar Big
              </button>
            </div>

            <label className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium bg-red-600 hover:bg-red-500 text-white rounded cursor-pointer transition-colors">
              <Upload className="w-3.5 h-3.5" />
              <span>{busy ? '...' : 'Selecionar DATs para Converter'}</span>
              <input
                type="file"
                multiple
                className="hidden"
                onChange={(e) => {
                  if (e.target.files?.length) handleBatchConvertDat(e.target.files);
                  e.target.value = '';
                }}
              />
            </label>
          </div>

          {/* Deep Extract GCA -> Nested DATs */}
          <div className="p-5 bg-[#10141C] border border-[#232A38] rounded-lg space-y-4">
            <div className="flex items-center gap-2.5 text-slate-100 font-display font-medium">
              <Download className="w-4 h-4 text-amber-400" />
              <span>
                {lang === 'pt'
                  ? 'Extração Profunda (GCA → Sub-DATs)'
                  : 'Deep Extract (GCA → Nested DATs)'}
              </span>
            </div>
            <p className="text-xs text-slate-400 leading-relaxed">
              {lang === 'pt'
                ? 'Abre um contêiner GCA (ex.: st1.dat, xfile.dat) e extrai automaticamente todos os arquivos de salas .DAT internos em pastas organizadas dentro de um único .ZIP.'
                : 'Opens a GCA stage container (e.g., st1.dat, xfile.dat) and automatically unpacks all nested room .DAT archives into organized folders inside one .ZIP.'}
            </p>
            <label className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium bg-[#1B2230] hover:bg-[#232C3E] text-slate-100 border border-[#2D3648] rounded cursor-pointer transition-colors">
              <Upload className="w-3.5 h-3.5" />
              <span>{busy ? '...' : 'Selecionar GCA (.DAT 2007)'}</span>
              <input
                type="file"
                className="hidden"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) handleBatchUnpackNestedGca(f);
                  e.target.value = '';
                }}
              />
            </label>
          </div>
        </div>

        {/* Conversion Logs */}
        {logs.length > 0 && (
          <div className="border border-[#232A38] rounded-lg bg-[#10141C] divide-y divide-[#181E29]">
            {logs.map((item, idx) => (
              <div key={idx} className="px-4 py-2.5 flex items-center justify-between text-xs gap-4">
                <div className="flex items-center gap-2 min-w-0">
                  {item.status === 'ok' ? (
                    <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                  ) : (
                    <AlertTriangle className="w-4 h-4 text-red-400 shrink-0" />
                  )}
                  <span className="font-mono-tabular text-slate-100 truncate">
                    {item.filename}
                  </span>
                </div>
                <span className="text-slate-400 text-right">{item.detail}</span>
              </div>
            ))}
          </div>
        )}

        {/* Windows SendTo Python Kit */}
        <div className="p-5 bg-[#10141C] border border-[#232A38] rounded-lg flex flex-wrap items-center justify-between gap-4">
          <div className="space-y-1 max-w-2xl">
            <div className="flex items-center gap-2 text-slate-100 font-display font-medium text-sm">
              <Terminal className="w-4 h-4 text-slate-400" />
              <span>{t.batchWindowsTitle}</span>
            </div>
            <p className="text-xs text-slate-400 leading-relaxed">{t.batchWindowsDesc}</p>
          </div>
          <button
            type="button"
            onClick={handleDownloadScripts}
            className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium bg-[#1B2230] hover:bg-[#232C3E] text-slate-100 border border-[#2D3648] rounded transition-colors whitespace-nowrap shrink-0"
          >
            <Download className="w-3.5 h-3.5" />
            <span>{t.batchWindowsBtn}</span>
          </button>
        </div>
      </div>
    </div>
  );
};
