// Resident Evil 4 (2007 PC / Sourcenext) PMD 3D Model Decoder & OBJ/MTL/SMD Exporter
// Based on JADERLINK/RE4-2007-PMD-TOOL (PmdDecoder.cs & OutputFiles.cs)

export interface PmdVertex {
  x: number;
  y: number;
  z: number;
  w0: number;
  w1: number;
  i0: number;
  i1: number;
  nx: number;
  ny: number;
  nz: number;
  tu: number;
  tv: number;
  r: number;
  g: number;
  b: number;
  a: number;
}

export interface PmdMesh {
  textureIndex: number;
  orders: Uint16Array;
  vertices: PmdVertex[];
}

export interface PmdNodeBone {
  boneId: number;
  unknown: number[];
  x: number;
  y: number;
  z: number;
  w: number;
}

export interface PmdNode {
  skeletonIndex: number;
  objNodeId: number;
  meshes: PmdMesh[];
  bones: PmdNodeBone[];
}

export interface PmdMaterial {
  textureData: number[];
  textureEnable: number;
  textureName: string;
}

export interface ParsedPmdModel {
  headerText: string;
  skeletonBoneNames: string[];
  skeletonBoneParents: number[];
  skeletonBoneData: number[][];
  nodeGroupNames: string[];
  objRefBones: Record<string, number>;
  nodes: PmdNode[];
  materials: PmdMaterial[];
  totalVertices: number;
  totalTriangles: number;
}

const asciiDecoder = new TextDecoder('ascii');

