/* 阅读端的排版阶梯：字号与行高成套、正文只有一档（#89）。
   ────────────────────────────────────────────────────────────────────────────────
   为什么值得一条会失败的测试：这一层的坏法全都「看起来没事」——
     · 同一屏里冒出第二种正文字号（原来是 12.5px 与 13px 并存，差半像素，截图上看不出来）；
     · 行高逐条手写（原来散着六种写法），字号一改行高不跟，字的疏密就成了偶然值；
     · 窄档的覆盖规则写在它要覆盖的基础规则**之前**（同特异度下后写的赢，那几条声明
       从来没生效过，宽窄两档量出来一模一样）；
     · 面包屑的宽度上限按 ch 算（ch 是数字 0 的宽度，中文标题下只剩一半）。
   所以判据写在这里，而不是靠人看截图。

   口径（别顺手放宽）：
     · 阶梯**成对**：一个 --smb-fs-x 必须有一个同名的 --smb-lh-x，且行高必须落在**官方那一套**上：
       正文那一档引 `--dsh-content-font-delta`（绝对 px），其余档是绝对 px。
       （旧断言断的是「行高必须是无单位数」，理由是「px 行高会把配对断在继承上」——规范 §九
        把这层改成「取官方量」之后两者体系相反，那条已退役，见下面那条测试的注释。）
     · 正文只有一档：字号**字面值**只允许出现在元信息档（≤ 12px 的角标、chip、图注、
       控件文字）。一旦出现 12.5px/13px 这种字面值，同一屏里就又可能有两种正文字号。
     · 正文那一批选择器（正文列 + 右栏题目文本）必须引 --smb-fs-body，行高引它的配对。
     · 窄档（@media）的覆盖必须写在被覆盖的基础规则之后——位置本身就是语义。
*/
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';

import { extractCss, parseTokenBlock } from './fixtures/client-css.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..', '..');

const CSS = extractCss(fs.readFileSync(path.join(ROOT, 'lib', 'client.js'), 'utf8'));
const TOKENS = parseTokenBlock(CSS);

/** 元信息档的天花板：≤ 这个尺寸的字面值允许出现（角标、chip、图注、控件文字）。 */
const META_CEILING = 12;

/**
 * 把 CSS 拆成一条条规则。`@media` 不是丢掉而是**带着前奏递归进去**——这一层的两个判据
 * （字号字面值、窄档覆盖的先后）都要看媒体块里的规则。
 */
