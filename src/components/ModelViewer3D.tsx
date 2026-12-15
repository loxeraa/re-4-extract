import React, { useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import JSZip from 'jszip';
import {
  Box,
  Download,
  RotateCcw,
  Bone,
  Grid,
  Maximize2,
  Layers,
  Eye,
  EyeOff,
  MapPin,
  Upload,
  X,
  Copy,
  Check,
} from 'lucide-react';
import { ParsedPmdModel, pmdToObjAndMtl, pmdToSmd } from '../engine/pmdEngine';
import { ParsedTextModel } from '../engine/modelTextParser';
import { DecodedTgaImage } from '../engine/tgaDecoder';
import {
  ParsedScenarioSmd,
  extractScenarioPmdKey,
} from '../engine/scenarioSmdEngine';
import {
  BuiltThreeSceneGraph,
  Scene3DItem,
  buildThreeSceneGraph,
  disposeThreeSceneGraph,
  exportRobloxGlbZip,
  exportSceneAsGlb,
  exportScenePackageZip,
  resolvePlacementForItem,
  sanitizeObjToken,
} from '../engine/sceneExporter';
import { Lang } from '../i18n';

export interface SceneAssetEntry {
  id: string;
  name: string;
  asset:
    | { kind: 'pmd'; name: string; pmd: ParsedPmdModel }
    | { kind: 'text'; name: string; model: ParsedTextModel };
}

export type Loaded3DAsset =
  | { kind: 'pmd'; name: string; pmd: ParsedPmdModel }
  | { kind: 'text'; name: string; model: ParsedTextModel }
  | { kind: 'scene'; name: string; items: SceneAssetEntry[] };

interface ModelViewer3DProps {
  asset: Loaded3DAsset;
  resolvedTextures?: Map<string, DecodedTgaImage>;
  rawTgaMap?: Map<string, Uint8Array>;
  scenarioSmd?: ParsedScenarioSmd | null;
  onLoadScenarioSmd?: (file: File) => Promise<void>;
  onClearScenarioSmd?: () => void;
  smdLoadError?: string | null;
  lang: Lang;
  heightClass?: string;
  onExpandFull?: () => void;
}

const isSoftwareGl = (() => {
  if (typeof document === 'undefined') return false;
  try {
    const gl = document.createElement('canvas').getContext('webgl2');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param));
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return false;
  }
})();

function triggerDownload(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}

function toSceneItems(asset: Loaded3DAsset): Scene3DItem[] {
  if (asset.kind === 'scene') {
    return asset.items.map((entry) =>
      entry.asset.kind === 'pmd'
        ? { id: entry.id, name: entry.name, kind: 'pmd', pmd: entry.asset.pmd }
        : { id: entry.id, name: entry.name, kind: 'text', model: entry.asset.model }
    );
  }
  if (asset.kind === 'pmd') {
    return [{ id: 'single', name: asset.name, kind: 'pmd', pmd: asset.pmd }];
  }
  return [{ id: 'single', name: asset.name, kind: 'text', model: asset.model }];
}

