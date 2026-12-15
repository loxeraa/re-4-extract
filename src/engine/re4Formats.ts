export interface ExtensionMeta {
  ext: string;
  category: 'container' | 'texture' | 'model' | 'audio' | 'script' | 'scene' | 'system';
  labelPt: string;
  labelEn: string;
  descriptionPt: string;
  descriptionEn: string;
}

export const RE4_KNOWN_EXTENSIONS: Record<string, ExtensionMeta> = {
  DAT: {
    ext: 'DAT',
    category: 'container',
    labelPt: 'Contêiner DAT',
    labelEn: 'DAT Container',
    descriptionPt: 'Arquivo de sala/estágio ou pacote interno do RE4 (Little ou Big Endian).',
    descriptionEn: 'RE4 room/stage or nested asset container (Little or Big Endian).',
  },
  TPL: {
    ext: 'TPL',
    category: 'texture',
    labelPt: 'Textura TPL',
    labelEn: 'TPL Texture Pack',
    descriptionPt: 'Biblioteca de texturas nativa GameCube/Wii/PC 2007 do RE4.',
    descriptionEn: 'Native RE4 texture library (GameCube/Wii/PC 2007).',
  },
  PMD: {
    ext: 'PMD',
    category: 'model',
    labelPt: 'Modelo 3D PMD',
    labelEn: 'PMD 3D Model',
    descriptionPt: 'Malha 3D e esqueletos de personagens, armas e objetos (PC 2007).',
    descriptionEn: '3D mesh and skeletal data for characters, weapons, and props (PC 2007).',
  },
  BIN: {
    ext: 'BIN',
    category: 'model',
    labelPt: 'Geometria / Dados BIN',
    labelEn: 'BIN Geometry / Data',
    descriptionPt: 'Dados de malha 3D de cenário, colisão ou tabelas binárias.',
    descriptionEn: 'Stage 3D geometry, collision meshes, or binary lookup data.',
  },
  ESL: {
    ext: 'ESL',
    category: 'script',
    labelPt: 'Lista de Inimigos (ESL)',
    labelEn: 'Enemy Spawn List (ESL)',
    descriptionPt: 'Posições, tipos e parâmetros de spawn de inimigos na sala.',
    descriptionEn: 'Enemy spawn coordinates, IDs, and behavioral parameters.',
  },
  AEV: {
    ext: 'AEV',
    category: 'script',
    labelPt: 'Eventos de Área (AEV)',
    labelEn: 'Area Events (AEV)',
    descriptionPt: 'Gatilhos de portas, cutscenes, itens coletáveis e zonas de dano.',
    descriptionEn: 'Door triggers, cutscene zones, item pickups, and hazard regions.',
  },
  LIT: {
    ext: 'LIT',
    category: 'scene',
    labelPt: 'Iluminação (LIT)',
    labelEn: 'Stage Lighting (LIT)',
    descriptionPt: 'Fontes de luz, cores ambiente e neblina da sala.',
    descriptionEn: 'Room light sources, ambient tints, and fog parameters.',
  },
  CAM: {
    ext: 'CAM',
    category: 'scene',
    labelPt: 'Câmeras (CAM)',
    labelEn: 'Room Cameras (CAM)',
    descriptionPt: 'Ângulos e zonas de troca de câmera da sala.',
    descriptionEn: 'Camera angles, FOV, and switch zones for the room.',
  },
  ETM: {
    ext: 'ETM',
    category: 'script',
    labelPt: 'Mensagens / Textos (ETM)',
    labelEn: 'Text Messages (ETM)',
    descriptionPt: 'Strings de diálogo, inspeção de objetos e legendas da sala.',
    descriptionEn: 'Room dialogue, inspect prompts, and localized subtitles.',
  },
  FSE: {
    ext: 'FSE',
    category: 'audio',
    labelPt: 'Efeitos Sonoros (FSE)',
    labelEn: 'Room Sound Effects (FSE)',
    descriptionPt: 'Gatilhos de áudio ambiente e efeitos espaciais.',
    descriptionEn: 'Ambient sound triggers and spatial audio cues.',
  },
  SND: {
    ext: 'SND',
    category: 'audio',
    labelPt: 'Banco de Áudio (SND)',
    labelEn: 'Audio Bank (SND)',
    descriptionPt: 'Pacote de áudio/vozes (PS2/PC).',
    descriptionEn: 'Audio/voice bank container (PS2/PC).',
  },
  OGG: {
    ext: 'OGG',
    category: 'audio',
    labelPt: 'Áudio Ogg Vorbis',
    labelEn: 'Ogg Vorbis Audio',
    descriptionPt: 'Faixa de música ou diálogo reproduzível diretamente no navegador.',
    descriptionEn: 'Music or voice track playable directly in the browser.',
  },
  ITA: {
    ext: 'ITA',
    category: 'script',
    labelPt: 'Tabela de Itens (ITA)',
    labelEn: 'Item Placement (ITA)',
    descriptionPt: 'Posicionamento e quantidade de itens e tesouros no mapa.',
    descriptionEn: 'Item, ammo, and treasure placements in the room.',
  },
  SAR: {
    ext: 'SAR',
    category: 'scene',
    labelPt: 'Áreas / Zonas (SAR)',
    labelEn: 'Trigger Areas (SAR)',
    descriptionPt: 'Definição geométrica de regiões e setores da sala.',
    descriptionEn: 'Geometric region and sector definitions.',
  },
  SAT: {
    ext: 'SAT',
    category: 'scene',
    labelPt: 'Colisão / Atributos (SAT)',
    labelEn: 'Collision / Floor (SAT)',
    descriptionPt: 'Malha de colisão do chão e paredes da sala.',
    descriptionEn: 'Room floor and wall collision geometry.',
  },
  EFF: {
    ext: 'EFF',
    category: 'scene',
    labelPt: 'Efeitos / Partículas (EFF)',
    labelEn: 'Particle Effects (EFF)',
    descriptionPt: 'Emissores de partículas, fogo, fumaça e respingos.',
    descriptionEn: 'Particle emitters, fire, smoke, and splash effects.',
  },
  FCV: {
    ext: 'FCV',
    category: 'model',
    labelPt: 'Animação (FCV)',
    labelEn: 'Animation Curves (FCV)',
    descriptionPt: 'Curvas de animação para objetos e personagens.',
    descriptionEn: 'Keyframe animation curves for props and characters.',
  },
  DDS: {
    ext: 'DDS',
    category: 'texture',
    labelPt: 'Textura DirectDraw (DDS)',
    labelEn: 'DirectDraw Surface (DDS)',
    descriptionPt: 'Textura comprimida DirectX usada na versão PC.',
    descriptionEn: 'DirectX texture surface used in PC builds.',
  },
  TGA: {
    ext: 'TGA',
    category: 'texture',
    labelPt: 'Imagem TARGA (TGA)',
    labelEn: 'TARGA Image (TGA)',
    descriptionPt: 'Imagem bitmap TGA sem compressão ou RLE.',
    descriptionEn: 'Uncompressed or RLE TGA bitmap image.',
  },
  BMP: {
    ext: 'BMP',
    category: 'texture',
    labelPt: 'Imagem Bitmap (BMP)',
    labelEn: 'Bitmap Image (BMP)',
    descriptionPt: 'Imagem bitmap Windows pré-visualizável.',
    descriptionEn: 'Previewable Windows bitmap image.',
  },
  MPG: {
    ext: 'MPG',
    category: 'scene',
    labelPt: 'Vídeo MPEG',
    labelEn: 'MPEG Cutscene Video',
    descriptionPt: 'Vídeo pré-renderizado de cutscene.',
    descriptionEn: 'Pre-rendered cutscene video stream.',
  },
  SFD: {
    ext: 'SFD',
    category: 'scene',
    labelPt: 'Vídeo Sofdec (SFD)',
    labelEn: 'Sofdec Video (SFD)',
    descriptionPt: 'Vídeo Criware Sofdec (GameCube/PS2/Wii).',
    descriptionEn: 'Criware Sofdec video stream (GameCube/PS2/Wii).',
  },
  DMY: {
    ext: 'DMY',
    category: 'system',
    labelPt: 'Entrada Dummy (DMY)',
    labelEn: 'Dummy Entry (DMY)',
    descriptionPt: 'Espaço reservado com extensão nula (0x000000) no cabeçalho DAT.',
    descriptionEn: 'Placeholder slot with null (0x000000) extension in DAT header.',
  },
};

