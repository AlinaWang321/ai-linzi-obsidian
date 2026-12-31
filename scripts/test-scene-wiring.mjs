import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

// 点 × 的保证靠“每个入口都带总闸”。以后新增一处读取忘了带，这里会直接报出行号。
const source = readFileSync('src/main.ts', 'utf8')
const missing = []
for (const match of source.matchAll(/vaultAgent\.(executeCalls|executeReadCalls|preflightPlan)\(/g)) {
  let depth = 0
  let end = match.index + match[0].length - 1
  for (; end < source.length; end++) {
    if (source[end] === '(') depth += 1
    if (source[end] === ')' && --depth === 0) break
  }
  if (!source.slice(match.index, end).includes('this.vaultAccess')) {
    missing.push(source.slice(0, match.index).split('\n').length)
  }
}
assert.deepEqual(missing, [], `这些行读取文件时没有检查用户点掉的文件：${missing.join('、')}`)

// 所有对话请求都必须经过发送前检查。
const direct = [...source.matchAll(/plugin\.api\('\/api\/plugin\/v1\/chat'/g)]
assert.equal(direct.length, 1, '对话请求只能从 postChat 发出')
assert.match(source, /private async postChat[\s\S]{0,200}assertNothingExcluded\(init\.body\)/)
assert.match(source, /assertNothingExcluded\(\{ noteContext, authorizedContent, vaultAgent \}\)\s*this\.activeTurnLedger\?\.addRequest\([^\n]*\)\s*const res = await connectWithRetry/)
assert.match(source, /Promise<Record<string, unknown>> => \{\s*this\.assertNothingExcluded\(body\)/)
assert.doesNotMatch(source, /JSON\.stringify\(\{ messages: this\.messages \}\)/, '断开的旧对话不能从别的出口发出去')
assert.match(source, /'\/api\/plugin\/v1\/chat', \{ \.\.\.init, body: this\.withSceneFields\(init\.body\) \}/)
assert.match(source, /body: JSON\.stringify\(this\.withSceneFields\(\{\s*messages: this\.messagesForApi\(\)/, '流式请求也要把清单放到最外层')
// 同一问的编号要在循环外只生成一次，否则每步都会被当成新的一问。
assert.match(source, /const turnId = uid\(\)\s*for \(let round = 0; round < maxRounds; round\+\+\)/)
assert.match(source, /input\.scene && !batchMode \? \{ turnId \} : \{\}/)
console.log('scene wiring: ok')