export const ModelViewer3D: React.FC<ModelViewer3DProps> = ({
  asset,
  resolvedTextures,
  rawTgaMap,
  scenarioSmd,
  onLoadScenarioSmd,
  onClearScenarioSmd,
  smdLoadError,
  lang,
  heightClass = 'h-72',
  onExpandFull,
}) => {
  const mountRef = useRef<HTMLDivElement>(null);
  const [wireframe, setWireframe] = useState(false);
  const [showBones, setShowBones] = useState(true);
  const [showObjectsPanel, setShowObjectsPanel] = useState(asset.kind === 'scene');
  const [hiddenIds, setHiddenIds] = useState<Set<string>>(new Set());
  const [contextLost, setContextLost] = useState(false);
  const [exportStatus, setExportStatus] = useState<string | null>(null);
  const [matchedPlacements, setMatchedPlacements] = useState(0);
  const [robloxAlignBanner, setRobloxAlignBanner] = useState<{
    command: string;
    batches: number;
    copied: boolean;
  } | null>(null);

  const sceneRef = useRef<THREE.Scene | null>(null);
  const controlsRef = useRef<OrbitControls | null>(null);
  const cameraRef = useRef<THREE.PerspectiveCamera | null>(null);
  const modelGroupRef = useRef<THREE.Group | null>(null);
  const boneGroupRef = useRef<THREE.Group | null>(null);
  const builtGraphRef = useRef<BuiltThreeSceneGraph | null>(null);
  const requestRenderRef = useRef<(() => void) | null>(null);
  const fitCenterRef = useRef<THREE.Vector3>(new THREE.Vector3());
  const fitDistanceRef = useRef<number>(3);

  const sceneItems = useMemo(() => toSceneItems(asset), [asset]);

  const detectedRoomPrefix = useMemo(() => {
    for (const item of sceneItems) {
      const k = extractScenarioPmdKey(item.name);
      if (k) return k.roomPrefix;
    }
    return null;
  }, [sceneItems]);

  const hasScenarioPmds = detectedRoomPrefix !== null;
  const stageDatName =
    detectedRoomPrefix && /^r[1-5]/i.test(detectedRoomPrefix)
      ? `st${detectedRoomPrefix[1]}.dat`
      : 'st1.dat';

  useEffect(() => {
    setHiddenIds(new Set());
    if (asset.kind === 'scene') {
      setShowObjectsPanel(true);
    }
  }, [asset]);

  // Build Three.js scene once per mount
  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const width = Math.max(100, container.clientWidth);
    const height = Math.max(100, container.clientHeight);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x0b0e14);
    scene.fog = new THREE.FogExp2(0x0b0e14, 0.008);
    sceneRef.current = scene;

    const camera = new THREE.PerspectiveCamera(45, width / height, 0.05, 5000);
    camera.position.set(2.4, 1.8, 2.8);
    cameraRef.current = camera;

    const renderer = new THREE.WebGLRenderer({
      antialias: !isSoftwareGl,
      powerPreference: 'high-performance',
    });
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.1;
    renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2));
    renderer.setSize(width, height);
    renderer.shadowMap.enabled = !isSoftwareGl;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    container.appendChild(renderer.domElement);

    const pmrem = new THREE.PMREMGenerator(renderer);
    const envTex = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    scene.environment = envTex;
    pmrem.dispose();

    const hemi = new THREE.HemisphereLight(0xcbd5e1, 0x1e293b, 0.85);
    scene.add(hemi);

    const keyLight = new THREE.DirectionalLight(0xfff1e0, 1.6);
    keyLight.position.set(25, 40, 30);
    if (!isSoftwareGl) {
      keyLight.castShadow = true;
      keyLight.shadow.bias = -0.0005;
      keyLight.shadow.normalBias = 0.02;
    }
    scene.add(keyLight);

    const rimLight = new THREE.DirectionalLight(0x93c5fd, 0.65);
    rimLight.position.set(-25, 15, -25);
    scene.add(rimLight);

    const grid = new THREE.GridHelper(60, 60, 0x334155, 0x1b2230);
    grid.position.y = -0.002;
    scene.add(grid);

    const modelGroup = new THREE.Group();
    const boneGroup = new THREE.Group();
    scene.add(modelGroup);
    scene.add(boneGroup);
    modelGroupRef.current = modelGroup;
    boneGroupRef.current = boneGroup;

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = !isSoftwareGl;
    controls.dampingFactor = 0.08;
    controlsRef.current = controls;

    let frameId = 0;
    let renderBusy = false;
    let renderDirty = false;
    let disposed = false;

    const afterDraw = (cb: () => void) => {
      const gl = renderer.getContext() as WebGL2RenderingContext;
      const sync = gl.fenceSync?.(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      if (!sync) {
        frameId = window.setTimeout(cb, 40);
        return;
      }
      gl.flush();
      const poll = () => {
        if (disposed) {
          gl.deleteSync(sync);
          return;
        }
        const state = gl.getSyncParameter(sync, gl.SYNC_STATUS);
        if (state === gl.UNSIGNALED) {
          frameId = window.setTimeout(poll, 5);
        } else {
          gl.deleteSync(sync);
          frameId = window.setTimeout(cb, 60);
        }
      };
      frameId = window.setTimeout(poll, 5);
    };

    const requestRender = () => {
      if (disposed) return;
      if (renderBusy) {
        renderDirty = true;
        return;
      }
      renderBusy = true;
      frameId = requestAnimationFrame(() => {
        if (disposed) return;
        renderDirty = false;
        controls.update();
        renderer.render(scene, camera);
        const done = () => {
          renderBusy = false;
          if (renderDirty && !disposed) requestRender();
        };
        if (isSoftwareGl) afterDraw(done);
        else done();
      });
    };

    requestRenderRef.current = requestRender;
    controls.addEventListener('change', requestRender);

    const onContextLost = (e: Event) => {
      e.preventDefault();
      setContextLost(true);
    };
    const onContextRestored = () => {
      setContextLost(false);
      requestRender();
    };
    renderer.domElement.addEventListener('webglcontextlost', onContextLost);
    renderer.domElement.addEventListener('webglcontextrestored', onContextRestored);

    const ro = new ResizeObserver((entries) => {
      const rect = entries[0]?.contentRect;
      if (!rect || rect.width < 10 || rect.height < 10) return;
      camera.aspect = rect.width / rect.height;
      camera.updateProjectionMatrix();
      renderer.setSize(rect.width, rect.height);
      requestRender();
    });
    ro.observe(container);

    requestRender();

    return () => {
      disposed = true;
      cancelAnimationFrame(frameId);
      clearTimeout(frameId);
      ro.disconnect();
      controls.removeEventListener('change', requestRender);
      controls.dispose();
      renderer.domElement.removeEventListener('webglcontextlost', onContextLost);
      renderer.domElement.removeEventListener('webglcontextrestored', onContextRestored);
      if (builtGraphRef.current) {
        disposeThreeSceneGraph(builtGraphRef.current);
        builtGraphRef.current = null;
      }
      envTex.dispose();
      renderer.dispose();
      if (renderer.domElement.parentNode === container) {
        container.removeChild(renderer.domElement);
      }
    };
  }, []);

  // Populate geometry whenever sceneItems, resolvedTextures, or scenarioSmd changes
  useEffect(() => {
    const modelGroup = modelGroupRef.current;
    const boneGroup = boneGroupRef.current;
    const camera = cameraRef.current;
    const controls = controlsRef.current;
    const scene = sceneRef.current;
    if (!modelGroup || !boneGroup || !camera || !controls || !scene) return;

    while (modelGroup.children.length > 0) {
      modelGroup.remove(modelGroup.children[0]);
    }
    while (boneGroup.children.length > 0) {
      boneGroup.remove(boneGroup.children[0]);
    }
    if (builtGraphRef.current) {
      disposeThreeSceneGraph(builtGraphRef.current);
      builtGraphRef.current = null;
    }

    const graph = buildThreeSceneGraph(sceneItems, resolvedTextures, wireframe, scenarioSmd);
    builtGraphRef.current = graph;
    setMatchedPlacements(graph.matchedPlacementCount);
    modelGroup.add(graph.rootGroup);
    boneGroup.add(graph.boneGroup);
    boneGroup.visible = showBones;

    const box = new THREE.Box3().setFromObject(graph.rootGroup);
    if (!box.isEmpty()) {
      const center = new THREE.Vector3();
      const size = new THREE.Vector3();
      box.getCenter(center);
      box.getSize(size);
      const maxDim = Math.max(size.x, size.y, size.z, 0.25);
      const dist = maxDim * 1.45;
      fitCenterRef.current.copy(center);
      fitDistanceRef.current = dist;

      camera.near = Math.max(0.05, dist * 0.001);
      camera.far = Math.max(2000, dist * 20);
      camera.updateProjectionMatrix();
      scene.fog = new THREE.FogExp2(0x0b0e14, Math.min(0.012, 0.22 / Math.max(20, dist)));

      camera.position.set(center.x + dist * 0.72, center.y + dist * 0.52, center.z + dist * 0.85);
      controls.target.copy(center);
      controls.update();
    }

    requestRenderRef.current?.();
  }, [sceneItems, resolvedTextures, scenarioSmd]);

  useEffect(() => {
    const graph = builtGraphRef.current;
    if (!graph) return;
    for (const [id, group] of graph.itemGroups.entries()) {
      group.visible = !hiddenIds.has(id);
    }
    requestRenderRef.current?.();
  }, [hiddenIds]);

  useEffect(() => {
    const modelGroup = modelGroupRef.current;
    if (!modelGroup) return;
    modelGroup.traverse((child) => {
      if ((child as THREE.Mesh).isMesh) {
        const mat = (child as THREE.Mesh).material as THREE.MeshStandardMaterial;
        mat.wireframe = wireframe;
      }
    });
    requestRenderRef.current?.();
  }, [wireframe]);

  useEffect(() => {
    if (boneGroupRef.current) {
      boneGroupRef.current.visible = showBones;
      requestRenderRef.current?.();
    }
  }, [showBones]);

  const handleResetView = () => {
    const camera = cameraRef.current;
    const controls = controlsRef.current;
    if (!camera || !controls) return;
    const c = fitCenterRef.current;
    const d = fitDistanceRef.current;
    camera.position.set(c.x + d * 0.72, c.y + d * 0.52, c.z + d * 0.85);
    controls.target.copy(c);
    controls.update();
    requestRenderRef.current?.();
  };

  const handleExportSingleObjZip = async () => {
    if (asset.kind !== 'pmd') return;
    const baseName = sanitizeObjToken(asset.name.replace(/\.[^.]+$/, ''));
    const { objText, mtlText } = pmdToObjAndMtl(asset.pmd, baseName);
    const zip = new JSZip();
    zip.file(`${baseName}.obj`, objText);
    zip.file(`${baseName}.mtl`, mtlText);
    const blob = await zip.generateAsync({ type: 'blob' });
    triggerDownload(blob, `${baseName}_obj.zip`);
  };

  const handleExportGlb = async () => {
    setExportStatus(lang === 'pt' ? 'Gerando .GLB...' : 'Building .GLB...');
    try {
      const visibleItems = sceneItems.filter((item) => !hiddenIds.has(item.id));
      const targetItems = visibleItems.length > 0 ? visibleItems : sceneItems;
      const blob = await exportSceneAsGlb(targetItems, resolvedTextures, scenarioSmd);
      const base = sanitizeObjToken(asset.name.replace(/\.[^.]+$/, ''));
      triggerDownload(blob, `${base}.glb`);
    } finally {
      setExportStatus(null);
    }
  };

  const handleExportFullSceneZip = async () => {
    setExportStatus(lang === 'pt' ? 'Preparando pacote 3D...' : 'Preparing 3D package...');
    try {
      const visibleItems = sceneItems.filter((item) => !hiddenIds.has(item.id));
      const targetItems = visibleItems.length > 0 ? visibleItems : sceneItems;
      const blob = await exportScenePackageZip(
        targetItems,
        resolvedTextures ?? new Map(),
        rawTgaMap,
        (msg) => setExportStatus(msg),
        scenarioSmd
      );
      const base = sanitizeObjToken(asset.name.replace(/\.[^.]+$/, ''));
      triggerDownload(blob, `${base}_3d_package.zip`);
    } finally {
      setExportStatus(null);
    }
  };

  const handleExportRobloxZip = async () => {
    setExportStatus(lang === 'pt' ? 'Gerando lotes .GLB para Roblox Studio...' : 'Building Roblox .GLB batches...');
    try {
      const visibleItems = sceneItems.filter((item) => !hiddenIds.has(item.id));
      const targetItems = visibleItems.length > 0 ? visibleItems : sceneItems;
      const base = sanitizeObjToken(
        detectedRoomPrefix || asset.name.replace(/\.[^.]+$/, '')
      );
      const { blob, batchCount, alignCommand } = await exportRobloxGlbZip(
        targetItems,
        resolvedTextures ?? new Map(),
        (msg) => setExportStatus(msg),
        scenarioSmd,
        { roomLabel: base, scaleToStuds: true }
      );
      triggerDownload(blob, `${base}_roblox_glb_lotes.zip`);
      setRobloxAlignBanner({ command: alignCommand, batches: batchCount, copied: false });
    } finally {
      setExportStatus(null);
    }
  };

  const handleExportSmd = () => {
    if (asset.kind !== 'pmd') return;
    const baseName = sanitizeObjToken(asset.name.replace(/\.[^.]+$/, ''));
    const smdText = pmdToSmd(asset.pmd);
    triggerDownload(new Blob([smdText], { type: 'text/plain' }), `${baseName}.smd`);
  };

  const stats = useMemo(() => {
    let verts = 0;
    let tris = 0;
    let mats = 0;
    let bones = 0;
    for (const item of sceneItems) {
      if (hiddenIds.has(item.id)) continue;
      if (item.kind === 'pmd') {
        verts += item.pmd.totalVertices;
        tris += item.pmd.totalTriangles;
        mats += item.pmd.materials.length;
        bones += item.pmd.skeletonBoneData.length;
      } else {
        verts += item.model.totalVertices;
        tris += item.model.totalTriangles;
        mats += item.model.groups.length;
        bones += item.model.bonePositions.length;
      }
    }
    return { verts, tris, mats, bones, objects: sceneItems.length };
  }, [sceneItems, hiddenIds]);

  const toggleObjectVisibility = (id: string) => {
    setHiddenIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  return (
    <div className="flex flex-col border border-[#232A38] rounded-md overflow-hidden bg-[#0B0E14]">
      {/* Viewport Header Stats */}
      <div className="px-3 py-2 bg-[#121721] border-b border-[#232A38] flex flex-wrap items-center justify-between gap-2 text-xs">
        <div className="flex items-center gap-2 font-mono-tabular text-slate-300">
          <Box className="w-3.5 h-3.5 text-red-400" />
          {asset.kind === 'scene' && (
            <>
              <span className="text-slate-100 font-medium">{stats.objects} objs</span>
              <span aria-hidden="true">·</span>
            </>
          )}
          <span>{stats.verts.toLocaleString()} verts</span>
          <span aria-hidden="true">·</span>
          <span>{stats.tris.toLocaleString()} tris</span>
          <span aria-hidden="true">·</span>
          <span>{stats.mats} mats</span>
          {stats.bones > 0 && !scenarioSmd && (
            <>
              <span aria-hidden="true">·</span>
              <span>{stats.bones} bones</span>
            </>
          )}
        </div>

        <div className="flex items-center gap-1">
          {asset.kind === 'scene' && (
            <button
              type="button"
              onClick={() => setShowObjectsPanel((v) => !v)}
              title={lang === 'pt' ? 'Objetos da Cena' : 'Scene Objects'}
              className={`inline-flex items-center gap-1 px-2 py-1 rounded text-[11px] font-medium transition-colors ${
                showObjectsPanel
                  ? 'bg-red-600/20 text-red-300'
                  : 'text-slate-400 hover:text-slate-100 hover:bg-[#1D2535]'
              }`}
            >
              <Layers className="w-3.5 h-3.5" />
              <span>{lang === 'pt' ? 'Objetos' : 'Objects'}</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => setWireframe((w) => !w)}
            title="Wireframe"
            className={`p-1.5 rounded transition-colors ${
              wireframe ? 'bg-red-600 text-white' : 'text-slate-400 hover:text-slate-100 hover:bg-[#1D2535]'
            }`}
          >
            <Grid className="w-3.5 h-3.5" />
          </button>
          {stats.bones > 0 && !scenarioSmd && (
            <button
              type="button"
              onClick={() => setShowBones((b) => !b)}
              title="Skeleton"
              className={`p-1.5 rounded transition-colors ${
                showBones ? 'bg-amber-600 text-white' : 'text-slate-400 hover:text-slate-100 hover:bg-[#1D2535]'
              }`}
            >
              <Bone className="w-3.5 h-3.5" />
            </button>
          )}
          <button
            type="button"
            onClick={handleResetView}
            title="Reset Camera"
            className="p-1.5 text-slate-400 hover:text-slate-100 hover:bg-[#1D2535] rounded transition-colors"
          >
            <RotateCcw className="w-3.5 h-3.5" />
          </button>
          {onExpandFull && (
            <button
              type="button"
              onClick={onExpandFull}
              title={lang === 'pt' ? 'Expandir 3D' : 'Expand 3D'}
              className="p-1.5 text-slate-400 hover:text-slate-100 hover:bg-[#1D2535] rounded transition-colors"
            >
              <Maximize2 className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </div>

      {/* Scenario .SMD Placement Diagnostic Bar (for rXXX_YYY.pmd files) */}
      {hasScenarioPmds && onLoadScenarioSmd && (
        <div
          className={`px-3 py-2 border-b border-[#232A38] flex flex-wrap items-center justify-between gap-2 text-xs ${
            scenarioSmd ? 'bg-emerald-950/25' : 'bg-amber-950/25'
          }`}
        >
          <div className="flex items-start gap-2 min-w-0 flex-1">
            <MapPin
              className={`w-3.5 h-3.5 shrink-0 mt-0.5 ${
                scenarioSmd ? 'text-emerald-400' : 'text-amber-400'
              }`}
            />
            <div className="min-w-0">
              {scenarioSmd ? (
                <div className="text-emerald-200">
                  <span className="font-medium">
                    {lang === 'pt' ? 'Posicionamento .SMD ativo:' : 'Scenario .SMD active:'}
                  </span>{' '}
                  <span className="font-mono-tabular text-emerald-300">
                    {scenarioSmd.sourceName}
                  </span>{' '}
                  ({matchedPlacements}/{sceneItems.length}{' '}
                  {lang === 'pt' ? 'peças alinhadas no mapa' : 'chunks placed'})
                </div>
              ) : (
                <div className="text-amber-200 leading-snug">
                  {lang === 'pt'
                    ? `Peças "${detectedRoomPrefix}_XXX.pmd" ficam empilhadas na origem (0,0,0) sem o arquivo .SMD da sala. Carregue ${stageDatName}, ${detectedRoomPrefix}.dat ou o .SMD extraído para montar o mapa na posição real.`
                    : `"${detectedRoomPrefix}_XXX.pmd" chunks sit at origin (0,0,0) without the room .SMD placement file. Load ${stageDatName}, ${detectedRoomPrefix}.dat, or the extracted .SMD to place the map.`}
                </div>
              )}
              {smdLoadError && (
                <div className="text-red-300 mt-1">{smdLoadError}</div>
              )}
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <label className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium bg-[#1B2230] hover:bg-[#232C3E] text-slate-100 border border-[#2D3648] rounded transition-colors cursor-pointer whitespace-nowrap">
              <Upload className="w-3.5 h-3.5 text-amber-400" />
              <span>
                {scenarioSmd
                  ? lang === 'pt'
                    ? 'Trocar .SMD / .DAT'
                    : 'Change .SMD / .DAT'
                  : lang === 'pt'
                  ? `Carregar .SMD / ${detectedRoomPrefix}.dat / ${stageDatName}`
                  : `Load .SMD / ${detectedRoomPrefix}.dat / ${stageDatName}`}
              </span>
              <input
                type="file"
                accept=".smd,.dat"
                className="hidden"
                onChange={async (e) => {
                  const f = e.target.files?.[0];
                  if (f) await onLoadScenarioSmd(f);
                  e.target.value = '';
                }}
              />
            </label>
            {scenarioSmd && onClearScenarioSmd && (
              <button
                type="button"
                onClick={onClearScenarioSmd}
                title={lang === 'pt' ? 'Remover .SMD' : 'Clear .SMD'}
                className="p-1 text-slate-400 hover:text-slate-100 hover:bg-[#1D2535] rounded transition-colors"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </div>
      )}

      {/* Main Canvas + Optional Multi-Object Hierarchy Drawer */}
      <div className={`relative flex w-full ${heightClass}`}>
        <div className="relative flex-1 min-w-0 h-full">
          <div ref={mountRef} className="w-full h-full" />
          {contextLost && (
            <div className="absolute inset-0 bg-[#0B0E14] flex items-center justify-center text-xs text-slate-400">
              WebGL context paused — restoring...
            </div>
          )}
        </div>

        {asset.kind === 'scene' && showObjectsPanel && (
          <div className="w-64 shrink-0 border-l border-[#232A38] bg-[#0F131A] flex flex-col min-h-0">
            <div className="px-3 py-2 border-b border-[#232A38] flex items-center justify-between text-[11px] text-slate-400 font-medium">
              <span>{lang === 'pt' ? 'Objetos Separados' : 'Separated Objects'}</span>
              <span className="font-mono-tabular">
                {sceneItems.length - hiddenIds.size}/{sceneItems.length}
              </span>
            </div>
            <div className="flex-1 overflow-y-auto divide-y divide-[#181E29]">
              {sceneItems.map((item) => {
                const isHidden = hiddenIds.has(item.id);
                const tris =
                  item.kind === 'pmd' ? item.pmd.totalTriangles : item.model.totalTriangles;
                const placement = resolvePlacementForItem(item.name, scenarioSmd);
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => toggleObjectVisibility(item.id)}
                    className={`w-full px-3 py-2 flex items-center justify-between gap-2 text-left text-xs transition-colors ${
                      isHidden
                        ? 'text-slate-500 hover:bg-[#151A23]'
                        : 'text-slate-200 hover:bg-[#161C26]'
                    }`}
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      {isHidden ? (
                        <EyeOff className="w-3.5 h-3.5 text-slate-600 shrink-0" />
                      ) : (
                        <Eye className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                      )}
                      <div className="min-w-0">
                        <div className="truncate font-mono-tabular">{item.name}</div>
                        {placement && (
                          <div className="text-[10px] font-mono-tabular text-emerald-400/80 truncate">
                            ({placement.worldPosition.x.toFixed(1)}, {placement.worldPosition.y.toFixed(1)},{' '}
                            {placement.worldPosition.z.toFixed(1)})
                          </div>
                        )}
                      </div>
                    </div>
                    <span className="text-[11px] font-mono-tabular text-slate-500 shrink-0">
                      {tris.toLocaleString()}t
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        )}
      </div>

      {/* Export Bar */}
      {(asset.kind === 'pmd' || asset.kind === 'scene') && (
        <div className="px-3 py-2.5 bg-[#10141C] border-t border-[#232A38] flex flex-wrap items-center justify-between gap-2">
          <span className="text-[11px] text-slate-400">
            {exportStatus ? (
              <span className="text-amber-300 font-mono-tabular">{exportStatus}</span>
            ) : asset.kind === 'scene' ? (
              lang === 'pt' ? (
                'Objetos preservados separados (GLB + OBJ + Texturas):'
              ) : (
                'Objects kept separate (GLB + OBJ + Textures):'
              )
            ) : lang === 'pt' ? (
              'Exportar malha para Blender / 3ds Max:'
            ) : (
              'Export mesh for Blender / 3ds Max:'
            )}
          </span>
          <div className="flex flex-wrap items-center gap-2">
            {asset.kind === 'scene' ? (
              <>
                <button
                  type="button"
                  disabled={Boolean(exportStatus)}
                  onClick={handleExportRobloxZip}
                  title={
                    lang === 'pt'
                      ? 'Exporta lotes .GLB leves (<=18k tris/malha, textura PNG embutida automática, escala Studs e script de alinhamento)'
                      : 'Exports lightweight .GLB batches with embedded PNG textures (auto SurfaceAppearance), <=18k tris/mesh, Studs scale'
                  }
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-emerald-600 hover:bg-emerald-500 disabled:opacity-60 text-white rounded transition-colors whitespace-nowrap shrink-0"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>
                    {lang === 'pt'
                      ? 'Roblox Studio (.GLB em Lotes + Texturas)'
                      : 'Roblox Studio (.GLB Batches + Textures)'}
                  </span>
                </button>
                <button
                  type="button"
                  disabled={Boolean(exportStatus)}
                  onClick={handleExportFullSceneZip}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-red-600 hover:bg-red-500 disabled:opacity-60 text-white rounded transition-colors whitespace-nowrap shrink-0"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>
                    {lang === 'pt'
                      ? 'Mapa Completo (.ZIP)'
                      : 'Full Map (.ZIP)'}
                  </span>
                </button>
                <button
                  type="button"
                  disabled={Boolean(exportStatus)}
                  onClick={handleExportGlb}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium bg-[#1B2230] hover:bg-[#232C3E] disabled:opacity-60 text-slate-200 border border-[#2D3648] rounded transition-colors whitespace-nowrap shrink-0"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>.GLB Único</span>
                </button>
              </>
            ) : (
              <>
                <button
                  type="button"
                  disabled={Boolean(exportStatus)}
                  onClick={handleExportRobloxZip}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium bg-emerald-600 hover:bg-emerald-500 disabled:opacity-60 text-white rounded transition-colors whitespace-nowrap shrink-0"
                >
                  <Download className="w-3 h-3" />
                  <span>Roblox (.GLB)</span>
                </button>
                <button
                  type="button"
                  disabled={Boolean(exportStatus)}
                  onClick={handleExportGlb}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium bg-red-600 hover:bg-red-500 disabled:opacity-60 text-white rounded transition-colors whitespace-nowrap shrink-0"
                >
                  <Download className="w-3 h-3" />
                  <span>.GLB</span>
                </button>
                <button
                  type="button"
                  onClick={handleExportSingleObjZip}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium bg-[#1B2230] hover:bg-[#232C3E] text-slate-200 border border-[#2D3648] rounded transition-colors whitespace-nowrap shrink-0"
                >
                  <Download className="w-3 h-3" />
                  <span>.OBJ + .MTL</span>
                </button>
                <button
                  type="button"
                  onClick={handleExportSmd}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium bg-[#1B2230] hover:bg-[#232C3E] text-slate-200 border border-[#2D3648] rounded transition-colors whitespace-nowrap shrink-0"
                >
                  <Download className="w-3 h-3" />
                  <span>.SMD (Bones)</span>
                </button>
              </>
            )}
          </div>
        </div>
      )}

      {robloxAlignBanner && (
        <div className="px-3 py-2.5 bg-emerald-950/30 border-t border-emerald-500/30 flex flex-wrap items-center justify-between gap-2 text-xs">
          <div className="min-w-0 flex-1 text-emerald-100 leading-snug">
            <span className="font-semibold text-emerald-300">
              {lang === 'pt'
                ? `Roblox Studio (${robloxAlignBanner.batches} lote${robloxAlignBanner.batches > 1 ? 's' : ''} .GLB): `
                : `Roblox Studio (${robloxAlignBanner.batches} .GLB batch${robloxAlignBanner.batches > 1 ? 'es' : ''}): `}
            </span>
            {lang === 'pt'
              ? 'No Import 3D ative "Insert Using Scene Position" (Scale Unit: Studs). Se os lotes AuxScene ainda ficarem desalinhados, cole o comando abaixo em View → Command Bar:'
              : 'In Import 3D enable "Insert Using Scene Position" (Scale Unit: Studs). If AuxScene batches are misaligned, paste this command in View → Command Bar:'}
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={async () => {
                try {
                  await navigator.clipboard.writeText(robloxAlignBanner.command);
                  setRobloxAlignBanner((prev) => (prev ? { ...prev, copied: true } : null));
                } catch {
                  // Fallback ignored if clipboard blocked
                }
              }}
              className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium bg-emerald-600 hover:bg-emerald-500 text-white rounded transition-colors whitespace-nowrap"
            >
              {robloxAlignBanner.copied ? (
                <Check className="w-3.5 h-3.5" />
              ) : (
                <Copy className="w-3.5 h-3.5" />
              )}
              <span>
                {robloxAlignBanner.copied
                  ? lang === 'pt'
                    ? 'Comando Copiado!'
                    : 'Command Copied!'
                  : lang === 'pt'
                  ? 'Copiar Comando Command Bar'
                  : 'Copy Command Bar Script'}
              </span>
            </button>
            <button
              type="button"
              onClick={() => setRobloxAlignBanner(null)}
              className="p-1 text-slate-400 hover:text-slate-100 rounded"
              title="Close"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