export function parsePmdModel(bytes: Uint8Array): ParsedPmdModel | null {
  if (bytes.byteLength < 70) return null;

  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let cursor = 0;

  const ensure = (n: number) => {
    if (cursor + n > bytes.byteLength) {
      throw new Error('Unexpected EOF while parsing PMD');
    }
  };

  const readUint32 = () => {
    ensure(4);
    const v = view.getUint32(cursor, true);
    cursor += 4;
    return v;
  };
  const readInt32 = () => {
    ensure(4);
    const v = view.getInt32(cursor, true);
    cursor += 4;
    return v;
  };
  const readUint16 = () => {
    ensure(2);
    const v = view.getUint16(cursor, true);
    cursor += 2;
    return v;
  };
  const readFloat32 = () => {
    ensure(4);
    const v = view.getFloat32(cursor, true);
    cursor += 4;
    return v;
  };

  try {
    // 58-byte headerText
    ensure(58);
    const headerText = asciiDecoder.decode(bytes.subarray(0, 58)).replace(/\0+$/, '');
    cursor = 58;

    const boneNamesLen = readUint32();
    if (boneNamesLen > 10000) return null;
    const skeletonBoneNames: string[] = new Array(boneNamesLen).fill('');
    for (let i = 0; i < boneNamesLen; i++) {
      const nameLen = readInt32();
      if (nameLen < 0 || nameLen > 1024) return null;
      ensure(nameLen);
      const name = asciiDecoder.decode(bytes.subarray(cursor, cursor + nameLen)).replace(/\0+$/, '');
      cursor += nameLen;
      const id = readUint32();
      if (id < boneNamesLen) {
        skeletonBoneNames[id] = name;
      }
    }

    const nodeGroupNamesLen = readUint32();
    if (nodeGroupNamesLen > 10000) return null;
    const nodeGroupNames: string[] = new Array(nodeGroupNamesLen).fill('');
    for (let i = 0; i < nodeGroupNamesLen; i++) {
      const nameLen = readInt32();
      if (nameLen < 0 || nameLen > 1024) return null;
      ensure(nameLen);
      const name = asciiDecoder.decode(bytes.subarray(cursor, cursor + nameLen)).replace(/\0+$/, '');
      cursor += nameLen;
      const id = readUint32();
      if (id < nodeGroupNamesLen) {
        nodeGroupNames[id] = name;
      }
    }

    // 4 bytes zeros + skeleton count
    readUint32();
    const skeletonLength = readUint32();
    if (skeletonLength > 10000) return null;

    const skeletonBoneData: number[][] = new Array(skeletonLength);
    const skeletonBoneParents: number[] = new Array(skeletonLength);
    for (let i = 0; i < skeletonLength; i++) {
      const parent = readInt32();
      const floats = new Array<number>(26);
      for (let iv = 0; iv < 26; iv++) {
        floats[iv] = readFloat32();
      }
      skeletonBoneData[i] = floats;
      skeletonBoneParents[i] = parent;
    }

    const objNodesLength = readUint32();
    if (objNodesLength > 10000) return null;
    const nodes: PmdNode[] = new Array(objNodesLength);
    const objRefBones: Record<string, number> = {};
    let totalVertices = 0;
    let totalTriangles = 0;

    for (let objI = 0; objI < objNodesLength; objI++) {
      const skeletonIndex = readInt32();
      ensure(32);
      cursor += 32; // 32 zero bytes

      const meshLength = readUint32();
      if (meshLength > 5000) return null;
      const meshes: PmdMesh[] = new Array(meshLength);
      for (let im = 0; im < meshLength; im++) {
        meshes[im] = {
          textureIndex: readInt32(),
          orders: new Uint16Array(0),
          vertices: [],
        };
      }

      readUint32(); // zeros
      readUint32(); // meshLength again

      for (let im = 0; im < meshLength; im++) {
        const marker = readInt32();
        if (marker !== 64) {
          continue;
        }
        const indexAmount = readUint32();
        if (indexAmount > 500000) return null;
        const orders = new Uint16Array(indexAmount);
        for (let i = 0; i < indexAmount; i++) {
          orders[i] = readUint16();
        }
        totalTriangles += Math.floor(indexAmount / 3);

        const vertexAmount = readUint32();
        if (vertexAmount > 500000) return null;
        const vertices: PmdVertex[] = new Array(vertexAmount);
        for (let i = 0; i < vertexAmount; i++) {
          vertices[i] = {
            x: readFloat32(),
            y: readFloat32(),
            z: readFloat32(),
            w0: readFloat32(),
            w1: readFloat32(),
            i0: readFloat32(),
            i1: readFloat32(),
            nx: readFloat32(),
            ny: readFloat32(),
            nz: readFloat32(),
            tu: readFloat32(),
            tv: readFloat32(),
            r: readFloat32(),
            g: readFloat32(),
            b: readFloat32(),
            a: readFloat32(),
          };
        }
        totalVertices += vertexAmount;
        meshes[im].orders = orders;
        meshes[im].vertices = vertices;
      }

      const numBones = readUint32();
      if (numBones > 10000) return null;
      const bones: PmdNodeBone[] = new Array(numBones);
      for (let i = 0; i < numBones; i++) {
        const boneId = readInt32();
        const unknown: number[] = new Array(13);
        for (let ib = 0; ib < 13; ib++) {
          unknown[ib] = readFloat32();
        }
        const x = readFloat32();
        const y = readFloat32();
        const z = readFloat32();
        const w = readFloat32();
        bones[i] = { boneId, unknown, x, y, z, w };
        objRefBones[`${objI}_${3 * i}`] = boneId;
      }

      nodes[objI] = {
        skeletonIndex,
        objNodeId: objI,
        meshes,
        bones,
      };
    }

    const numberOfTextures = readUint32();
    if (numberOfTextures > 5000) return null;
    const materials: PmdMaterial[] = new Array(numberOfTextures);
    for (let i = 0; i < numberOfTextures; i++) {
      const textureData: number[] = new Array(17);
      for (let f = 0; f < 17; f++) {
        textureData[f] = readFloat32();
      }
      const textureEnable = readInt32();
      const texNameLen = readInt32();
      if (texNameLen < 0 || texNameLen > 1024) return null;
      ensure(texNameLen);
      const textureName = asciiDecoder
        .decode(bytes.subarray(cursor, cursor + texNameLen))
        .replace(/\0+$/, '');
      cursor += texNameLen;
      materials[i] = {
        textureData,
        textureEnable,
        textureName,
      };
    }

    return {
      headerText,
      skeletonBoneNames,
      skeletonBoneParents,
      skeletonBoneData,
      nodeGroupNames,
      objRefBones,
      nodes,
      materials,
      totalVertices,
      totalTriangles,
    };
  } catch {
    return null;
  }
}

