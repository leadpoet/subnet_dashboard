import { AdminMetagraph } from './_components/AdminMetagraph'
import { AdminResearchLab } from './_components/AdminResearchLab'

export const dynamic = 'force-dynamic'

export default function AdminLandingPage() {
  return (
    <div className="space-y-6">
      <AdminResearchLab />
      <AdminMetagraph />
    </div>
  )
}
