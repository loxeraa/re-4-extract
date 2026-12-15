// Lightweight parser for Valve .SMD and Wavefront .OBJ text 3D models (used in RE4 scenario/character modding)

export interface TextMeshGroup {
  name: string;
  materialName: string;
  positions: number[];
  normals: number[];
  uvs: number[];
}

export interface ParsedTextModel {
  sourceFormat: 'obj' | 'smd';
  groups: TextMeshGroup[];
  totalVertices: number;
  totalTriangles: number;
  bonePositions: Array<{ id: number; parent: number; x: number; y: number; z: number }>;
}

export function parseObjModel(text: string): ParsedTextModel | null {
  const verts: Array<[number, number, number]> = [];
  const norms: Array<[number, number, number]> = [];
  const uvs: Array<[number, number]> = [];

  const groupsMap = new Map<string, TextMeshGroup>();
  let currentGroup = 'default';
  let currentMat = 'default';

  const getBucket = (): TextMeshGroup => {
    const key = `${currentGroup}::${currentMat}`;
    let g = groupsMap.get(key);
    if (!g) {
      g = {
        name: currentGroup,
        materialName: currentMat,
        positions: [],
        normals: [],
        uvs: [],
      };
      groupsMap.set(key, g);
    }
    return g;
  };

  const lines = text.split(/\r?\n/);
  for (const raw of lines) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    const parts = line.split(/\s+/);
    const cmd = parts[0];

    if (cmd === 'v' && parts.length >= 4) {
      verts.push([parseFloat(parts[1]), parseFloat(parts[2]), parseFloat(parts[3])]);
    } else if (cmd === 'vn' && parts.length >= 4) {
      norms.push([parseFloat(parts[1]), parseFloat(parts[2]), parseFloat(parts[3])]);
    } else if (cmd === 'vt' && parts.length >= 3) {
      uvs.push([parseFloat(parts[1]), parseFloat(parts[2])]);
    } else if (cmd === 'g' || cmd === 'o') {
      currentGroup = parts.slice(1).join('_') || 'group';
    } else if (cmd === 'usemtl') {
      currentMat = parts.slice(1).join('_') || 'default';
    } else if (cmd === 'f' && parts.length >= 4) {
      const bucket = getBucket();
      const faceVerts = parts.slice(1);
      // Fan triangulate convex polygons
      for (let i = 1; i + 1 < faceVerts.length; i++) {
        for (const token of [faceVerts[0], faceVerts[i], faceVerts[i + 1]]) {
          const [vStr, vtStr, vnStr] = token.split('/');
          const vIdx = parseInt(vStr, 10);
          const pos = verts[vIdx < 0 ? verts.length + vIdx : vIdx - 1] ?? [0, 0, 0];
          bucket.positions.push(pos[0], pos[1], pos[2]);

          if (vtStr) {
            const vtIdx = parseInt(vtStr, 10);
            const uv = uvs[vtIdx < 0 ? uvs.length + vtIdx : vtIdx - 1] ?? [0, 0];
            bucket.uvs.push(uv[0], uv[1]);
          } else {
            bucket.uvs.push(0, 0);
          }

          if (vnStr) {
            const vnIdx = parseInt(vnStr, 10);
            const n = norms[vnIdx < 0 ? norms.length + vnIdx : vnIdx - 1] ?? [0, 1, 0];
            bucket.normals.push(n[0], n[1], n[2]);
          } else {
            bucket.normals.push(0, 1, 0);
          }
        }
      }
    }
  }

  const groups = Array.from(groupsMap.values()).filter((g) => g.positions.length > 0);
  if (groups.length === 0) return null;

  const totalVertices = groups.reduce((acc, g) => acc + g.positions.length / 3, 0);
  return {
    sourceFormat: 'obj',
    groups,
    totalVertices,
    totalTriangles: Math.floor(totalVertices / 3),
    bonePositions: [],
  };
}

export function parseSmdModel(text: string): ParsedTextModel | null {
  const lines = text.split(/\r?\n/);
  let section: 'none' | 'nodes' | 'skeleton' | 'triangles' = 'none';

  const nodeParents = new Map<number, number>();
  const bonePositions: Array<{ id: number; parent: number; x: number; y: number; z: number }> = [];
  const groupsMap = new Map<string, TextMeshGroup>();

  let currentMat = 'smd_default';
  let triVertCount = 0;

  for (const raw of lines) {
    const line = raw.trim();
    if (!line || line.startsWith('//') || line.startsWith('#')) continue;

    if (line === 'nodes' || line === 'skeleton' || line === 'triangles') {
      section = line;
      triVertCount = 0;
      continue;
    }
    if (line === 'end') {
      section = 'none';
      continue;
    }

    if (section === 'nodes') {
      const match = line.match(/^(\d+)\s+"[^"]*"\s+(-?\d+)/);
      if (match) {
        nodeParents.set(parseInt(match[1], 10), parseInt(match[2], 10));
      }
    } else if (section === 'skeleton') {
      if (line.startsWith('time')) continue;
      const parts = line.split(/\s+/);
      if (parts.length >= 4) {
        const id = parseInt(parts[0], 10);
        // SMD uses Z-up; convert to Y-up for Three.js preview
        const x = parseFloat(parts[1]);
        const y = parseFloat(parts[3]);
        const z = -parseFloat(parts[2]);
        bonePositions.push({
          id,
          parent: nodeParents.get(id) ?? -1,
          x,
          y,
          z,
        });
      }
    } else if (section === 'triangles') {
      if (triVertCount === 0) {
        currentMat = line;
        triVertCount = 1;
      } else {
        const parts = line.split(/\s+/);
        if (parts.length >= 9) {
          let g = groupsMap.get(currentMat);
          if (!g) {
            g = {
              name: currentMat,
              materialName: currentMat,
              positions: [],
              normals: [],
              uvs: [],
            };
            groupsMap.set(currentMat, g);
          }
          // SMD (Z-up) -> Three.js (Y-up)
          const x = parseFloat(parts[1]);
          const y = parseFloat(parts[3]);
          const z = -parseFloat(parts[2]);
          const nx = parseFloat(parts[4]);
          const ny = parseFloat(parts[6]);
          const nz = -parseFloat(parts[5]);
          const u = parseFloat(parts[7]);
          const v = parseFloat(parts[8]);
          g.positions.push(x, y, z);
          g.normals.push(nx, ny, nz);
          g.uvs.push(u, v);
        }
        triVertCount = triVertCount === 3 ? 0 : triVertCount + 1;
      }
    }
  }

  const groups = Array.from(groupsMap.values()).filter((g) => g.positions.length > 0);
  if (groups.length === 0) return null;

  const totalVertices = groups.reduce((acc, g) => acc + g.positions.length / 3, 0);
  return {
    sourceFormat: 'smd',
    groups,
    totalVertices,
    totalTriangles: Math.floor(totalVertices / 3),
    bonePositions,
  };
}
