// Downloads the model for background removal, once. Without it the server runs, but cannot remove
// backgrounds. The optional argument is the data folder, `APP_DATA_DIR` or `data/` if left out.

import { createHash } from 'node:crypto';
import { createReadStream, createWriteStream, existsSync } from 'node:fs';
import { mkdir, rename, rm, stat } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { fileURLToPath } from 'node:url';

// ISNet general use, Apache-2.0 (github.com/xuebinqin/DIS), as the rembg project publishes it.
const URL_OF_MODEL =
  'https://github.com/danielgatis/rembg/releases/download/v0.0.0/isnet-general-use.onnx';
const SIZE = 178_648_008;
const SHA256 = '60920e99c45464f2ba57bee2ad08c919a52bbf852739e96947fbb4358c0d964a';

const root = fileURLToPath(new URL('../', import.meta.url));
const dataDir = resolve(process.argv[2] || process.env.APP_DATA_DIR || join(root, 'data'));
const folder = join(dataDir, 'models');
const model = join(folder, 'isnet-general-use.onnx');
// The server must never find half a file under the real name.
const partial = `${model}.part`;

/** Why the file is not the model, or nothing if it is. */
async function problem(path) {
  const { size } = await stat(path);
  if (size !== SIZE) return `it has ${size} bytes instead of ${SIZE}`;
  const hash = createHash('sha256');
  await pipeline(createReadStream(path), hash);
  const actual = hash.digest('hex');
  if (actual !== SHA256) return `its SHA-256 is ${actual} instead of ${SHA256}`;
}

async function download() {
  const response = await fetch(URL_OF_MODEL);
  if (!response.ok) throw new Error(`the server answered ${response.status}`);
  await pipeline(Readable.fromWeb(response.body), createWriteStream(partial));
  const found = await problem(partial);
  if (found) throw new Error(`the download is wrong: ${found}`);
  await rename(partial, model);
}

if (existsSync(model)) {
  console.log(`The model is already there: ${model}`);
} else {
  await mkdir(folder, { recursive: true });
  console.log(`Downloading ${Math.round(SIZE / 1e6)} MB to ${model}`);
  try {
    await download();
    console.log('Done. Restart the server if it is running.');
  } catch (error) {
    await rm(partial, { force: true });
    console.error(`Could not fetch the model: ${error.message}`);
    process.exitCode = 1;
  }
}
