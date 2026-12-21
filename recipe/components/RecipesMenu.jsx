// - This is a Recipe Sheet + results

import { useState } from 'react'
import Link from 'next/link'
import { useWindowSize } from '@uidotdev/usehooks'
import { DownloadIcon, ExternalLink, FileText, Heart, Loader2, Trash2 } from 'lucide-react'
import { toast } from '@/recipe/lib/toast'
import { Button } from '@/recipe/components/ui/button'
import DeleteAllAlert from './DeleteAllAlert'
import FavoritesSheet from './FavoritesSheet'
import PdfPreview from './PdfPreview'
import { getImagesBase64 } from '@/recipe/lib/images'
import { Skeleton } from './ui/skeleton'
import { imageCache, imageKey } from '@/recipe/utils/indexedDB'
import { Progress } from './ui/progress'
import FavoritesSkeleton from './FavoritesSkeleton'
import RecipeImage from './RecipeImage'

const RecipesMenu = ({
	favorites,
	setFavorites,
	removeFromFavorites,
	loading,
	userEmail,
	isFavoritesLoading,
	setIsFavoritesLoading,
}) => {
	const [isLoadingPdfDownload, setIsLoadingPdfDownload] = useState(false)
	const [isPreviewOpen, setIsPreviewOpen] = useState(false)
	const [isOpen, setIsOpen] = useState(false)
	const [pdfProgress, setPdfProgress] = useState(0)
	// 4444 favourites must not mean 4444 mounted rows: render a window and grow it
	// as the list is scrolled.
	const [visibleCount, setVisibleCount] = useState(40)
	const favoriteEntries = Object.entries(favorites)
	const visibleFavorites = favoriteEntries.slice(0, visibleCount)

	// The preview is HTML, not a generated PDF: no blob, no iframe, no waiting.
	// Chrome on Android renders a PDF inside an <iframe> as a blank frame.
	const handlePreviewPDF = () => {
		setIsOpen(false)
		setIsPreviewOpen(true)
	}

	const handleDownloadPDF = async () => {
		setPdfProgress(0)
		setIsLoadingPdfDownload(true)
		try {
			const doc = await generatePDF(favorites, setPdfProgress)
			if (doc) {
				doc.save('Recipes-(Favorites).pdf')
			}
		} catch (e) {
			console.error(e)
			toast.error('Failed to download PDF')
		} finally {
			setIsLoadingPdfDownload(false)
			setPdfProgress(0)
		}
	}

	const size = useWindowSize()
	if (!size.width || !size.height) return null
	return (
		<div>
			{isPreviewOpen && (
				<PdfPreview
					favorites={favorites}
					onClose={() => setIsPreviewOpen(false)}
					onDownload={handleDownloadPDF}
					isDownloading={isLoadingPdfDownload}
				/>
			)}

			<FavoritesSheet
				setFavorites={setFavorites}
				setOpen={setIsOpen}
				isOpen={isOpen}
				loading={loading}
				favorites={favorites}
				userEmail={userEmail}
				isFavoritesLoading={isFavoritesLoading}
				setIsFavoritesLoading={setIsFavoritesLoading}
			>
				{favoriteEntries.length > 0 ? (
					<>
						<div className="grid shrink-0 grid-cols-2 gap-2">
							{/* Preview PDF Button */}
							<Button
								variant="outline"
								size="sm"
								disabled={isFavoritesLoading || isLoadingPdfDownload}
								className="h-11 w-full gap-2 rounded-xl border-border/60 bg-card text-sm font-medium shadow-xs transition-all hover:border-primary/30 hover:bg-primary/5"
								onClick={handlePreviewPDF}
							>
								<FileText className="size-4 text-primary" />
								Preview
							</Button>

							{/* Download PDF Button */}
							<Button
								variant="outline"
								size="sm"
								disabled={isFavoritesLoading || isLoadingPdfDownload}
								className="relative h-11 w-full gap-2 overflow-hidden rounded-xl border-border/60 bg-card text-sm font-medium shadow-xs transition-all hover:border-primary/30 hover:bg-primary/5"
								onClick={handleDownloadPDF}
							>
								{isLoadingPdfDownload ? (
									<>
										<span className="relative z-10 flex items-center gap-2">
											<Loader2 className="size-4 animate-spin text-primary" />
											{Math.round(pdfProgress)}%
										</span>
										<Progress
											value={Math.round(pdfProgress)}
											className="absolute inset-x-0 bottom-0 h-1 rounded-none bg-secondary"
										/>
									</>
								) : (
									<>
										<DownloadIcon className="size-4 text-primary" />
										Download PDF
									</>
								)}
							</Button>

							<div className="col-span-full">
								<DeleteAllAlert
									userEmail={userEmail}
									setFavorites={setFavorites}
									isFavoritesLoading={isFavoritesLoading}
									setIsFavoritesLoading={setIsFavoritesLoading}
								>
									<Button
										size="sm"
										variant="outline"
										className="h-10 w-full gap-2 rounded-xl border-destructive/25 text-sm font-medium text-destructive shadow-none transition-colors hover:bg-destructive/10 hover:text-destructive"
										disabled={isFavoritesLoading}
									>
										<Trash2 className="size-4" />
										Delete All
									</Button>
								</DeleteAllAlert>
							</div>
						</div>

						<div
							onScroll={(e) => {
								const el = e.currentTarget
								const nearBottom = el.scrollHeight - el.scrollTop - el.clientHeight < 320
								if (nearBottom && visibleCount < favoriteEntries.length) {
									setVisibleCount((count) => count + 40)
								}
							}}
							className="custom-scrollbar min-h-0 flex-1 overflow-y-auto rounded-2xl border border-border/50 bg-muted/20 p-2"
						>
							{isFavoritesLoading ? (
								<FavoritesSkeleton />
							) : (
								<div className="space-y-1">
									{visibleFavorites.map(([link, { name, url }], index) => (
										<div
											key={link}
											className="stagger-in"
											style={{ animationDelay: `${Math.min(index, 8) * 25}ms` }}
										>
											<div className="group flex items-center gap-1 rounded-xl bg-card/60 pr-1 transition-all duration-200 hover:bg-card hover:shadow-sm">
												<Link
													target="_blank"
													href={link}
													className="flex min-w-0 flex-1 items-center gap-3 p-2"
												>
													<div className="relative size-12 shrink-0 overflow-hidden rounded-xl border border-border/50 bg-muted">
														{url ? (
															<RecipeImage
																url={url}
																alt={name}
																className="size-full object-cover transition-transform duration-300 group-hover:scale-[1.04]"
															/>
														) : (
															<div className="flex size-full items-center justify-center text-muted-foreground">
																<Heart className="size-4" />
															</div>
														)}
													</div>
													<div className="min-w-0 flex-1">
														<p className="line-clamp-2 text-sm font-medium leading-snug text-foreground transition-colors group-hover:text-primary">
															{name}
														</p>
														<p className="mt-0.5 flex items-center gap-1 text-[11px] text-muted-foreground">
															View recipe
															<ExternalLink className="size-3" />
														</p>
													</div>
												</Link>
												<button
													type="button"
													aria-label={`Remove ${name} from favorites`}
													title="Remove favorite"
													className="flex size-10 shrink-0 items-center justify-center rounded-full text-muted-foreground transition-all hover:bg-destructive/10 hover:text-destructive sm:opacity-0 sm:group-hover:opacity-100 sm:focus-visible:opacity-100"
													onClick={(e) => {
														e.preventDefault()
														removeFromFavorites(link, userEmail)
													}}
												>
													<Trash2 className="size-4" />
												</button>
											</div>
										</div>
									))}
								</div>
							)}
						</div>
					</>
				) : (
					<div className="flex flex-1 flex-col items-center justify-center rounded-2xl border border-dashed border-border/60 bg-muted/20 px-6 py-10 text-center">
						<div className="mb-3 flex size-12 items-center justify-center rounded-2xl bg-primary/10 text-primary">
							<Heart className="size-5" />
						</div>
						<p className="text-sm font-semibold text-foreground">No favorites yet</p>
						<p className="mt-1 max-w-[260px] text-xs leading-relaxed text-muted-foreground">
							Tap the star on any recipe card and it will be saved here on this device.
						</p>
					</div>
				)}
			</FavoritesSheet>
		</div>
	)
}

