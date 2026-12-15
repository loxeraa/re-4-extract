import {
  ArchiveParseResult,
  GcaArchiveEntry,
  ParsedGcaArchive,
  createBlobProvider,
  createMemoryProvider,
  sourceToSliceable,
} from './archiveTypes';
import { crc32, crc32Blob } from './crc32';
import { dateToFiletime } from './filetime';

export const GCA_HEADER_SIG = 'GCAX';
export const GCA_FILETABLE_SIG = 'GCA3';
export const GCA_HEADER_SIZE = 0x10;
export const GCA_FILETABLE_HEADER_SIZE = 0x20;
export const GCA_FILEENTRY_SIZE = 0x20;

const textDecoder = new TextDecoder('utf-8');
const textEncoder = new TextEncoder();

export async function isGcaArchive(source: Blob | Uint8Array): Promise<boolean> {
  const sliceable = sourceToSliceable(source);
  if (sliceable.size < 4) return false;
  const sig = await sliceable.readSlice(0, 4);
  return (
    sig[0] === 0x47 && // G
    sig[1] === 0x43 && // C
    sig[2] === 0x41 && // A
    sig[3] === 0x58    // X
  );
}

export async function parseGcaArchive(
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

  if (filesize < GCA_HEADER_SIZE + GCA_FILETABLE_HEADER_SIZE) {
    return {
      ok: false,
      code: 'TOO_SMALL',
      reasonPt: 'Arquivo muito pequeno para conter um cabeçalho GCAX válido.',
      reasonEn: 'File is too small to contain a valid GCAX header.',
    };
  }

  const headerBytes = await sliceable.readSlice(0, GCA_HEADER_SIZE);
  const sig = String.fromCharCode(headerBytes[0], headerBytes[1], headerBytes[2], headerBytes[3]);
  if (sig !== GCA_HEADER_SIG) {
    return {
      ok: false,
      code: 'CORRUPT_GCA',
      reasonPt: `Assinatura inválida ("${sig}"). Esperado "GCAX".`,
      reasonEn: `Invalid signature ("${sig}"). Expected "GCAX".`,
    };
  }

  const headerView = new DataView(headerBytes.buffer, headerBytes.byteOffset, headerBytes.byteLength);
  const offsetFiletableBig = headerView.getBigUint64(0x08, true);
  const offsetFiletable = Number(offsetFiletableBig);

  if (offsetFiletable < GCA_HEADER_SIZE || offsetFiletable + GCA_FILETABLE_HEADER_SIZE > filesize) {
    return {
      ok: false,
      code: 'CORRUPT_GCA',
      reasonPt: `Offset da tabela de arquivos inválido (0x${offsetFiletable.toString(16).toUpperCase()}).`,
      reasonEn: `Invalid filetable offset (0x${offsetFiletable.toString(16).toUpperCase()}).`,
    };
  }

  const filetableLength = filesize - offsetFiletable;
  const filetableBytes = await sliceable.readSlice(offsetFiletable, filetableLength);
  const ftView = new DataView(
    filetableBytes.buffer,
    filetableBytes.byteOffset,
    filetableBytes.byteLength
  );

  const ftSig = String.fromCharCode(
    filetableBytes[0],
    filetableBytes[1],
    filetableBytes[2],
    filetableBytes[3]
  );
  if (ftSig !== GCA_FILETABLE_SIG) {
    return {
      ok: false,
      code: 'CORRUPT_GCA',
      reasonPt: `Assinatura da tabela de arquivos inválida ("${ftSig}"). Esperado "GCA3".`,
      reasonEn: `Invalid filetable signature ("${ftSig}"). Expected "GCA3".`,
    };
  }

  const ftSize = Number(ftView.getBigUint64(0x08, true));
  const ftChecksum = ftView.getUint32(0x14, true);
  const count = Number(ftView.getBigUint64(0x18, true));

  if (ftSize !== filetableLength || count * GCA_FILEENTRY_SIZE > ftSize) {
    return {
      ok: false,
      code: 'CORRUPT_GCA',
      reasonPt: `Tamanho da tabela GCA3 inconsistente (${ftSize} bytes declarados vs ${filetableLength} disponíveis).`,
      reasonEn: `Inconsistent GCA3 filetable size (${ftSize} declared vs ${filetableLength} remaining).`,
    };
  }

  // Verify GCA3 filetable CRC32 (Checksum field at 0x14..0x18 zeroed during calculation)
  const zeroedFt = new Uint8Array(filetableBytes);
  zeroedFt[0x14] = 0;
  zeroedFt[0x15] = 0;
  zeroedFt[0x16] = 0;
  zeroedFt[0x17] = 0;
  const computedFtCrc = crc32(zeroedFt);
  const filetableChecksumValid = computedFtCrc === ftChecksum;

  const entriesMeta: Array<{
    checksum: number;
    attributes: number;
    filetime: bigint;
    datasize: number;
    compressed: number;
    filesize: number;
  }> = new Array(count);

  let cursor = GCA_FILETABLE_HEADER_SIZE;
  for (let i = 0; i < count; i++) {
    const checksum = ftView.getUint32(cursor + 0x00, true);
    const attributes = ftView.getUint32(cursor + 0x04, true);
    const filetime = ftView.getBigUint64(cursor + 0x08, true);
    const uncompressed64 = Number(ftView.getBigUint64(cursor + 0x10, true));
    const compressed64 = Number(ftView.getBigUint64(cursor + 0x18, true));
    // Handle both JADERLINK (0x10=uncomp64, 0x18=comp64) and Python GCA.py (0x10=datasize32, 0x14=0, 0x18=filesize32)
    const datasize = compressed64 > 0 && compressed64 <= filesize ? compressed64 : uncompressed64;
    const compressed = compressed64 !== uncompressed64 && compressed64 > 0 ? compressed64 : 0;

    entriesMeta[i] = {
      checksum,
      attributes,
      filetime,
      datasize,
      compressed,
      filesize: uncompressed64 || datasize,
    };
    cursor += GCA_FILEENTRY_SIZE;
  }

  const rawPaths: string[] = new Array(count);
  for (let i = 0; i < count; i++) {
    if (cursor + 2 > filetableBytes.byteLength) {
      return {
        ok: false,
        code: 'CORRUPT_GCA',
        reasonPt: `Tabela de nomes truncada na entrada #${i}.`,
        reasonEn: `Truncated filename table at entry #${i}.`,
      };
    }
    const nameLen = ftView.getUint16(cursor, true);
    cursor += 2;
    if (cursor + nameLen > filetableBytes.byteLength) {
      return {
        ok: false,
        code: 'CORRUPT_GCA',
        reasonPt: `Nome de arquivo truncado na entrada #${i}.`,
        reasonEn: `Truncated filename string at entry #${i}.`,
      };
    }
    rawPaths[i] = textDecoder.decode(filetableBytes.subarray(cursor, cursor + nameLen));
    cursor += nameLen;
  }

  let dataOffset = GCA_HEADER_SIZE;
  const entries: GcaArchiveEntry[] = new Array(count);

  for (let i = 0; i < count; i++) {
    const meta = entriesMeta[i];
    const rawPath = rawPaths[i];
    const normalizedPath = rawPath.replace(/\\/g, '/').replace(/^\/+/, '');
    const lastSlash = normalizedPath.lastIndexOf('/');
    const name = lastSlash >= 0 ? normalizedPath.slice(lastSlash + 1) : normalizedPath;
    const directory = lastSlash >= 0 ? normalizedPath.slice(0, lastSlash) : '';
    const dotIdx = name.lastIndexOf('.');
    const ext = dotIdx > 0 ? name.slice(dotIdx + 1).toUpperCase() : '';
    const isDirectory = (meta.attributes & 0x10) !== 0 && meta.datasize === 0;

    const entryOffset = dataOffset;
    const provider =
      source instanceof Blob
        ? createBlobProvider(sliceable.sliceBlob(entryOffset, meta.datasize))
        : createMemoryProvider(source.subarray(entryOffset, entryOffset + meta.datasize));

    entries[i] = {
      kind: 'gca',
      id: `gca-${i}`,
      index: i,
      rawPath,
      normalizedPath,
      name,
      directory,
      ext,
      offset: entryOffset,
      datasize: meta.datasize,
      filesize: meta.filesize,
      compressed: meta.compressed,
      attributes: meta.attributes,
      filetime: meta.filetime,
      checksum: meta.checksum,
      checksumStatus: 'unchecked',
      isDirectory,
      provider,
    };

    dataOffset += meta.datasize;
  }

  const archive: ParsedGcaArchive = {
    format: 'gca',
    filename,
    filesize,
    offsetFiletable,
    filetableSize: ftSize,
    filetableChecksum: ftChecksum,
    filetableChecksumValid,
    fileCount: count,
    entries,
  };

  return { ok: true, archive };
}

