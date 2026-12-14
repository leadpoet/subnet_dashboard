import { fetchValidatorIdentities } from '@/lib/metagraph'

export const dynamic = 'force-dynamic'

export async function GET() {
  return Response.json(await fetchValidatorIdentities(), {
    headers: { 'Cache-Control': 'private, no-store, max-age=0' },
  })
}
