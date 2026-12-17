// 主对话连接失败：自动重连 + 人话提示（0.7.128，起因见 src/chat-connect-retry.ts）
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { transformSync } from 'esbuild'

const source = readFileSync(new URL('../src/chat-connect-retry.ts', import.meta.url), 'utf8')
const { code } = transformSync(source, { loader: 'ts', format: 'esm' })
const mod = await import(`data:text/javascript;base64,${Buffer.from(code).toString('base64')}`)
const { connectWithRetry, isChatConnectionFailure, CHAT_CONNECT_RETRY_DELAYS_MS } = mod

// ① 识别：网络层失败算，业务错误与用户停止不算
assert.equal(isChatConnectionFailure(new TypeError('Failed to fetch')), true)
assert.equal(isChatConnectionFailure(new Error('net::ERR_CONNECTION_RESET')), true)
assert.equal(isChatConnectionFailure(new Error('net::ERR_INTERNET_DISCONNECTED')), true)
assert.equal(isChatConnectionFailure(new Error('积分不足')), false)
assert.equal(isChatConnectionFailure(new Error('请求失败(500)')), false)
const abort = new Error('Failed to fetch')
abort.name = 'AbortError'
assert.equal(isChatConnectionFailure(abort), false, '用户点停止不能被当成断网重试')

// ② 前两次断网、第三次连上：返回成功结果，按 1s / 2.5s 等待
{
  let calls = 0
  const waits = []
  const result = await connectWithRetry(
    async () => {
      calls++
      if (calls < 3) throw new TypeError('Failed to fetch')
      return 'ok'
    },
    async (ms) => { waits.push(ms) },
  )
  assert.equal(result, 'ok')
  assert.equal(calls, 3)
  assert.deepEqual(waits, [...CHAT_CONNECT_RETRY_DELAYS_MS])
  assert.deepEqual(waits, [1000, 2500])
}

// ③ 一直断网：最多 3 次后抛出原错误，交给上层翻成人话
{
  let calls = 0
  await assert.rejects(
    connectWithRetry(async () => { calls++; throw new TypeError('Failed to fetch') }, async () => {}),
    /Failed to fetch/,
  )
  assert.equal(calls, 3)
}

// ④ 业务错误不重试（避免重复请求）
{
  let calls = 0
  await assert.rejects(
    connectWithRetry(async () => { calls++; throw new Error('请求失败(401)') }, async () => {}),
    /401/,
  )
  assert.equal(calls, 1)
}

// ⑤ 等待期间用户点停止：立即中止，不再发起下一次连接
{
  let calls = 0
  const stop = new Error('The operation was aborted')
  stop.name = 'AbortError'
  await assert.rejects(
    connectWithRetry(async () => { calls++; throw new TypeError('Failed to fetch') }, async () => { throw stop }),
    (error) => error.name === 'AbortError',
  )
  assert.equal(calls, 1)
}

// ⑥ 主对话接线：只包住流式请求的连接这一步，失败文案走 friendlyErrorMessage
const main = readFileSync(new URL('../src/main.ts', import.meta.url), 'utf8')
assert.match(main, /import \{ connectWithRetry, isChatConnectionFailure \} from '\.\/chat-connect-retry'/)
assert.match(
  main,
  /const res = await connectWithRetry\(\(\) => window\.fetch\(`\$\{serverUrl\.replace\(\/\\\/\+\$\/, ''\)\}\/api\/plugin\/v1\/chat`/,
  '主对话流式请求必须经过连接重试',
)
assert.match(main, /\}\), \(ms\) => nativeRetryDelay\(ms, signal\)\)/, '重连等待必须响应停止按钮')
assert.match(
  main,
  /const msg = isChatConnectionFailure\(e\) \? friendlyErrorMessage\(rawMsg\) : rawMsg/,
  '主对话失败不得把 Failed to fetch 原文显示给用户',
)
assert.match(main, /parts: \[\{ type: 'text', text: `⚠️ \$\{msg\}` \}\]/)

console.log('chat connect retry tests passed')
