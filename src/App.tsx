import React, { useRef, useState } from 'react';
import { FolderOpen } from 'lucide-react';
import { parseArchiveAuto } from './engine/archiveLoader';
import { generateSampleGcaFile } from './engine/sampleGenerator';
import {
  ArchiveInspectorView,
  ArchiveStackFrame,
} from './components/ArchiveInspectorView';
import { VillageAtlasView } from './components/VillageAtlasView';
import { PackerWorkbenchView } from './components/PackerWorkbenchView';
import { BatchConvertView } from './components/BatchConvertView';
import { FormatSpecView } from './components/FormatSpecView';
import { Lang, TRANSLATIONS } from './i18n';

type ActiveSection = 'inspector' | 'atlas' | 'packer' | 'batch' | 'guide';

export default function App() {
  const [lang, setLang] = useState<Lang>('pt');
  const [section, setSection] = useState<ActiveSection>('inspector');
  const [stack, setStack] = useState<ArchiveStackFrame[]>([]);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [externalSearch, setExternalSearch] = useState<{ query: string; nonce: number } | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const t = TRANSLATIONS[lang];

  const handleOpenFileSelected = async (file: File) => {
    setErrorMsg(null);
    setSection('inspector');
    const res = await parseArchiveAuto(file, file.name);
    if (!res.ok) {
      setErrorMsg(lang === 'pt' ? res.reasonPt : res.reasonEn);
      return;
    }
    setStack([{ archive: res.archive }]);
  };

  const handleLoadSamplePmdArchive = async () => {
    setErrorMsg(null);
    const sample = await generateSampleGcaFile();
    const res = await parseArchiveAuto(sample.blob, sample.filename);
    if (res.ok) {
      setStack([{ archive: res.archive }]);
      setSection('inspector');
      setExternalSearch({ query: 'prop_crate.pmd', nonce: Date.now() });
    }
  };

  return (
    <div className="h-screen w-screen flex flex-col overflow-hidden bg-[#0B0E14] text-slate-100">
      <input
        ref={fileInputRef}
        type="file"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) handleOpenFileSelected(f);
          e.target.value = '';
        }}
      />

      {/* 3-Zone Top Bar Contract */}
      <header className="h-14 shrink-0 flex items-center justify-between gap-8 px-6 border-b border-[#232A38] bg-[#0F131A]">
        {/* Zone 1: Single-line Brand wordmark */}
        <a
          href="#inspector"
          onClick={(e) => {
            e.preventDefault();
            setSection('inspector');
          }}
          className="text-base font-display font-semibold tracking-tight text-slate-100 whitespace-nowrap shrink-0"
        >
          {t.brand}
        </a>

        {/* Zone 2: 5 concise single-line nav links */}
        <nav className="flex items-center gap-6 text-sm font-medium">
          <button
            type="button"
            onClick={() => setSection('inspector')}
            className={`py-1 border-b-2 transition-colors whitespace-nowrap shrink-0 ${
              section === 'inspector'
                ? 'border-red-500 text-slate-100'
                : 'border-transparent text-slate-400 hover:text-slate-200'
            }`}
          >
            {t.navInspector}
          </button>
          <button
            type="button"
            onClick={() => setSection('atlas')}
            className={`py-1 border-b-2 transition-colors whitespace-nowrap shrink-0 ${
              section === 'atlas'
                ? 'border-red-500 text-slate-100'
                : 'border-transparent text-slate-400 hover:text-slate-200'
            }`}
          >
            {t.navAtlas}
          </button>
          <button
            type="button"
            onClick={() => setSection('packer')}
            className={`py-1 border-b-2 transition-colors whitespace-nowrap shrink-0 ${
              section === 'packer'
                ? 'border-red-500 text-slate-100'
                : 'border-transparent text-slate-400 hover:text-slate-200'
            }`}
          >
            {t.navPacker}
          </button>
          <button
            type="button"
            onClick={() => setSection('batch')}
            className={`py-1 border-b-2 transition-colors whitespace-nowrap shrink-0 ${
              section === 'batch'
                ? 'border-red-500 text-slate-100'
                : 'border-transparent text-slate-400 hover:text-slate-200'
            }`}
          >
            {t.navBatch}
          </button>
          <button
            type="button"
            onClick={() => setSection('guide')}
            className={`py-1 border-b-2 transition-colors whitespace-nowrap shrink-0 ${
              section === 'guide'
                ? 'border-red-500 text-slate-100'
                : 'border-transparent text-slate-400 hover:text-slate-200'
            }`}
          >
            {t.navGuide}
          </button>
        </nav>

        {/* Zone 3: 1 primary action */}
        <div className="flex items-center gap-3 shrink-0">
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium text-white bg-red-600 hover:bg-red-500 rounded-md transition-colors whitespace-nowrap shrink-0"
          >
            <FolderOpen className="w-3.5 h-3.5" />
            <span>{t.openArchiveBtn}</span>
          </button>
        </div>
      </header>

      {/* Workspace Body */}
      <div className="flex-1 flex flex-col min-h-0 overflow-hidden">
        {section === 'inspector' && (
          <ArchiveInspectorView
            stack={stack}
            onSetStack={setStack}
            lang={lang}
            onTriggerOpenFile={() => fileInputRef.current?.click()}
            errorMsg={errorMsg}
            onSetError={setErrorMsg}
            externalSearch={externalSearch}
          />
        )}
        {section === 'atlas' && (
          <VillageAtlasView
            lang={lang}
            hasOpenArchive={stack.length > 0}
            onSearchInOpenArchive={(roomId) => {
              setSection('inspector');
              setExternalSearch({ query: roomId, nonce: Date.now() });
            }}
            onLoadSamplePmdArchive={handleLoadSamplePmdArchive}
          />
        )}
        {section === 'packer' && <PackerWorkbenchView lang={lang} />}
        {section === 'batch' && <BatchConvertView lang={lang} />}
        {section === 'guide' && <FormatSpecView lang={lang} />}
      </div>

      {/* Quiet Footer with language switch */}
      <footer className="h-8 shrink-0 px-6 border-t border-[#1C222E] bg-[#0F131A] flex items-center justify-between text-xs text-slate-500">
        <span>Resident Evil 4 (2005 / 2007) DAT, GCA &amp; 3D Asset Studio</span>
        <button
          type="button"
          onClick={() => setLang((prev) => (prev === 'pt' ? 'en' : 'pt'))}
          className="text-slate-400 hover:text-slate-200 transition-colors whitespace-nowrap shrink-0"
        >
          Idioma / Language: {lang === 'pt' ? 'PT-BR' : 'EN'}
        </button>
      </footer>
    </div>
  );
}
