import * as THREE from 'three';
import { GLTFExporter } from 'three/addons/exporters/GLTFExporter.js';
import JSZip from 'jszip';
import { ParsedPmdModel, pmdToObjAndMtl, pmdToSmd } from './pmdEngine';
import { ParsedTextModel } from './modelTextParser';
import { DecodedTgaImage } from './tgaDecoder';
import {
  ParsedScenarioSmd,
  ScenarioSmdPlacement,
  extractScenarioPmdKey,
  getPmdRootBoneScale,
  rotateVectorXYZ,
  transformScenarioVertex,
} from './scenarioSmdEngine';

export type Scene3DItem =
  | { id: string; name: string; kind: 'pmd'; pmd: ParsedPmdModel }
  | { id: string; name: string; kind: 'text'; model: ParsedTextModel };

export function sanitizeObjToken(raw: string): string {
  return raw.replace(/[^a-zA-Z0-9_.-]/g, '_').replace(/^_+|_+$/g, '') || 'object';
}

export function extractTextureBasename(texName: string): string {
  return texName.trim().toLowerCase().split('/').pop()?.split('\\').pop() ?? '';
}

export function tgaFilenameToPng(texName: string): string {
  const base = extractTextureBasename(texName);
  if (!base) return '';
  return base.replace(/\.tga$/i, '.png');
}

export function resolvePlacementForItem(
  itemName: string,
  scenarioSmd?: ParsedScenarioSmd | null
): ScenarioSmdPlacement | null {
  if (!scenarioSmd) return null;
  const key = extractScenarioPmdKey(itemName);
  if (!key) return null;
  return scenarioSmd.entries[key.chunkIndex] ?? null;
}

export function createThreeTextureFromDecodedTga(
  decoded: DecodedTgaImage,
  texName: string
): THREE.Texture {
  if (typeof document !== 'undefined') {
    const canvas = document.createElement('canvas');
    canvas.width = decoded.width;
    canvas.height = decoded.height;
    const ctx = canvas.getContext('2d');
    if (ctx) {
      const imageData = new ImageData(
        new Uint8ClampedArray(decoded.rgba),
        decoded.width,
        decoded.height
      );
      ctx.putImageData(imageData, 0, 0);
      const tex = new THREE.CanvasTexture(canvas);
      tex.name = texName;
      tex.colorSpace = THREE.SRGBColorSpace;
      tex.wrapS = THREE.RepeatWrapping;
      tex.wrapT = THREE.RepeatWrapping;
      tex.flipY = true;
      tex.needsUpdate = true;
      return tex;
    }
  }

  const dataTex = new THREE.DataTexture(
    new Uint8Array(decoded.rgba),
    decoded.width,
    decoded.height,
    THREE.RGBAFormat
  );
  dataTex.name = texName;
  dataTex.colorSpace = THREE.SRGBColorSpace;
  dataTex.wrapS = THREE.RepeatWrapping;
  dataTex.wrapT = THREE.RepeatWrapping;
  dataTex.flipY = true;
  dataTex.needsUpdate = true;
  return dataTex;
}

export async function decodedTgaToPngBytes(
  decoded: DecodedTgaImage
): Promise<Uint8Array | null> {
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  canvas.width = decoded.width;
  canvas.height = decoded.height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  const imageData = new ImageData(
    new Uint8ClampedArray(decoded.rgba),
    decoded.width,
    decoded.height
  );
  ctx.putImageData(imageData, 0, 0);
  const blob = await new Promise<Blob | null>((resolve) =>
    canvas.toBlob((b) => resolve(b), 'image/png')
  );
  if (!blob) return null;
  return new Uint8Array(await blob.arrayBuffer());
}

export const ROBLOX_METERS_TO_STUDS = 3.571428;
export const ROBLOX_SAFE_MAX_TRIS_PER_MESH = 18000;

export interface BuildSceneOptions {
  /** Uniform scale multiplier (1 = meters, 3.571428 = Roblox Studs). */
  sceneScale?: number;
  /** Splits any mesh exceeding this triangle count (e.g. 18000 for Roblox Studio). */
  maxTrianglesPerMesh?: number;
  /** Adds a tiny reference cube named RE4_WORLD_ORIGIN at (0,0,0) for aligning multi-batch imports. */
  includeOriginAnchor?: boolean;
}

function decodedHasAlpha(decoded: DecodedTgaImage): boolean {
  const data = decoded.rgba;
  for (let i = 3; i < data.length; i += 4) {
    if (data[i] < 248) return true;
  }
  return false;
}

