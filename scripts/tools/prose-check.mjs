#!/usr/bin/env node
/* 正文「段落是否堆砌」的体检：分号连句、超长段落。
 *
 * 为什么要有它：学生 2026-11-15 的原话是「它不喜欢换行，喜欢塞在一行，就算有换行的逻辑
 * 它也不换行，我看得非常难受」「你正文每一段话，比如有用分号分开的，都不换行」。那不是渲染
 * 的 bug——渲染器（lib/core/format.ts 的 joinParagraph）忠实地把没空行的连续行并成一段，
 * 中文直接相接。**症状在排版，病根在写法**：一段里用分号串了三个小句。
 *
 * 判据与阈值的唯一出处是 docs/规范/阅读端呈现.md §十一 D。这里只实现，不另立规则。
 *
 * 它是**提醒**，不阻断（写法的新旧交替期里一次全红没有意义）——退出码恒为 0，
 * 除非参数本身错了。要卡死的话得先把 41 段改完，那是另一件事。
 *
 * 用法：
 *   node scripts/tools/prose-check.mjs                  # 读 LEARN_WORKSPACE 下的全部课件
 *   node scripts/tools/prose-check.mjs <目录或文件>...   # 指定路径
 *   node scripts/tools/prose-check.mjs --json
 */
import fs from 'node:fs';
import path from 'node:path';

/** 一个段落里 `；` 最多一个（规范 §十一 D）。 */
export const SEMI_LIMIT = 1;

/** 段落长度提醒线。规范里写的实测基线是「>200 字的 65 个」，所以取 200。 */
export const PARA_LIMIT = 200;

/**
 * 把一个 markdown 文件切成「散文段落」。
 *
 * 剔掉的东西各有理由：front matter 不是正文；围栏与 `:::` 指令块里要么是代码要么是
 * 自己的子结构；表格行是被单元格切碎的，拿它算段落长度没有意义；标题不是段落；
 * 列表项**单独成段**（它们本来就短，混进长段落里会把问题平均掉）。
 */
export function proseParagraphs(markdown) {
  const lines = String(markdown).replace(/^\ufeff/, '').replace(/\r\n/g, '\n').split('\n');
  let i = 0;
  if (lines[0] === '---') {
    i = 1;
    while (i < lines.length && lines[i] !== '---') i += 1;
    i += 1;
  }

  const paragraphs = [];
  let buffer = [];
  let startLine = 0;
  let fence = null;
  let directive = null;

  const flush = () => {
    if (!buffer.length) return;
    const text = buffer.join('').trim();
    if (text) paragraphs.push({ text, line: startLine });
    buffer = [];
  };

  for (; i < lines.length; i += 1) {
    const line = lines[i];
    const trimmed = line.trim();

    // 围栏：整块跳过（里面的 `；` 是代码）
    const open = /^```(\w*)\s*$/.exec(trimmed);
    if (fence === null && open) { flush(); fence = open[1] || 'code'; continue; }
    if (fence !== null) { if (/^```\s*$/.test(trimmed)) fence = null; continue; }

    // `:::` 指令块：整块跳过（`::: practice` 里的小标题、`::: svg` 里的标签都不是散文）
    if (directive === null && /^:::\s*[a-z]+/.test(trimmed)) { flush(); directive = trimmed; continue; }
    if (directive !== null) { if (/^:::\s*$/.test(trimmed)) directive = null; continue; }

    if (!trimmed) { flush(); continue; }

    // 标题、表格、列表项、块级公式定界符：都不是「成段的散文」
    if (/^#{1,6}\s/.test(trimmed) || /^\|/.test(trimmed) || /^\$\$\s*$/.test(trimmed)
      || /^[-*]\s+/.test(trimmed) || /^\d+\.\s+/.test(trimmed)) {
      flush();
      continue;
    }

    if (!buffer.length) startLine = i + 1;
    buffer.push(trimmed);
  }
  flush();
  return paragraphs;
}

/** 一份课件的体检结果。`flags` 是逐条的违规，`stats` 是能进报告的总量。 */
export function inspect(markdown) {
  const paragraphs = proseParagraphs(markdown);
  const flags = [];
  for (const paragraph of paragraphs) {
    const semis = (paragraph.text.match(/；/g) || []).length;
    const halts = (paragraph.text.match(/[。！？]/g) || []).length;
    const problems = [];
    if (semis > SEMI_LIMIT) {
      // 分号多于上限，等价说法：这一段里有 `semis + 1` 个完整小句被串在一行
      problems.push(`${semis} 个分号串了 ${semis + 1} 个句子`);
    }
    if (paragraph.text.length > PARA_LIMIT) {
      problems.push(`${paragraph.text.length} 字（上限 ${PARA_LIMIT}）`);
    }
    if (problems.length) {
      flags.push({ line: paragraph.line, length: paragraph.text.length, semis, halts, problems,
        excerpt: paragraph.text.slice(0, 60) });
    }
  }
  return {
    paragraphs: paragraphs.length,
    withSemicolon: paragraphs.filter((p) => p.text.includes('；')).length,
    overLimit: flags.length,
    flags,
  };
}

/** 一个目录下所有课件（`**\/lessons/*.md`）或单个文件。 */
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

/** 默认扫哪里：`LEARN_WORKSPACE` 下的三科（与 methods:check 同一个环境变量）。 */
export function defaultTargets() {
  const workspace = process.env.LEARN_WORKSPACE;
  if (!workspace) return null;
  const subjects = path.join(workspace, 'subjects');
  return fs.existsSync(subjects) ? [subjects] : null;
}

function main(argv) {
  const json = argv.includes('--json');
  const args = argv.filter((arg) => !arg.startsWith('--'));
  const targets = args.length ? args : defaultTargets();
  if (!targets) {
    console.error('没有给路径，也没有设置 LEARN_WORKSPACE（指向学习工作区，含 subjects/）。');
    console.error('用法：node scripts/tools/prose-check.mjs <科目目录> [--json]');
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
    console.log(JSON.stringify(rows.map(({ file, paragraphs, withSemicolon, overLimit, flags }) => ({
      file, paragraphs, withSemicolon, overLimit, flags,
    })), null, 2));
    return 0;
  }

  const total = rows.reduce((sum, row) => sum + row.paragraphs, 0);
  const dirty = rows.filter((row) => row.overLimit > 0);
  console.log(`正文段落体检（判据：docs/规范/阅读端呈现.md §十一 D）`);
  console.log(`  ${rows.length} 份课件、${total} 个散文段落；一个段落里 \`；\` 最多 ${SEMI_LIMIT} 个、`
    + `超过 ${PARA_LIMIT} 字提醒。\n`);

  if (!dirty.length) {
    console.log('  没有超阈值的段落。');
    return 0;
  }

  for (const row of dirty) {
    const rel = path.basename(path.dirname(path.dirname(row.file))) + '/'
      + path.basename(path.dirname(row.file)) + '/' + path.basename(row.file);
    console.log(`  ${rel}  （${row.overLimit}/${row.paragraphs} 段）`);
    for (const flag of row.flags) {
      console.log(`    第 ${flag.line} 行 · ${flag.problems.join('；')}`);
      console.log(`      ${flag.excerpt}…`);
    }
  }
  const flagged = rows.reduce((sum, row) => sum + row.overLimit, 0);
  console.log(`\n  合计 ${flagged} 段超阈值，分布在 ${dirty.length} 份课件里。`);
  console.log('  这一条是**提醒**，不阻断——先把最密的那几份改掉。');
  return 0;
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1'))) {
  process.exitCode = main(process.argv.slice(2));
}