export function getExtensionMeta(ext: string): ExtensionMeta | null {
  const clean = ext.trim().toUpperCase();
  return RE4_KNOWN_EXTENSIONS[clean] ?? null;
}

export function detectMagicSignature(bytes: Uint8Array): {
  id: string;
  label: string;
  isNestedDat?: boolean;
  isGca?: boolean;
  isAudioOgg?: boolean;
  isImageBmp?: boolean;
  isImagePng?: boolean;
  isImageJpg?: boolean;
} | null {
  if (bytes.length < 4) return null;

  const ascii4 = String.fromCharCode(bytes[0], bytes[1], bytes[2], bytes[3]);

  if (ascii4 === 'GCAX') {
    return { id: 'GCAX', label: 'GCAX Archive (RE4 2007)', isGca: true };
  }
  if (ascii4 === 'OggS') {
    return { id: 'OGGS', label: 'Ogg Vorbis Stream', isAudioOgg: true };
  }
  if (ascii4 === 'DDS ') {
    return { id: 'DDS', label: 'DirectDraw Surface (DDS)' };
  }
  if (ascii4 === 'RIFF') {
    return { id: 'RIFF', label: 'RIFF / WAVE Media' };
  }
  if (ascii4 === 'AFS\0') {
    return { id: 'AFS', label: 'AFS Audio/Data Archive' };
  }
  if (ascii4 === 'Inno') {
    return { id: 'INNO', label: 'Inno Setup Uninstaller Data' };
  }
  if (bytes[0] === 0x42 && bytes[1] === 0x4d) {
    return { id: 'BMP', label: 'Windows Bitmap (BMP)', isImageBmp: true };
  }
  if (bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) {
    return { id: 'PNG', label: 'PNG Image', isImagePng: true };
  }
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return { id: 'JPEG', label: 'JPEG Image', isImageJpg: true };
  }
  if (bytes[0] === 0x00 && bytes[1] === 0x20 && bytes[2] === 0xaf && bytes[3] === 0x30) {
    return { id: 'TPL', label: 'Nintendo TPL Texture Library' };
  }

  // Heuristic check for nested DAT container (header >= 0x10 bytes, valid count & first offset)
  if (bytes.length >= 0x20) {
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    let count = view.getUint32(0, true);
    let little = true;
    if (count >= 0x01000000) {
      count = view.getUint32(0, false);
      little = false;
    }
    if (count > 0 && count <= 0x2000) {
      const firstOffset = view.getUint32(0x10, little);
      const minHeader = 0x10 + count * 8;
      if (firstOffset >= minHeader && firstOffset % 0x20 === 0 && firstOffset < 0x100000) {
        return {
          id: little ? 'DAT_LE' : 'DAT_BE',
          label: little ? 'Nested DAT (Little Endian)' : 'Nested DAT (Big Endian)',
          isNestedDat: true,
        };
      }
    }
  }

  return null;
}

export function formatBytes(bytes: number): string {
  if (bytes === 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${kb.toFixed(kb >= 100 ? 0 : 1)} KB`;
  const mb = kb / 1024;
  if (mb < 1024) return `${mb.toFixed(mb >= 100 ? 1 : 2)} MB`;
  const gb = mb / 1024;
  return `${gb.toFixed(2)} GB`;
}

export function formatHexOffset(value: number, pad = 8): string {
  return `0x${(value >>> 0).toString(16).toUpperCase().padStart(pad, '0')}`;
}