function getMaterialName(pmd: ParsedPmdModel, textureIndex: number): string {
  const mat = pmd.materials[textureIndex];
  const raw = mat?.textureName?.trim();
  if (raw && raw.length > 0) {
    return raw.toLowerCase();
  }
  return `PMD_MATERIAL_${String(Math.max(0, textureIndex)).padStart(3, '0')}`;
}

export function pmdToObjAndMtl(
  pmd: ParsedPmdModel,
  baseName: string
): { objText: string; mtlText: string } {
  const objLines: string[] = [
    '# Exported by RE4 Archive Studio (RE4 2007 PMD Decoder)',
    `mtllib ${baseName}.mtl`,
    '',
  ];

  const usedMaterials = new Map<string, string>();
  let indexCount = 0;

  for (let g = 0; g < pmd.nodes.length; g++) {
    const nodeName = (pmd.nodeGroupNames[g] || `node_${g}`).replace(/\s+/g, '_');
    objLines.push(`g ${nodeName}`);

    const node = pmd.nodes[g];
    for (let im = 0; im < node.meshes.length; im++) {
      const mesh = node.meshes[im];
      if (mesh.orders.length === 0) continue;

      const matName = getMaterialName(pmd, mesh.textureIndex);
      const texName = pmd.materials[mesh.textureIndex]?.textureName || '';
      if (!usedMaterials.has(matName)) {
        usedMaterials.set(matName, texName);
      }

      objLines.push(`usemtl ${matName}`);

      for (let iv = 0; iv < mesh.vertices.length; iv++) {
        const v = mesh.vertices[iv];
        objLines.push(`v ${v.x.toFixed(6)} ${v.y.toFixed(6)} ${v.z.toFixed(6)}`);
        objLines.push(`vn ${v.nx.toFixed(6)} ${v.ny.toFixed(6)} ${v.nz.toFixed(6)}`);
        objLines.push(`vt ${v.tu.toFixed(6)} ${((v.tv - 1) * -1).toFixed(6)}`);
      }

      for (let io = 0; io + 2 < mesh.orders.length; io += 3) {
        const a = mesh.orders[io] + indexCount + 1;
        const b = mesh.orders[io + 1] + indexCount + 1;
        const c = mesh.orders[io + 2] + indexCount + 1;
        objLines.push(`f ${a}/${a}/${a} ${b}/${b}/${b} ${c}/${c}/${c}`);
      }

      indexCount += mesh.vertices.length;
    }
  }

  const mtlLines: string[] = [
    '# Exported by RE4 Archive Studio (RE4 2007 PMD Decoder)',
    '',
  ];

  for (const [matName, texName] of usedMaterials.entries()) {
    mtlLines.push(`newmtl ${matName}`);
    mtlLines.push('Ka 1.000 1.000 1.000');
    mtlLines.push('Kd 1.000 1.000 1.000');
    mtlLines.push('Ks 0.000 0.000 0.000');
    mtlLines.push('Ns 0');
    mtlLines.push('d 1');
    if (texName) {
      mtlLines.push(`map_Kd ${texName}`);
    }
    mtlLines.push('');
  }

  return {
    objText: objLines.join('\n'),
    mtlText: mtlLines.join('\n'),
  };
}

