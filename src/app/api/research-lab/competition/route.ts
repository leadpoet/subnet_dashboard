import { archiveList, proxyPublicArenaJson } from '@/lib/arena-public-proxy'

export const dynamic = 'force-dynamic'

export async function GET(request: Request) {
  const params = new URL(request.url).searchParams
  return proxyPublicArenaJson('/arena/v1/competition', undefined, params.get('view') === 'archive' ? archiveList : undefined)
}
