/* 阅读端的正文解析：列表的**从属层级**与段落合并。
   ────────────────────────────────────────────────────────────────────────────────
   为什么值得一条会失败的测试：从属层级坏了是**静默**的——
   源文件里写着

       - 一级条目
         - 二级条目

   页面出来是一段正文「- 二级条目」，读者看到的是一串连在一起的短横，
   看不出「这条属于上一条」。2026-11-15 之前就是这个状态：`parseBlocks` 的列表分支
   只吃顶格那几行，缩进的子项被下一轮的段落分支收走。学生的原话是
   「我需要从属关系的 Tab 缩进，就是到下一级空四行的那个 Tab」。

   口径（与服务端 `lib/core/format.ts` 的 `parseList` 同一条，别再各定一套）：
     · **缩进 2 格 = 下一层**（`list-indent` 判据认的就是这个数）；
     · 子列表挂在它上面那一项上（`item.children`），不是另起一个列表；
     · 段落合并仍然把连续的行并成一段——正文里没空行就是同一段。

   两条都要断：层级要建得起来，段落合并也不能被顺手改坏。
*/
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..', '..');
const SOURCE = fs.readFileSync(path.join(ROOT, 'lib', 'client.js'), 'utf8');

/** 在 vm 里跑一遍插件源码，拿回它挂出来的纯函数（与 test_client_pure.mjs 同一套办法）。 */
function loadPure() {
  let spec = null;
  const sandbox = {
    window: {
      __STUDYMATE_TEST__: true,
      __ModuleLoader__: { load(loaded) { spec = loaded; } },
    },
  };
  sandbox.globalThis = sandbox;
  vm.runInNewContext(SOURCE, vm.createContext(sandbox), { filename: 'lib/client.js' });
  assert.ok(spec && typeof spec.factory === 'function', '插件没有调 window.__ModuleLoader__.load({factory})');
  const react = {
    createElement: () => null,
    Fragment: Symbol('react.fragment'),
    useState: () => [undefined, () => {}],
    useEffect: () => {},
    useMemo: () => undefined,
    useRef: () => ({ current: null }),
    useCallback: (fn) => fn,
  };
  spec.factory((name) => (name === 'react' ? react : undefined));
  const pure = sandbox.window.__STUDYMATE_PURE__;
  assert.ok(pure, '工厂没有挂 window.__STUDYMATE_PURE__；parseBlocks 要在那里外露');
  assert.equal(typeof pure.parseBlocks, 'function', 'parseBlocks 没有外露——这一层就没法单测了');
  return pure;
}

const { parseBlocks } = loadPure();

/** 方便：把一段 markdown 解析成块。 */
const parse = (markdown) => parseBlocks(markdown.split('\n'));

/** 从 vm 那个 realm 里取出来的数组原型与本 realm 不同，`deepEqual` 会误报。
    比较前先摊成这个 realm 的普通数组——值一样就是一样，与谁造的无关。 */
const plain = (items) => Array.from(items || [], (item) => String(item));

/** 递归取列表里的全部条目文字（含子项）。 */
function texts(items) {
  const out = [];
  for (const item of items || []) {
    if (typeof item === 'string') { out.push(item); continue; }
    out.push(item.text);
    if (item.children) out.push(...texts(item.children.items));
  }
  return out;
}

test('缩进 2 格的列表项是上一项的子列表，不是另起一段', () => {
  const blocks = parse('- 一级\n  - 二级\n');
  assert.equal(blocks.length, 1, `应该只有一个块，实际 ${blocks.length} 个：${JSON.stringify(blocks)}`);
  const [list] = blocks;
  assert.equal(list.type, 'list');
  assert.equal(list.items.length, 1, '一级只有一项');
  const [first] = list.items;
  assert.equal(first.text, '一级');
  assert.ok(first.children, '一级项上应该挂着子列表——**这正是那一处从属关系**');
  assert.equal(first.children.items[0].text, '二级');
});

test('三级嵌套建得起来，且每一级都比上一级深一层', () => {
  const blocks = parse('- 一\n  - 二\n    - 三\n');
  assert.equal(blocks.length, 1, `应该只有一个块：${JSON.stringify(blocks)}`);
  const first = blocks[0].items[0];
  const second = first.children && first.children.items[0];
  assert.ok(second && second.children, '三级条目挂不到二级项上');
  assert.equal(second.children.items[0].text, '三');
  assert.deepEqual(plain(texts(blocks[0].items)), ['一', '二', '三']);
});

