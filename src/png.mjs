// Minimal lossless PNG codec for the Transit Ledger dark-watch handover.
// Supports encoding 8-bit RGBA and decoding 8-bit grayscale/RGB/RGBA
// (with all standard scanline filters). The browser workbench decodes
// uploads through canvas instead; this module is used by the real run
// script and by Node-side checks so the handover artifacts are genuine
// PNG files, not renamed raw bytes.
import zlib from 'node:zlib';

const PNG_SIGNATURE = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(buffer) {
  let crc = 0xffffffff;
  for (let i = 0; i < buffer.length; i++) crc = CRC_TABLE[(crc ^ buffer[i]) & 0xff] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

function chunk(type, data) {
  const typeBytes = Buffer.from(type, 'ascii');
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length, 0);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([typeBytes, data])), 0);
  return Buffer.concat([length, typeBytes, data, crc]);
}

/**
 * Encode an RGBA image.
 * @param {{width:number,height:number,data:ArrayLike<number>|Uint8Array|Buffer}} image
 * @returns {Buffer} PNG bytes
 */
export function encodePng({ width, height, data }) {
  if (!Number.isInteger(width) || !Number.isInteger(height) || width <= 0 || height <= 0) {
    throw new RangeError('PNG dimensions must be positive integers.');
  }
  const expected = width * height * 4;
  if (!data || data.length < expected) throw new RangeError(`PNG RGBA data must contain ${expected} bytes.`);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // color type: RGBA
  ihdr[10] = 0; // compression
  ihdr[11] = 0; // filter
  ihdr[12] = 0; // interlace
  const stride = width * 4;
  const raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y++) {
    const rowStart = y * (stride + 1);
    raw[rowStart] = 0; // filter none
    for (let x = 0; x < stride; x++) raw[rowStart + 1 + x] = data[y * stride + x] & 0xff;
  }
  const idat = zlib.deflateSync(raw, { level: 9 });
  return Buffer.concat([
    PNG_SIGNATURE,
    chunk('IHDR', ihdr),
    chunk('IDAT', idat),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

function paeth(a, b, c) {
  const p = a + b - c;
  const pa = Math.abs(p - a);
  const pb = Math.abs(p - b);
  const pc = Math.abs(p - c);
  if (pa <= pb && pa <= pc) return a;
  if (pb <= pc) return b;
  return c;
}

/**
 * Decode a PNG buffer into {width,height,data} where data is a
 * Uint8Array of length width*height*4 in RGBA order.
 */
export function decodePng(bytes) {
  const buf = Buffer.isBuffer(bytes) ? bytes : Buffer.from(bytes);
  if (buf.length < 8 || !buf.subarray(0, 8).equals(PNG_SIGNATURE)) {
    throw new RangeError('Not a PNG file.');
  }
  let offset = 8;
  let width = 0;
  let height = 0;
  let bitDepth = 0;
  let colorType = 0;
  const idatParts = [];
  while (offset + 12 <= buf.length) {
    const length = buf.readUInt32BE(offset);
    const type = buf.toString('ascii', offset + 4, offset + 8);
    const dataStart = offset + 8;
    const data = buf.subarray(dataStart, dataStart + length);
    if (type === 'IHDR') {
      width = data.readUInt32BE(0);
      height = data.readUInt32BE(4);
      bitDepth = data[8];
      colorType = data[9];
    } else if (type === 'IDAT') {
      idatParts.push(Buffer.from(data));
    } else if (type === 'IEND') {
      break;
    }
    offset = dataStart + length + 4; // skip CRC
  }
  if (!width || !height) throw new RangeError('PNG is missing an IHDR image.');
  if (bitDepth !== 8) throw new RangeError(`Only 8-bit PNG is supported (got ${bitDepth}).`);
  const channels = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 }[colorType];
  if (!channels) throw new RangeError(`Unsupported PNG color type ${colorType}.`);
  if (colorType === 3) throw new RangeError('Palette PNG is not used by this bench; supply an RGBA original.');

  const raw = zlib.inflateSync(Buffer.concat(idatParts));
  const stride = width * channels;
  const rgba = new Uint8Array(width * height * 4);
  const previous = Buffer.alloc(stride);
  const current = Buffer.alloc(stride);
  let pos = 0;
  for (let y = 0; y < height; y++) {
    const filter = raw[pos++];
    const lineStart = pos;
    for (let i = 0; i < stride; i++) current[i] = raw[pos++];
    if (filter === 1) {
      for (let i = channels; i < stride; i++) current[i] = (current[i] + current[i - channels]) & 0xff;
    } else if (filter === 2) {
      for (let i = 0; i < stride; i++) current[i] = (current[i] + previous[i]) & 0xff;
    } else if (filter === 3) {
      for (let i = 0; i < stride; i++) {
        const left = i >= channels ? current[i - channels] : 0;
        current[i] = (current[i] + ((left + previous[i]) >> 1)) & 0xff;
      }
    } else if (filter === 4) {
      for (let i = 0; i < stride; i++) {
        const left = i >= channels ? current[i - channels] : 0;
        const up = previous[i];
        const upLeft = i >= channels ? previous[i - channels] : 0;
        current[i] = (current[i] + paeth(left, up, upLeft)) & 0xff;
      }
    } else if (filter !== 0) {
      throw new RangeError(`Unsupported PNG scanline filter ${filter}.`);
    }
    for (let x = 0; x < width; x++) {
      const src = x * channels;
      const dst = (y * width + x) * 4;
      if (colorType === 0) {
        rgba[dst] = rgba[dst + 1] = rgba[dst + 2] = current[src];
        rgba[dst + 3] = 255;
      } else if (colorType === 2) {
        rgba[dst] = current[src];
        rgba[dst + 1] = current[src + 1];
        rgba[dst + 2] = current[src + 2];
        rgba[dst + 3] = 255;
      } else if (colorType === 4) {
        rgba[dst] = rgba[dst + 1] = rgba[dst + 2] = current[src];
        rgba[dst + 3] = current[src + 1];
      } else {
        rgba[dst] = current[src];
        rgba[dst + 1] = current[src + 1];
        rgba[dst + 2] = current[src + 2];
        rgba[dst + 3] = current[src + 3];
      }
    }
    previous.set(current);
    if (pos !== lineStart + stride) throw new RangeError('PNG scanline length mismatch.');
  }
  return { width, height, data: rgba };
}

/** Read one RGBA cell from a decoded image. */
export function cell(image, x, y) {
  const i = (y * image.width + x) * 4;
  return [image.data[i], image.data[i + 1], image.data[i + 2], image.data[i + 3]];
}
