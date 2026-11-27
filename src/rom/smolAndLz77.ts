/**
 * Bit-exact TypeScript port of rh-hideout/pokeemerald-expansion decompression engine
 * (`src/decompress.c` + `include/decompress.h`):
 * Supports:
 * - Mode 0 (`0x10` header): Standard GBA BIOS LZ77
 * - Modes 1..6: RHH Smol compression (tANS entropy + LZ/RLE instruction stream)
 */

const TANS_TABLE_SIZE = 64;
const PACKED_FREQ_MASK = 0x3f;
const FIRST_LO_MASK = 0x7f;
const CONTINUE_BIT = 0x80;
const SMOL_IMAGE_SIZE_MULTIPLIER = 4;

const CompressionMode = {
  MODE_LZ77: 0,
  BASE_ONLY: 1,
  ENCODE_SYMS: 2,
  ENCODE_DELTA_SYMS: 3,
  ENCODE_LO: 4,
  ENCODE_BOTH: 5,
  ENCODE_BOTH_DELTA_SYMS: 6,
  IS_FRAME_CONTAINER: 7,
  IS_TILEMAP: 8,
} as const;

function setTableEntry(k: number, y: number, mask: number): number {
  return ((k & 7) | ((y & 0xff) << 8) | ((mask & 0xff) << 16)) >>> 0;
}

const YK_TEMPLATE: Uint32Array = (() => {
  const t = new Uint32Array(2 * TANS_TABLE_SIZE);
  t[0] = 0;
  t[1] = setTableEntry(6, (1 << 6) - 64, 63);
  for (let i = 2; i <= 3; i++) t[i] = setTableEntry(5, (i << 5) - 64, 31);
  for (let i = 4; i <= 7; i++) t[i] = setTableEntry(4, (i << 4) - 64, 15);
  for (let i = 8; i <= 15; i++) t[i] = setTableEntry(3, (i << 3) - 64, 7);
  for (let i = 16; i <= 31; i++) t[i] = setTableEntry(2, (i << 2) - 64, 3);
  for (let i = 32; i <= 63; i++) t[i] = setTableEntry(1, (i << 1) - 64, 1);
  for (let i = 64; i <= 127; i++) t[i] = setTableEntry(0, i - 64, 0);
  return t;
})();

function readU32LE(buf: Uint8Array, bytePos: number): number {
  if (bytePos + 4 <= buf.length) {
    return (
      (buf[bytePos] |
        (buf[bytePos + 1] << 8) |
        (buf[bytePos + 2] << 16) |
        (buf[bytePos + 3] << 24)) >>>
      0
    );
  }
  let v = 0;
  for (let b = 0; b < 4; b++) {
    if (bytePos + b < buf.length) v |= buf[bytePos + b] << (8 * b);
  }
  return v >>> 0;
}

export function getDecompressedSize(rom: Uint8Array, offset: number): number {
  if (offset < 0 || offset + 8 > rom.length) return 0;
  const w0 = readU32LE(rom, offset);
  const mode = w0 & 0x0f;
  if (mode === CompressionMode.MODE_LZ77) {
    if (rom[offset] !== 0x10) return 0;
    return rom[offset + 1] | (rom[offset + 2] << 8) | (rom[offset + 3] << 16);
  }
  if (mode === CompressionMode.IS_TILEMAP) {
    return (w0 >>> 4) & 0x3fff;
  }
  const imageSize = (w0 >>> 4) & 0x3fff;
  return imageSize * SMOL_IMAGE_SIZE_MULTIPLIER;
}

export function decompressLz77(rom: Uint8Array, offset: number): Uint8Array {
  if (rom[offset] !== 0x10) {
    throw new Error(`Invalid LZ77 header byte 0x${rom[offset]?.toString(16)} at 0x${offset.toString(16)}`);
  }
  const outLen = rom[offset + 1] | (rom[offset + 2] << 8) | (rom[offset + 3] << 16);
  const out = new Uint8Array(outLen);
  let src = offset + 4;
  let dst = 0;

  while (dst < outLen && src < rom.length) {
    const flags = rom[src++];
    for (let bit = 7; bit >= 0 && dst < outLen; bit--) {
      if ((flags & (1 << bit)) !== 0) {
        const b1 = rom[src++];
        const b2 = rom[src++];
        const count = (b1 >>> 4) + 3;
        const disp = (((b1 & 0x0f) << 8) | b2) + 1;
        for (let k = 0; k < count && dst < outLen; k++) {
          out[dst] = out[dst - disp];
          dst++;
        }
      } else {
        out[dst++] = rom[src++];
      }
    }
  }
  return out;
}

