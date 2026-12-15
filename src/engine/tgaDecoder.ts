// Pure TypeScript TGA (TARGA) image decoder supporting uncompressed & RLE RGB/RGBA/Grayscale

export interface DecodedTgaImage {
  width: number;
  height: number;
  rgba: Uint8ClampedArray;
}

export function decodeTga(bytes: Uint8Array): DecodedTgaImage | null {
  if (bytes.byteLength < 18) return null;

  const idLength = bytes[0];
  const colorMapType = bytes[1];
  const imageType = bytes[2];
  // 2 = uncompressed true-color, 3 = uncompressed grayscale, 10 = RLE true-color, 11 = RLE grayscale
  if (![2, 3, 10, 11].includes(imageType) || colorMapType !== 0) {
    return null;
  }

  const width = bytes[12] | (bytes[13] << 8);
  const height = bytes[14] | (bytes[15] << 8);
  const bpp = bytes[16];
  const descriptor = bytes[17];

  if (width <= 0 || height <= 0 || width > 8192 || height > 8192) return null;
  if (![8, 16, 24, 32].includes(bpp)) return null;

  const bytesPerPixel = bpp >> 3;
  const totalPixels = width * height;
  const rgba = new Uint8ClampedArray(totalPixels * 4);
  const topToBottom = (descriptor & 0x20) !== 0;

  let offset = 18 + idLength;
  if (offset >= bytes.byteLength) return null;

  const writePixel = (pixelIdx: number, srcOffset: number) => {
    const x = pixelIdx % width;
    const rawY = Math.floor(pixelIdx / width);
    const y = topToBottom ? rawY : height - 1 - rawY;
    const dst = (y * width + x) * 4;

    if (bytesPerPixel === 1) {
      const v = bytes[srcOffset] ?? 0;
      rgba[dst] = v;
      rgba[dst + 1] = v;
      rgba[dst + 2] = v;
      rgba[dst + 3] = 255;
    } else if (bytesPerPixel === 2) {
      const val = (bytes[srcOffset] ?? 0) | ((bytes[srcOffset + 1] ?? 0) << 8);
      rgba[dst] = ((val >> 10) & 0x1f) * 8;
      rgba[dst + 1] = ((val >> 5) & 0x1f) * 8;
      rgba[dst + 2] = (val & 0x1f) * 8;
      rgba[dst + 3] = (val & 0x8000) !== 0 ? 255 : 255;
    } else if (bytesPerPixel === 3) {
      rgba[dst] = bytes[srcOffset + 2] ?? 0;
      rgba[dst + 1] = bytes[srcOffset + 1] ?? 0;
      rgba[dst + 2] = bytes[srcOffset] ?? 0;
      rgba[dst + 3] = 255;
    } else {
      rgba[dst] = bytes[srcOffset + 2] ?? 0;
      rgba[dst + 1] = bytes[srcOffset + 1] ?? 0;
      rgba[dst + 2] = bytes[srcOffset] ?? 0;
      rgba[dst + 3] = bytes[srcOffset + 3] ?? 255;
    }
  };

  if (imageType === 2 || imageType === 3) {
    for (let i = 0; i < totalPixels; i++) {
      if (offset + bytesPerPixel > bytes.byteLength) break;
      writePixel(i, offset);
      offset += bytesPerPixel;
    }
  } else {
    // RLE compressed (imageType 10 or 11)
    let pixelIdx = 0;
    while (pixelIdx < totalPixels && offset < bytes.byteLength) {
      const header = bytes[offset++];
      const count = (header & 0x7f) + 1;
      if ((header & 0x80) !== 0) {
        // RLE packet
        if (offset + bytesPerPixel > bytes.byteLength) break;
        for (let c = 0; c < count && pixelIdx < totalPixels; c++) {
          writePixel(pixelIdx++, offset);
        }
        offset += bytesPerPixel;
      } else {
        // Raw packet
        for (let c = 0; c < count && pixelIdx < totalPixels; c++) {
          if (offset + bytesPerPixel > bytes.byteLength) break;
          writePixel(pixelIdx++, offset);
          offset += bytesPerPixel;
        }
      }
    }
  }

  return { width, height, rgba };
}

export async function tgaBytesToPngBlob(bytes: Uint8Array): Promise<Blob | null> {
  const decoded = decodeTga(bytes);
  if (!decoded) return null;
  const canvas = document.createElement('canvas');
  canvas.width = decoded.width;
  canvas.height = decoded.height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  const imageData = new ImageData(new Uint8ClampedArray(decoded.rgba), decoded.width, decoded.height);
  ctx.putImageData(imageData, 0, 0);
  return new Promise((resolve) => canvas.toBlob((blob) => resolve(blob), 'image/png'));
}

export function tgaBytesToDataUrl(bytes: Uint8Array): string | null {
  const decoded = decodeTga(bytes);
  if (!decoded) return null;
  const canvas = document.createElement('canvas');
  canvas.width = decoded.width;
  canvas.height = decoded.height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  const imageData = new ImageData(new Uint8ClampedArray(decoded.rgba), decoded.width, decoded.height);
  ctx.putImageData(imageData, 0, 0);
  return canvas.toDataURL('image/png');
}