function buildPmdMeshGeometries(
  mesh: ParsedPmdModel['nodes'][number]['meshes'][number],
  boneScale: { sx: number; sy: number; sz: number },
  vertexScale: number,
  maxTrianglesPerMesh?: number
): THREE.BufferGeometry[] {
  const totalTris = Math.floor(mesh.orders.length / 3);
  if (totalTris === 0 || mesh.vertices.length === 0) return [];

  if (!maxTrianglesPerMesh || totalTris <= maxTrianglesPerMesh) {
    const geo = new THREE.BufferGeometry();
    const posArr = new Float32Array(mesh.vertices.length * 3);
    const normArr = new Float32Array(mesh.vertices.length * 3);
    const uvArr = new Float32Array(mesh.vertices.length * 2);

    const signNx = boneScale.sx < 0 ? -1 : 1;
    const signNy = boneScale.sy < 0 ? -1 : 1;
    const signNz = boneScale.sz < 0 ? -1 : 1;

    for (let i = 0; i < mesh.vertices.length; i++) {
      const v = mesh.vertices[i];
      posArr[i * 3] = v.x * boneScale.sx * vertexScale;
      posArr[i * 3 + 1] = v.y * boneScale.sy * vertexScale;
      posArr[i * 3 + 2] = v.z * boneScale.sz * vertexScale;
      normArr[i * 3] = v.nx * signNx;
      normArr[i * 3 + 1] = v.ny * signNy;
      normArr[i * 3 + 2] = v.nz * signNz;
      uvArr[i * 2] = v.tu;
      uvArr[i * 2 + 1] = 1 - v.tv;
    }

    geo.setAttribute('position', new THREE.BufferAttribute(posArr, 3));
    geo.setAttribute('normal', new THREE.BufferAttribute(normArr, 3));
    geo.setAttribute('uv', new THREE.BufferAttribute(uvArr, 2));
    geo.setIndex(new THREE.BufferAttribute(new Uint16Array(mesh.orders), 1));
    geo.computeBoundingSphere();
    return [geo];
  }

  // Split large mesh cleanly into chunks under maxTrianglesPerMesh (e.g. 18k for Roblox Studio)
  const result: THREE.BufferGeometry[] = [];
  const ordersPerChunk = maxTrianglesPerMesh * 3;
  for (let start = 0; start < totalTris * 3; start += ordersPerChunk) {
    const end = Math.min(totalTris * 3, start + ordersPerChunk);
    const vertMap = new Map<number, number>();
    const compactVerts: number[] = [];
    const subIndices = new Uint16Array(end - start);

    for (let k = start; k < end; k++) {
      const origIdx = mesh.orders[k];
      let newIdx = vertMap.get(origIdx);
      if (newIdx === undefined) {
        newIdx = compactVerts.length;
        vertMap.set(origIdx, newIdx);
        compactVerts.push(origIdx);
      }
      subIndices[k - start] = newIdx;
    }

    const posArr = new Float32Array(compactVerts.length * 3);
    const normArr = new Float32Array(compactVerts.length * 3);
    const uvArr = new Float32Array(compactVerts.length * 2);

    const signNx = boneScale.sx < 0 ? -1 : 1;
    const signNy = boneScale.sy < 0 ? -1 : 1;
    const signNz = boneScale.sz < 0 ? -1 : 1;

    for (let i = 0; i < compactVerts.length; i++) {
      const v = mesh.vertices[compactVerts[i]];
      posArr[i * 3] = v.x * boneScale.sx * vertexScale;
      posArr[i * 3 + 1] = v.y * boneScale.sy * vertexScale;
      posArr[i * 3 + 2] = v.z * boneScale.sz * vertexScale;
      normArr[i * 3] = v.nx * signNx;
      normArr[i * 3 + 1] = v.ny * signNy;
      normArr[i * 3 + 2] = v.nz * signNz;
      uvArr[i * 2] = v.tu;
      uvArr[i * 2 + 1] = 1 - v.tv;
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(posArr, 3));
    geo.setAttribute('normal', new THREE.BufferAttribute(normArr, 3));
    geo.setAttribute('uv', new THREE.BufferAttribute(uvArr, 2));
    geo.setIndex(new THREE.BufferAttribute(subIndices, 1));
    geo.computeBoundingSphere();
    result.push(geo);
  }
  return result;
}

