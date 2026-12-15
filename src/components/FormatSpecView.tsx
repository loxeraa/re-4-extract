import React from 'react';
import { RE4_KNOWN_EXTENSIONS } from '../engine/re4Formats';
import { Lang, TRANSLATIONS } from '../i18n';

interface FormatSpecViewProps {
  lang: Lang;
}

export const FormatSpecView: React.FC<FormatSpecViewProps> = ({ lang }) => {
  const t = TRANSLATIONS[lang];

  return (
    <div className="flex-1 overflow-y-auto bg-[#0B0E14] p-6">
      <div className="max-w-5xl mx-auto space-y-8">
        <div className="pb-5 border-b border-[#232A38]">
          <h1 className="text-xl font-display font-semibold text-slate-100">{t.guideTitle}</h1>
          <p className="text-sm text-slate-400 mt-1">
            {lang === 'pt'
              ? 'Estrutura binária exata suportada por esta ferramenta para modding de Resident Evil 4 (2005 GC/PS2/Wii e 2007 PC).'
              : 'Exact binary structures supported by this tool for Resident Evil 4 (2005 GC/PS2/Wii and 2007 PC) modding.'}
          </p>
        </div>

        {/* Two Format Specs */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          <div className="p-5 bg-[#10141C] border border-[#232A38] rounded-lg space-y-3">
            <h2 className="text-base font-display font-semibold text-slate-100">
              01. Contêiner DAT (Salas &amp; Assets)
            </h2>
            <p className="text-xs text-slate-400 leading-relaxed">
              {lang === 'pt'
                ? 'Usado em arquivos de sala (r100.dat, em10.dat, etc.). Detecta automaticamente Little Endian (PC/PS2) ou Big Endian (GameCube/Wii quando os 4 primeiros bytes são >= 0x01000000).'
                : 'Used for room and asset packages (r100.dat, em10.dat, etc.). Auto-detects Little Endian (PC/PS2) or Big Endian (GameCube/Wii when the first uint32 LE is >= 0x01000000).'}
            </p>
            <div className="bg-[#0B0E14] border border-[#1E2532] rounded p-3 font-mono-tabular text-[11px] text-slate-300 space-y-1">
              <div>0x00 (4B) : FileCount (uint32 LE/BE, max 0x2000)</div>
              <div>0x04 (12B): Padding (0x00)</div>
              <div>0x10 (4B*N): FileOffsets[N]</div>
              <div>Table+4B*N : FileExtensions[N] (struct &quot;3sx&quot;, 0x000000 = DMY)</div>
              <div>Aligned 0x20 (32 bytes) : Payloads sequenciais</div>
            </div>
          </div>

          <div className="p-5 bg-[#10141C] border border-[#232A38] rounded-lg space-y-3">
            <h2 className="text-base font-display font-semibold text-slate-100">
              02. Contêiner GCA (RE4 2007 PC)
            </h2>
            <p className="text-xs text-slate-400 leading-relaxed">
              {lang === 'pt'
                ? 'Usado nos pacotes principais da versão 2007 PC (xfile.dat, xscr.dat, st1.dat–st5.dat, ss.dat, ogg.dat). Armazena nomes relativos completos, timestamps FILETIME e checksums CRC32.'
                : 'Used for main 2007 PC packages (xfile.dat, xscr.dat, st1.dat–st5.dat, ss.dat, ogg.dat). Stores full relative paths, Windows FILETIME timestamps, and CRC32 checksums.'}
            </p>
            <div className="bg-[#0B0E14] border border-[#1E2532] rounded p-3 font-mono-tabular text-[11px] text-slate-300 space-y-1">
              <div>0x00 (16B) : &quot;GCAX&quot; + OffsetFiletable (uint32 LE at 0x08)</div>
              <div>0x10..End  : Payloads sequenciais dos arquivos</div>
              <div>Filetable  : &quot;GCA3&quot; (32B header, Size, CRC32, Count)</div>
              <div>Entries    : Count * 32B (CRC32, Attr, FILETIME, Sizes)</div>
              <div>Strings    : Count * (uint16 len + relative path)</div>
            </div>
          </div>
        </div>

        {/* Known Extensions Table */}
        <div className="border border-[#232A38] rounded-lg overflow-hidden bg-[#10141C]">
          <div className="px-4 py-3 border-b border-[#232A38] text-sm font-display font-medium text-slate-100">
            {lang === 'pt'
              ? 'Extensões Internas Reconhecidas do RE4'
              : 'Recognized Internal RE4 Extensions'}
          </div>
          <table className="w-full border-collapse text-xs">
            <thead className="bg-[#141924] border-b border-[#232A38] text-slate-400">
              <tr className="h-9">
                <th className="w-24 px-4 text-left font-medium">Ext</th>
                <th className="w-56 px-4 text-left font-medium">Tipo</th>
                <th className="px-4 text-left font-medium">Função no Jogo</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#181E29]">
              {Object.values(RE4_KNOWN_EXTENSIONS).map((meta) => (
                <tr key={meta.ext} className="h-9 hover:bg-[#141A24]">
                  <td className="px-4 font-mono-tabular font-medium text-amber-300">
                    .{meta.ext}
                  </td>
                  <td className="px-4 text-slate-200">
                    {lang === 'pt' ? meta.labelPt : meta.labelEn}
                  </td>
                  <td className="px-4 text-slate-400">
                    {lang === 'pt' ? meta.descriptionPt : meta.descriptionEn}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