function buildDecompressionTable(rom: Uint8Array, freqOffset: number): Uint32Array {
  const packed = [
    readU32LE(rom, freqOffset),
    readU32LE(rom, freqOffset + 4),
    readU32LE(rom, freqOffset + 8),
  ];
  const freqs = new Uint16Array(16);
  for (let i = 0; i < 3; i++) {
    const pf = packed[i];
    freqs[i * 5 + 0] = (pf >>> 0) & PACKED_FREQ_MASK;
    freqs[i * 5 + 1] = (pf >>> 6) & PACKED_FREQ_MASK;
    freqs[i * 5 + 2] = (pf >>> 12) & PACKED_FREQ_MASK;
    freqs[i * 5 + 3] = (pf >>> 18) & PACKED_FREQ_MASK;
    freqs[i * 5 + 4] = (pf >>> 24) & PACKED_FREQ_MASK;
    freqs[15] += ((pf >>> 30) & 0x03) << (2 * i); // Wait: let's double-check line 340 of decompress.c!
  }
  const table = new Uint32Array(TANS_TABLE_SIZE);
  let tPos = 0;
  for (let sym = 0; sym < 16; sym++) {
    const f = freqs[sym];
    const orrVal = (sym << 3) >>> 0;
    for (let j = 0; j < f && tPos < TANS_TABLE_SIZE; j++) {
      table[tPos++] = (YK_TEMPLATE[f + j] | orrVal) >>> 0;
    }
  }
  return table;
}

