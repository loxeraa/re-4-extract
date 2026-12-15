export interface DataProvider {
  size: number;
  readSlice: (offset: number, length: number) => Promise<Uint8Array>;
  readAll: () => Promise<Uint8Array>;
  asBlob: () => Blob;
}

export function createBlobProvider(blob: Blob): DataProvider {
  return {
    size: blob.size,
    async readSlice(offset: number, length: number): Promise<Uint8Array> {
      const safeStart = Math.max(0, Math.min(offset, blob.size));
      const safeEnd = Math.max(safeStart, Math.min(safeStart + length, blob.size));
      const buf = await blob.slice(safeStart, safeEnd).arrayBuffer();
      return new Uint8Array(buf);
    },
    async readAll(): Promise<Uint8Array> {
      const buf = await blob.arrayBuffer();
      return new Uint8Array(buf);
    },
    asBlob(): Blob {
      return blob;
    },
  };
}

export function createMemoryProvider(bytes: Uint8Array): DataProvider {
  const safeCopy = new Uint8Array(bytes);
  return {
    size: safeCopy.byteLength,
    async readSlice(offset: number, length: number): Promise<Uint8Array> {
      const safeStart = Math.max(0, Math.min(offset, safeCopy.byteLength));
      const safeEnd = Math.max(safeStart, Math.min(safeStart + length, safeCopy.byteLength));
      return safeCopy.subarray(safeStart, safeEnd);
    },
    async readAll(): Promise<Uint8Array> {
      return safeCopy;
    },
    asBlob(): Blob {
      return new Blob([safeCopy]);
    },
  };
}

export function sourceToSliceable(source: Blob | Uint8Array): {
  size: number;
  readSlice: (offset: number, length: number) => Promise<Uint8Array>;
  sliceBlob: (offset: number, length: number) => Blob;
} {
  if (source instanceof Blob) {
    return {
      size: source.size,
      async readSlice(offset: number, length: number): Promise<Uint8Array> {
        const start = Math.max(0, Math.min(offset, source.size));
        const end = Math.max(start, Math.min(start + length, source.size));
        const buf = await source.slice(start, end).arrayBuffer();
        return new Uint8Array(buf);
      },
      sliceBlob(offset: number, length: number): Blob {
        const start = Math.max(0, Math.min(offset, source.size));
        const end = Math.max(start, Math.min(start + length, source.size));
        return source.slice(start, end);
      },
    };
  }
  const bytes = source;
  return {
    size: bytes.byteLength,
    async readSlice(offset: number, length: number): Promise<Uint8Array> {
      const start = Math.max(0, Math.min(offset, bytes.byteLength));
      const end = Math.max(start, Math.min(start + length, bytes.byteLength));
      return bytes.subarray(start, end);
    },
    sliceBlob(offset: number, length: number): Blob {
      const start = Math.max(0, Math.min(offset, bytes.byteLength));
      const end = Math.max(start, Math.min(start + length, bytes.byteLength));
      return new Blob([new Uint8Array(bytes.subarray(start, end))]);
    },
  };
}

export interface DatArchiveEntry {
  kind: 'dat';
  id: string;
  index: number;
  name: string;
  ext: string;
  isDummyExt: boolean;
  offset: number;
  size: number;
  paddedEnd: number;
  provider: DataProvider;
  modified?: boolean;
}

export interface ParsedDatArchive {
  format: 'dat';
  filename: string;
  filesize: number;
  endianness: 'little' | 'big';
  headerSize: number;
  alignment: number;
  fileCount: number;
  entries: DatArchiveEntry[];
  dirty?: boolean;
}

export interface GcaArchiveEntry {
  kind: 'gca';
  id: string;
  index: number;
  rawPath: string;
  normalizedPath: string;
  name: string;
  directory: string;
  ext: string;
  offset: number;
  datasize: number;
  filesize: number;
  compressed: number;
  attributes: number;
  filetime: bigint;
  checksum: number;
  checksumStatus?: 'unchecked' | 'valid' | 'mismatch';
  isDirectory: boolean;
  provider: DataProvider;
  modified?: boolean;
}

export interface ParsedGcaArchive {
  format: 'gca';
  filename: string;
  filesize: number;
  offsetFiletable: number;
  filetableSize: number;
  filetableChecksum: number;
  filetableChecksumValid: boolean;
  fileCount: number;
  entries: GcaArchiveEntry[];
  dirty?: boolean;
}

export type ParsedArchive = ParsedDatArchive | ParsedGcaArchive;

export type ArchiveParseResult =
  | { ok: true; archive: ParsedArchive }
  | {
      ok: false;
      code:
        | 'EMPTY_FILE'
        | 'TOO_SMALL'
        | 'NOT_RE4_ARCHIVE'
        | 'INVALID_OFFSETS'
        | 'CORRUPT_GCA'
        | 'FILE_COUNT_EXCEEDED';
      reasonPt: string;
      reasonEn: string;
    };
