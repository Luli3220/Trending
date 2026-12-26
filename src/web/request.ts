export async function request<T>(url: string, method = 'GET', body?: object): Promise<T> {
  let res: Response
  try {
    res = await fetch('/api/' + url, {
      method,
      cache: 'no-store',
      headers: body ? { 'Content-Type': 'application/json' } : undefined,
      body: body ? JSON.stringify(body) : undefined,
    })
  } catch {
    throw new Error('暂时无法连接本地服务，请检查服务是否运行。')
  }
  const data = await res.json().catch(() => null)
  if (!res.ok || !data) throw new Error(data?.error || '服务暂时不可用，请稍后重试。')
  return data as T
}
