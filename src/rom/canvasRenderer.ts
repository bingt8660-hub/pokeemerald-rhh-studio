import JSZip from 'jszip';
import { getCombinedPalettes } from './tileImporter';
import type { DecodedTileset, EditableMapState, NpcSpriteBitmap, RhhManifest } from './types';

export function unpackBlock(word: number) {
  return {
    metatileId: word & 0x03ff,
    collision: (word >>> 10) & 0x03,
    elevation: (word >>> 12) & 0x0f,
  };
}

export function packBlock(metatileId: number, collision: number, elevation: number): number {
  return (((elevation & 0x0f) << 12) | ((collision & 0x03) << 10) | (metatileId & 0x03ff)) & 0xffff;
}

/**
 * Renders the active Primary + Secondary tileset metatiles into an offscreen 8-column canvas.
 * Only renders up to `numPrimary + secondary.usedMetatilesCount` rows for crisp display & speed.
 */
export function renderMetatileAtlas(
  primary: DecodedTileset,
  secondary: DecodedTileset
): { canvas: HTMLCanvasElement; totalMetatiles: number; numPrimary: number } {
  const isFrlg = primary.isFrlg || secondary.isFrlg;
  const numTilesPrimary = isFrlg ? 640 : 512;
  const numMetaPrimary = isFrlg ? 640 : 512;
  const totalMetatiles = Math.min(1024, numMetaPrimary + secondary.usedMetatilesCount);

  const cols = 8;
  const rows = Math.max(1, Math.ceil(totalMetatiles / cols));
  const canvas = document.createElement('canvas');
  canvas.width = cols * 16;
  canvas.height = rows * 16;

  const ctx = canvas.getContext('2d')!;
  const imgData = ctx.createImageData(canvas.width, canvas.height);
  const px = imgData.data;

  const pals = getCombinedPalettes(primary, secondary);
  const backdrop = pals[0]?.[0] || [24, 40, 32];

  const drawSubTile = (
    destX: number,
    destY: number,
    word: number,
    fillBackdropOnZero: boolean
  ) => {
    const tileId = word & 0x03ff;
    const hFlip = (word & 0x0400) !== 0;
    const vFlip = (word & 0x0800) !== 0;
    const palIdx = (word >>> 12) & 0x0f;
    const pal = pals[palIdx] || pals[0];

    const inSec = tileId >= numTilesPrimary;
    const srcBuf = inSec ? secondary.tiles4bpp : primary.tiles4bpp;
    const localTid = inSec ? tileId - numTilesPrimary : tileId;
    const tileByteBase = localTid * 32;

    for (let y = 0; y < 8; y++) {
      const sy = vFlip ? 7 - y : y;
      for (let x = 0; x < 8; x++) {
        const sx = hFlip ? 7 - x : x;
        const b = srcBuf[tileByteBase + sy * 4 + (sx >>> 1)] || 0;
        const ci = (sx & 1) === 0 ? b & 0x0f : (b >>> 4) & 0x0f;
        const outIdx = ((destY + y) * canvas.width + (destX + x)) * 4;
        if (ci === 0) {
          if (fillBackdropOnZero) {
            px[outIdx] = backdrop[0];
            px[outIdx + 1] = backdrop[1];
            px[outIdx + 2] = backdrop[2];
            px[outIdx + 3] = 255;
          }
        } else {
          const rgb = pal[ci] || [0, 0, 0];
          px[outIdx] = rgb[0];
          px[outIdx + 1] = rgb[1];
          px[outIdx + 2] = rgb[2];
          px[outIdx + 3] = 255;
        }
      }
    }
  };

  const subOffsets = [
    [0, 0],
    [8, 0],
    [0, 8],
    [8, 8],
  ];

  for (let mId = 0; mId < totalMetatiles; mId++) {
    const mx = (mId % cols) * 16;
    const my = Math.floor(mId / cols) * 16;
    const inSec = mId >= numMetaPrimary;
    const metaArr = inSec ? secondary.metatiles : primary.metatiles;
    const localM = inSec ? mId - numMetaPrimary : mId;

    for (let s = 0; s < 4; s++) {
      drawSubTile(
        mx + subOffsets[s][0],
        my + subOffsets[s][1],
        metaArr[localM * 8 + s] || 0,
        true
      );
    }
    for (let s = 0; s < 4; s++) {
      drawSubTile(
        mx + subOffsets[s][0],
        my + subOffsets[s][1],
        metaArr[localM * 8 + 4 + s] || 0,
        false
      );
    }
  }

  ctx.putImageData(imgData, 0, 0);
  return { canvas, totalMetatiles, numPrimary: numMetaPrimary };
}

const spriteCanvasCache = new Map<NpcSpriteBitmap, HTMLCanvasElement>();

export function npcBitmapToCanvas(bmp: NpcSpriteBitmap): HTMLCanvasElement {
  const cached = spriteCanvasCache.get(bmp);
  if (cached) return cached;
  const c = document.createElement('canvas');
  c.width = bmp.width;
  c.height = bmp.height;
  const ctx = c.getContext('2d')!;
  const imgData = new ImageData(new Uint8ClampedArray(bmp.rgba), bmp.width, bmp.height);
  ctx.putImageData(imgData, 0, 0);
  spriteCanvasCache.set(bmp, c);
  return c;
}

/**
 * Exports standard pokeemerald-expansion decomp source files (`map.json`, `map.bin`, `border.bin`,
 * and custom secondary tileset `.bin`/`.pal` files if modified) as a `.zip` archive!
 */
