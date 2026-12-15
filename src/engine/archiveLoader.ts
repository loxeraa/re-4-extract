import { ArchiveParseResult, ParsedArchive, createMemoryProvider } from './archiveTypes';
import { parseDatArchive, packDatBlob } from './datEngine';
import { isGcaArchive, parseGcaArchive, packGcaBlob } from './gcaEngine';

export async function parseArchiveAuto(
  source: Blob | Uint8Array,
  filename: string
): Promise<ArchiveParseResult> {
  if (await isGcaArchive(source)) {
    return parseGcaArchive(source, filename);
  }
  return parseDatArchive(source, filename);
}

export async function rebuildModifiedArchive(
  archive: ParsedArchive,
  onProgress?: (done: number, total: number, currentName: string) => void
): Promise<{ blob: Blob; totalSize: number }> {
  if (archive.format === 'dat') {
    const result = await packDatBlob(
      archive.entries.map((e) => ({
        ext: e.ext,
        data: e.provider.asBlob(),
        preserveNullExt: e.isDummyExt,
      })),
      archive.endianness
    );
    return { blob: result.blob, totalSize: result.totalSize };
  }

  const nonDirEntries = archive.entries.filter((e) => !e.isDirectory);
  const result = await packGcaBlob(
    nonDirEntries.map((e) => ({
      relativePath: e.rawPath,
      data: e.provider.asBlob(),
      attributes: e.attributes,
      precomputedChecksum: e.modified ? undefined : e.checksum,
    })),
    onProgress
  );
  return { blob: result.blob, totalSize: result.totalSize };
}

export function cloneArchiveWithReplacedEntry(
  archive: ParsedArchive,
  entryId: string,
  newBytes: Uint8Array,
  newFilename?: string
): ParsedArchive {
  const provider = createMemoryProvider(newBytes);
  if (archive.format === 'dat') {
    const newExt = newFilename
      ? newFilename.split('.').pop()?.toUpperCase().slice(0, 3) || undefined
      : undefined;
    return {
      ...archive,
      dirty: true,
      entries: archive.entries.map((entry) =>
        entry.id === entryId
          ? {
              ...entry,
              ext: newExt ?? entry.ext,
              name: newExt ? `${entry.index}.${newExt}` : entry.name,
              isDummyExt: newExt ? false : entry.isDummyExt,
              size: newBytes.byteLength,
              provider,
              modified: true,
            }
          : entry
      ),
    };
  }

  return {
    ...archive,
    dirty: true,
    entries: archive.entries.map((entry) =>
      entry.id === entryId
        ? {
            ...entry,
            datasize: newBytes.byteLength,
            filesize: newBytes.byteLength,
            checksumStatus: 'unchecked' as const,
            provider,
            modified: true,
          }
        : entry
    ),
  };
}
