#!/usr/bin/env node
// Extract the newest OneTab local backup from Chrome's LevelDB write-ahead log.
//
// Usage:
//   unzip chphlpgkkbolifaimnlloiipkdnihall.zip
//   node tools/extract-onetab-backup.mjs chphlpgkkbolifaimnlloiipkdnihall onetab-backup.json
//
// No npm dependencies. Works on Chrome's "Local Extension Settings/<id>/" folder
// when the data is still in the .log file (the common case after OneTab writes).

import fs from 'node:fs/promises';
import path from 'node:path';
import zlib from 'node:zlib';

const BLOCK_SIZE = 32768;

function readVarint(buffer, offset) {
  let result = 0;
  let shift = 0;
  let position = offset;
  while (position < buffer.length && shift < 35) {
    const byte = buffer[position];
    position += 1;
    result += (byte & 0x7f) * 2 ** shift;
    if ((byte & 0x80) === 0) return [result, position];
    shift += 7;
  }
  throw new Error('LevelDB 日志损坏：无法读取 varint');
}

function parseWriteBatch(batch) {
  if (batch.length < 12) throw new Error('LevelDB WriteBatch 太短');
  const count = batch.readUInt32LE(8);
  const entries = [];
  let position = 12;
  for (let index = 0; index < count; index += 1) {
    const tag = batch[position];
    position += 1;
    let keyLength;
    [keyLength, position] = readVarint(batch, position);
    const key = batch.subarray(position, position + keyLength).toString('utf8');
    position += keyLength;
    if (tag === 1) {
      let valueLength;
      [valueLength, position] = readVarint(batch, position);
      const value = batch.subarray(position, position + valueLength);
      position += valueLength;
      entries.push({ type: 'put', key, value });
    } else if (tag === 0) {
      entries.push({ type: 'delete', key });
    } else {
      throw new Error(`不支持的 LevelDB 批量写入类型：${tag}`);
    }
  }
  return entries;
}

function replayLog(buffer) {
  const batches = [];
  let pending = null;
  let pendingType = 0;
  for (let blockStart = 0; blockStart < buffer.length; blockStart += BLOCK_SIZE) {
    const block = buffer.subarray(blockStart, Math.min(blockStart + BLOCK_SIZE, buffer.length));
    let position = 0;
    while (position + 7 <= block.length) {
      const length = block.readUInt16LE(position + 4);
      const type = block[position + 6];
      if (type === 0 || position + 7 + length > block.length) break;
      const payload = block.subarray(position + 7, position + 7 + length);
      position += 7 + length;
      if (type === 1) {
        batches.push(payload);
      } else if (type === 2) {
        pending = [payload];
        pendingType = type;
      } else if (type === 3 && pending) {
        pending.push(payload);
      } else if (type === 4 && pending) {
        pending.push(payload);
        batches.push(Buffer.concat(pending));
        pending = null;
      } else if (pendingType) {
        pending = null;
      }
    }
  }
  const map = new Map();
  for (const batch of batches) {
    for (const entry of parseWriteBatch(batch)) {
      if (entry.type === 'put') map.set(entry.key, entry.value);
      else map.delete(entry.key);
    }
  }
  return map;
}

function latestGeneration(map) {
  let best = 0;
  for (const key of map.keys()) {
    const match = /^localBackup-(\d+)-0$/.exec(key);
    if (match) best = Math.max(best, Number(match[1]));
  }
  return best;
}

function decodeBackup(map) {
  let generation = 0;
  let chunkCount = 1;
  const metaBytes = map.get('localBackupMeta');
  if (metaBytes) {
    try {
      const meta = JSON.parse(metaBytes.toString('utf8'));
      if (Number.isInteger(meta.generation)) generation = meta.generation;
      if (Number.isInteger(meta.chunkCount) && meta.chunkCount > 0) chunkCount = meta.chunkCount;
    } catch {
      // fall back to scanning keys
    }
  }
  if (generation === 0) generation = latestGeneration(map);
  if (generation === 0) throw new Error('没有找到 localBackup-* 记录');

  let base64 = '';
  for (let index = 0; index < chunkCount; index += 1) {
    const bytes = map.get(`localBackup-${generation}-${index}`);
    if (!bytes) throw new Error(`备份分块缺失：localBackup-${generation}-${index}`);
    const value = JSON.parse(bytes.toString('utf8'));
    if (typeof value !== 'string') throw new Error('备份分块不是字符串');
    base64 += value;
  }
  const gzip = Buffer.from(base64, 'base64');
  const json = zlib.gunzipSync(gzip).toString('utf8');
  const backup = JSON.parse(json);
  if (!backup || !Array.isArray(backup.items)) throw new Error('解出的备份缺少 items');
  return { generation, chunkCount, backup };
}

async function findLogFiles(root, depth = 2) {
  const found = [];
  let entries;
  try {
    entries = await fs.readdir(root, { withFileTypes: true });
  } catch {
    return found;
  }
  for (const entry of entries) {
    if (entry.name === '__MACOSX' || entry.name.startsWith('.')) continue;
    const full = path.join(root, entry.name);
    if (entry.isFile() && /^\d+\.log$/.test(entry.name)) found.push(full);
    else if (entry.isDirectory() && depth > 0) {
      found.push(...await findLogFiles(full, depth - 1));
    }
  }
  return found;
}

async function main() {
  const [input, outputArg] = process.argv.slice(2);
  if (!input || input === '--help' || input === '-h') {
    console.log('用法：node tools/extract-onetab-backup.mjs <已解压的 LevelDB 文件夹或 .log 文件> [输出.json]');
    console.log('示例：unzip chphlpgkkbolifaimnlloiipkdnihall.zip && node tools/extract-onetab-backup.mjs chphlpgkkbolifaimnlloiipkdnihall onetab-backup.json');
    return;
  }
  let stat;
  try {
    stat = await fs.stat(input);
  } catch {
    throw new Error(`找不到输入路径：${input}`);
  }
  const logs = stat.isDirectory() ? await findLogFiles(input) : [input];
  if (logs.length === 0) throw new Error('输入文件夹里没有找到 LevelDB 的 .log 文件（请先解压 zip）');

  let best = null;
  for (const logPath of logs) {
    let map;
    try {
      map = replayLog(await fs.readFile(logPath));
    } catch {
      continue;
    }
    if (latestGeneration(map) === 0) continue;
    try {
      const decoded = decodeBackup(map);
      if (!best || decoded.generation > best.generation) {
        best = { ...decoded, logPath };
      }
    } catch {
      // try the next log; an older log may still be complete
    }
  }
  if (!best) throw new Error('没有在日志里找到可用的 OneTab 备份。请确认已完全退出 Chrome 后再复制数据。');

  const output = outputArg || path.join(process.cwd(), 'onetab-backup.json');
  await fs.writeFile(output, `${JSON.stringify(best.backup, null, 2)}\n`);
  const tabs = best.backup.items.filter((item) => item.type === 'tab').length;
  const groups = best.backup.items.filter((item) => item.type === 'group').length;
  console.log(`已提取 OneTab 备份 generation=${best.generation}（${tabs} 个标签页 / ${groups} 个分组）`);
  console.log(`已写入：${path.resolve(output)}`);
  console.log(`来源日志：${path.resolve(best.logPath)}`);
}

main().catch((error) => {
  console.error(`提取失败：${error.message}`);
  process.exitCode = 1;
});