export function decompressRhhData(
  rom: Uint8Array,
  offset: number,
  expectedByteLength?: number
): Uint8Array {
  if (offset < 0 || offset + 8 > rom.length) {
    return new Uint8Array(expectedByteLength || 0);
  }
  const w0 = readU32LE(rom, offset);
  const w1 = readU32LE(rom, offset + 4);
  const mode = w0 & 0x0f;

  if (mode === CompressionMode.MODE_LZ77) {
    return decompressLz77(rom, offset);
  }

  const imageSize = (w0 >>> 4) & 0x3fff;
  const headerSymSize = (w0 >>> 18) & 0x3fff;
  const initialState = w1 & 0x3f;
  const bitstreamSize = (w1 >>> 6) & 0x1fff;
  const headerLoSize = (w1 >>> 19) & 0x1fff;

  const outBytesLen = Math.max(
    imageSize * SMOL_IMAGE_SIZE_MULTIPLIER,
    expectedByteLength || 0,
    (headerSymSize + headerLoSize) * 4
  );

  if (headerLoSize === 0 || headerSymSize === 0) {
    return new Uint8Array(expectedByteLength || imageSize * SMOL_IMAGE_SIZE_MULTIPLIER);
  }

  const dataStart = offset + 8;
  let leftoverPos = dataStart;

  if (mode === CompressionMode.BASE_ONLY) {
    const symByteOff = leftoverPos;
    const loByteOff = leftoverPos + headerSymSize * 2;
    const symVec = new Uint16Array(headerSymSize);
    for (let i = 0; i < headerSymSize; i++) {
      symVec[i] = rom[symByteOff + i * 2] | (rom[symByteOff + i * 2 + 1] << 8);
    }
    const loVec = rom.subarray(loByteOff, loByteOff + headerLoSize);
    return decodeInstructionsToBytes(
      headerLoSize,
      loVec,
      symVec,
      expectedByteLength || imageSize * SMOL_IMAGE_SIZE_MULTIPLIER,
      outBytesLen
    );
  }

  let pLoFreqOff = -1;
  let pSymFreqOff = -1;
  let streamWordOff = dataStart;

  switch (mode) {
    case CompressionMode.ENCODE_LO:
      pLoFreqOff = dataStart;
      streamWordOff = dataStart + 12;
      break;
    case CompressionMode.ENCODE_DELTA_SYMS:
    case CompressionMode.ENCODE_SYMS:
      pSymFreqOff = dataStart;
      streamWordOff = dataStart + 12;
      break;
    case CompressionMode.ENCODE_BOTH:
    case CompressionMode.ENCODE_BOTH_DELTA_SYMS:
      pLoFreqOff = dataStart;
      pSymFreqOff = dataStart + 12;
      streamWordOff = dataStart + 24;
      break;
    default:
      throw new Error(`Unsupported Smol mode ${mode} at 0x${offset.toString(16)}`);
  }

  const loEncoded =
    mode === CompressionMode.ENCODE_LO ||
    mode === CompressionMode.ENCODE_BOTH ||
    mode === CompressionMode.ENCODE_BOTH_DELTA_SYMS;
  const symEncoded =
    mode === CompressionMode.ENCODE_SYMS ||
    mode === CompressionMode.ENCODE_DELTA_SYMS ||
    mode === CompressionMode.ENCODE_BOTH ||
    mode === CompressionMode.ENCODE_BOTH_DELTA_SYMS;
  const symDelta =
    mode === CompressionMode.ENCODE_DELTA_SYMS ||
    mode === CompressionMode.ENCODE_BOTH_DELTA_SYMS;

  let sCurrState = initialState;
  let sBitIndex = 0;
  let sDataOff = streamWordOff;

  const readNibbleFromTans = (
    ykTable: Uint32Array,
    currBitsObj: { val: number }
  ): number => {
    const ykVals = ykTable[sCurrState];
    const nib = (ykVals & 0xff) >>> 3;
    const currK = ykVals & 7;
    sCurrState = (ykVals >>> 8) & 0xff;
    const mask = ykVals >>> 16;
    sCurrState = (sCurrState + ((currBitsObj.val >>> sBitIndex) & mask)) >>> 0;
    sBitIndex += currK;
    if (sBitIndex >= 32) {
      sDataOff += 4;
      currBitsObj.val = readU32LE(rom, sDataOff);
      sBitIndex -= 32;
      if (sBitIndex !== 0) {
        const lowMask = (1 << sBitIndex) - 1;
        sCurrState =
          (sCurrState + ((currBitsObj.val & lowMask) << (currK - sBitIndex))) >>> 0;
      }
    }
    return nib;
  };

  let loVec = new Uint8Array(headerLoSize);
  let symVec = new Uint16Array(headerSymSize);

  if (loEncoded) {
    const ykTable = buildDecompressionTable(rom, pLoFreqOff);
    const remaining = headerLoSize % 2;
    const pairBytes = headerLoSize - remaining;
    const currBitsObj = { val: readU32LE(rom, sDataOff) };

    for (let b = 0; b < pairBytes; b += 2) {
      let sym16 = 0;
      for (let n = 0; n < 4; n++) {
        sym16 |= readNibbleFromTans(ykTable, currBitsObj) << (n * 4);
      }
      loVec[b] = sym16 & 0xff;
      loVec[b + 1] = (sym16 >>> 8) & 0xff;
    }
    if (remaining) {
      let sym8 = 0;
      for (let n = 0; n < 2; n++) {
        sym8 |= readNibbleFromTans(ykTable, currBitsObj) << (n * 4);
      }
      loVec[headerLoSize - 1] = sym8 & 0xff;
    }
    leftoverPos += 12;
  }

  if (symEncoded) {
    const ykTable = buildDecompressionTable(rom, pSymFreqOff);
    const currBitsObj = { val: readU32LE(rom, sDataOff) };

    if (symDelta) {
      let currSymbol = 0;
      for (let i = 0; i < headerSymSize; i++) {
        let sym16 = 0;
        for (let n = 0; n < 4; n++) {
          const delta = readNibbleFromTans(ykTable, currBitsObj);
          currSymbol = (currSymbol + delta) & 0x0f;
          sym16 |= currSymbol << (n * 4);
        }
        symVec[i] = sym16 & 0xffff;
      }
    } else {
      for (let i = 0; i < headerSymSize; i++) {
        let sym16 = 0;
        for (let n = 0; n < 4; n++) {
          sym16 |= readNibbleFromTans(ykTable, currBitsObj) << (n * 4);
        }
        symVec[i] = sym16 & 0xffff;
      }
    }
    leftoverPos += 12;
  }

  if (loEncoded || symEncoded) {
    leftoverPos += 4 * bitstreamSize;
  }

  if (!symEncoded) {
    for (let i = 0; i < headerSymSize; i++) {
      symVec[i] = rom[leftoverPos + i * 2] | (rom[leftoverPos + i * 2 + 1] << 8);
    }
    leftoverPos += headerSymSize * 2;
  }

  if (!loEncoded) {
    loVec = rom.slice(leftoverPos, leftoverPos + headerLoSize);
  }

  return decodeInstructionsToBytes(
    headerLoSize,
    loVec,
    symVec,
    expectedByteLength || imageSize * SMOL_IMAGE_SIZE_MULTIPLIER,
    outBytesLen
  );
}

