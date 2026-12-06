// make.fun news-image entry: copy entry.png into the output directory and
// check the copy against the contest's picture limits. Node 22, stdlib only.

import { closeSync, copyFileSync, mkdirSync, openSync, readFileSync, readSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const MAX_BYTES = 1_048_576;
const MAX_SIDE = 1024;
const HEAD_LIMIT = 4 * 1024 * 1024;

type Size = { width: number; height: number };

const source = join(dirname(fileURLToPath(import.meta.url)), 'entry.png');
const outDir = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';
const target = join(outDir, 'entry.png');

mkdirSync(outDir, { recursive: true });
copyFileSync(source, target);

function u16(b: Uint8Array, at: number): number {
  return (b[at] << 8) | b[at + 1];
}

function u32(b: Uint8Array, at: number): number {
  return ((b[at] << 24) | (b[at + 1] << 16) | (b[at + 2] << 8) | b[at + 3]) >>> 0;
}

function firstBytes(file: string, bytes: number): Uint8Array {
  const fd = openSync(file, 'r');
  try {
    const buffer = Buffer.alloc(Math.min(bytes, HEAD_LIMIT));
    return buffer.subarray(0, readSync(fd, buffer, 0, buffer.length, 0));
  } finally {
    closeSync(fd);
  }
}

function pngSize(b: Uint8Array): Size | null {
  if (b.length < 24) return null;
  const signature = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
  if (!signature.every((byte, i) => b[i] === byte)) return null;
  if (String.fromCharCode(b[12], b[13], b[14], b[15]) !== 'IHDR') return null;
  return { width: u32(b, 16), height: u32(b, 20) };
}

function jpegSize(b: Uint8Array): Size | null {
  if (b.length < 4 || b[0] !== 0xff || b[1] !== 0xd8) return null;
  let at = 2;
  while (at + 1 < b.length) {
    if (b[at] !== 0xff) {
      at += 1;
      continue;
    }
    while (b[at] === 0xff) at += 1;
    if (at >= b.length) break;
    const marker = b[at];
    at += 1;
    if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) continue;
    if (marker === 0xd8) continue;
    if (marker === 0xd9 || marker === 0xda) break;
    if (at + 1 >= b.length) break;
    const length = u16(b, at);
    if (length < 2) break;
    if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
      if (at + 7 >= b.length) break;
      return { height: u16(b, at + 3), width: u16(b, at + 5) };
    }
    at += length;
  }
  return null;
}

const bytes = statSync(target).size;
const originalBytes = statSync(source).size;
const head = firstBytes(target, bytes);
const size = pngSize(head) ?? jpegSize(head);
const refusals: string[] = [];

// Confirm the file the judge will see really is the source image, not just a similarly sized file.
const copyVerified = originalBytes === bytes && readFileSync(source).equals(readFileSync(target));
if (!copyVerified) refusals.push(`copy check: entry.png in the output directory does not match the source (${bytes} bytes copied, ${originalBytes} bytes in source)`);
if (bytes > MAX_BYTES) refusals.push(`picture cap: entry.png is ${bytes} bytes (max ${MAX_BYTES})`);
if (size === null) refusals.push('picture: entry.png is not a PNG or JPEG (checked by magic bytes)');
else {
  if (size.width > MAX_SIDE) refusals.push(`picture cap: entry.png is ${size.width} pixels wide (max ${MAX_SIDE})`);
  if (size.height > MAX_SIDE) refusals.push(`picture cap: entry.png is ${size.height} pixels high (max ${MAX_SIDE})`);
}

if (refusals.length > 0) {
  for (const line of refusals) console.error(line);
} else {
  console.log(`entry.png OK: ${bytes} bytes, ${size.width}x${size.height} (copy verified: byte-identical to source)`);
}