test('同级的多项留在同一层，不因为中间夹着子列表就断了', () => {
  const blocks = parse('- 甲\n  - 甲一\n- 乙\n');
  assert.equal(blocks.length, 1, `应该只有一个列表块：${JSON.stringify(blocks)}`);
  const [list] = blocks;
  assert.deepEqual(plain(list.items.map((item) => item.text)), ['甲', '乙']);
  assert.ok(list.items[0].children, '甲 底下应该有子列表');
  assert.equal(list.items[0].children.items[0].text, '甲一');
  assert.equal(list.items[1].children, null, '乙 底下没有子项');
});

test('有序列表的嵌套也建得起来，且子列表记着自己的序号类型', () => {
  const blocks = parse('1. 第一步\n  1. 子步骤\n2. 第二步\n');
  assert.equal(blocks.length, 1, `应该只有一个块：${JSON.stringify(blocks)}`);
  const [list] = blocks;
  assert.equal(list.ordered, true);
  assert.deepEqual(plain(list.items.map((item) => item.text)), ['第一步', '第二步']);
  assert.equal(list.items[0].children.ordered, true, '子列表也是有序的');
});

test('缩进 4 格不是下一层（这一层只认 2 格）', () => {
  // 4 格是「两层的深度」，但一次只跨一层；跨两层不是合法缩进，服务端那条 `list-indent`
  // 判据也是同一个数。这里断的是「不会因为凑得深就悄悄接受」。
  const blocks = parse('- 一\n    - 四格\n');
  const list = blocks.find((block) => block.type === 'list');
  assert.ok(list, '一级列表还在');
  assert.equal(list.items[0].children, null, '4 格不该建成子列表');
  const leaked = blocks.filter((block) => block.type === 'para' && block.text.includes('四格'));
  assert.equal(leaked.length, 1, '4 格那行落回正文（服务端会按 list-indent 报错拦下）');
});

test('连续的行仍然合并成一个段落（这条不许被顺手改坏）', () => {
  const blocks = parse('第一行\n第二行\n');
  assert.equal(blocks.length, 1);
  assert.equal(blocks[0].type, 'para');
  assert.equal(blocks[0].text, '第一行 第二行');
});

test('段落里单独的短横不是列表（列表要顶格或以空格缩进才认）', () => {
  const blocks = parse('这里有一句 a-b 的话\n');
  assert.equal(blocks.length, 1);
  assert.equal(blocks[0].type, 'para');
});

test('真课件里没有一行列表漏成段落（三科全部过一遍）', (t) => {
  const root = process.env.LEARN_WORKSPACE
    ? path.join(process.env.LEARN_WORKSPACE, '.learning', 'subjects')
    : null;
  if (!root || !fs.existsSync(root)) {
    t.skip('没有 LEARN_WORKSPACE（真课件那一半靠 npm run methods:check 跑）');
    return;
  }
  const leaks = [];
  let files = 0;
  for (const subject of fs.readdirSync(root)) {
    const lessons = path.join(root, subject, 'lessons');
    if (!fs.existsSync(lessons)) continue;
    for (const name of fs.readdirSync(lessons)) {
      if (!name.endsWith('.md')) continue;
      files += 1;
      let text = fs.readFileSync(path.join(lessons, name), 'utf8').replace(/^---\n[\s\S]*?\n---\n?/, '');
      // 指令块与围栏里的短横是内容、不是列表
      text = text.replace(/^:::[\s\S]*?^:::\s*$/gm, '').replace(/^```[\s\S]*?^```\s*$/gm, '');
      for (const block of parseBlocks(text.split('\n'))) {
        if (block.type === 'para' && /^[-*]\s/.test(block.text)) {
          leaks.push(`${subject}/${name}：${block.text.slice(0, 40)}`);
        }
      }
    }
  }
  assert.ok(files > 0, '工作区里一份课件都没读到');
  assert.deepEqual(leaks, [], `这些列表被并进了正文段落（从属层级在那几处是坏的）：\n  ${leaks.join('\n  ')}`);
});
