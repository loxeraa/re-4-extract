import {
  ArchiveParseResult,
  DatArchiveEntry,
  ParsedDatArchive,
  createBlobProvider,
  createMemoryProvider,
  sourceToSliceable,
} from './archiveTypes';
import { detectMagicSignature } from './re4Formats';

export const DAT_BIG_ENDIAN_ONE = 0x01000000;
export const DAT_ALIGNMENT = 0x20;
export const DAT_MAXIMUM_FILE_COUNT = 0x2000;
export const DAT_HEADER_SIZE = 0x10;

export async function parseDatArchive(
  source: Blob | Uint8Array,
  filename: string
): Promise<ArchiveParseResult> {
  const sliceable = sourceToSliceable(source);
  const filesize = sliceable.size;

  if (filesize === 0) {
    return {
      ok: false,
      code: 'EMPTY_FILE',
      reasonPt: 'O arquivo está vazio (0 bytes).',
      reasonEn: 'The file is empty (0 bytes).',
    };
  }

  if (filesize < DAT_HEADER_SIZE) {
    return {
      ok: false,
      code: 'TOO_SMALL',
      reasonPt: `Arquivo muito pequeno (${filesize} bytes) para conter um cabeçalho DAT válido (mínimo 16 bytes).`,
      reasonEn: `File is too small (${filesize} bytes) to contain a valid DAT header (minimum 16 bytes).`,
    };
  }

  const headBytes = await sliceable.readSlice(0, Math.min(64, filesize));
  const magic = detectMagicSignature(headBytes);
  if (magic && !magic.isNestedDat) {
    return {
      ok: false,
      code: 'NOT_RE4_ARCHIVE',
      reasonPt: `Este arquivo não é um contêiner DAT de sala/estágio do RE4 (assinatura detectada: ${magic.label}).`,
      reasonEn: `This file is not an RE4 room/stage DAT container (detected signature: ${magic.label}).`,
    };
  }

  const headView = new DataView(headBytes.buffer, headBytes.byteOffset, headBytes.byteLength);
  let endianness: 'little' | 'big' = 'little';
  let fileCount = headView.getUint32(0, true);

  if (fileCount >= DAT_BIG_ENDIAN_ONE) {
    endianness = 'big';
    fileCount = headView.getUint32(0, false);
  }

  if (fileCount === 0 || fileCount > DAT_MAXIMUM_FILE_COUNT) {
    return {
      ok: false,
      code: 'FILE_COUNT_EXCEEDED',
      reasonPt: `Contagem de arquivos inválida (${fileCount}). Este arquivo pode estar comprimido, criptografado, ser um banco SND de PS2 ou um .dat genérico do Windows (ex.: SaveData.dat / uninst000.dat).`,
      reasonEn: `Invalid entry count (${fileCount}). This file may be compressed, encrypted, a PS2 SND audio bank, or a generic Windows .dat (e.g. SaveData.dat / uninst000.dat).`,
    };
  }

  const tableBytesLength = fileCount * 8;
  if (DAT_HEADER_SIZE + tableBytesLength > filesize) {
    return {
      ok: false,
      code: 'INVALID_OFFSETS',
      reasonPt: `Tabela de offsets excede o tamanho do arquivo (${fileCount} entradas esperadas). Não é um DAT descompactado válido do RE4.`,
      reasonEn: `Offset table exceeds file size (${fileCount} entries expected). Not a valid decompressed RE4 DAT archive.`,
    };
  }

  const tableBytes = await sliceable.readSlice(DAT_HEADER_SIZE, tableBytesLength);
  const tableView = new DataView(tableBytes.buffer, tableBytes.byteOffset, tableBytes.byteLength);
  const isLittle = endianness === 'little';

  const offsets: number[] = new Array(fileCount + 1);
  for (let i = 0; i < fileCount; i++) {
    offsets[i] = tableView.getUint32(i * 4, isLittle);
  }
  offsets[fileCount] = filesize;

  const minDataOffset = DAT_HEADER_SIZE + tableBytesLength;
  for (let i = 0; i < fileCount; i++) {
    if (offsets[i] < minDataOffset || offsets[i] > filesize || offsets[i] > offsets[i + 1]) {
      return {
        ok: false,
        code: 'INVALID_OFFSETS',
        reasonPt: `Offsets inválidos ou fora de ordem na entrada #${i} (offset 0x${offsets[i].toString(16).toUpperCase()}). Arquivo não compatível com o formato DAT do RE4.`,
        reasonEn: `Invalid or non-monotonic offset at entry #${i} (offset 0x${offsets[i].toString(16).toUpperCase()}). File does not match RE4 DAT layout.`,
      };
    }
  }

  const extTableOffset = fileCount * 4;
  const entries: DatArchiveEntry[] = new Array(fileCount);

  for (let i = 0; i < fileCount; i++) {
    const b0 = tableBytes[extTableOffset + i * 4];
    const b1 = tableBytes[extTableOffset + i * 4 + 1];
    const b2 = tableBytes[extTableOffset + i * 4 + 2];

    const isDummyExt = b0 === 0 && b1 === 0 && b2 === 0;
    let ext = 'DMY';
    if (!isDummyExt) {
      const chars: string[] = [];
      for (const b of [b0, b1, b2]) {
        if (b !== 0) {
          chars.push(String.fromCharCode(b));
        }
      }
      ext = chars.join('').trim() || 'BIN';
    }

    const offset = offsets[i];
    const size = offsets[i + 1] - offset;
    const provider =
      source instanceof Blob
        ? createBlobProvider(sliceable.sliceBlob(offset, size))
        : createMemoryProvider(source.subarray(offset, offset + size));

    entries[i] = {
      kind: 'dat',
      id: `dat-${i}`,
      index: i,
      name: `${i}.${ext}`,
      ext,
      isDummyExt,
      offset,
      size,
      paddedEnd: offsets[i + 1],
      provider,
    };
  }

  const headerSize = Math.ceil((DAT_HEADER_SIZE + fileCount * 8) / DAT_ALIGNMENT) * DAT_ALIGNMENT;

  const archive: ParsedDatArchive = {
    format: 'dat',
    filename,
    filesize,
    endianness,
    headerSize,
    alignment: DAT_ALIGNMENT,
    fileCount,
    entries,
  };

  return { ok: true, archive };
}

