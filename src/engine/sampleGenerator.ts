import { packDatBlob } from './datEngine';
import { packGcaBlob } from './gcaEngine';
import { createSamplePmdBytes } from './pmdEngine';
import { createSampleScenarioSmdBytes } from './scenarioSmdEngine';

const enc = new TextEncoder();

function makeMockTpl(): Uint8Array {
  const buf = new Uint8Array(256);
  buf[0] = 0x00;
  buf[1] = 0x20;
  buf[2] = 0xaf;
  buf[3] = 0x30;
  buf[4] = 0x00;
  buf[5] = 0x00;
  buf[6] = 0x00;
  buf[7] = 0x01;
  buf.set(enc.encode('RE4_ROOM_100_TEX_BANK'), 16);
  return buf;
}

function makeMockEsl(): Uint8Array {
  const buf = new Uint8Array(128);
  buf.set(enc.encode('ESL_SPAWN_TABLE_R100_GANADO_01'), 0);
  return buf;
}

function makeMockEtm(): Uint8Array {
  return enc.encode(
    'Leon: Que lugar é esse?\r\nAshley: Leon, cuidado com a porta da vila!\r\n[R100_MSG_001]'
  );
}

// Create an uncompressed 64x64 TGA wood-crate texture for 3D preview testing
function makeSampleCrateTga(): Uint8Array {
  const w = 64;
  const h = 64;
  const header = new Uint8Array(18);
  header[2] = 2; // Uncompressed true-color
  header[12] = w & 0xff;
  header[13] = (w >> 8) & 0xff;
  header[14] = h & 0xff;
  header[15] = (h >> 8) & 0xff;
  header[16] = 24; // 24 bpp BGR
  header[17] = 0x20; // top-to-bottom

  const pixels = new Uint8Array(w * h * 3);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const idx = (y * w + x) * 3;
      const border = x < 4 || x >= w - 4 || y < 4 || y >= h - 4;
      const diag = Math.abs(x - y) < 3;
      const grain = ((x * 7 + y * 3) % 19) - 9;
      let r = 138 + grain;
      let g = 94 + Math.floor(grain * 0.6);
      let b = 52 + Math.floor(grain * 0.4);
      if (border || diag) {
        r = 92;
        g = 60;
        b = 34;
      }
      pixels[idx] = Math.max(0, Math.min(255, b));
      pixels[idx + 1] = Math.max(0, Math.min(255, g));
      pixels[idx + 2] = Math.max(0, Math.min(255, r));
    }
  }
  const out = new Uint8Array(18 + pixels.byteLength);
  out.set(header, 0);
  out.set(pixels, 18);
  return out;
}

export async function generateSampleDatFile(): Promise<{ blob: Blob; filename: string }> {
  const sampleSmd = createSampleScenarioSmdBytes([
    { posX: 0, posY: -25, posZ: 0 },
    { posX: -160, posY: 0, posZ: 90, angY: 0.35 },
    { posX: 180, posY: 0, posZ: -110, angY: -0.25 },
  ]);

  const res = await packDatBlob(
    [
      { ext: 'TPL', data: makeMockTpl() },
      { ext: 'ESL', data: makeMockEsl() },
      { ext: 'ETM', data: makeMockEtm() },
      { ext: 'SMD', data: sampleSmd },
    ],
    'little'
  );
  return { blob: res.blob, filename: 'r100_sample.dat' };
}

export async function generateSampleGcaFile(): Promise<{ blob: Blob; filename: string }> {
  const sampleSmd = createSampleScenarioSmdBytes([
    { posX: 0, posY: -25, posZ: 0 },
    { posX: -160, posY: 0, posZ: 90, angY: 0.35 },
    { posX: 180, posY: 0, posZ: -110, angY: -0.25 },
  ]);

  const r100 = await packDatBlob(
    [
      { ext: 'TPL', data: makeMockTpl() },
      { ext: 'ESL', data: makeMockEsl() },
      { ext: 'ETM', data: makeMockEtm() },
      { ext: 'SMD', data: sampleSmd },
    ],
    'little'
  );

  const r101 = await packDatBlob(
    [
      { ext: 'TPL', data: makeMockTpl() },
      { ext: 'BIN', data: enc.encode('R101_STAGE_GEOMETRY_CHUNK') },
    ],
    'big'
  );

  // Authentic RE4 2007 scenario PMDs are stored at 1/10 scale relative to SMD world coordinates (1000/100 = 10x)
  const gca = await packGcaBlob([
    { relativePath: 'st1\\r100.dat', data: r100.blob },
    { relativePath: 'st1\\r101.dat', data: r101.blob },
    {
      relativePath: 'st1\\r100_000.pmd',
      data: createSamplePmdBytes({
        scaleX: 0.45,
        scaleY: 0.025,
        scaleZ: 0.45,
        nodeName: 'r100_cobble_floor',
        textureName: 'crate_wood.tga',
      }),
    },
    {
      relativePath: 'st1\\r100_001.pmd',
      data: createSamplePmdBytes({
        scaleX: 0.1,
        scaleY: 0.1,
        scaleZ: 0.1,
        nodeName: 'village_crate_a',
        textureName: 'crate_wood.tga',
      }),
    },
    {
      relativePath: 'st1\\r100_002.pmd',
      data: createSamplePmdBytes({
        scaleX: 0.08,
        scaleY: 0.24,
        scaleZ: 0.08,
        nodeName: 'r100_watchtower_post',
        textureName: 'crate_wood.tga',
      }),
    },
    {
      relativePath: 'st1\\prop_crate.pmd',
      data: createSamplePmdBytes({
        nodeName: 'standalone_crate_prop',
        textureName: 'crate_wood.tga',
      }),
    },
    { relativePath: 'st1\\crate_wood.tga', data: makeSampleCrateTga() },
    {
      relativePath: 'st1\\stage_notes.txt',
      data: enc.encode(
        'Resident Evil 4 (2007 PC) Stage 1 GCAX Sample Container\nContains r100.dat (with binary Scenario 3.SMD), r101.dat, r100_000..002.pmd, prop_crate.pmd, and crate_wood.tga.'
      ),
    },
  ]);

  return { blob: gca.blob, filename: 'st1_sample.dat' };
}