// Helper function to generate PDF
const generatePDF = async (favorites, onProgress) => {
	if (!favorites || Object.keys(favorites).length === 0) {
		toast.warning('No favorites found')
		return null
	}

	try {
		// Loaded on demand: jspdf is the heaviest dependency here and is only needed
		// when a PDF is actually generated.
		const { default: jsPDF } = await import('jspdf')
		const doc = new jsPDF({ orientation: 'l', unit: 'mm', format: 'a4' })
		const recipes = Object.entries(favorites)

		// First, collect all unique image URLs
		const imageUrls = recipes.map(([_, { url }]) => url)

		onProgress?.(5) // Start progress

		// Try to get images from cache first (5-30%)
		let processedCacheItems = 0
		const cachedImages = await Promise.all(
			imageUrls.map(async (url) => {
				const base64 = await imageCache.get(imageKey(url))
				processedCacheItems++
				const cacheProgress = 5 + Math.round((processedCacheItems / imageUrls.length) * 25)
				onProgress?.(cacheProgress)
				return { url, base64 }
			}),
		)

		// Filter out URLs that need fetching
		const urlsToFetch = imageUrls.filter((url) => !cachedImages.find((img) => img.url === url && img.base64))

		// Fetch missing images in a single batch if needed (30-70%)
		let fetchedImages = {}
		if (urlsToFetch.length > 0) {
			onProgress?.(30) // Start fetch phase
			fetchedImages = await getImagesBase64(urlsToFetch)
			onProgress?.(70) // End fetch phase

			// Cache the newly fetched images (70-75%)
			let cacheCount = 0
			await Promise.all(
				Object.entries(fetchedImages).map(async ([url, base64]) => {
					await imageCache.set(imageKey(url), base64)
					cacheCount++
					const cacheProgress = 70 + Math.round((cacheCount / Object.keys(fetchedImages).length) * 5)
					onProgress?.(cacheProgress)
				}),
			)
		} else {
			onProgress?.(75) // Skip fetching phase if all images were cached
		}

		// Combine cached and fetched images
		const allImages = cachedImages.reduce(
			(acc, { url, base64 }) => {
				if (base64) acc[url] = base64
				return acc
			},
			{ ...fetchedImages },
		)

		// PDF Generation setup (75-80%)
		const PAGE = {
			width: doc.internal.pageSize.width,
			height: doc.internal.pageSize.height,
			margin: 12,
			columns: 2,
		}

		const CARD = {
			padding: 8,
			imageSize: 30,
			spacing: 6,
			height: 42,
			borderRadius: 4,
		}

		const cardWidth = (PAGE.width - PAGE.margin * 2 - CARD.spacing * (PAGE.columns - 1)) / PAGE.columns
		let yPos = PAGE.margin
		let currentPosition = 0

		onProgress?.(80)

		// Process recipes and track progress (80-95%)
		const totalSteps = recipes.length
		const progressStep = 15 / totalSteps // Distribute 15% (80-95%) across all recipes

		for (const [link, { name, url }] of recipes) {
			const column = currentPosition % PAGE.columns
			const xPos = PAGE.margin + column * (cardWidth + CARD.spacing)

			// Update progress before processing each recipe
			const currentProgress = 80 + progressStep * currentPosition
			onProgress?.(Math.round(currentProgress))

			const imageBase64 = allImages[url]
			if (imageBase64) {
				doc.addImage(imageBase64, 'JPEG', xPos + CARD.padding, yPos + CARD.padding, CARD.imageSize, CARD.imageSize)
			}

			// Add recipe text and link
			const textX = xPos + CARD.padding + CARD.imageSize + CARD.padding
			const textWidth = cardWidth - CARD.padding * 2 - CARD.imageSize
			const lines = doc.splitTextToSize(name, textWidth)
			const displayLines = lines.slice(0, 3)

			if (lines.length > 3) {
				displayLines[2] = displayLines[2].substring(0, displayLines[2].length - 3) + '...'
			}

			displayLines.forEach((line, i) => {
				const textY = yPos + CARD.padding * 1.6 + i * 12
				doc.textWithLink(line, textX, textY, { url: link })
			})

			// Update position and page management
			currentPosition++
			if (column === PAGE.columns - 1) {
				yPos += CARD.height + CARD.spacing
			}

			if (yPos + CARD.height > PAGE.height - PAGE.margin) {
				doc.addPage()
				yPos = PAGE.margin
			}
		}

		// Final steps (95-100%)
		onProgress?.(95)
		const result = doc

		// Ensure we hit 100% before returning
		onProgress?.(98)
		await new Promise((resolve) => setTimeout(resolve, 100)) // Small delay for visual feedback
		onProgress?.(100)
		await new Promise((resolve) => setTimeout(resolve, 100)) // Small delay at 100%

		return result
	} catch (error) {
		console.error('Error generating PDF:', error)
		toast.error('Failed to generate PDF')
		return null
	}
}

export default RecipesMenu