export async function exportDecompMapZip(
  map: EditableMapState,
  manifest: RhhManifest
): Promise<Blob> {
  const zip = new JSZip();

  // 1. data/layouts/<MapName>/map.bin & border.bin
  const mapBin = new Uint8Array(map.blockdata.length * 2);
  const mapDv = new DataView(mapBin.buffer);
  for (let i = 0; i < map.blockdata.length; i++) {
    mapDv.setUint16(i * 2, map.blockdata[i], true);
  }
  zip.file(`data/layouts/${map.name}/map.bin`, mapBin);

  const borderBin = new Uint8Array(map.border.length * 2);
  const borderDv = new DataView(borderBin.buffer);
  for (let i = 0; i < map.border.length; i++) {
    borderDv.setUint16(i * 2, map.border[i], true);
  }
  zip.file(`data/layouts/${map.name}/border.bin`, borderBin);

  // 2. data/maps/<MapName>/map.json
  const lookupConst = (list: { id: number; name: string }[], id: number, fallbackPrefix: string) =>
    list.find((x) => x.id === id)?.name || `${fallbackPrefix}${id}`;
  const lookupMapId = (g: number, n: number) => {
    const grp = manifest.groups.find((x) => x.index === g);
    return grp?.maps.find((m) => m.num === n)?.id || `MAP_${g}_${n}`;
  };
  const dirNames: Record<number, string> = {
    1: 'down',
    2: 'up',
    3: 'left',
    4: 'right',
    5: 'dive',
    6: 'emerge',
  };

  const mapJson = {
    id: map.id,
    name: map.name,
    width: map.width,
    height: map.height,
    primary_tileset: map.primaryTileset.name,
    secondary_tileset: map.secondaryTileset.name,
    weather: lookupConst(manifest.constants.weather, map.weather, 'WEATHER_'),
    map_type: lookupConst(manifest.constants.mapTypes, map.mapType, 'MAP_TYPE_'),
    allow_cycling: Boolean(map.flagsByte & 1),
    allow_escaping: Boolean(map.flagsByte & 2),
    allow_running: Boolean(map.flagsByte & 4),
    show_map_name: Boolean(map.flagsByte & 8),
    connections: map.connections.map((c) => ({
      direction: dirNames[c.direction] || 'up',
      offset: c.offset,
      map: lookupMapId(c.mapGroup, c.mapNum),
    })),
    object_events: map.objectEvents.map((e) => ({
      local_id: e.localId,
      graphics_id: lookupConst(manifest.constants.objectGfx, e.graphicsId, 'OBJ_EVENT_GFX_'),
      x: e.x,
      y: e.y,
      elevation: e.elevation,
      movement_type: lookupConst(manifest.constants.movements, e.movementType, 'MOVEMENT_TYPE_'),
      movement_range_x: e.movementRangeX,
      movement_range_y: e.movementRangeY,
      trainer_type: e.trainerType,
      trainer_sight_or_berry_tree_id: String(e.trainerRangeOrBerryId),
      script: e.scriptPtr ? `0x${e.scriptPtr.toString(16)}` : '0x0',
      flag: String(e.flagId),
    })),
    warp_events: map.warps.map((w) => ({
      x: w.x,
      y: w.y,
      elevation: w.elevation,
      dest_map: lookupMapId(w.destMapGroup, w.destMapNum),
      dest_warp_id: String(w.destWarpId),
    })),
    coord_events: map.coordEvents.map((c) => ({
      type: 'trigger',
      x: c.x,
      y: c.y,
      elevation: c.elevation,
      var: `0x${c.triggerVar.toString(16)}`,
      var_value: String(c.triggerValue),
      script: c.scriptPtr ? `0x${c.scriptPtr.toString(16)}` : '0x0',
    })),
  };
  zip.file(`data/maps/${map.name}/map.json`, JSON.stringify(mapJson, null, 2) + '\n');

  // 3. Secondary tileset binary assets (metatiles.bin, metatile_attributes.bin, palettes/*.pal, tiles.4bpp)
  const secSlug = map.secondaryTileset.name.replace(/^gTileset_/, '').toLowerCase();
  const metaCount = map.secondaryTileset.usedMetatilesCount;
  const metaBin = new Uint8Array(metaCount * 16);
  const metaDv = new DataView(metaBin.buffer);
  for (let i = 0; i < metaCount * 8; i++) {
    metaDv.setUint16(i * 2, map.secondaryTileset.metatiles[i] || 0, true);
  }
  zip.file(`data/tilesets/secondary/${secSlug}/metatiles.bin`, metaBin);

  const attrBin = new Uint8Array(metaCount * 2);
  const attrDv = new DataView(attrBin.buffer);
  for (let i = 0; i < metaCount; i++) {
    attrDv.setUint16(i * 2, (map.secondaryTileset.metatileAttributes[i] || 0) & 0xffff, true);
  }
  zip.file(`data/tilesets/secondary/${secSlug}/metatile_attributes.bin`, attrBin);
  zip.file(
    `data/tilesets/secondary/${secSlug}/tiles.4bpp`,
    map.secondaryTileset.tiles4bpp.subarray(0, map.secondaryTileset.usedTilesCount * 32)
  );

  for (let p = 0; p < 16; p++) {
    const pal = map.secondaryTileset.palettes[p];
    const lines = ['JASC-PAL', '0100', '16', ...pal.map((c) => `${c[0]} ${c[1]} ${c[2]}`)];
    const pName = String(p).padStart(2, '0') + '.pal';
    zip.file(`data/tilesets/secondary/${secSlug}/palettes/${pName}`, lines.join('\r\n') + '\r\n');
  }

  return zip.generateAsync({ type: 'blob' });
}
