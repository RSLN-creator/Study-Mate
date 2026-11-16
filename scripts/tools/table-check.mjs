#!/usr/bin/env node
/* 表格用法体检：一张表里有没有塞下该写在正文里的长句。
 *
 * 学生 2026-11-16：「图表不能为了做而做，必须用简短的字才能做成图表。像上面那个表，
 * 说明有十几个字，明显应该分行、空行内置，这样才好看」。
 *
 * 判据与阈值的唯一出处是 docs/规范/阅读端呈现.md §十二 A。这里只实现，不另立规则。
 *
 * 它是**提醒**，不阻断（78% 的表都超，一次全红没有意义）——退出码恒为 0，
 * 除非参数本身错了。
 *
 * 用法：
 *   node scripts/tools/table-check.mjs                  # 读 LEARN_WORKSPACE 下的全部课件
 *   node scripts/tools/table-check.mjs <目录或文件>...   # 指定路径
 *   node scripts/tools/table-check.mjs --json
 */
import fs from 'node:fs';
import path from 'node:path';

/** 单格字数上限（规范 §十二 A：正文列宽 69em、最多 4 列，每列约 17 字，取 20）。 */
export const CELL_LIMIT = 20;

/** 一张表超过这个比例的长格，就建议整张改成列表 + 正文。 */
export const HEAVY_RATIO = 0.5;

/** 从一份 markdown 里切出所有表格（跳过代码围栏里的管道符）。 */
export function tables(markdown) {
  const lines = String(markdown).replace(/^\ufeff/, '').replace(/\r\n/g, '\n').split('\n');
  const out = [];
  let fence = false;
  for (let i = 0; i < lines.length; i += 1) {
    if (/^\s*```/.test(lines[i])) { fence = !fence; continue; }
    if (fence) continue;
    if (!/^\|/.test(lines[i])) continue;
    const rows = [];
    let j = i;
    while (j < lines.length && /^\|/.test(lines[j])) rows.push(lines[j++]);
    const line = i + 1;
    i = j - 1;
    if (rows.length < 2) continue;
    const cells = (row) => row.replace(/^\||\|$/g, '').split('|').map((cell) => cell.trim());
    out.push({ line, head: cells(rows[0]), body: rows.slice(2).map(cells) });
  }
  return out;
}

/** 一份课件的体检结果。 */
export function inspect(markdown) {
  const found = [];
  for (const table of tables(markdown)) {
    const all = table.body.flat();
    if (!all.length) continue;
    const long = [];
    table.body.forEach((row, rowIndex) => {
      row.forEach((cell, colIndex) => {
        if (cell.length > CELL_LIMIT) {
          long.push({ row: rowIndex + 1, col: colIndex + 1, length: cell.length,
            head: table.head[colIndex] || '', excerpt: cell.slice(0, 40) });
        }
      });
    });
    if (!long.length) continue;
    found.push({
      line: table.line,
      cols: table.head.length,
      rows: table.body.length,
      cells: all.length,
      longCount: long.length,
      maxLength: Math.max(...all.map((cell) => cell.length)),
      heavy: long.length / all.length >= HEAVY_RATIO,
      long,
    });
  }
  return { tables: tables(markdown).length, flagged: found };
}

/** 一个目录下所有课件或单个文件。 */
export function lessonFiles(target) {
  const stat = fs.existsSync(target) ? fs.statSync(target) : null;
  if (stat && stat.isFile()) return [target];
  if (!stat) return [];
  const out = [];
  const walk = (dir) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        if (entry.name === 'node_modules' || entry.name.startsWith('.')) continue;
        walk(full);
        continue;
      }
      if (entry.name.endsWith('.md') && path.basename(dir) === 'lessons') out.push(full);
    }
  };
  walk(target);
  return out.sort();
}

function main(argv) {
  const json = argv.includes('--json');
  const args = argv.filter((arg) => !arg.startsWith('--'));
  const workspace = process.env.LEARN_WORKSPACE;
  const targets = args.length ? args : (workspace && fs.existsSync(path.join(workspace, 'subjects'))
    ? [path.join(workspace, 'subjects')] : null);
  if (!targets) {
    console.error('没有给路径，也没有设置 LEARN_WORKSPACE（指向学习工作区，含 subjects/）。');
    return 2;
  }

  const rows = [];
  for (const target of targets) {
    for (const file of lessonFiles(target)) {
      rows.push({ file, ...inspect(fs.readFileSync(file, 'utf8')) });
    }
  }
  if (!rows.length) {
    console.error(`这些路径下一份课件都没找到：${targets.join('、')}`);
    return 2;
  }

  if (json) {
    console.log(JSON.stringify(rows.map(({ file, tables: count, flagged }) => ({
      file, tables: count, flagged,
    })), null, 2));
    return 0;
  }

  const totalTables = rows.reduce((sum, row) => sum + row.tables, 0);
  const dirty = rows.filter((row) => row.flagged.length > 0);
  const flaggedTables = rows.reduce((sum, row) => sum + row.flagged.length, 0);
  const heavy = rows.reduce((sum, row) => sum + row.flagged.filter((t) => t.heavy).length, 0);

  console.log('表格用法体检（判据：docs/规范/阅读端呈现.md §十二 A）');
  console.log(`  ${rows.length} 份课件、${totalTables} 张表；单格上限 ${CELL_LIMIT} 字。\n`);

  if (!flaggedTables) {
    console.log('  没有超上限的单元格。');
    return 0;
  }

  for (const row of dirty) {
    const rel = path.basename(path.dirname(path.dirname(row.file))) + '/'
      + path.basename(path.dirname(row.file)) + '/' + path.basename(row.file);
    console.log(`  ${rel}  （${row.flagged.length}/${row.tables} 张表超限）`);
    for (const table of row.flagged) {
      console.log(`    第 ${table.line} 行 · ${table.cols} 列 × ${table.rows} 行`
        + ` · 最长 ${table.maxLength} 字 · ${table.longCount} 格超限${table.heavy ? ' · 建议整张改成列表+正文' : ''}`);
      for (const one of table.long.slice(0, 3)) {
        console.log(`      「${one.head}」第 ${one.length} 字：${one.excerpt}…`);
      }
    }
  }
  console.log(`\n  合计 ${flaggedTables} 张表超限（其中 ${heavy} 张有半数以上的格超限，建议整张重做）。`);
  console.log('  这一条是**提醒**，不阻断——先把最长的那几张改掉。');
  return 0;
}

if (process.argv[1]) {
  const { pathToFileURL } = await import('node:url');
  if (pathToFileURL(process.argv[1]).href === import.meta.url) {
    process.exitCode = main(process.argv.slice(2));
  }
}
