// Resident Evil 4 (2007 PC / PS2) Binary Scenario .SMD Parser & Placement Engine
// Based on JADERLINK/RE4-2007-SCENARIO-SMD-TOOL (SmdExtract.cs, Scenario.cs, RotationUtils.cs)
// and JADERLINK/JADERLINK_MODEL_VIEWER (LoadScenarioSMD.cs, PreFix.cs)

import { parseArchiveAuto } from './archiveLoader';
import { ParsedArchive } from './archiveTypes';
import { ParsedPmdModel } from './pmdEngine';

export interface ScenarioSmdPlacement {
  index: number;
  position: { x: number; y: number; z: number; w: number };
  worldPosition: { x: number; y: number; z: number };
  angle: { x: number; y: number; z: number; w: number };
  scale: { x: number; y: number; z: number; w: number };
  binId: number;
  tplId: number;
  fixedFF: number;
  smxId: number;
  objectStatus: number;
}

export interface ParsedScenarioSmd {
  magic: number;
  sourceName: string;
  count: number;
  offsetBin: number;
  offsetTpl: number;
  entries: ScenarioSmdPlacement[];
}

export function isBinaryScenarioSmd(bytes: Uint8Array): boolean {
  if (bytes.byteLength < 16) return false;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const magic = view.getUint16(0, true);
  if (magic !== 0x0040 && magic !== 0x0031) return false;
  const count = view.getUint16(2, true);
  if (count === 0 || count > 10000) return false;
  return 16 + count * 64 <= bytes.byteLength;
}

export function parseBinaryScenarioSmd(
  bytes: Uint8Array,
  sourceName = 'scenario.smd'
): ParsedScenarioSmd | null {
  if (!isBinaryScenarioSmd(bytes)) return null;

  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const magic = view.getUint16(0, true);
  const count = view.getUint16(2, true);
  const offsetBin = view.getUint32(4, true);
  const offsetTpl = view.getUint32(8, true);

  const entries: ScenarioSmdPlacement[] = new Array(count);
  let cursor = 16;

  for (let i = 0; i < count; i++) {
    const px = view.getFloat32(cursor + 0, true);
    const py = view.getFloat32(cursor + 4, true);
    const pz = view.getFloat32(cursor + 8, true);
    const pw = view.getFloat32(cursor + 12, true);

    const ax = view.getFloat32(cursor + 16, true);
    const ay = view.getFloat32(cursor + 20, true);
    const az = view.getFloat32(cursor + 24, true);
    const aw = view.getFloat32(cursor + 28, true);

    const sx = view.getFloat32(cursor + 32, true);
    const sy = view.getFloat32(cursor + 36, true);
    const sz = view.getFloat32(cursor + 40, true);
    const sw = view.getFloat32(cursor + 44, true);

    const binId = bytes[cursor + 48] ?? 0;
    const tplId = bytes[cursor + 49] ?? 0;
    const fixedFF = bytes[cursor + 50] ?? 0;
    const smxId = bytes[cursor + 51] ?? 0;
    const objectStatus = view.getUint32(cursor + 56, true);

    entries[i] = {
      index: i,
      position: { x: px, y: py, z: pz, w: pw },
      worldPosition: { x: px / 100, y: py / 100, z: pz / 100 },
      angle: { x: ax, y: ay, z: az, w: aw },
      scale: { x: sx, y: sy, z: sz, w: sw },
      binId,
      tplId,
      fixedFF,
      smxId,
      objectStatus,
    };

    cursor += 64;
  }

  return {
    magic,
    sourceName,
    count,
    offsetBin,
    offsetTpl,
    entries,
  };
}

/**
 * Matches JADERLINK's scenario PMD filename convention: `r100_009.pmd` -> { roomPrefix: 'r100', chunkIndex: 9 }.
 */
export function extractScenarioPmdKey(
  filename: string
): { roomPrefix: string; chunkIndex: number } | null {
  const base = filename.trim().split('/').pop()?.split('\\').pop() ?? '';
  const match = base.match(/^(r[0-9a-f]{1,3})_([0-9]{1,4})\.pmd$/i);
  if (!match) return null;
  return {
    roomPrefix: match[1].toLowerCase(),
    chunkIndex: parseInt(match[2], 10),
  };
}

export function getPmdRootBoneScale(pmd: ParsedPmdModel): {
  sx: number;
  sy: number;
  sz: number;
} {
  const bd = pmd.skeletonBoneData[0];
  if (!bd) return { sx: 1, sy: 1, sz: 1 };
  const rawX = bd[0] ?? 0;
  const rawY = bd[1] ?? 0;
  const rawZ = bd[2] ?? 0;
  // Guard against uninitialized zero scale
  if (rawX === 0 && rawY === 0 && rawZ === 0) {
    return { sx: 1, sy: 1, sz: 1 };
  }
  return {
    sx: rawX || 1,
    sy: rawY || 1,
    sz: rawZ || 1,
  };
}