function scanRules(css) {
  const out = [];
  const walk = (text, media, offset) => {
    let i = 0;
    while (i < text.length) {
      const open = text.indexOf('{', i);
      if (open < 0) break;
      const prelude = text.slice(i, open).replace(/\/\*[\s\S]*?\*\//g, '').trim();
      let depth = 1;
      let j = open + 1;
      while (j < text.length && depth > 0) {
        if (text[j] === '{') depth += 1;
        else if (text[j] === '}') depth -= 1;
        j += 1;
      }
      const body = text.slice(open + 1, j - 1);
      if (prelude.startsWith('@')) walk(body, prelude, offset + open + 1);
      else out.push({ selector: prelude, body, media, at: offset + i });
      i = j;
    }
  };
  walk(css, '', 0);
  return out;
}

const RULES = scanRules(CSS);

/** 一条规则里某个属性的值（没有就 null）。简写属性不展开——字号/行高不写简写。 */
function decl(rule, prop) {
  const clean = rule.body.replace(/\/\*[\s\S]*?\*\//g, '');
  for (const part of clean.split(';')) {
    const at = part.indexOf(':');
    if (at < 0) continue;
    if (part.slice(0, at).trim() === prop) return part.slice(at + 1).trim();
  }
  return null;
}

/** 正文（成句的文字）那一批选择器：正文列与右栏题目文本，外加同族的 prose 块。 */
const PROSE_SELECTORS = [
  '.smb-root',                 // 正文那一档就定义在这里，全树继承
  '.smb-doc',                  // 正文列本体
  '.smb-goal',                 // 本节目标
  '.smb-quote',                // 引用块（正文里的 blockquote；面板上那条只读展示也复用它）
  '.smb-note',                 // 提示块
  '.smb-practice__head',
  '.smb-practice__body',
  '.smb-table',
  '.smb-anchoritem__text',     // 右栏：锚点原文
  '.smb-agroup__text',         // 右栏：组标题
  '.smb-opt',                  // 右栏：选项
  '.smb-why',                  // 右栏：解析
  '.smb-ta',
  '.smb-input',
  '.smb-empty',
  '.smb-askchip',
  // `.smb-askbody p` 随面板那条规则一起退役（#105）：正文交给宿主 conversation.content，
  // 排版归宿主的 --dsh-* 那一套——面板外壳再管正文字号就会两套体系打架。
  '.smb-crumb',                // 顶部面包屑
  '.smb-rtab',                 // 右栏 tab
  '.smb-hit__text',            // 搜索命中正文
];

test('字号与行高成对：每个 --smb-fs-* 都有一个同名的 --smb-lh-*', () => {
  const sizes = [...TOKENS.keys()].filter((name) => name.startsWith('--smb-fs-'));
  const lines = [...TOKENS.keys()].filter((name) => name.startsWith('--smb-lh-'));
  assert.ok(sizes.length >= 4, `阶梯只有 ${sizes.length} 档，是不是被删空了：${sizes.join('、')}`);
  const orphanSizes = sizes.filter((name) => !TOKENS.has(name.replace('--smb-fs-', '--smb-lh-')));
  const orphanLines = lines.filter((name) => !TOKENS.has(name.replace('--smb-lh-', '--smb-fs-')));
  assert.deepEqual(orphanSizes, [], `这些字号没有配对的行高：${orphanSizes.join('、')}`);
  assert.deepEqual(orphanLines, [], `这些行高没有配对的字号：${orphanLines.join('、')}`);
});

test('行高取官方那一套：正文引 --dsh-content-font-delta，其余是绝对 px', () => {
  // 退役（2026-11，与规范 §九「字号与视觉量必须取官方」同批）：这条原来断的是
  // 「行高必须是无单位数」，理由是「写成 px 的话，子元素换了字号还继承父元素那个 px 高度，
  // 配对当场断掉」。改成取官方量之后，官方正文的行高就是**绝对 px**
  // （`calc(24px + var(--dsh-content-font-delta, 0px))`），固定阶梯那八档也一样是绝对 px——
  // 两个体系相反，旧断言到此退役。**不是放宽**：新判据把「自造比例」这一类关掉了，
  // 而它原来只是「任何无单位数都行」。
  const bad = [];
  for (const name of TOKENS.keys()) {
    if (!name.startsWith('--smb-lh-')) continue;
    const value = String(TOKENS.get(name).fallback ?? '').trim();
    const absolute = /^\d+(\.\d+)?px$/.test(value);
    const officialDelta = /^calc\(/.test(value) && value.includes('--dsh-content-font-delta');
    if (!absolute && !officialDelta) bad.push(`${name}: ${value}`);
  }
  assert.deepEqual(bad, [],
    `行高要取官方那一套（绝对 px；正文那一档引 --dsh-content-font-delta）：\n  ${bad.join('\n  ')}`);
});

test('字号字面值只出现在元信息档：正文那一档必须引 token', () => {
  const bad = [];
  for (const rule of RULES) {
    const value = decl(rule, 'font-size');
    if (!value || value.startsWith('var(--smb-fs-') || /(em|%)$/.test(value)) continue;
    const px = /^([\d.]+)px$/.exec(value);
    if (!px) { bad.push(`${rule.selector} → ${value}（只认 px 或阶梯 token）`); continue; }
    if (Number(px[1]) > META_CEILING) bad.push(`${rule.selector} → ${value}（超过元信息档 ${META_CEILING}px 就得引阶梯）`);
  }
  assert.deepEqual(bad, [],
    `这些字号是字面值、又在正文档以上——同一屏里会冒出第二种正文字号：\n  ${bad.join('\n  ')}`);
});

test('正文那一批选择器引的是 --smb-fs-body 与它配对的行高', () => {
  const bySelector = new Map();
  for (const rule of RULES) {
    if (rule.media) continue;                       // 窄档只调布局，不另立一档字号
    if (!PROSE_SELECTORS.includes(rule.selector)) continue;
    bySelector.set(rule.selector, Object.assign(bySelector.get(rule.selector) || {}, {
      size: decl(rule, 'font-size'),
      line: decl(rule, 'line-height'),
    }));
  }
  const missing = PROSE_SELECTORS.filter((sel) => !bySelector.has(sel));
  assert.deepEqual(missing, [], `这些正文选择器在 CSS 里找不到了（改名了？）：${missing.join('、')}`);

  const bad = [];
  for (const [selector, one] of bySelector) {
    if (one.size && one.size !== 'var(--smb-fs-body)' && !/(em|%)$/.test(one.size)) {
      bad.push(`${selector} 的字号是 ${one.size}`);
    }
    if (one.line && one.line !== 'var(--smb-lh-body)' && !/^\d/.test(one.line)) {
      bad.push(`${selector} 的行高是 ${one.line}`);
    }
    if (one.line && /^\d/.test(one.line) && one.size === 'var(--smb-fs-body)') {
      bad.push(`${selector} 引了正文那一档字号，却自己手写了行高 ${one.line}`);
    }
  }
  assert.deepEqual(bad, [],
    `正文只有一档（13px/1.65），这些地方各写各的：\n  ${bad.join('\n  ')}`);
});

test('窄档（@media）的覆盖写在被覆盖的基础规则之后', () => {
  const lastBase = new Map();
  for (const rule of RULES) {
    if (rule.media) continue;
    lastBase.set(rule.selector, Math.max(lastBase.get(rule.selector) ?? -1, rule.at));
  }
  const dead = [];
  for (const rule of RULES) {
    if (!rule.media) continue;
    const base = lastBase.get(rule.selector);
    if (base !== undefined && base > rule.at) dead.push(`${rule.selector}（基础规则在 ${base}，覆盖在 ${rule.at}）`);
  }
  assert.deepEqual(dead, [],
    `这些窄档声明写在基础规则之前，同特异度下后者赢——它们是死声明：\n  ${dead.join('\n  ')}`);
});

test('CSS 体内没有反引号、也没有 ${（否则模板字面量当场被截断）', () => {
  // 这条是给人看的护栏：`lib/client.js` 里那段 CSS 住在一个模板字面量里，注释里写一个反引号
  // 就会把它提前收尾，症状是 node --check 报一句离现场很远的「Unexpected identifier」。
  // 2026-11-15 一天里踩了三次，所以断在这里，而不是靠人记住 fixtures/client-css.mjs 的那句注释。
  const bad = [];
  CSS.split('\n').forEach((line, index) => {
    if (line.includes('`')) bad.push(`第 ${index + 1} 行有反引号：${line.trim().slice(0, 70)}`);
    if (line.includes('${')) bad.push(`第 ${index + 1} 行有 \${：${line.trim().slice(0, 70)}`);
  });
  assert.deepEqual(bad, [], `CSS 体里不许出现反引号与 \${（用「」引术语，别用反引号）：\n  ${bad.join('\n  ')}`);
});

test('面包屑的宽度上限按全角字算（em），不按 ch', () => {
  // `.smb-crumb` 的 max-width 有两条：基础一条 + 窄档（@media）覆盖一条——#98 已经把中栏那份
  // 遗留规则删了（原来「中栏那一处 + 顶部那一处」的说法不再成立）。所以这里不认「第几条」，
  // 只认**谁声明了 max-width**：基础与窄档两档都得按全角字算。
  const widthRules = RULES.filter((rule) => rule.selector === '.smb-crumb' && decl(rule, 'max-width'));
  assert.ok(widthRules.length >= 2,
    `面包屑应该有一条基础宽度上限 + 一条窄档覆盖，实际 ${widthRules.length} 条`);
  const bad = [];
  for (const rule of widthRules) {
    const value = decl(rule, 'max-width');
    if (/ch$/.test(value)) bad.push(`${rule.media || '宽档'}：${value}——ch 是数字 0 的宽，中文标题下只剩一半`);
    else if (!/em$/.test(value)) bad.push(`${rule.media || '宽档'}：${value}——宽度上限要按全角字算（em）`);
  }
  assert.deepEqual(bad, [], bad.join('\n  '));

  const ellipsis = RULES.find((rule) => rule.selector === '.smb-crumb'
    && decl(rule, 'text-overflow') === 'ellipsis' && decl(rule, 'white-space') === 'nowrap');
  assert.ok(ellipsis, '面包屑的省略要靠 text-overflow: ellipsis + white-space: nowrap，这两条别丢');
});

/* ── 正文的段落与从属缩进（规范 §九 F）────────────────────────────────────
   取值抄自学生本地 docx 的全局样式（`L-样式样板.docx` 的 LBody 与 List 族）：
   首行缩进 2 字符、每级缩进 2 字符、行距 1.5、两端对齐。
   为什么值得一条会失败的测试：这四样坏了全都「看着还成」——
     · 缩进从 em 改成 px，字号一调就不是「两格」了；
     · 行距从无单位改成 px，字大一行也不跟着高；
     · 缩进规则被更特异的规则盖掉，段落读起来就是一整块；
     · 列表的层级缩进各写各的，二级比一级还窄。
   这几条都是**取值与顺序**，静态读 CSS 读得出来，所以断在这里。 */

/** 取一条 token 的字面值（去掉 var() 包装；没有 fallback 就是 null）。 */
function tokenValue(name) {
  const entry = TOKENS.get(name);
  assert.ok(entry, `token ${name} 没了（规范 §九 F 的唯一落点）`);
  return String(entry.fallback ?? '').trim();
}

test('首行缩进是 2 个字符，写成 em 不写 px', () => {
  const value = tokenValue('--smb-indent-first');
  assert.equal(value, '2em',
    `首行缩进要正好两个字（2em）：现在是 ${value}。写 px 只在 14px 字号下对，学生一调字号就不是两格了`);
  const rule = RULES.find((item) => /\.smb-doc p$/.test(item.selector.replace(/\s+/g, ' ').trim()));
  assert.ok(rule, '找不到 .smb-doc p 这条规则（正文段落的唯一落点）');
  assert.equal(decl(rule, 'text-indent'), 'var(--smb-indent-first)',
    `正文段落要引 --smb-indent-first，不要就地写数字：现在是 ${decl(rule, 'text-indent')}`);
});

test('从属层级每级缩进 2 个字符，且只有一个出处', () => {
  assert.equal(tokenValue('--smb-indent-step'), '2em',
    `每级缩进要正好两个字（2em）：现在是 ${tokenValue('--smb-indent-step')}`);
  const listRules = RULES.filter((rule) => /\.smb-doc (ul|ol)/.test(rule.selector));
  assert.ok(listRules.length >= 1, '找不到 .smb-doc ul / ol 的规则');
  const bad = [];
  for (const rule of listRules) {
    const value = decl(rule, 'padding-left');
    if (value === null) continue;
    if (value !== 'var(--smb-indent-step)') bad.push(`${rule.selector} → padding-left: ${value}`);
  }
  assert.deepEqual(bad, [],
    `列表的层级缩进只许引 --smb-indent-step（原来那处写死 1.4em，与「一级两个字」对不上）：\n  ${bad.join('\n  ')}`);
});

test('正文行距取官方那一档，不按 docx 的 1.5 倍压窄', () => {
  // **这条是改了主意的记录，别按旧注释改回去。** 一开始我照 docx 的
  // `w:spacing w:line="360" w:lineRule="auto"`（1.5 倍）设了 `--smb-leading: 1.5`，
  // 实测 14px 正文落到 **21px**——比官方 DSH 的 24px 还窄 3px，屏幕上行距反而更挤。
  // 那 1.5 倍是给 10.5pt 印刷排的，直接搬到屏幕上是错的。
  // 所以：**段落上不许再写 line-height**，让它继承 `.smb-root` 的
  // `--smb-lh-body`（官方绝对 px，= 字号 + 10px）。下面同时断「没写」和「写了也对」。
  const rule = RULES.find((item) => /\.smb-doc p$/.test(item.selector.replace(/\s+/g, ' ').trim()));
  assert.ok(rule, '找不到 .smb-doc p 这条规则（正文段落的唯一落点）');
  const value = decl(rule, 'line-height');
  assert.equal(value, null,
    `段落上不该写 line-height（它会覆盖官方的 24px，实测那样是 21px，更挤）：现在是 ${value}`);
  assert.equal(TOKENS.has('--smb-leading'), false,
    '--smb-leading 已经废弃（行距取官方那一档），别再把它加回来');
});

test('成段正文两端对齐，而块内的段落不缩进、不对齐', () => {
  const rule = RULES.find((item) => /\.smb-doc p$/.test(item.selector.replace(/\s+/g, ' ').trim()));
  assert.equal(decl(rule, 'text-align'), 'justify',
    `中文正文右边缘要齐平（模板 jc=both）：现在是 ${decl(rule, 'text-align')}`);

  // 反向：块里的段落必须被拉回左对齐、无缩进。没有这一条，提示卡与列表项里的文字
  // 会跟着首行缩进走，缩进叠在容器自己的边框/边距上，层级反而看不出来。
  const reset = RULES.find((item) => decl(item, 'text-indent') === '0'
    && decl(item, 'text-align') === 'left');
  assert.ok(reset, '找不到「块内段落不缩进」那条复位规则（.smb-doc li p / .smb-note p …）');
  const selectors = reset.selector.replace(/\s+/g, ' ');
  for (const needed of ['.smb-doc li p', '.smb-note p', '.smb-practice p']) {
    assert.ok(selectors.includes(needed),
      `复位规则里少了 ${needed}——块里的段落会跟着正文首行缩进：${selectors}`);
  }
});
