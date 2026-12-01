import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve('release/windows');
const forbidden = ['qinyuan-signing', 'storePassword', 'keyPassword', 'HUAWEI_CLIENT_SECRET', 'APPLE_CERT_P12'];

function fail(message) {
  console.error(message);
  process.exit(1);
}

if (!fs.existsSync(root)) {
  fail(`未找到 Windows 构建目录：${root}`);
}

const names = fs.readdirSync(root);
const setup = names.filter((name) => /^zhihui-qinyuan-setup-.*\.exe$/.test(name));
const portable = names.filter((name) => /^zhihui-qinyuan-portable-.*\.exe$/.test(name));
if (setup.length !== 1 || portable.length !== 1) {
  fail(`期望各有一个安装包和便携包，实际文件：${names.join(', ')}`);
}

const asarPath = path.join(root, 'win-unpacked', 'resources', 'app.asar');
if (!fs.existsSync(asarPath)) {
  fail(`未找到应用归档：${asarPath}`);
}

function walk(dir, acc = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(full, acc);
    else acc.push(full);
  }
  return acc;
}

const files = walk(root).filter((file) => {
  const ext = path.extname(file).toLowerCase();
  return ext === '.asar' || ext === '.exe' || ext === '.yml' || ext === '.json';
});

for (const file of files) {
  const text = fs.readFileSync(file).toString('latin1');
  for (const word of forbidden) {
    if (text.includes(word)) {
      fail(`构建产物包含不应出现的内容「${word}」：${path.relative(process.cwd(), file)}`);
    }
  }
}

const asarText = fs.readFileSync(asarPath).toString('latin1');
if (!asarText.includes('desktop/main.cjs') || !asarText.includes('dist/index.html')) {
  fail('应用归档里缺少桌面入口或网页构建结果');
}

console.log(`Windows 包检查通过：${setup[0]}，${portable[0]}`);