export function pmdToSmd(pmd: ParsedPmdModel): string {
  const lines: string[] = ['version 1', 'nodes'];
  for (let i = 0; i < pmd.skeletonBoneParents.length; i++) {
    const boneName = (pmd.skeletonBoneNames[i] || `bone_${i}`).replace(/\s+/g, '_');
    lines.push(`${i} "${boneName}" ${pmd.skeletonBoneParents[i]}`);
  }
  lines.push('end', 'skeleton', 'time 0');
  for (let i = 0; i < pmd.skeletonBoneData.length; i++) {
    const bd = pmd.skeletonBoneData[i];
    const x = (bd[7] ?? 0).toFixed(6);
    const y = (-(bd[9] ?? 0)).toFixed(6);
    const z = (bd[8] ?? 0).toFixed(6);
    lines.push(`${i}  ${x} ${y} ${z}  0.0 0.0 0.0`);
  }
  lines.push('end', 'triangles');

  for (let g = 0; g < pmd.nodes.length; g++) {
    const node = pmd.nodes[g];
    let triMod = 0;
    for (let im = 0; im < node.meshes.length; im++) {
      const mesh = node.meshes[im];
      const matName = getMaterialName(pmd, mesh.textureIndex);
      for (let iv = 0; iv < mesh.orders.length; iv++) {
        if (triMod === 0) {
          lines.push(matName);
        }
        triMod = (triMod + 1) % 3;
        const v = mesh.vertices[mesh.orders[iv]];
        if (!v) continue;
        const links = v.w0 === 1 ? 1 : 2;
        const fx = v.x.toFixed(6);
        const fy = v.y.toFixed(6);
        const fz = (-v.z).toFixed(6);
        const fnx = v.nx.toFixed(6);
        const fny = v.ny.toFixed(6);
        const fnz = (-v.nz).toFixed(6);
        const ftu = v.tu.toFixed(6);
        const ftv = ((v.tv - 1) * -1).toFixed(6);
        const b1 = pmd.objRefBones[`${node.objNodeId}_${v.i0}`] ?? 0;
        let row = `${node.skeletonIndex} ${fx} ${fz} ${fy} ${fnx} ${fnz} ${fny} ${ftu} ${ftv} ${links} ${b1} ${v.w0.toFixed(6)}`;
        if (links === 2) {
          const b2 = pmd.objRefBones[`${node.objNodeId}_${v.i1}`] ?? 0;
          row += ` ${b2} ${v.w1.toFixed(6)}`;
        }
        lines.push(row);
      }
    }
  }
  lines.push('end', '// Exported by RE4 Archive Studio');
  return lines.join('\n');
}

export interface SamplePmdOptions {
  offsetX?: number;
  offsetY?: number;
  offsetZ?: number;
  scaleX?: number;
  scaleY?: number;
  scaleZ?: number;
  nodeName?: string;
  textureName?: string;
}

