#!/usr/bin/env node
// 管理可以使用的朋友（密碼由程式產生，只會顯示一次）
//
//   node server/users.mjs add 小明 [--limit 5]   新增，每月上限 5 美元（預設 5）
//   node server/users.mjs list                   看大家這個月用了多少
//   node server/users.mjs limit 小明 10          改上限（none = 不限）
//   node server/users.mjs reset 小明             換一組新密碼
//   node server/users.mjs remove 小明            刪除
//
// 資料在 DATA_DIR（預設 server/data），跟 proxy.mjs 用同一個；改了之後不用重開轉送程式。
import { createHash, randomInt } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const DATA_DIR = process.env.DATA_DIR || new URL('./data', import.meta.url).pathname;
const USERS_FILE = join(DATA_DIR, 'users.json');
const USAGE_FILE = join(DATA_DIR, 'usage.json');
mkdirSync(DATA_DIR, { recursive: true });

const hash = (pw) => createHash('sha256').update(pw.trim()).digest('hex');
const read = () => (existsSync(USERS_FILE) ? JSON.parse(readFileSync(USERS_FILE, 'utf8')) : { users: [] });
function write(data) {
  const tmp = USERS_FILE + '.tmp';
  writeFileSync(tmp, JSON.stringify(data, null, 1), { mode: 0o600 });
  renameSync(tmp, USERS_FILE);
}
/** 好唸、不會看錯的隨機密碼，例如 k7mq-4xra-9vtd（約 59 bits） */
function newPassword() {
  const abc = 'abcdefghjkmnpqrstuvwxyz23456789';
  return Array.from({ length: 3 }, () => Array.from({ length: 4 }, () => abc[randomInt(abc.length)]).join('')).join('-');
}

const [cmd, name, ...rest] = process.argv.slice(2);
const data = read();
function find() {
  const u = data.users.find((x) => x.name === name);
  if (!u) {
    console.error(`找不到「${name}」`);
    process.exit(1);
  }
  return u;
}
const limitText = (v) => (v == null ? '不限' : `US$${v}`);

switch (cmd) {
  case 'add': {
    if (!name) throw new Error('要給名字：node server/users.mjs add 小明');
    if (data.users.some((u) => u.name === name)) throw new Error(`「${name}」已經有了，要換密碼用 reset`);
    const i = rest.indexOf('--limit');
    const limitUsd = i >= 0 ? (rest[i + 1] === 'none' ? null : Number(rest[i + 1])) : 5;
    const pw = newPassword();
    data.users.push({ name, hash: hash(pw), limitUsd, createdAt: new Date().toISOString() });
    write(data);
    console.log(`已新增「${name}」，每月上限 ${limitText(limitUsd)}`);
    console.log(`密碼：${pw}（只會顯示這一次，請直接傳給對方）`);
    break;
  }
  case 'reset': {
    const u = find();
    const pw = newPassword();
    u.hash = hash(pw);
    write(data);
    console.log(`「${name}」的新密碼：${pw}`);
    break;
  }
  case 'limit': {
    const u = find();
    u.limitUsd = rest[0] === 'none' ? null : Number(rest[0]);
    write(data);
    console.log(`「${name}」每月上限改成 ${limitText(u.limitUsd)}`);
    break;
  }
  case 'remove': {
    find();
    data.users = data.users.filter((u) => u.name !== name);
    write(data);
    console.log(`已刪除「${name}」`);
    break;
  }
  case 'list': {
    const usage = existsSync(USAGE_FILE) ? JSON.parse(readFileSync(USAGE_FILE, 'utf8')) : {};
    const m = new Date().toISOString().slice(0, 7);
    if (!data.users.length) console.log('還沒有人，用 add 新增');
    for (const u of data.users) {
      const x = usage[m]?.[u.name];
      console.log(`${u.name}\t${m} 用了 US$${(x?.usd ?? 0).toFixed(2)}（${x?.requests ?? 0} 次）\t上限 ${limitText(u.limitUsd)}`);
    }
    break;
  }
  default:
    console.log('用法：add 名字 [--limit 美元] | list | limit 名字 美元 | reset 名字 | remove 名字');
}