function buildTextGroupGeometries(
  grp: ParsedTextModel['groups'][number],
  sceneScale: number,
  maxTrianglesPerMesh?: number
): THREE.BufferGeometry[] {
  const triCount = Math.floor(grp.positions.length / 9);
  if (triCount === 0) return [];

  const scalePositions = (src: Float32Array | number[], startFloat: number, lenFloat: number) => {
    const out = new Float32Array(lenFloat);
    for (let i = 0; i < lenFloat; i++) {
      out[i] = (src[startFloat + i] ?? 0) * sceneScale;
    }
    return out;
  };

  if (!maxTrianglesPerMesh || triCount <= maxTrianglesPerMesh) {
    const geo = new THREE.BufferGeometry();
    const pos = scalePositions(grp.positions, 0, grp.positions.length);
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('normal', new THREE.Float32BufferAttribute(grp.normals, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(grp.uvs, 2));
    geo.computeBoundingSphere();
    return [geo];
  }

  const result: THREE.BufferGeometry[] = [];
  for (let startTri = 0; startTri < triCount; startTri += maxTrianglesPerMesh) {
    const countTri = Math.min(maxTrianglesPerMesh, triCount - startTri);
    const pos = scalePositions(grp.positions, startTri * 9, countTri * 9);
    const norm = grp.normals.slice(startTri * 9, (startTri + countTri) * 9);
    const uv = grp.uvs.slice(startTri * 6, (startTri + countTri) * 6);
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('normal', new THREE.Float32BufferAttribute(norm, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    geo.computeBoundingSphere();
    result.push(geo);
  }
  return result;
}

export interface BuiltThreeSceneGraph {
  rootGroup: THREE.Group;
  itemGroups: Map<string, THREE.Group>;
  boneGroup: THREE.Group;
  textures: THREE.Texture[];
  matchedPlacementCount: number;
}

/**
 * Builds a Three.js scene hierarchy where EVERY 3D file (.PMD / .OBJ / .SMD)
 * lives in its own named THREE.Group and every PMD sub-node/mesh remains a
 * separate named THREE.Mesh. Deduplicates textures & materials for compact .GLB export.
 */
export function buildThreeSceneGraph(
  items: Scene3DItem[],
  resolvedTextures?: Map<string, DecodedTgaImage>,
  wireframe = false,
  scenarioSmd?: ParsedScenarioSmd | null,
  options?: BuildSceneOptions
): BuiltThreeSceneGraph {
  const sceneScale = options?.sceneScale ?? 1;
  const maxTris = options?.maxTrianglesPerMesh;
  const rootGroup = new THREE.Group();
  rootGroup.name = 'RE4_Scene';
  const itemGroups = new Map<string, THREE.Group>();
  const boneGroup = new THREE.Group();
  boneGroup.name = 'RE4_Skeletons';

  const createdTextures: THREE.Texture[] = [];
  const textureCache = new Map<string, { tex: THREE.Texture; hasAlpha: boolean }>();
  const materialCache = new Map<string, THREE.MeshStandardMaterial>();
  let matchedPlacementCount = 0;

  if (options?.includeOriginAnchor) {
    const anchorGeo = new THREE.BoxGeometry(0.15, 0.15, 0.15);
    const anchorMat = new THREE.MeshStandardMaterial({
      name: 'RE4_Origin_Anchor_Mat',
      color: 0xff3b30,
      roughness: 1,
      metalness: 0,
    });
    const anchorMesh = new THREE.Mesh(anchorGeo, anchorMat);
    anchorMesh.name = 'RE4_WORLD_ORIGIN';
    anchorMesh.position.set(0, 0, 0);
    rootGroup.add(anchorMesh);
  }

  const getTextureInfo = (
    texName: string
  ): { tex: THREE.Texture; hasAlpha: boolean } | null => {
    if (!resolvedTextures || !texName) return null;
    const base = extractTextureBasename(texName);
    if (!base) return null;
    const cached = textureCache.get(base);
    if (cached) return cached;
    const decoded = resolvedTextures.get(base);
    if (!decoded) return null;
    const tex = createThreeTextureFromDecodedTga(decoded, base);
    const info = { tex, hasAlpha: decodedHasAlpha(decoded) };
    textureCache.set(base, info);
    createdTextures.push(tex);
    return info;
  };

  const getSharedMaterial = (
    texName: string,
    fallbackIndex: number
  ): THREE.MeshStandardMaterial => {
    const base = extractTextureBasename(texName);
    const texInfo = getTextureInfo(texName);
    const cacheKey = `${base || `untextured_${fallbackIndex}`}__${texInfo?.hasAlpha ? 'a' : 'o'}__${wireframe ? 'w' : 's'}`;
    const existing = materialCache.get(cacheKey);
    if (existing) return existing;

    const matName = texName ? sanitizeObjToken(texName) : `mat_${fallbackIndex}`;
    const mat = new THREE.MeshStandardMaterial({
      name: matName,
      color: texInfo ? 0xffffff : 0xb8c2d1,
      map: texInfo?.tex ?? null,
      roughness: 0.92,
      metalness: 0.0,
      alphaTest: texInfo?.hasAlpha ? 0.45 : 0,
      transparent: false,
      side: THREE.DoubleSide,
      wireframe,
    });
    materialCache.set(cacheKey, mat);
    return mat;
  };

  for (const item of items) {
    const cleanBase = sanitizeObjToken(item.name.replace(/\.[^.]+$/, ''));
    const fileGroup = new THREE.Group();
    fileGroup.name = cleanBase;

    const placement = resolvePlacementForItem(item.name, scenarioSmd);
    const isScenarioName = extractScenarioPmdKey(item.name) !== null;

    if (item.kind === 'pmd') {
      const { pmd } = item;
      const boneScale =
        isScenarioName || placement
          ? getPmdRootBoneScale(pmd)
          : { sx: 1, sy: 1, sz: 1 };
      const unitScale = placement ? 10 : 1;
      const vertexScale = unitScale * sceneScale;

      if (placement) {
        matchedPlacementCount++;
        fileGroup.position.set(
          placement.worldPosition.x * sceneScale,
          placement.worldPosition.y * sceneScale,
          placement.worldPosition.z * sceneScale
        );
        // Exact JADERLINK RotationInX -> RotationInY -> RotationInZ
        fileGroup.rotation.set(
          placement.angle.x,
          placement.angle.y,
          placement.angle.z,
          'ZYX'
        );
      }

      for (let g = 0; g < pmd.nodes.length; g++) {
        const node = pmd.nodes[g];
        const rawNodeName = pmd.nodeGroupNames[g] || `node_${g}`;
        const nodeGroup = new THREE.Group();
        nodeGroup.name = `${cleanBase}_${sanitizeObjToken(rawNodeName)}`;

        for (let im = 0; im < node.meshes.length; im++) {
          const mesh = node.meshes[im];
          const geos = buildPmdMeshGeometries(mesh, boneScale, vertexScale, maxTris);
          if (geos.length === 0) continue;

          const texName = pmd.materials[mesh.textureIndex]?.textureName ?? '';
          const mat = getSharedMaterial(texName, mesh.textureIndex);

          for (let partIdx = 0; partIdx < geos.length; partIdx++) {
            const threeMesh = new THREE.Mesh(geos[partIdx], mat);
            threeMesh.name =
              geos.length > 1
                ? `${nodeGroup.name}_mesh_${im}_part${partIdx + 1}`
                : `${nodeGroup.name}_mesh_${im}`;
            nodeGroup.add(threeMesh);
          }
        }

        if (nodeGroup.children.length > 0) {
          fileGroup.add(nodeGroup);
        }
      }

      if (!placement && pmd.skeletonBoneData.length > 0) {
        const bonePts: number[] = [];
        const linePts: number[] = [];
        for (let i = 0; i < pmd.skeletonBoneData.length; i++) {
          const bd = pmd.skeletonBoneData[i];
          const x = bd[7] ?? 0;
          const y = bd[8] ?? 0;
          const z = bd[9] ?? 0;
          bonePts.push(x, y, z);
          const parent = pmd.skeletonBoneParents[i];
          if (parent >= 0 && parent < pmd.skeletonBoneData.length) {
            const pd = pmd.skeletonBoneData[parent];
            linePts.push(x, y, z, pd[7] ?? 0, pd[8] ?? 0, pd[9] ?? 0);
          }
        }
        if (bonePts.length > 0) {
          const ptsGeo = new THREE.BufferGeometry();
          ptsGeo.setAttribute('position', new THREE.Float32BufferAttribute(bonePts, 3));
          boneGroup.add(
            new THREE.Points(
              ptsGeo,
              new THREE.PointsMaterial({ color: 0xf59e0b, size: 0.06, depthTest: false })
            )
          );
        }
        if (linePts.length > 0) {
          const lineGeo = new THREE.BufferGeometry();
          lineGeo.setAttribute('position', new THREE.Float32BufferAttribute(linePts, 3));
          boneGroup.add(
            new THREE.LineSegments(
              lineGeo,
              new THREE.LineBasicMaterial({ color: 0xf59e0b, depthTest: false })
            )
          );
        }
      }
    } else {
      const { model } = item;
      for (let gi = 0; gi < model.groups.length; gi++) {
        const grp = model.groups[gi];
        const geos = buildTextGroupGeometries(grp, sceneScale, maxTris);
        if (geos.length === 0) continue;

        const mat = getSharedMaterial(grp.materialName, gi);
        for (let partIdx = 0; partIdx < geos.length; partIdx++) {
          const threeMesh = new THREE.Mesh(geos[partIdx], mat);
          threeMesh.name =
            geos.length > 1
              ? `${cleanBase}_${sanitizeObjToken(grp.name)}_${gi}_part${partIdx + 1}`
              : `${cleanBase}_${sanitizeObjToken(grp.name)}_${gi}`;
          fileGroup.add(threeMesh);
        }
      }

      if (model.bonePositions.length > 0) {
        const boneMap = new Map(model.bonePositions.map((b) => [b.id, b]));
        const linePts: number[] = [];
        for (const b of model.bonePositions) {
          const p = boneMap.get(b.parent);
          if (p) linePts.push(b.x, b.y, b.z, p.x, p.y, p.z);
        }
        if (linePts.length > 0) {
          const lineGeo = new THREE.BufferGeometry();
          lineGeo.setAttribute('position', new THREE.Float32BufferAttribute(linePts, 3));
          boneGroup.add(
            new THREE.LineSegments(
              lineGeo,
              new THREE.LineBasicMaterial({ color: 0xf59e0b, depthTest: false })
            )
          );
        }
      }
    }

    rootGroup.add(fileGroup);
    itemGroups.set(item.id, fileGroup);
  }

  return {
    rootGroup,
    itemGroups,
    boneGroup,
    textures: createdTextures,
    matchedPlacementCount,
  };
}

export function disposeThreeSceneGraph(graph: BuiltThreeSceneGraph) {
  graph.rootGroup.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (mesh.geometry) mesh.geometry.dispose();
    if (mesh.material) {
      if (Array.isArray(mesh.material)) {
        mesh.material.forEach((m) => m.dispose());
      } else {
        mesh.material.dispose();
      }
    }
  });
  graph.boneGroup.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (mesh.geometry) mesh.geometry.dispose();
    if (mesh.material) {
      if (Array.isArray(mesh.material)) mesh.material.forEach((m) => m.dispose());
      else mesh.material.dispose();
    }
  });
  graph.textures.forEach((t) => t.dispose());
}