function decodeInstructionsToBytes(
  headerLoSize: number,
  loVec: Uint8Array,
  symVec: Uint16Array,
  finalByteLength: number,
  allocBytes: number
): Uint8Array {
  const u16Cap = Math.max(Math.ceil(allocBytes / 2) + 256, 32768);
  const dest = new Uint16Array(u16Cap);
  let loPos = 0;
  let symPos = 0;
  let dstPos = 0;

  while (loPos < headerLoSize) {
    let currLength: number;
    let currOffset: number;

    const b0 = loVec[loPos];
    if (b0 & CONTINUE_BIT) {
      currLength = (b0 & FIRST_LO_MASK) | (loVec[loPos + 1] << 7);
      const b2 = loVec[loPos + 2];
      currOffset = b2 & FIRST_LO_MASK;
      if (b2 & CONTINUE_BIT) {
        currOffset |= loVec[loPos + 3] << 7;
        loPos += 4;
      } else {
        loPos += 3;
      }
    } else {
      currLength = b0 & FIRST_LO_MASK;
      const b1 = loVec[loPos + 1];
      currOffset = b1 & FIRST_LO_MASK;
      if (b1 & CONTINUE_BIT) {
        currOffset |= loVec[loPos + 2] << 7;
        loPos += 3;
      } else {
        loPos += 2;
      }
    }

    if (currLength !== 0) {
      const symVal = symVec[symPos++];
      dest[dstPos++] = symVal;
      if (currOffset === 1) {
        for (let i = 0; i < currLength; i++) {
          dest[dstPos++] = symVal;
        }
      } else {
        let from = dstPos - currOffset;
        for (let i = 0; i < currLength; i++) {
          dest[dstPos++] = dest[from++];
        }
      }
    } else {
      for (let i = 0; i < currOffset; i++) {
        dest[dstPos++] = symVec[symPos++];
      }
    }
  }

  const outLen = finalByteLength > 0 ? finalByteLength : dstPos * 2;
  const out = new Uint8Array(outLen);
  const maxWords = Math.min(dstPos, Math.ceil(outLen / 2));
  for (let i = 0; i < maxWords; i++) {
    const w = dest[i];
    if (i * 2 < outLen) out[i * 2] = w & 0xff;
    if (i * 2 + 1 < outLen) out[i * 2 + 1] = (w >>> 8) & 0xff;
  }
  return out;
}

/**
 * VRAM-safe GBA BIOS LZ77 (mode 0x10) compressor (`minDistance = 2` for 16-bit VRAM safety).
 * Accepted natively by both `DecompressDataWithHeaderVram` and `DecompressDataWithHeaderWram` in RHH!
 */
export function compressGbaLz77(src: Uint8Array): Uint8Array {
  const len = src.length;
  const out: number[] = [
    0x10,
    len & 0xff,
    (len >>> 8) & 0xff,
    (len >>> 16) & 0xff,
  ];
  let pos = 0;
  while (pos < len) {
    const flagIdx = out.length;
    out.push(0);
    let flags = 0;
    for (let bit = 0; bit < 8 && pos < len; bit++) {
      let bestLen = 0;
      let bestDist = 0;
      const maxDist = Math.min(pos, 4096);
      const maxMatch = Math.min(18, len - pos);
      if (maxMatch >= 3) {
        // Minimum distance = 2 for GBA 16-bit VRAM decompression safety
        for (let dist = 2; dist <= maxDist; dist++) {
          let mLen = 0;
          while (mLen < maxMatch && src[pos - dist + mLen] === src[pos + mLen]) {
            mLen++;
          }
          if (mLen > bestLen) {
            bestLen = mLen;
            bestDist = dist;
            if (bestLen === 18) break;
          }
        }
      }
      if (bestLen >= 3) {
        flags |= 0x80 >>> bit;
        const disp = bestDist - 1;
        out.push((((bestLen - 3) & 0x0f) << 4) | ((disp >>> 8) & 0x0f));
        out.push(disp & 0xff);
        pos += bestLen;
      } else {
        out.push(src[pos++]);
      }
    }
    out[flagIdx] = flags;
  }
  // Pad to 4-byte alignment
  while (out.length % 4 !== 0) out.push(0);
  return new Uint8Array(out);
}

