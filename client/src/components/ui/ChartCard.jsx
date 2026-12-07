import { Card, CardContent, CardDescription, CardHeader, CardTitle } from './Card'
import { Skeleton } from './Skeleton'
import { EmptyState } from './EmptyState'

export function ChartCard({ title, description, children, loading, isEmpty, emptyTitle, emptyDescription, action, className }) {
  return (
    <Card className={className}>
      <CardHeader>
        <div>
          <CardTitle>{title}</CardTitle>
          {description && <CardDescription>{description}</CardDescription>}
        </div>
        {action}
      </CardHeader>
      <CardContent>
        {loading ? (
          <Skeleton className="h-64 w-full" />
        ) : isEmpty ? (
          <EmptyState title={emptyTitle || 'No data yet'} description={emptyDescription || 'Import your KDP reports to see this chart.'} />
        ) : (
          children
        )}
      </CardContent>
    </Card>
  )
}