export async function verifyGcaEntryChecksum(entry: GcaArchiveEntry): Promise<boolean> {
  if (entry.isDirectory || entry.datasize === 0) {
    return entry.checksum === 0 || entry.checksum === 0xffffffff;
  }
  const computed = await crc32Blob(entry.provider.asBlob());
  return computed === (entry.checksum >>> 0);
}

export interface PackGcaInputEntry {
  relativePath: string;
  data: Uint8Array | Blob;
  lastModified?: number;
  attributes?: number;
  precomputedChecksum?: number;
}

export interface PackGcaResult {
  blob: Blob;
  totalSize: number;
  offsetFiletable: number;
  filetableChecksum: number;
}

export async function packGcaBlob(
  entries: PackGcaInputEntry[],
  onProgress?: (done: number, total: number, currentName: string) => void
): Promise<PackGcaResult> {
  const count = entries.length;
  const entryBuffersSize = count * GCA_FILEENTRY_SIZE;
  const entryTable = new Uint8Array(entryBuffersSize);
  const entryView = new DataView(entryTable.buffer);

  const stringChunks: Uint8Array[] = [];
  let totalStringsLen = 0;
  let totalDataSize = 0;

  const dataParts: BlobPart[] = [];

  for (let i = 0; i < count; i++) {
    const entry = entries[i];
    // Convert forward slashes to Windows backslashes to match RE4 2007 GCA conventions
    const winPath = entry.relativePath.replace(/\//g, '\\').replace(/^\\+/, '');
    if (onProgress) {
      onProgress(i, count, winPath);
    }

    const pathBytes = textEncoder.encode(winPath);
    const strRec = new Uint8Array(2 + pathBytes.byteLength);
    new DataView(strRec.buffer).setUint16(0, pathBytes.byteLength, true);
    strRec.set(pathBytes, 2);
    stringChunks.push(strRec);
    totalStringsLen += strRec.byteLength;

    let size = 0;
    let checksum = entry.precomputedChecksum;

    if (entry.data instanceof Blob) {
      size = entry.data.size;
      if (checksum === undefined) {
        checksum = await crc32Blob(entry.data);
      }
      dataParts.push(entry.data);
    } else {
      size = entry.data.byteLength;
      if (checksum === undefined) {
        checksum = crc32(entry.data);
      }
      dataParts.push(new Uint8Array(entry.data));
    }

    totalDataSize += size;

    const mtime = entry.lastModified ? new Date(entry.lastModified) : new Date();
    const filetime = dateToFiletime(mtime);
    const attributes = entry.attributes ?? 0x20; // FILE_ATTRIBUTE_ARCHIVE

    const base = i * GCA_FILEENTRY_SIZE;
    entryView.setUint32(base + 0x00, checksum >>> 0, true);
    entryView.setUint32(base + 0x04, attributes >>> 0, true);
    entryView.setBigUint64(base + 0x08, filetime, true);
    entryView.setBigUint64(base + 0x10, BigInt(size), true); // UncompressedDataSize
    entryView.setBigUint64(base + 0x18, BigInt(size), true); // CompressedDataSize
  }

  if (onProgress) {
    onProgress(count, count, 'Finalizing GCA3 filetable...');
  }

  const stringsBuf = new Uint8Array(totalStringsLen);
  let strCursor = 0;
  for (const chunk of stringChunks) {
    stringsBuf.set(chunk, strCursor);
    strCursor += chunk.byteLength;
  }

  const filetableSize = GCA_FILETABLE_HEADER_SIZE + entryBuffersSize + totalStringsLen;
  const ftHeader = new Uint8Array(GCA_FILETABLE_HEADER_SIZE);
  ftHeader.set(textEncoder.encode(GCA_FILETABLE_SIG), 0);
  const ftView = new DataView(ftHeader.buffer);
  ftView.setBigUint64(0x08, BigInt(filetableSize), true);
  ftView.setUint32(0x14, 0, true); // Checksum zeroed for CRC calc
  ftView.setBigUint64(0x18, BigInt(count), true);

  // Compute CRC32 across ftHeader (with Checksum=0) + entryTable + stringsBuf
  const combinedFt = new Uint8Array(filetableSize);
  combinedFt.set(ftHeader, 0);
  combinedFt.set(entryTable, GCA_FILETABLE_HEADER_SIZE);
  combinedFt.set(stringsBuf, GCA_FILETABLE_HEADER_SIZE + entryBuffersSize);
  const ftChecksum = crc32(combinedFt);
  new DataView(combinedFt.buffer).setUint32(0x14, ftChecksum, true);

  const offsetFiletable = GCA_HEADER_SIZE + totalDataSize;
  const gcaHeader = new Uint8Array(GCA_HEADER_SIZE);
  gcaHeader.set(textEncoder.encode(GCA_HEADER_SIG), 0);
  new DataView(gcaHeader.buffer).setBigUint64(0x08, BigInt(offsetFiletable), true);

  const parts: BlobPart[] = [gcaHeader, ...dataParts, combinedFt];
  const totalSize = GCA_HEADER_SIZE + totalDataSize + filetableSize;

  return {
    blob: new Blob(parts, { type: 'application/octet-stream' }),
    totalSize,
    offsetFiletable,
    filetableChecksum: ftChecksum,
  };
}

export function buildIdxGcaContent(entries: Array<{ rawPath: string }>): string {
  const lines = [
    '# Generated by RE4 Archive Studio (compatible with JADERLINK RE4-2007-GCA-TOOL)',
    '',
  ];
  for (const entry of entries) {
    lines.push(entry.rawPath);
  }
  return lines.join('\n');
}
