/**
 * 主对话连接失败：自动重连 + 人话提示（0.7.128）。
 *
 * 起因：2026-12-17 合伙人在插件主对话里看到原始英文「⚠️ Failed to fetch」。
 * 后台查无这次请求，同时段其他用户全部成功——是本机网络/VPN 短暂连不上服务器。
 * 旧实现只在流式失败后换非流式补发一次，两次都断就把浏览器原文直接显示给用户。
 *
 * 只重连「还没拿到服务器响应头」的失败：`window.fetch` 只在拿到响应头之前才会以
 * Failed to fetch 拒绝；而服务端流式接口在模型开始生成前就返回响应头，所以这类失败
 * 基本没有触发生成，重发不会重复扣费。已经开始收流后的中断不在这里重试，交给原有
 * 的非流式补发，避免同一轮被生成两次。
 */

/** 第 1、2 次重连前分别等待的毫秒数；加上首次共最多 3 次连接尝试。 */
export const CHAT_CONNECT_RETRY_DELAYS_MS: readonly number[] = [1000, 2500]

const CONNECTION_FAILURE =
  /Failed to fetch|Load failed|NetworkError|ERR_CONNECTION_(?:CLOSED|RESET|REFUSED|TIMED_OUT)|ERR_NETWORK_CHANGED|ERR_NETWORK_IO_SUSPENDED|ERR_INTERNET_DISCONNECTED|ERR_NAME_NOT_RESOLVED|socket hang up|ECONNRESET/i

/** 是否为「连不上 / 连接被断」这一类网络层失败；用户主动停止不算。 */
export function isChatConnectionFailure(error: unknown): boolean {
  if (error instanceof Error && error.name === 'AbortError') return false
  const message = error instanceof Error ? error.message : String(error)
  return CONNECTION_FAILURE.test(message)
}

/**
 * 对「发出请求、等待响应头」这一步做有限次重连。
 * `wait` 必须在用户点停止时立即拒绝（传入带 AbortSignal 的延时），停止不会被重试吞掉。
 */
export async function connectWithRetry<T>(
  connect: () => Promise<T>,
  wait: (ms: number) => Promise<void>,
  delays: readonly number[] = CHAT_CONNECT_RETRY_DELAYS_MS,
): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    try {
      return await connect()
    } catch (error) {
      if (attempt >= delays.length || !isChatConnectionFailure(error)) throw error
      await wait(delays[attempt])
    }
  }
}
