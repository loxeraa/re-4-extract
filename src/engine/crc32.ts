// Standard IEEE 802.3 CRC32 (matches Python binascii.crc32)

const CRC32_TABLE = new Uint32Array(256);

for (let i = 0; i < 256; i++) {
  let c = i;
  for (let k = 0; k < 8; k++) {
    c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  }
  CRC32_TABLE[i] = c >>> 0;
}

export function crc32Update(currentCrc: number, data: Uint8Array): number {
  let crc = (currentCrc ^ 0xffffffff) >>> 0;
  for (let i = 0; i < data.length; i++) {
    crc = (CRC32_TABLE[(crc ^ data[i]) & 0xff] ^ (crc >>> 8)) >>> 0;
  }
  return (crc ^ 0xffffffff) >>> 0;
}

export function crc32(data: Uint8Array): number {
  return crc32Update(0, data);
}

export async function crc32Blob(blob: Blob, chunkSize = 4 * 1024 * 1024): Promise<number> {
  let crc = 0;
  let offset = 0;
  while (offset < blob.size) {
    const end = Math.min(offset + chunkSize, blob.size);
    const buffer = await blob.slice(offset, end).arrayBuffer();
    crc = crc32Update(crc, new Uint8Array(buffer));
    offset = end;
  }
  return crc >>> 0;
}