export interface PackDatInputEntry {
  ext: string;
  data: Uint8Array | Blob;
  preserveNullExt?: boolean;
}

export interface PackDatResult {
  blob: Blob;
  totalSize: number;
  headerSize: number;
  offsets: number[];
}

export async function packDatBlob(
  entries: PackDatInputEntry[],
  endianness: 'little' | 'big' = 'little'
): Promise<PackDatResult> {
  const count = entries.length;
  const isLittle = endianness === 'little';
  const rawHeaderBytes = DAT_HEADER_SIZE + count * 4 + count * 4;
  const headerSize =
    count === 0
      ? DAT_ALIGNMENT
      : Math.ceil(rawHeaderBytes / DAT_ALIGNMENT) * DAT_ALIGNMENT;

  const offsets: number[] = new Array(count);
  const sizes: number[] = new Array(count);

  let position = headerSize;
  for (let i = 0; i < count; i++) {
    const item = entries[i].data;
    const size = item instanceof Blob ? item.size : item.byteLength;
    sizes[i] = size;
    offsets[i] = position;
    position = Math.ceil((position + size) / DAT_ALIGNMENT) * DAT_ALIGNMENT;
  }

  const headerBuf = new Uint8Array(headerSize);
  const headerView = new DataView(headerBuf.buffer);
  headerView.setUint32(0, count, isLittle);

  for (let i = 0; i < count; i++) {
    headerView.setUint32(DAT_HEADER_SIZE + i * 4, offsets[i], isLittle);
  }

  const extStart = DAT_HEADER_SIZE + count * 4;
  for (let i = 0; i < count; i++) {
    const entry = entries[i];
    if (entry.preserveNullExt) {
      // Leave 4 zero bytes
      continue;
    }
    const cleanExt = entry.ext.replace(/[^a-zA-Z0-9_-]/g, '').toUpperCase().slice(0, 3);
    for (let c = 0; c < cleanExt.length; c++) {
      headerBuf[extStart + i * 4 + c] = cleanExt.charCodeAt(c);
    }
    // 4th byte remains 0x00 per 3sx struct format
  }

  const parts: BlobPart[] = [headerBuf];
  let totalSize = headerSize;

  for (let i = 0; i < count; i++) {
    const item = entries[i].data;
    const size = sizes[i];
    const part: BlobPart = item instanceof Blob ? item : new Uint8Array(item);
    parts.push(part);
    totalSize = offsets[i] + size;

    if (i < count - 1) {
      const nextOffset = offsets[i + 1];
      const padLen = nextOffset - totalSize;
      if (padLen > 0) {
        parts.push(new Uint8Array(padLen));
        totalSize += padLen;
      }
    }
  }

  return {
    blob: new Blob(parts, { type: 'application/octet-stream' }),
    totalSize,
    headerSize,
    offsets,
  };
}
