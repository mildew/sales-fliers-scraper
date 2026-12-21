import { Skeleton } from './ui/skeleton'

const FavoritesSkeleton = () => {
	return (
		<div className="space-y-1">
			{Array.from({ length: 7 }).map((_, index) => (
				<div
					key={index}
					className="flex items-center gap-1 rounded-xl bg-card/60 p-2"
				>
					<div className="flex min-w-0 flex-1 items-center gap-3">
						<Skeleton className="size-12 shrink-0 rounded-xl" />
						<div className="min-w-0 flex-1 space-y-1.5">
							<Skeleton className="h-4 w-4/5 rounded-md" />
							<Skeleton className="h-3 w-24 rounded-md" />
						</div>
					</div>
					<Skeleton className="size-9 shrink-0 rounded-full" />
				</div>
			))}
		</div>
	)
}

export default FavoritesSkeleton