/**
 * Exact JADERLINK rotation order: RotationInX -> RotationInY -> RotationInZ.
 */
export function rotateVectorXYZ(
  x: number,
  y: number,
  z: number,
  ax: number,
  ay: number,
  az: number
): [number, number, number] {
  // 1. Rotate around X
  const cx = Math.cos(ax);
  const sx = Math.sin(ax);
  const y1 = cx * y - sx * z;
  const z1 = sx * y + cx * z;
  const x1 = x;

  // 2. Rotate around Y
  const cy = Math.cos(ay);
  const sy = Math.sin(ay);
  const x2 = cy * x1 + sy * z1;
  const z2 = -sy * x1 + cy * z1;
  const y2 = y1;

  // 3. Rotate around Z
  const cz = Math.cos(az);
  const sz = Math.sin(az);
  const x3 = cz * x2 - sz * y2;
  const y3 = sz * x2 + cz * y2;
  const z3 = z2;

  return [x3, y3, z3];
}

/**
 * Exact JADERLINK Scenario.cs vertex transform for RE4 2007 PMDs:
 *   pos = vertex * 1000
 *   pos = RotateZ(RotateY(RotateX(pos)))
 *   world = ((pos * skeletonBoneData[0]) + smdLine.position) / 100
 */
export function transformScenarioVertex(
  vx: number,
  vy: number,
  vz: number,
  boneScale: { sx: number; sy: number; sz: number },
  placement: ScenarioSmdPlacement
): [number, number, number] {
  const [rx, ry, rz] = rotateVectorXYZ(
    vx * 1000,
    vy * 1000,
    vz * 1000,
    placement.angle.x,
    placement.angle.y,
    placement.angle.z
  );
  return [
    (rx * boneScale.sx + placement.position.x) / 100,
    (ry * boneScale.sy + placement.position.y) / 100,
    (rz * boneScale.sz + placement.position.z) / 100,
  ];
}

async function findScenarioSmdInsideDatArchive(
  archive: ParsedArchive,
  roomLabel: string
): Promise<ParsedScenarioSmd | null> {
  // Prioritize entries with .SMD extension or binary 0x0040/0x0031 header
  const candidates = archive.entries.filter(
    (e) => !(e.kind === 'gca' && e.isDirectory)
  );
  candidates.sort((a, b) => {
    const aSmd = a.ext.toUpperCase() === 'SMD' ? 0 : 1;
    const bSmd = b.ext.toUpperCase() === 'SMD' ? 0 : 1;
    return aSmd - bSmd;
  });

  for (const entry of candidates) {
    const size = entry.kind === 'dat' ? entry.size : entry.datasize;
    if (size < 80 || size > 64 * 1024 * 1024) continue;
    const head = await entry.provider.readSlice(0, Math.min(16, size));
    const view = new DataView(head.buffer, head.byteOffset, head.byteLength);
    const magic = view.getUint16(0, true);
    if (magic === 0x0040 || magic === 0x0031) {
      const fullBytes = await entry.provider.readAll();
      const parsed = parseBinaryScenarioSmd(fullBytes, `${roomLabel} (${entry.name})`);
      if (parsed) return parsed;
    }
  }
  return null;
}

/**
 * Resolves a binary Scenario .SMD from:
 *   1) A raw .SMD file directly
 *   2) A room .DAT container (e.g., r100.dat, r120.dat)
 *   3) A stage GCA container (e.g., st1.dat) by locating `<roomPrefix>.dat` inside it!
 */
