import { Skeleton } from '@/components/ui/skeleton';
import { JobCardSkeletonList } from '@/components/portal/JobCardSkeleton';

export default function VagasLoading() {
  return (
    <div className="mx-auto w-full max-w-6xl px-4 sm:px-6 py-6 sm:py-8 space-y-6">
      <div className="space-y-2">
        <Skeleton className="h-8 w-72 sm:w-96" />
        <Skeleton className="h-4 w-full max-w-xl" />
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-[264px_minmax(0,1fr)] gap-6 items-start">
        <Skeleton className="hidden lg:block h-[520px] w-full rounded-xl" />

        <div className="min-w-0 space-y-4">
          <Skeleton className="h-10 w-full rounded-md" />
          <Skeleton className="h-8 w-full rounded-md lg:hidden" />

          <div className="flex items-center justify-between gap-2 pt-1">
            <Skeleton className="h-4 w-44" />
            <Skeleton className="h-8 w-[170px] rounded-md" />
          </div>

          <JobCardSkeletonList count={6} />
        </div>
      </div>
    </div>
  );
}