/**
 * Exports all Scene3DItems into a single binary .GLB (glTF 2.0) preserving
 * every PMD file and node as separate named scene objects with embedded textures
 * and Scenario .SMD world transforms.
 */
export async function exportSceneAsGlb(
  items: Scene3DItem[],
  resolvedTextures?: Map<string, DecodedTgaImage>,
  scenarioSmd?: ParsedScenarioSmd | null,
  options?: BuildSceneOptions
): Promise<Blob> {
  const graph = buildThreeSceneGraph(items, resolvedTextures, false, scenarioSmd, options);
  try {
    const exporter = new GLTFExporter();
    const glbBuffer = await exporter.parseAsync(graph.rootGroup, {
      binary: true,
      embedImages: true,
      onlyVisible: false,
    });
    if (glbBuffer instanceof ArrayBuffer) {
      return new Blob([glbBuffer], { type: 'model/gltf-binary' });
    }
    return new Blob([JSON.stringify(glbBuffer)], { type: 'model/gltf+json' });
  } finally {
    disposeThreeSceneGraph(graph);
  }
}

function countItemTrianglesAndMeshes(item: Scene3DItem): { triangles: number; meshes: number } {
  if (item.kind === 'pmd') {
    let triangles = 0;
    let meshes = 0;
    for (const n of item.pmd.nodes) {
      for (const m of n.meshes) {
        const t = Math.floor(m.orders.length / 3);
        if (t > 0) {
          triangles += t;
          meshes += Math.max(1, Math.ceil(t / ROBLOX_SAFE_MAX_TRIS_PER_MESH));
        }
      }
    }
    return { triangles, meshes };
  }
  let triangles = 0;
  let meshes = 0;
  for (const g of item.model.groups) {
    const t = Math.floor(g.positions.length / 9);
    triangles += t;
    meshes += Math.max(1, Math.ceil(t / ROBLOX_SAFE_MAX_TRIS_PER_MESH));
  }
  return { triangles, meshes };
}

