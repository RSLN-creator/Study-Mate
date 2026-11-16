/* 表格用法：一张表里有没有塞下该写在正文里的长句。
   ────────────────────────────────────────────────────────────────────────────────
   为什么值得一条会失败的测试：这种表**看起来是表，读起来是正文**。
   学生 2026-11-16 的原话：「图表不能为了做而做，必须用简短的字才能做成图表。像上面
   那个表，说明有十几个字，明显应该分行、空行内置，这样才好看」。

   实测基线（三科 26 份课件 203 张表）：最长单元格 >20 字的 159 张（78%），
   >30 字的 129 张，>50 字的 69 张；最长单元格的中位数 **40 字**，最糟的一张单格 314 字。
   那不是个别手滑，是把该写成正文的东西塞进了表格——所以判据要能抓住它。

   判据与阈值（20 字）的出处是 docs/规范/阅读端呈现.md §十二 A。
*/
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';

import { inspect, tables, CELL_LIMIT } from '../tools/table-check.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..', '..');

test('能切出表格，且跳过代码围栏里的管道符', () => {
  const markdown = [
    '| a | b |',
    '| --- | --- |',
    '| 1 | 2 |',
    '',
    '```',
    '| 不是表 | 是代码 |',
    '```',
    '',
    '| c | d |',
    '| --- | --- |',
    '| 3 | 4 |',
  ].join('\n');
  const found = tables(markdown);
  assert.equal(found.length, 2, `应该只认两张表，实际 ${found.length} 张`);
  assert.deepEqual(found[0].head, ['a', 'b']);
  assert.deepEqual(found[1].head, ['c', 'd']);
});

test('单格超过上限即报，并给出它属于哪一列', () => {
  const long = '这是一句本来应该写成正文的话，它塞在表格里会把整张表撑成一段散文';
  const markdown = [
    '| 名称 | 说明 |',
    '| --- | --- |',
    `| 甲 | ${long} |`,
  ].join('\n');
  const result = inspect(markdown);
  assert.equal(result.flagged.length, 1, JSON.stringify(result));
  const [table] = result.flagged;
  assert.equal(table.maxLength, long.length);
  assert.equal(table.long[0].head, '说明', '要说清是哪一列超了');
  assert.equal(table.long[0].length, long.length);
});

test('全部单元格都在上限内时不报（反例：判据不能乱咬）', () => {
  const markdown = [
    '| 材料 | 带隙 | 边 |',
    '| --- | --- | --- |',
    '| CsPbBr₃ | 2.24 eV | 554 nm |',
    '| CsPbI₃ | 1.73 eV | 717 nm |',
  ].join('\n');
  const result = inspect(markdown);
  assert.deepEqual(result.flagged, [], `不该报：${JSON.stringify(result.flagged)}`);
});

test('阈值是 20 字：刚好 20 不报，21 就报', () => {
  const twenty = '字'.repeat(CELL_LIMIT);
  const twentyOne = '字'.repeat(CELL_LIMIT + 1);
  const build = (cell) => ['| 列 |', '| --- |', `| ${cell} |`].join('\n');
  assert.deepEqual(inspect(build(twenty)).flagged, [], `20 字不该报`);
  assert.equal(inspect(build(twentyOne)).flagged.length, 1, `21 字该报`);
});

test('半数以上的格超限时标出「建议整张重做」', () => {
  const long = '这一格的内容长得像一段正文而不是一个标签，放在表里读起来很费劲';
  const markdown = [
    '| a | b |',
    '| --- | --- |',
    `| ${long} | ${long} |`,
    `| ${long} | ${long} |`,
  ].join('\n');
  const [table] = inspect(markdown).flagged;
  assert.equal(table.heavy, true, '四个格全超，应当建议整张重做');
  assert.ok(table.longCount >= 4);
});

test('真课件里的那一张「原文在哪儿」表：路径本身很长，所以清单里只放名字', () => {
  // 这条钉的是改法本身：本地路径四十多字，塞进表格必然超限。
  // 规范 §十二 B 的口径是「清单只留定位信息，详细说明挪到下面」。
  const path = '`reference/PS微球模板-全无机钙钛矿光电探测器-硕士学位论文.md`';
  assert.ok(path.length > CELL_LIMIT,
    '如果这个路径短于上限，这条测试的假设就变了，要重看规范 §十二 B');
  const markdown = ['| 序号 | 名称 |', '| --- | --- |', `| 3 | 第 3 份 |`].join('\n');
  assert.deepEqual(inspect(markdown).flagged, [], '清单只放名字与序号时应当合规');
});

test('工作区里的真课件：报出总量，但不阻断（这条只统计，不判失败）', (t) => {
  const workspace = process.env.LEARN_WORKSPACE;
  if (!workspace) { t.skip('没有 LEARN_WORKSPACE'); return; }
  const root = path.join(workspace, 'subjects');
  if (!fs.existsSync(root)) { t.skip('工作区里没有 subjects/'); return; }
  let tablesTotal = 0;
  let flagged = 0;
  let worst = { file: '', length: 0 };
  for (const subject of fs.readdirSync(root)) {
    const lessons = path.join(root, subject, 'lessons');
    if (!fs.existsSync(lessons)) continue;
    for (const name of fs.readdirSync(lessons)) {
      if (!name.endsWith('.md')) continue;
      const result = inspect(fs.readFileSync(path.join(lessons, name), 'utf8'));
      tablesTotal += result.tables;
      flagged += result.flagged.length;
      for (const table of result.flagged) {
        if (table.maxLength > worst.length) worst = { file: `${subject}/${name}`, length: table.maxLength };
      }
    }
  }
  console.log(`    表格体检：${tablesTotal} 张表，${flagged} 张超限`
    + `（最长一格在 ${worst.file}，${worst.length} 字）`);
  // 只断「读到了东西」，不断「必须为 0」——78% 是写法惯性，一次全红没有意义。
  assert.ok(tablesTotal > 0, '一份课件都没读到，路径可能不对');
});