// Generate a valid sample RE4 2007 PMD binary (for testing 3D extraction & preview)
export function createSamplePmdBytes(options: SamplePmdOptions = {}): Uint8Array {
  const ox = options.offsetX ?? 0;
  const oy = options.offsetY ?? 0;
  const oz = options.offsetZ ?? 0;
  const sx = options.scaleX ?? 1;
  const sy = options.scaleY ?? 1;
  const sz = options.scaleZ ?? 1;
  const nodeName = options.nodeName ?? 'village_crate_prop';
  const texFileName = options.textureName ?? 'crate_wood.tga';

  const enc = new TextEncoder();
  const chunks: Uint8Array[] = [];
  const pushU32 = (v: number) => {
    const b = new Uint8Array(4);
    new DataView(b.buffer).setUint32(0, v >>> 0, true);
    chunks.push(b);
  };
  const pushI32 = (v: number) => {
    const b = new Uint8Array(4);
    new DataView(b.buffer).setInt32(0, v | 0, true);
    chunks.push(b);
  };
  const pushU16 = (v: number) => {
    const b = new Uint8Array(2);
    new DataView(b.buffer).setUint16(0, v & 0xffff, true);
    chunks.push(b);
  };
  const pushF32 = (v: number) => {
    const b = new Uint8Array(4);
    new DataView(b.buffer).setFloat32(0, v, true);
    chunks.push(b);
  };

  // 58-byte header
  const header = new Uint8Array(58);
  header.set(enc.encode('RE4_PMD_SAMPLE_CRATE'), 0);
  chunks.push(header);

  // 1 bone name
  pushU32(1);
  const bName = enc.encode('root_crate');
  pushI32(bName.length);
  chunks.push(bName);
  pushU32(0);

  // 1 node group name
  pushU32(1);
  const gName = enc.encode(nodeName);
  pushI32(gName.length);
  chunks.push(gName);
  pushU32(0);

  pushU32(0); // zeros
  pushU32(1); // skeleton length
  pushI32(-1); // parent
  for (let i = 0; i < 26; i++) pushF32(i < 3 ? 1 : 0);

  // 1 obj node
  pushU32(1);
  pushI32(0); // SkeletonIndex
  chunks.push(new Uint8Array(32)); // zeros
  pushU32(1); // mesh_length
  pushI32(0); // TextureIndex = 0
  pushU32(0); // zeros
  pushU32(1); // mesh_length again

  // Mesh 0
  pushI32(64); // marker 0x40
  const indices = [
    0, 1, 2, 0, 2, 3,
    4, 5, 6, 4, 6, 7,
    8, 9, 10, 8, 10, 11,
    12, 13, 14, 12, 14, 15,
    16, 17, 18, 16, 18, 19,
    20, 21, 22, 20, 22, 23,
  ];
  pushU32(indices.length);
  for (const idx of indices) pushU16(idx);

  // 24 vertices for a beveled box
  const s = 0.55;
  const faces: Array<{ n: [number, number, number]; pts: Array<[number, number, number, number, number]> }> = [
    { n: [0, 0, 1], pts: [[-s, 0, s, 0, 0], [s, 0, s, 1, 0], [s, s * 2, s, 1, 1], [-s, s * 2, s, 0, 1]] },
    { n: [0, 0, -1], pts: [[s, 0, -s, 0, 0], [-s, 0, -s, 1, 0], [-s, s * 2, -s, 1, 1], [s, s * 2, -s, 0, 1]] },
    { n: [1, 0, 0], pts: [[s, 0, s, 0, 0], [s, 0, -s, 1, 0], [s, s * 2, -s, 1, 1], [s, s * 2, s, 0, 1]] },
    { n: [-1, 0, 0], pts: [[-s, 0, -s, 0, 0], [-s, 0, s, 1, 0], [-s, s * 2, s, 1, 1], [-s, s * 2, -s, 0, 1]] },
    { n: [0, 1, 0], pts: [[-s, s * 2, s, 0, 0], [s, s * 2, s, 1, 0], [s, s * 2, -s, 1, 1], [-s, s * 2, -s, 0, 1]] },
    { n: [0, -1, 0], pts: [[-s, 0, -s, 0, 0], [s, 0, -s, 1, 0], [s, 0, s, 1, 1], [-s, 0, s, 0, 1]] },
  ];

  pushU32(24);
  for (const f of faces) {
    for (const [x, y, z, u, v] of f.pts) {
      pushF32(x * sx + ox);
      pushF32(y * sy + oy);
      pushF32(z * sz + oz);
      pushF32(1); pushF32(0); pushF32(0); pushF32(0);
      pushF32(f.n[0]); pushF32(f.n[1]); pushF32(f.n[2]);
      pushF32(u); pushF32(v);
      pushF32(1); pushF32(1); pushF32(1); pushF32(1);
    }
  }

  pushU32(0); // num_bones
  pushU32(1); // numberOfTextures
  for (let i = 0; i < 17; i++) pushF32(0);
  pushI32(1); // TextureEnable
  const texName = enc.encode(texFileName);
  pushI32(texName.length);
  chunks.push(texName);

  const totalLen = chunks.reduce((acc, c) => acc + c.byteLength, 0);
  const out = new Uint8Array(totalLen);
  let pos = 0;
  for (const c of chunks) {
    out.set(c, pos);
    pos += c.byteLength;
  }
  return out;
}
