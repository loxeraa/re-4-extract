import React, { useEffect, useState } from 'react';
import { ChevronLeft, ChevronRight, Copy, Check } from 'lucide-react';
import { DataProvider } from '../engine/archiveTypes';
import { formatHexOffset } from '../engine/re4Formats';

interface HexViewerProps {
  provider: DataProvider;
  baseOffset?: number;
}

const PAGE_SIZE = 256; // 16 rows x 16 bytes
const BYTES_PER_ROW = 16;

export const HexViewer: React.FC<HexViewerProps> = ({ provider, baseOffset = 0 }) => {
  const [page, setPage] = useState(0);
  const [jumpInput, setJumpInput] = useState('');
  const [slice, setSlice] = useState<Uint8Array>(new Uint8Array(0));
  const [loading, setLoading] = useState(false);
  const [copied, setCopied] = useState(false);

  const totalPages = Math.max(1, Math.ceil(provider.size / PAGE_SIZE));

  useEffect(() => {
    setPage(0);
  }, [provider]);

  useEffect(() => {
    let active = true;
    setLoading(true);
    const offset = page * PAGE_SIZE;
    provider
      .readSlice(offset, PAGE_SIZE)
      .then((data) => {
        if (active) {
          setSlice(data);
          setLoading(false);
        }
      })
      .catch(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [provider, page]);

  const handleJump = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = jumpInput.trim();
    if (!cleaned) return;
    const parsed = cleaned.startsWith('0x') || cleaned.startsWith('0X')
      ? parseInt(cleaned, 16)
      : parseInt(cleaned, 10);
    if (!Number.isFinite(parsed) || parsed < 0) return;
    const clamped = Math.min(parsed, Math.max(0, provider.size - 1));
    setPage(Math.floor(clamped / PAGE_SIZE));
  };

  const handleCopyPage = () => {
    const hex = Array.from(slice)
      .map((b) => b.toString(16).toUpperCase().padStart(2, '0'))
      .join(' ');
    navigator.clipboard?.writeText(hex);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };

  const rows: number[] = [];
  for (let i = 0; i < slice.length; i += BYTES_PER_ROW) {
    rows.push(i);
  }

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-[#232A38]">
        <form onSubmit={handleJump} className="flex items-center gap-1.5">
          <input
            type="text"
            value={jumpInput}
            onChange={(e) => setJumpInput(e.target.value)}
            placeholder="0x0000"
            className="w-24 px-2.5 py-1 text-xs font-mono-tabular bg-[#0B0E14] border border-[#232A38] rounded text-slate-200 placeholder:text-slate-600 focus:outline-none focus:border-red-500"
          />
          <button
            type="submit"
            className="px-2.5 py-1 text-xs font-medium bg-[#1B2230] hover:bg-[#232C3E] text-slate-200 border border-[#2A3346] rounded transition-colors whitespace-nowrap shrink-0"
          >
            Ir
          </button>
        </form>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={handleCopyPage}
            disabled={slice.length === 0}
            className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium bg-[#1B2230] hover:bg-[#232C3E] text-slate-300 border border-[#2A3346] rounded transition-colors whitespace-nowrap shrink-0 disabled:opacity-40"
          >
            {copied ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
            <span>Hex</span>
          </button>

          <button
            type="button"
            onClick={() => setPage((p) => Math.max(0, p - 1))}
            disabled={page === 0}
            aria-label="Previous hex page"
            className="p-1 bg-[#1B2230] hover:bg-[#232C3E] text-slate-300 border border-[#2A3346] rounded disabled:opacity-35 transition-colors"
          >
            <ChevronLeft className="w-3.5 h-3.5" />
          </button>
          <span className="text-xs font-mono-tabular text-slate-400 px-1">
            {page + 1}/{totalPages}
          </span>
          <button
            type="button"
            onClick={() => setPage((p) => Math.min(totalPages - 1, p + 1))}
            disabled={page >= totalPages - 1}
            aria-label="Next hex page"
            className="p-1 bg-[#1B2230] hover:bg-[#232C3E] text-slate-300 border border-[#2A3346] rounded disabled:opacity-35 transition-colors"
          >
            <ChevronRight className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {provider.size === 0 ? (
        <div className="py-8 text-center text-xs text-slate-500 font-mono-tabular">
          0 bytes (entrada vazia / dummy)
        </div>
      ) : (
        <div className="overflow-x-auto bg-[#0B0E14] border border-[#1E2532] rounded p-2.5">
          <div className="min-w-[500px] font-mono-tabular text-[11px] leading-5">
            <div className="flex items-center text-slate-500 pb-1 mb-1 border-b border-[#1A202C] select-none">
              <span className="w-20 shrink-0">Offset</span>
              <span className="flex-1 tracking-wider">00 01 02 03 04 05 06 07  08 09 0A 0B 0C 0D 0E 0F</span>
              <span className="w-36 shrink-0 pl-2">ASCII</span>
            </div>
            {loading ? (
              <div className="py-6 text-center text-slate-500">Carregando fatia...</div>
            ) : (
              rows.map((rowStart) => {
                const absOffset = baseOffset + page * PAGE_SIZE + rowStart;
                const rowBytes = slice.subarray(rowStart, rowStart + BYTES_PER_ROW);
                const hexLeft: string[] = [];
                const hexRight: string[] = [];
                let ascii = '';

                for (let c = 0; c < BYTES_PER_ROW; c++) {
                  if (c < rowBytes.length) {
                    const b = rowBytes[c];
                    const h = b.toString(16).toUpperCase().padStart(2, '0');
                    if (c < 8) hexLeft.push(h);
                    else hexRight.push(h);
                    ascii += b >= 32 && b <= 126 ? String.fromCharCode(b) : '.';
                  } else {
                    if (c < 8) hexLeft.push('  ');
                    else hexRight.push('  ');
                    ascii += ' ';
                  }
                }

                return (
                  <div
                    key={rowStart}
                    className="flex items-center hover:bg-[#151A23] px-0.5 rounded-xs"
                  >
                    <span className="w-20 shrink-0 text-slate-500 select-all">
                      {formatHexOffset(absOffset, 8)}
                    </span>
                    <span className="flex-1 text-slate-200 whitespace-pre">
                      {hexLeft.join(' ')}  {hexRight.join(' ')}
                    </span>
                    <span className="w-36 shrink-0 pl-2 text-amber-300/80 whitespace-pre">
                      {ascii}
                    </span>
                  </div>
                );
              })
            )}
          </div>
        </div>
      )}
    </div>
  );
};