export function splitItemsIntoRobloxBatches(
  items: Scene3DItem[],
  maxItemsPerBatch = 10,
  maxTrisPerBatch = 75000,
  maxMeshesPerBatch = 24
): Scene3DItem[][] {
  const batches: Scene3DItem[][] = [];
  let current: Scene3DItem[] = [];
  let curTris = 0;
  let curMeshes = 0;

  for (const item of items) {
    const { triangles, meshes } = countItemTrianglesAndMeshes(item);
    const wouldExceed =
      current.length > 0 &&
      (current.length >= maxItemsPerBatch ||
        curTris + triangles > maxTrisPerBatch ||
        curMeshes + meshes > maxMeshesPerBatch);
    if (wouldExceed) {
      batches.push(current);
      current = [];
      curTris = 0;
      curMeshes = 0;
    }
    current.push(item);
    curTris += triangles;
    curMeshes += meshes;
  }

  if (current.length > 0) {
    batches.push(current);
  }
  return batches;
}

export interface RobloxMeshAnchor {
  meshName: string;
  x: number;
  y: number;
  z: number;
}

/**
 * Computes exact Roblox MeshPart world positions (oriented local bounding box
 * center transformed by matrixWorld) for representative meshes across each batch.
 */
export function collectBatchRobloxAnchors(
  graph: BuiltThreeSceneGraph,
  maxAnchorsPerBatch = 4
): RobloxMeshAnchor[] {
  graph.rootGroup.updateMatrixWorld(true);
  const picked: RobloxMeshAnchor[] = [];
  const seenNames = new Set<string>();
  const localCenter = new THREE.Vector3();

  for (const fileGroup of graph.itemGroups.values()) {
    if (picked.length >= maxAnchorsPerBatch) break;
    let firstMeshInGroup: THREE.Mesh | null = null;
    let meshCountInGroup = 0;
    fileGroup.traverse((obj) => {
      const mesh = obj as THREE.Mesh;
      if (mesh.isMesh && mesh.geometry && mesh.name) {
        meshCountInGroup++;
        if (!firstMeshInGroup && !seenNames.has(mesh.name)) {
          firstMeshInGroup = mesh;
        }
      }
    });
    if (!firstMeshInGroup) continue;
    const mesh = firstMeshInGroup as THREE.Mesh;
    mesh.geometry.computeBoundingBox();
    if (!mesh.geometry.boundingBox) continue;
    mesh.geometry.boundingBox.getCenter(localCenter);
    const worldPos = localCenter.clone().applyMatrix4(mesh.matrixWorld);
    seenNames.add(mesh.name);
    picked.push({
      meshName: mesh.name,
      x: worldPos.x,
      y: worldPos.y,
      z: worldPos.z,
    });
    if (meshCountInGroup === 1 && fileGroup.name && !seenNames.has(fileGroup.name)) {
      seenNames.add(fileGroup.name);
      picked.push({
        meshName: fileGroup.name,
        x: worldPos.x,
        y: worldPos.y,
        z: worldPos.z,
      });
    }
  }

  // Fallback: if all items had multiple meshes inside fewer fileGroups, add extra meshes
  if (picked.length < 2) {
    graph.rootGroup.traverse((obj) => {
      if (picked.length >= maxAnchorsPerBatch) return;
      const mesh = obj as THREE.Mesh;
      if (!mesh.isMesh || !mesh.geometry || !mesh.name || seenNames.has(mesh.name)) return;
      mesh.geometry.computeBoundingBox();
      if (!mesh.geometry.boundingBox) return;
      mesh.geometry.boundingBox.getCenter(localCenter);
      const worldPos = localCenter.clone().applyMatrix4(mesh.matrixWorld);
      seenNames.add(mesh.name);
      picked.push({
        meshName: mesh.name,
        x: worldPos.x,
        y: worldPos.y,
        z: worldPos.z,
      });
    });
  }

  return picked;
}

/**
 * Builds a single-line, comment-free Luau Command Bar script that aligns ALL
 * imported AuxScene / RE4_Scene batches in Roblox Studio to their exact global
 * RE4 world coordinates using real MeshPart centers (never relies on dummy cubes).
 * Auto-compensates if the user imported with Meters instead of Studs, or if
 * World Forward flipped 180 degrees around Y.
 */
export function buildRobloxAlignLuauCommand(anchors: RobloxMeshAnchor[]): string {
  const entries = anchors
    .map(
      (a) =>
        `["${a.meshName}"]=Vector3.new(${a.x.toFixed(4)},${a.y.toFixed(4)},${a.z.toFixed(4)})`
    )
    .join(',');

  return `local T={${entries}} local L={} for _,d in ipairs(workspace:GetDescendants()) do if d:IsA("Model") and d.Name=="RE4_Scene" then local c=(d.Parent and d.Parent:IsA("Model") and d.Parent~=workspace) and d.Parent or d if not table.find(L,c) then table.insert(L,c) end end end local gS,gX=1,1 local bm={} for _,c in ipairs(L) do local m={} for _,p in ipairs(c:GetDescendants()) do if p:IsA("BasePart") and T[p.Name] then table.insert(m,{p=p,t=T[p.Name]}) elseif p:IsA("Model") and p.Name=="RE4_WORLD_ORIGIN_Node" then p:Destroy() end end if #m>=2 then local dp=m[2].p.Position-m[1].p.Position local dt=m[2].t-m[1].t if dt.Magnitude>0.5 and dp.Magnitude>0.5 then local r=dp.Magnitude/dt.Magnitude if math.abs(r-3.571428)<0.25 then gS=r end local dpxz=Vector2.new(dp.X,dp.Z) local dtxz=Vector2.new(dt.X,dt.Z) if dpxz.Magnitude>0.5 and dtxz.Magnitude>0.5 and dpxz:Dot(dtxz)<-0.5*dpxz.Magnitude*dtxz.Magnitude then gX=-1 end end end bm[c]=m end local n=0 for _,c in ipairs(L) do local m=bm[c] if m and #m>0 then local sum=Vector3.zero for _,k in ipairs(m) do local tg=Vector3.new(k.t.X*gX*gS,k.t.Y*gS,k.t.Z*gX*gS) sum=sum+(tg-k.p.Position) end c:PivotTo(c:GetPivot()+(sum/#m)) n=n+1 end end print("RE4: "..n.." lote(s) alinhado(s)!")`;
}

