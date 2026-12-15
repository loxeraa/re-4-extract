import React, { useMemo, useState } from 'react';
import {
  Search,
  MapPin,
  Box,
  ArrowRight,
  FolderArchive,
  Layers,
} from 'lucide-react';
import {
  RE4_2007_MAIN_ARCHIVES,
  RE4_IMAGEPACK_RANGES,
  RE4_STAGE_META,
  RE4_VILLAGE_ROOMS,
  Re4StageCode,
} from '../data/re4VillageMap';
import { Lang } from '../i18n';

interface VillageAtlasViewProps {
  lang: Lang;
  hasOpenArchive: boolean;
  onSearchInOpenArchive: (roomId: string) => void;
  onLoadSamplePmdArchive: () => void;
}

const STAGE_TABS: Array<'ALL' | Re4StageCode> = [
  'ALL',
  'st1',
  'st2',
  'st3',
  'st4',
  'st5',
  'st0',
  'st6',
  'st7',
];

export const VillageAtlasView: React.FC<VillageAtlasViewProps> = ({
  lang,
  hasOpenArchive,
  onSearchInOpenArchive,
  onLoadSamplePmdArchive,
}) => {
  const [query, setQuery] = useState('');
  const [stageFilter, setStageFilter] = useState<'ALL' | Re4StageCode>('st1');
  const [periodFilter, setPeriodFilter] = useState<string>('ALL');

  const stageCounts = useMemo(() => {
    const counts = new Map<string, number>();
    counts.set('ALL', RE4_VILLAGE_ROOMS.length);
    for (const r of RE4_VILLAGE_ROOMS) {
      counts.set(r.stage, (counts.get(r.stage) ?? 0) + 1);
    }
    return counts;
  }, []);

  const filteredRooms = useMemo(() => {
    const q = query.trim().toLowerCase();
    return RE4_VILLAGE_ROOMS.filter((room) => {
      if (stageFilter !== 'ALL' && room.stage !== stageFilter) return false;
      if (periodFilter !== 'ALL' && room.period !== periodFilter) return false;
      if (!q) return true;
      return (
        room.roomId.toLowerCase().includes(q) ||
        room.namePt.toLowerCase().includes(q) ||
        room.nameEn.toLowerCase().includes(q) ||
        room.assetsHintPt.toLowerCase().includes(q) ||
        room.assetsHintEn.toLowerCase().includes(q) ||
        RE4_STAGE_META[room.stage].code.toLowerCase().includes(q)
      );
    });
  }, [query, stageFilter, periodFilter]);

  return (
    <div className="flex-1 overflow-y-auto bg-[#0B0E14] p-6">
      <div className="max-w-6xl mx-auto space-y-8">
        {/* Header */}
        <div className="flex flex-wrap items-start justify-between gap-4 pb-5 border-b border-[#232A38]">
          <div>
            <h1 className="text-xl font-display font-semibold text-slate-100">
              {lang === 'pt'
                ? 'Atlas Completo de Mapas (S0–S7) & ImagePack do RE4'
                : 'Complete RE4 Stage Atlas (S0–S7) & ImagePack Guide'}
            </h1>
            <p className="text-sm text-slate-400 mt-1 max-w-3xl">
              {lang === 'pt'
                ? 'Lista completa de salas (S0 Debug, S1 Vila, S2 Castelo, S3 Ilha, S4 Mercenaries, S5 Separate Ways, S6/S7 Slots) e faixas hexadecimais do ImagePack, integrada ao seletor de salas do inspetor.'
                : 'Complete room catalog (S0 Debug, S1 Village, S2 Castle, S3 Island, S4 Mercs, S5 Separate Ways, S6/S7 Slots) plus ImagePack hex pack ranges.'}
            </p>
          </div>
          <button
            type="button"
            onClick={onLoadSamplePmdArchive}
            className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium bg-red-600 hover:bg-red-500 text-white rounded transition-colors whitespace-nowrap shrink-0"
          >
            <Box className="w-3.5 h-3.5" />
            <span>
              {lang === 'pt'
                ? 'Abrir Exemplo GCA + Modelo 3D (.PMD)'
                : 'Open Sample GCA + 3D Model (.PMD)'}
            </span>
          </button>
        </div>

        {/* Where 3D Assets Live */}
        <section className="space-y-3">
          <h2 className="text-sm font-display font-semibold text-slate-200 flex items-center gap-2">
            <FolderArchive className="w-4 h-4 text-amber-400" />
            <span>
              {lang === 'pt'
                ? 'Onde estão os arquivos 3D na pasta do RE4 2007'
                : 'Where 3D Assets Are Stored in RE4 2007'}
            </span>
          </h2>
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-3">
            {RE4_2007_MAIN_ARCHIVES.map((item) => (
              <div
                key={item.filename}
                className="p-4 bg-[#10141C] border border-[#232A38] rounded-lg space-y-2"
              >
                <div className="flex items-center justify-between text-xs">
                  <span className="font-mono-tabular font-semibold text-amber-300">
                    {item.filename}
                  </span>
                  <span className="text-slate-500 font-mono-tabular">{item.format}</span>
                </div>
                <p className="text-xs text-slate-300 leading-relaxed">
                  {lang === 'pt' ? item.contentsPt : item.contentsEn}
                </p>
                <div className="pt-1 text-[11px] text-slate-500 font-mono-tabular">
                  {item.toolsHint}
                </div>
              </div>
            ))}
          </div>

          <div className="p-4 bg-[#10141C] border border-amber-500/30 rounded-lg space-y-2">
            <h3 className="text-xs font-display font-semibold text-amber-300">
              {lang === 'pt'
                ? 'Como extrair UMA sala específica (ex.: r100 — Ponte e 1ª Cabana) sem selecionar o jogo inteiro:'
                : 'How to view & export ONE room (e.g. r100 — Bridge & 1st Cabin) without loading the whole game:'}
            </h3>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-2 pt-1 text-[11px] text-slate-400">
              <div className="bg-[#0B0E14] border border-[#232A38] rounded px-3 py-2">
                <span className="text-slate-200 font-semibold block mb-0.5">
                  {lang === 'pt' ? '1. Escolha a sala no seletor' : '1. Pick room in toolbar selector'}
                </span>
                {lang === 'pt'
                  ? 'Ao abrir xscr.dat, use o menu "Escolher Sala" na barra superior (ex.: r100) ou clique "Buscar no .DAT" nesta tabela. O inspetor filtra só os PMDs daquela sala.'
                  : 'After opening xscr.dat, select a room from "Pick Room" (e.g. r100) or click "Find in .DAT" below to isolate only that room’s PMD chunks.'}
              </div>
              <div className="bg-[#0B0E14] border border-[#232A38] rounded px-3 py-2">
                <span className="text-slate-200 font-semibold block mb-0.5">
                  {lang === 'pt' ? '2. Aplicar .SMD (st1.dat–st5.dat)' : '2. Apply .SMD (st1.dat–st5.dat)'}
                </span>
                {lang === 'pt'
                  ? 'Clique em "Montar Sala r100" e carregue st1.dat (para r1xx), st2.dat (r2xx), st3.dat (r3xx), st4.dat (r4xx) ou st5.dat (r5xx) para posicionar tudo no espaço 3D real.'
                  : 'Click "Mount Room r100" and load st1.dat (r1xx), st2.dat (r2xx), st3.dat (r3xx), st4.dat (r4xx) or st5.dat (r5xx) to snap every chunk to world coordinates.'}
              </div>
              <div className="bg-[#0B0E14] border border-[#232A38] rounded px-3 py-2">
                <span className="text-slate-200 font-semibold block mb-0.5">
                  {lang === 'pt' ? '3. Exportar Mapa Separado (.GLB / .ZIP)' : '3. Export Separated Map (.GLB / .ZIP)'}
                </span>
                {lang === 'pt'
                  ? 'Exporte apenas os PMDs daquela sala em .GLB ou .ZIP (.OBJ/.MTL + texturas .PNG) mantendo cada peça como objeto individual.'
                  : 'Export that single room to .GLB or .ZIP (.OBJ/.MTL + .PNG textures) with every mesh cleanly separated.'}
              </div>
            </div>
          </div>
        </section>

        {/* Full Stage Table S0-S7 */}
        <section className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="text-sm font-display font-semibold text-slate-200 flex items-center gap-2">
              <MapPin className="w-4 h-4 text-red-500" />
              <span>
                {lang === 'pt'
                  ? 'Lista Completa de Stages & Salas (S0 – S7)'
                  : 'Complete Stage & Room List (S0 – S7)'}
              </span>
            </h2>

            <div className="flex flex-wrap items-center gap-2">
              <select
                value={periodFilter}
                onChange={(e) => setPeriodFilter(e.target.value)}
                className="px-2.5 py-1.5 text-xs bg-[#10141C] border border-[#232A38] rounded text-slate-300 focus:outline-none focus:border-red-500"
              >
                <option value="ALL">{lang === 'pt' ? 'Todos os períodos' : 'All periods'}</option>
                <option value="Dia / Início">Dia / Início</option>
                <option value="Noite">Noite</option>
                <option value="Cutscene / Transição">Cutscene / Transição</option>
                <option value="Campanha / Área">Campanha / Área</option>
                <option value="Debug / Crash">Debug / Crash</option>
              </select>

              <div className="relative w-64">
                <Search className="w-3.5 h-3.5 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder={lang === 'pt' ? 'Buscar r100, krauser, vila...' : 'Search r100, krauser, village...'}
                  className="w-full pl-8 pr-3 py-1.5 text-xs bg-[#10141C] border border-[#232A38] rounded text-slate-200 placeholder:text-slate-500 focus:outline-none focus:border-red-500"
                />
              </div>
            </div>
          </div>

          {/* Stage Selector Bar */}
          <div className="flex flex-wrap items-center gap-1.5 p-1.5 bg-[#10141C] border border-[#232A38] rounded-md">
            {STAGE_TABS.map((st) => {
              const count = stageCounts.get(st) ?? 0;
              const label =
                st === 'ALL'
                  ? lang === 'pt'
                    ? 'Todos'
                    : 'All'
                  : RE4_STAGE_META[st].code;
              const sub =
                st === 'ALL'
                  ? ''
                  : st === 'st1'
                  ? ' Vila'
                  : st === 'st2'
                  ? ' Castelo'
                  : st === 'st3'
                  ? ' Ilha'
                  : st === 'st4'
                  ? ' Mercs'
                  : st === 'st5'
                  ? ' Ada'
                  : '';
              return (
                <button
                  key={st}
                  type="button"
                  onClick={() => {
                    setStageFilter(st);
                    setPeriodFilter('ALL');
                  }}
                  className={`px-3 py-1.5 text-xs rounded transition-colors whitespace-nowrap ${
                    stageFilter === st
                      ? 'bg-red-600/20 text-red-200 border border-red-500/40 font-medium'
                      : 'text-slate-400 hover:text-slate-200 hover:bg-[#171D28]'
                  }`}
                >
                  {label}
                  {sub} <span className="text-slate-500 font-mono-tabular">({count})</span>
                </button>
              );
            })}
          </div>

          <div className="border border-[#232A38] rounded-lg overflow-hidden bg-[#10141C]">
            <table className="w-full border-collapse text-xs">
              <thead className="bg-[#141924] border-b border-[#232A38] text-slate-400">
                <tr className="h-9">
                  <th className="w-20 px-4 text-left font-medium">ID</th>
                  <th className="w-24 px-3 text-left font-medium">Stage</th>
                  <th className="w-36 px-3 text-left font-medium">Período / Tipo</th>
                  <th className="w-72 px-3 text-left font-medium">Localização</th>
                  <th className="px-3 text-left font-medium">Cenário / Notas</th>
                  <th className="w-32 px-4 text-right font-medium">Filtrar</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#181E29]">
                {filteredRooms.map((room) => (
                  <tr key={room.roomId} className="hover:bg-[#141A24] text-slate-300">
                    <td className="px-4 py-2.5 font-mono-tabular font-semibold text-amber-300">
                      {room.roomId}
                    </td>
                    <td className="px-3 py-2.5 font-mono-tabular text-slate-400">
                      {RE4_STAGE_META[room.stage].code}{' '}
                      <span className="text-slate-500">({room.stage})</span>
                    </td>
                    <td className="px-3 py-2.5 text-slate-400">{room.period}</td>
                    <td className="px-3 py-2.5 font-medium text-slate-100">
                      {lang === 'pt' ? room.namePt : room.nameEn}
                    </td>
                    <td className="px-3 py-2.5 text-slate-400">
                      {lang === 'pt' ? room.assetsHintPt : room.assetsHintEn}
                    </td>
                    <td className="px-4 py-2.5 text-right">
                      <button
                        type="button"
                        onClick={() => onSearchInOpenArchive(room.roomId)}
                        disabled={!hasOpenArchive}
                        title={
                          hasOpenArchive
                            ? `Filtrar ${room.roomId}_ no arquivo aberto`
                            : 'Abra xscr.dat ou st1–st5.dat primeiro'
                        }
                        className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium bg-[#1B2230] hover:bg-[#232C3E] disabled:opacity-35 text-slate-200 border border-[#2D3648] rounded transition-colors whitespace-nowrap"
                      >
                        <span>{lang === 'pt' ? 'Abrir Sala' : 'Filter Room'}</span>
                        <ArrowRight className="w-3 h-3" />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        {/* ImagePack Reference (RE4 UHD Hex IDs) */}
        <section className="space-y-3 pb-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-sm font-display font-semibold text-slate-200 flex items-center gap-2">
              <Layers className="w-4 h-4 text-sky-400" />
              <span>
                {lang === 'pt'
                  ? 'Referência de Faixas Hexadecimais — Pasta ImagePack (RE4 UHD)'
                  : 'Hex Pack Ranges — ImagePack Folder Reference (RE4 UHD)'}
              </span>
            </h2>
            <span className="text-[11px] text-slate-500 font-mono-tabular">
              {lang === 'pt'
                ? 'Ordem hex: 001–009, 00a–00f, 010–019, 01a–01f | Final 00 = JP, 01 = EN'
                : 'Hex order: 001–009, 00a–00f, 010–01f | Suffix 00 = JP, 01 = EN'}
            </span>
          </div>

          <div className="border border-[#232A38] rounded-lg overflow-hidden bg-[#10141C]">
            <table className="w-full border-collapse text-xs">
              <thead className="bg-[#141924] border-b border-[#232A38] text-slate-400">
                <tr className="h-9">
                  <th className="w-48 px-4 text-left font-medium">
                    {lang === 'pt' ? 'Faixa Hexadecimal' : 'Hex Range'}
                  </th>
                  <th className="w-60 px-3 text-left font-medium">
                    {lang === 'pt' ? 'Categoria' : 'Category'}
                  </th>
                  <th className="px-3 text-left font-medium">
                    {lang === 'pt' ? 'Conteúdo / Observações' : 'Notes'}
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#181E29]">
                {RE4_IMAGEPACK_RANGES.map((pack) => (
                  <tr key={pack.rangeStart} className="hover:bg-[#141A24] text-slate-300">
                    <td className="px-4 py-2.5 font-mono-tabular text-sky-300">
                      {pack.rangeEnd ? `${pack.rangeStart} – ${pack.rangeEnd}` : pack.rangeStart}
                    </td>
                    <td className="px-3 py-2.5 font-medium text-slate-100">
                      {lang === 'pt' ? pack.categoryPt : pack.categoryEn}
                    </td>
                    <td className="px-3 py-2.5 text-slate-400">
                      {lang === 'pt' ? pack.notesPt : pack.notesEn}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      </div>
    </div>
  );
};
