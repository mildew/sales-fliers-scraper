/* eslint-disable react-hooks/exhaustive-deps */
import { useEffect, useState } from 'react'
import { MAX_FAVORITES } from '@/recipe/utils/consts'
import { Heart, Loader2, X } from 'lucide-react'
import { toast } from '@/recipe/lib/toast'

import { loadFavorites } from '@/recipe/utils/favorites'
import { Button } from './ui/button'
import { Sheet, SheetClose, SheetContent, SheetDescription, SheetHeader, SheetTitle, SheetTrigger } from './ui/sheet'
import StorageIndicator from './StorageIndicator'

const revalidate = 30000

const FavoritesSheet = ({
	children,
	setOpen,
	isOpen,
	favorites,
	setFavorites,
	userEmail,
	isFavoritesLoading,
	setIsFavoritesLoading,
}) => {
	const [lastFetchTime, setLastFetchTime] = useState(0)
	const [isHovered, setIsHovered] = useState(false)
	const count = Object.keys(favorites).length

	useEffect(() => {
		const getFavs = async () => {
			setIsFavoritesLoading(true)

			try {
				const currentTime = Date.now()
				const timeElapsed = currentTime - lastFetchTime

				if (timeElapsed >= revalidate) {
					const res = await loadFavorites()
					if (res) {
						setFavorites(res)
						setLastFetchTime(currentTime)
					} else {
						toast.error('No favorites found')
					}
				}
			} catch (error) {
				console.error('Error fetching favorites:', error)
				toast.error('Failed to load favorites.')
			} finally {
				setIsFavoritesLoading(false)
			}
		}

		if (isOpen) {
			getFavs()
		}
	}, [isOpen])

	return (
		<div className="flex justify-center">
			<Sheet open={isOpen} onOpenChange={(open) => setOpen(open)}>
				<SheetTrigger asChild>
					<Button
						disabled={isFavoritesLoading}
						variant="outline"
						size="sm"
						className="group flex h-10 items-center gap-2 rounded-full border-border/60 bg-background/60 px-3.5 text-sm shadow-xs transition-all hover:border-primary/30 hover:bg-primary/5"
						onMouseEnter={() => setIsHovered(true)}
						onMouseLeave={() => setIsHovered(false)}
					>
						{isFavoritesLoading ? (
							<Loader2 className="size-4 animate-spin text-primary" />
						) : (
							<Heart
								className="size-4 text-primary transition-transform duration-200 group-hover:scale-110"
								fill={isHovered ? 'currentColor' : 'none'}
								strokeWidth={2}
							/>
						)}
						<span className="font-medium">Favorites</span>
						<span className="flex min-w-6 items-center justify-center rounded-full bg-primary/10 px-1.5 py-0.5 text-[11px] font-semibold tabular-nums text-primary">
							{count}
						</span>
					</Button>
				</SheetTrigger>
				<SheetContent
					side="right"
					showCloseButton={false}
					className="flex w-[94vw] flex-col gap-0 overflow-hidden border-l border-border/60 bg-background/95 p-0 backdrop-blur-xl sm:max-w-md sm:rounded-l-2xl"
				>
					<SheetHeader className="space-y-0 border-b border-border/60 bg-gradient-to-b from-muted/60 to-background px-5 pb-4 pt-5 text-left">
						<div className="flex items-center gap-3">
							<div className="flex size-11 shrink-0 items-center justify-center rounded-2xl bg-primary/10 text-primary ring-1 ring-primary/15">
								<Heart className="size-5" fill="currentColor" />
							</div>
							<div className="min-w-0 flex-1">
								<SheetTitle className="flex flex-wrap items-center gap-2 text-lg font-semibold tracking-tight text-foreground">
									Favorites
									<span className="rounded-full bg-primary/10 px-2 py-0.5 text-[11px] font-semibold tabular-nums text-primary">
										{count}/{MAX_FAVORITES}
									</span>
								</SheetTitle>
								<SheetDescription className="mt-0.5 text-xs text-muted-foreground">
									Saved recipes on this device
								</SheetDescription>
							</div>
							<div className="flex shrink-0 items-center gap-2">
								<StorageIndicator />
								<SheetClose asChild>
									<Button
										variant="outline"
										size="icon"
										className="size-10 rounded-full border-border/60 bg-background/70 text-muted-foreground shadow-xs hover:bg-muted hover:text-foreground"
										aria-label="Close favorites"
										title="Close"
									>
										<X className="size-4" />
									</Button>
								</SheetClose>
							</div>
						</div>
					</SheetHeader>
					<div className="flex min-h-0 flex-1 flex-col gap-3 overflow-hidden px-5 pb-5 pt-4">
						{children}
					</div>
				</SheetContent>
			</Sheet>
		</div>
	)
}
export default FavoritesSheet