export const ROBLOX_ALIGN_LUAU_SCRIPT = buildRobloxAlignLuauCommand([]);

/**
 * Exports a room/selection as lightweight Roblox-ready .GLB batches inside a .ZIP:
 *  - Every .GLB embeds ONLY its own PNG textures (auto SurfaceAppearance in Roblox Import 3D!)
 *  - Splits any sub-mesh > 18,000 tris so Roblox 20k cap is never exceeded
 *  - Scales directly to Roblox Studs (1m = 3.571428 studs) with .SMD world coordinates
 *  - Generates a custom, comment-free single-line Luau Command Bar script using real MeshPart centers
 */
export async function exportRobloxGlbZip(
  items: Scene3DItem[],
  resolvedTextures: Map<string, DecodedTgaImage>,
  onProgress?: (msg: string) => void,
  scenarioSmd?: ParsedScenarioSmd | null,
  options?: {
    roomLabel?: string;
    scaleToStuds?: boolean;
    maxItemsPerBatch?: number;
  }
): Promise<{ blob: Blob; batchCount: number; alignCommand: string }> {
  const zip = new JSZip();
  const roomLabel = sanitizeObjToken(options?.roomLabel || 're4_cenario');
  const sceneScale = options?.scaleToStuds === false ? 1 : ROBLOX_METERS_TO_STUDS;
  const batches = splitItemsIntoRobloxBatches(
    items,
    options?.maxItemsPerBatch ?? 10
  );

  const summaryLines: string[] = [
    'RE4 Archive Studio — Pacote Roblox Studio (.GLB em Lotes com Texturas Embutidas)',
    '================================================================================',
    '',
    'COMO IMPORTAR NO ROBLOX STUDIO (TEXTURAS AUTOMATICAS + POSICAO EXATA):',
    '1. No Roblox Studio, abra File -> Import 3D e selecione os arquivos de "lotes_glb/".',
    '2. Nas opcoes do Import 3D (painel direito):',
    '   - Deixe "Scale Unit" em "Studs" (o mapa ja esta na escala real do boneco Roblox!).',
    '   - RECOMENDADO: Marque "Insert Using Scene Position" (em File General) para que',
    '     cada lote ja caia na coordenada exata do mapa sem precisar mover nada!',
    '   - Mantenha "Merge Meshes" DESMARCADO para preservar objetos e texturas separados.',
    '3. Se voce importou sem "Insert Using Scene Position" e os lotes AuxScene ficaram',
    '   desalinhados ou empilhados no centro:',
    '   - Abra View -> Command Bar no Roblox Studio.',
    '   - Copie TODO o conteudo do arquivo "RE4_Alinhar_Roblox.luau" (linha unica sem comentarios).',
    '   - Cole na Command Bar e aperte ENTER.',
    '   Todos os lotes AuxScene vao encaixar perfeitamente juntos nas coordenadas reais do RE4!',
    '',
    `Escala aplicada: ${sceneScale === 1 ? '1.0x (Metros)' : `${sceneScale.toFixed(4)}x (Studs Roblox)`}`,
    `Posicionamento .SMD: ${scenarioSmd ? `ATIVO (${scenarioSmd.sourceName})` : 'Inativo (origem local)'}`,
    `Total de lotes: ${batches.length} | Objetos totais: ${items.length}`,
    '',
    'Lista de lotes gerados:',
  ];

  const allAnchors: RobloxMeshAnchor[] = [];
  const padLen = String(batches.length).length;

  for (let i = 0; i < batches.length; i++) {
    const batch = batches[i];
    const batchNum = String(i + 1).padStart(Math.max(2, padLen), '0');
    const filename = `${roomLabel}_lote_${batchNum}_de_${String(batches.length).padStart(Math.max(2, padLen), '0')}.glb`;
    onProgress?.(`Gerando lote Roblox (${i + 1}/${batches.length}): ${filename}`);

    const graph = buildThreeSceneGraph(batch, resolvedTextures, false, scenarioSmd, {
      sceneScale,
      maxTrianglesPerMesh: ROBLOX_SAFE_MAX_TRIS_PER_MESH,
      includeOriginAnchor: false,
    });

    try {
      allAnchors.push(...collectBatchRobloxAnchors(graph, 4));
      const exporter = new GLTFExporter();
      const glbBuffer = await exporter.parseAsync(graph.rootGroup, {
        binary: true,
        embedImages: true,
        onlyVisible: false,
      });
      const glbBlob =
        glbBuffer instanceof ArrayBuffer
          ? new Blob([glbBuffer], { type: 'model/gltf-binary' })
          : new Blob([JSON.stringify(glbBuffer)], { type: 'model/gltf+json' });

      zip.file(`lotes_glb/${filename}`, glbBlob);
    } finally {
      disposeThreeSceneGraph(graph);
    }

    const triTotal = batch.reduce((acc, it) => acc + countItemTrianglesAndMeshes(it).triangles, 0);
    summaryLines.push(
      `- lotes_glb/${filename}: ${batch.length} objeto(s), ${triTotal.toLocaleString()} tris [${batch
        .map((b) => b.name)
        .join(', ')}]`
    );
  }

  const alignCommand = buildRobloxAlignLuauCommand(allAnchors);
  zip.file('RE4_Alinhar_Roblox.luau', alignCommand + '\n');
  zip.file('LEIA-ME_ROBLOX.txt', summaryLines.join('\n'));

  onProgress?.('Compactando Pacote Roblox (.ZIP)...');
  const blob = await zip.generateAsync({ type: 'blob' });
  return { blob, batchCount: batches.length, alignCommand };
}

