/* 「下接第 N 课」这类正文自报的指针，必须与大纲对得上。
   ────────────────────────────────────────────────────────────────────────────────
   为什么值得一条会失败的测试：这处错**读起来完全正常**，只是点过去是错的。

   2026-11-15 的三科实测里有 4 处：「第 5 课说下接第 7 课」（实际第 6 课）、
   「第 6 课说下接第 8 课」（实际第 7 课）、stella「第 3 课说下接第 5 课」（实际第 4 课）、
   以及一处加课（第 19 课）说「下接第 17 课」——它排在最后，没有下一课。
   学生按正文翻过去，落在的不是那一课。**而这是学生理解「为什么现在讲这个」的唯一线索**，
   它一旦指错，整条路线就断了。

   判据只认两种写法：
     · `下接第 N 课` —— N 必须等于本课位次 + 1；
     · 其余提到别的课的地方（`上接第 N 课`、`承接第 N 课`、`第 N 课讲…`）——
       N 必须在 1..节点数 之内。**不要求 `上接` 等于位次 −1**：前置可以跳，
       正文本来就是按知识依赖写的，不是按位次。
*/
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';

import { parseYaml } from '../../lib/yaml.ts';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..', '..');

/** 工作区在哪：`LEARN_WORKSPACE` 指到**含 subjects/ 的那一层**。没有就跳过。 */
function workspaceSubjects() {
  const workspace = process.env.LEARN_WORKSPACE;
  if (!workspace) return null;
  const subjects = path.join(workspace, 'subjects');
  return fs.existsSync(subjects) ? subjects : null;
}

/** 一份科目：节点清单 + 每份课件的正文。 */
function readSubject(dir) {
  const curriculum = path.join(dir, 'curriculum.yaml');
  if (!fs.existsSync(curriculum)) return null;
  const doc = parseYaml(fs.readFileSync(curriculum, 'utf8'), { file: curriculum });
  const nodes = Array.isArray(doc && doc.nodes) ? doc.nodes : [];
  const lessons = path.join(dir, 'lessons');
  const files = fs.existsSync(lessons)
    ? fs.readdirSync(lessons).filter((name) => name.endsWith('.md')).sort()
    : [];
  return { nodes, files, lessons };
}

const SUBJECTS = workspaceSubjects();

test('「下接第 N 课」必须正好指向下一课（位次 + 1）', (t) => {
  if (!SUBJECTS) {
    t.skip('没有 LEARN_WORKSPACE（这一条靠真实工作区跑，见 npm run prose:check 的同一条约定）');
    return;
  }
  const bad = [];
  for (const subject of fs.readdirSync(SUBJECTS)) {
    const data = readSubject(path.join(SUBJECTS, subject));
    if (!data) continue;
    for (const name of data.files) {
      // 文件名里的序号就是位次（`<序号>-<节点id>.md`），四位数补零
      const position = Number(name.slice(0, 4));
      if (!Number.isFinite(position)) continue;
      const text = fs.readFileSync(path.join(data.lessons, name), 'utf8');
      for (const match of text.matchAll(/下接第\s*(\d+)\s*课/g)) {
        const claimed = Number(match[1]);
        const expected = position + 1;
        if (claimed !== expected) {
          const target = data.nodes[claimed - 1];
          bad.push(`${subject}/${name}：说「下接第 ${claimed} 课」`
            + `（第 ${claimed} 位是 ${target ? target.id : '不存在的节点'}），`
            + `实际下一课是第 ${expected} 位 ${data.nodes[expected - 1] ? data.nodes[expected - 1].id : '（这是最后一课）'}`);
        }
      }
    }
  }
  assert.deepEqual(bad, [],
    `这些「下接」指错了课——学生按它翻过去会落在别处：\n  ${bad.join('\n  ')}`);
});

test('正文提到的课号都真的存在（不越界、不指 0）', (t) => {
  if (!SUBJECTS) {
    t.skip('没有 LEARN_WORKSPACE');
    return;
  }
  const bad = [];
  for (const subject of fs.readdirSync(SUBJECTS)) {
    const data = readSubject(path.join(SUBJECTS, subject));
    if (!data || data.nodes.length === 0) continue;
    for (const name of data.files) {
      const text = fs.readFileSync(path.join(data.lessons, name), 'utf8');
      // 去掉 front matter，正文里的课号才算
      const body = text.replace(/^---\n[\s\S]*?\n---\n?/, '');
      for (const match of body.matchAll(/(?:上接|承接|下接|参见|见)\s*第\s*(\d+)\s*课/g)) {
        const claimed = Number(match[1]);
        if (claimed < 1 || claimed > data.nodes.length) {
          bad.push(`${subject}/${name}：提到「第 ${claimed} 课」，但本科目只有 ${data.nodes.length} 个节点`);
        }
      }
    }
  }
  assert.deepEqual(bad, [], `这些课号越界了：\n  ${bad.join('\n  ')}`);
});

test('判据本身分得清对错（反例必报、正例不报）', () => {
  const nodes = ['a', 'b', 'c'];
  /** 与上面那条测试同一套判据，抽出来喂假数据——证明它不是「碰巧全绿」。 */
  const violations = (position, claimed) => {
    const expected = position + 1;
    if (claimed !== expected) return `下接第 ${claimed} 课，实际第 ${expected} 位`;
    return null;
  };
  assert.equal(violations(1, 2), null, '第 1 课说下接第 2 课是对的');
  assert.ok(violations(1, 3), '第 1 课说下接第 3 课要报');
  assert.ok(violations(5, 7), '跳课要报');
  assert.equal(nodes.length, 3, '夹具自检');
});
