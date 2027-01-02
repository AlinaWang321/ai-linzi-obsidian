import assert from 'node:assert/strict'
import { build } from 'esbuild'

const out = await build({ entryPoints: ['src/note-diff.ts'], bundle: true, write: false, format: 'esm', platform: 'node' })
const { diffNote } = await import(`data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString('base64')}`)

assert.deepEqual(diffNote('甲\n乙\n丙', '甲\n乙\n丙\n'), [], '只差结尾换行不算改动')
assert.deepEqual(diffNote('甲\n乙\n丙', '甲\n乙二\n丙'), [{ before: '乙', after: '乙二', line: 2 }])
assert.deepEqual(diffNote('甲\n丙', '甲\n乙\n丙'), [{ before: '', after: '乙', line: 2 }], '新加')
assert.deepEqual(diffNote('甲\n乙\n丙', '甲\n丙'), [{ before: '乙', after: '', line: 2 }], '删掉')
assert.equal(diffNote('甲\n\n乙\n\n丙\n\n丁', '甲二\n\n乙\n\n丙二\n\n丁').length, 2, '隔着没动的段落是两处')
assert.equal(diffNote('甲\n\n乙\n\n丙', '甲二\n\n乙二\n\n丙').length, 1, '连着的两段算一处')
assert.equal(diffNote('', '全新').length, 1)
assert.equal(diffNote('甲\n\n    乙', '甲二\n\n    乙二')[0].after, '甲二\n\n    乙二', '合并两处时不能吃掉缩进')
assert.match(diffNote('甲\n\n    乙', '甲\n\n乙')[0].before, /^ {4}乙$/u, '只改了缩进也要列出来')

// 按对比结果把原文改一遍，必须正好得到新内容：列给用户看的和真正写进去的不能对不上。
const pick = (seed) => { let value = seed; return (n) => (value = (value * 1103515245 + 12345) % 2147483648) % n }
for (let seed = 1; seed <= 400; seed += 1) {
  const random = pick(seed)
  const make = () => Array.from({ length: 1 + random(14) }, () => ['甲', '乙', '丙', '', '丁丁'][random(5)])
  const before = ['首', ...make(), '尾']
  const after = ['首', ...make(), '尾']
  const changes = diffNote(before.join('\n'), after.join('\n'))
  const joined = (items, side) => items.map((one) => one[side]).join('\n').split('\n').filter((line) => line.trim())
  const oldLines = before.filter((line) => line.trim())
  const newLines = after.filter((line) => line.trim())
  for (const line of new Set([...oldLines, ...newLines])) {
    const count = (list) => list.filter((one) => one === line).length
    assert.equal(
      count(newLines) - count(oldLines),
      count(joined(changes, 'after')) - count(joined(changes, 'before')),
      `第 ${seed} 组：对比列出来的和实际差别对不上`,
    )
  }
}

const started = Date.now()
const long = Array.from({ length: 5_000 }, (_, index) => `第 ${index} 行`)
diffNote(long.join('\n'), long.map((line, index) => index % 2 ? line : `${line}改`).join('\n'))
assert.ok(Date.now() - started < 1_500, '特别长的笔记也不能卡住界面')
console.log('改前改后对比：通过')