export async function resolveScenarioSmdFromFile(
  blob: Blob,
  filename: string,
  preferredRoomPrefix?: string | null
): Promise<{
  ok: true;
  smd: ParsedScenarioSmd;
  matchedRoomName: string;
} | {
  ok: false;
  reasonPt: string;
  reasonEn: string;
}> {
  const headSize = Math.min(64, blob.size);
  const head = new Uint8Array(await blob.slice(0, headSize).arrayBuffer());

  // 1. Direct binary .SMD check
  if (head.byteLength >= 16) {
    const view = new DataView(head.buffer, head.byteOffset, head.byteLength);
    const magic = view.getUint16(0, true);
    if (magic === 0x0040 || magic === 0x0031) {
      const allBytes = new Uint8Array(await blob.arrayBuffer());
      const parsed = parseBinaryScenarioSmd(allBytes, filename);
      if (parsed) {
        return { ok: true, smd: parsed, matchedRoomName: filename };
      }
    }
  }

  // 2. Try parsing as DAT or GCA archive
  const archiveRes = await parseArchiveAuto(blob, filename);
  if (!archiveRes.ok) {
    return {
      ok: false,
      reasonPt: `O arquivo "${filename}" não é um .SMD binário nem um contêiner DAT/GCA válido.`,
      reasonEn: `File "${filename}" is neither a binary .SMD nor a valid DAT/GCA container.`,
    };
  }

  const archive = archiveRes.archive;

  // If DAT (e.g., r100.dat), scan entries for binary .SMD
  if (archive.format === 'dat') {
    const found = await findScenarioSmdInsideDatArchive(archive, filename);
    if (found) {
      return { ok: true, smd: found, matchedRoomName: filename };
    }
    return {
      ok: false,
      reasonPt: `Nenhum arquivo .SMD de posicionamento (magic 0x0040/0x0031) foi encontrado dentro de "${filename}".`,
      reasonEn: `No Scenario .SMD placement file (0x0040/0x0031) was found inside "${filename}".`,
    };
  }

  // If GCA (e.g., st1.dat), find matching room .dat (e.g., r100.dat or r120.dat)
  const datEntries = archive.entries.filter(
    (e) => !e.isDirectory && e.ext.toUpperCase() === 'DAT'
  );
  if (datEntries.length === 0) {
    return {
      ok: false,
      reasonPt: `O arquivo GCA "${filename}" não contém salas .DAT internas.`,
      reasonEn: `GCA archive "${filename}" contains no nested room .DAT files.`,
    };
  }

  const pref = preferredRoomPrefix?.trim().toLowerCase() ?? '';
  let targetEntry = pref
    ? datEntries.find((e) => e.name.toLowerCase() === `${pref}.dat`) ??
      datEntries.find((e) => e.name.toLowerCase().startsWith(pref))
    : datEntries[0];

  if (pref && !targetEntry) {
    return {
      ok: false,
      reasonPt: `A sala "${pref}.dat" não foi encontrada dentro de "${filename}". Verifique se escolheu o stage correto (st1.dat = r1xx, st2.dat = r2xx, st3.dat = r3xx).`,
      reasonEn: `Room "${pref}.dat" was not found inside "${filename}". Make sure you selected the matching stage archive (st1.dat = r1xx, st2.dat = r2xx, st3.dat = r3xx).`,
    };
  }

  targetEntry = targetEntry ?? datEntries[0];

  const nestedRes = await parseArchiveAuto(targetEntry.provider.asBlob(), targetEntry.name);
  if (!nestedRes.ok) {
    return {
      ok: false,
      reasonPt: `Falha ao abrir sala interna "${targetEntry.name}" dentro de "${filename}".`,
      reasonEn: `Failed to parse nested room "${targetEntry.name}" inside "${filename}".`,
    };
  }

  const found = await findScenarioSmdInsideDatArchive(nestedRes.archive, targetEntry.name);
  if (found) {
    return {
      ok: true,
      smd: found,
      matchedRoomName: `${filename} → ${targetEntry.name}`,
    };
  }

  return {
    ok: false,
    reasonPt: `Sala "${targetEntry.name}" não contém um arquivo .SMD de posicionamento válido.`,
    reasonEn: `Room "${targetEntry.name}" does not contain a valid Scenario .SMD file.`,
  };
}

/**
 * Generates a valid binary RE4 2007 Scenario .SMD (magic 0x0040) for testing.
 */
export function createSampleScenarioSmdBytes(
  placements: Array<{
    posX: number;
    posY: number;
    posZ: number;
    angX?: number;
    angY?: number;
    angZ?: number;
    scaleX?: number;
    scaleY?: number;
    scaleZ?: number;
    binId?: number;
    smxId?: number;
  }>
): Uint8Array {
  const count = placements.length;
  const headerSize = 16 + count * 64;
  // Append minimal 16-byte dummy BIN/TPL offset trailers so lengths match SmdExtract expectations
  const buf = new Uint8Array(headerSize + 16);
  const view = new DataView(buf.buffer);
  view.setUint16(0, 0x0040, true);
  view.setUint16(2, count, true);
  view.setUint32(4, headerSize, true);
  view.setUint32(8, headerSize + 8, true);
  view.setUint32(12, 0, true);

  let cursor = 16;
  for (let i = 0; i < count; i++) {
    const p = placements[i];
    view.setFloat32(cursor + 0, p.posX, true);
    view.setFloat32(cursor + 4, p.posY, true);
    view.setFloat32(cursor + 8, p.posZ, true);
    view.setFloat32(cursor + 12, 1, true);

    view.setFloat32(cursor + 16, p.angX ?? 0, true);
    view.setFloat32(cursor + 20, p.angY ?? 0, true);
    view.setFloat32(cursor + 24, p.angZ ?? 0, true);
    view.setFloat32(cursor + 28, 1, true);

    view.setFloat32(cursor + 32, p.scaleX ?? 1, true);
    view.setFloat32(cursor + 36, p.scaleY ?? 1, true);
    view.setFloat32(cursor + 40, p.scaleZ ?? 1, true);
    view.setFloat32(cursor + 44, 1, true);

    buf[cursor + 48] = p.binId ?? i;
    buf[cursor + 49] = i;
    buf[cursor + 50] = 0xff;
    buf[cursor + 51] = p.smxId ?? 0;
    cursor += 64;
  }

  view.setUint32(headerSize, 4, true);
  return buf;
}