/**
 * Generates a combined Wavefront .OBJ + .MTL where each input file has its own
 * `o <object>` header and each sub-node has `g <group>`, keeping every object
 * cleanly separated when imported into Blender/3ds Max/Maya, and applying
 * Scenario .SMD world coordinates when available.
 */
export function buildCombinedSceneObjAndMtl(
  items: Scene3DItem[],
  options?: {
    mtlFilename?: string;
    textureSubdir?: string;
    resolvedTextureNames?: Set<string>;
    usePngExtension?: boolean;
    scenarioSmd?: ParsedScenarioSmd | null;
  }
): { objText: string; mtlText: string } {
  const mtlFilename = options?.mtlFilename ?? 'scene_combined.mtl';
  const textureSubdir = options?.textureSubdir ?? 'textures';
  const resolvedSet = options?.resolvedTextureNames;
  const usePng = options?.usePngExtension ?? true;
  const scenarioSmd = options?.scenarioSmd ?? null;

  const objLines: string[] = [
    '# Exported by RE4 Archive Studio — Multi-Object Separated Scene',
    `mtllib ${mtlFilename}`,
    '',
  ];

  const usedMaterials = new Map<string, string>();
  let indexCount = 0;

  for (const item of items) {
    const fileObjName = sanitizeObjToken(item.name.replace(/\.[^.]+$/, ''));
    const placement = resolvePlacementForItem(item.name, scenarioSmd);
    objLines.push(`o ${fileObjName}`);

    if (item.kind === 'pmd') {
      const { pmd } = item;
      const boneScale = getPmdRootBoneScale(pmd);

      for (let g = 0; g < pmd.nodes.length; g++) {
        const rawNode = pmd.nodeGroupNames[g] || `node_${g}`;
        const grpName = `${fileObjName}_${sanitizeObjToken(rawNode)}`;
        objLines.push(`g ${grpName}`);

        const node = pmd.nodes[g];
        for (let im = 0; im < node.meshes.length; im++) {
          const mesh = node.meshes[im];
          if (mesh.orders.length === 0 || mesh.vertices.length === 0) continue;

          const rawTex = pmd.materials[mesh.textureIndex]?.textureName?.trim() || '';
          const baseTex = extractTextureBasename(rawTex);
          const matName = baseTex
            ? sanitizeObjToken(baseTex)
            : `PMD_MATERIAL_${String(Math.max(0, mesh.textureIndex)).padStart(3, '0')}`;

          if (!usedMaterials.has(matName)) {
            usedMaterials.set(matName, baseTex || rawTex);
          }

          objLines.push(`usemtl ${matName}`);

          for (let iv = 0; iv < mesh.vertices.length; iv++) {
            const v = mesh.vertices[iv];
            let wx = v.x;
            let wy = v.y;
            let wz = v.z;
            let wnx = v.nx;
            let wny = v.ny;
            let wnz = v.nz;

            if (placement) {
              [wx, wy, wz] = transformScenarioVertex(
                v.x,
                v.y,
                v.z,
                boneScale,
                placement
              );
              [wnx, wny, wnz] = rotateVectorXYZ(
                v.nx,
                v.ny,
                v.nz,
                placement.angle.x,
                placement.angle.y,
                placement.angle.z
              );
            }

            objLines.push(`v ${wx.toFixed(6)} ${wy.toFixed(6)} ${wz.toFixed(6)}`);
            objLines.push(`vn ${wnx.toFixed(6)} ${wny.toFixed(6)} ${wnz.toFixed(6)}`);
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
    } else {
      const { model } = item;
      for (const grp of model.groups) {
        const grpName = `${fileObjName}_${sanitizeObjToken(grp.name)}`;
        objLines.push(`g ${grpName}`);
        const matName = sanitizeObjToken(grp.materialName || 'default');
        if (!usedMaterials.has(matName)) {
          usedMaterials.set(matName, extractTextureBasename(grp.materialName));
        }
        objLines.push(`usemtl ${matName}`);

        const vertCount = Math.floor(grp.positions.length / 3);
        for (let i = 0; i < vertCount; i++) {
          const px = grp.positions[i * 3] ?? 0;
          const py = grp.positions[i * 3 + 1] ?? 0;
          const pz = grp.positions[i * 3 + 2] ?? 0;
          const nx = grp.normals[i * 3] ?? 0;
          const ny = grp.normals[i * 3 + 1] ?? 1;
          const nz = grp.normals[i * 3 + 2] ?? 0;
          const u = grp.uvs[i * 2] ?? 0;
          const v = grp.uvs[i * 2 + 1] ?? 0;
          objLines.push(`v ${px.toFixed(6)} ${py.toFixed(6)} ${pz.toFixed(6)}`);
          objLines.push(`vn ${nx.toFixed(6)} ${ny.toFixed(6)} ${nz.toFixed(6)}`);
          objLines.push(`vt ${u.toFixed(6)} ${v.toFixed(6)}`);
        }

        for (let i = 0; i + 2 < vertCount; i += 3) {
          const a = indexCount + i + 1;
          const b = indexCount + i + 2;
          const c = indexCount + i + 3;
          objLines.push(`f ${a}/${a}/${a} ${b}/${b}/${b} ${c}/${c}/${c}`);
        }
        indexCount += vertCount;
      }
    }

    objLines.push('');
  }

  const mtlLines: string[] = [
    '# Exported by RE4 Archive Studio — Multi-Object Scene Materials',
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
      const base = extractTextureBasename(texName);
      const hasResolved = !resolvedSet || resolvedSet.has(base);
      const outTex =
        hasResolved && usePng ? tgaFilenameToPng(base) : base;
      const prefix = textureSubdir ? `${textureSubdir}/` : '';
      mtlLines.push(`map_Kd ${prefix}${outTex}`);
    }
    mtlLines.push('');
  }

  return {
    objText: objLines.join('\n'),
    mtlText: mtlLines.join('\n'),
  };
}

export async function exportScenePackageZip(
  items: Scene3DItem[],
  resolvedTextures: Map<string, DecodedTgaImage>,
  rawTgaBytesMap?: Map<string, Uint8Array>,
  onProgress?: (msg: string) => void,
  scenarioSmd?: ParsedScenarioSmd | null
): Promise<Blob> {
  const zip = new JSZip();
  const resolvedTexNames = new Set(resolvedTextures.keys());

  onProgress?.('Convertendo texturas TGA → PNG...');
  const pngNamesCreated = new Set<string>();
  for (const [baseName, decoded] of resolvedTextures.entries()) {
    const pngName = tgaFilenameToPng(baseName);
    const pngBytes = await decodedTgaToPngBytes(decoded);
    if (pngBytes && pngName) {
      zip.file(`textures/${pngName}`, pngBytes);
      pngNamesCreated.add(baseName);
    }
    const rawTga = rawTgaBytesMap?.get(baseName);
    if (rawTga) {
      zip.file(`textures_tga/${baseName}`, rawTga);
    }
  }

  onProgress?.('Gerando cena combinada .OBJ + .MTL (objetos separados)...');
  const combined = buildCombinedSceneObjAndMtl(items, {
    mtlFilename: 'scene_combined.mtl',
    textureSubdir: 'textures',
    resolvedTextureNames: pngNamesCreated,
    usePngExtension: true,
    scenarioSmd,
  });
  zip.file('scene_combined.obj', combined.objText);
  zip.file('scene_combined.mtl', combined.mtlText);

  if (typeof document !== 'undefined') {
    try {
      onProgress?.('Empacotando cena binária .GLB com texturas embutidas...');
      const glbBlob = await exportSceneAsGlb(items, resolvedTextures, scenarioSmd);
      zip.file('scene_combined.glb', glbBlob);
    } catch {
      // Fallback gracefully if headless environment lacks Blob/GLTF helpers
    }
  }

  const usedFilenames = new Set<string>();
  for (let i = 0; i < items.length; i++) {
    const item = items[i];
    onProgress?.(`Exportando objeto separado (${i + 1}/${items.length}): ${item.name}`);
    let base = sanitizeObjToken(item.name.replace(/\.[^.]+$/, ''));
    if (usedFilenames.has(base)) {
      base = `${base}_${i}`;
    }
    usedFilenames.add(base);

    if (item.kind === 'pmd') {
      const { objText, mtlText } = pmdToObjAndMtl(item.pmd, base);
      const patchedMtl = mtlText.replace(/^map_Kd (.+)$/gm, (_m, texRef: string) => {
        const b = extractTextureBasename(texRef);
        if (pngNamesCreated.has(b)) {
          return `map_Kd ../textures/${tgaFilenameToPng(b)}`;
        }
        return `map_Kd ${texRef}`;
      });
      zip.file(`objects/${base}.obj`, objText);
      zip.file(`objects/${base}.mtl`, patchedMtl);
      zip.file(`objects_smd/${base}.smd`, pmdToSmd(item.pmd));
    } else {
      const single = buildCombinedSceneObjAndMtl([item], {
        mtlFilename: `${base}.mtl`,
        textureSubdir: '../textures',
        resolvedTextureNames: pngNamesCreated,
        usePngExtension: true,
      });
      zip.file(`objects/${base}.obj`, single.objText);
      zip.file(`objects/${base}.mtl`, single.mtlText);
    }
  }

  zip.file(
    'README_IMPORT.txt',
    [
      'RE4 Archive Studio — Pacote de Exportacao 3D (Objetos Separados)',
      '===============================================================',
      '',
      'Conteudo do pacote:',
      '- scene_combined.glb : Cena completa em glTF 2.0 binario com todos os objetos separados e texturas embutidas.',
      '- scene_combined.obj / .mtl : Mapa completo em Wavefront OBJ com cabecalhos `o` por arquivo e `g` por sub-malha.',
      '- objects/*.obj / .mtl : Cada arquivo .PMD exportado individualmente (origem local).',
      '- objects_smd/*.smd : Versoes Valve SMD preservando esqueleto/ossos.',
      '- textures/*.png : Texturas TGA decodificadas automaticamente para PNG.',
      '- textures_tga/*.tga : Texturas TGA originais extraidas do arquivo do jogo.',
      '',
      `Total de objetos na cena: ${items.length}`,
      `Texturas resolvidas: ${resolvedTexNames.size}`,
      `Posicionamento Scenario .SMD aplicado: ${
        scenarioSmd ? `SIM (${scenarioSmd.sourceName})` : 'NAO (origem local)'
      }`,
    ].join('\n')
  );

  onProgress?.('Compactando pacote .ZIP...');
  return zip.generateAsync({ type: 'blob' });
}
