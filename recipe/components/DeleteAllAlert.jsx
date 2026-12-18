import { useState } from 'react'
import { toast } from '@/recipe/lib/toast'

import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogFooter,
	DialogHeader,
	DialogTitle,
	DialogTrigger,
} from '@/recipe/components/ui/dialog'

import { clearFavorites } from '@/recipe/utils/favorites'
import { Button } from './ui/button'

const DeleteAllAlert = ({ children, setFavorites, isFavoritesLoading, setIsFavoritesLoading, userEmail }) => {
	const [open, setOpen] = useState(false)

	const handleDeleteAll = async () => {
		setFavorites({})
		try {
			setIsFavoritesLoading(true)

			// lib/toast has no promise(): a loading toast returns an id, and the
			// follow-up call with the same id morphs that one card.
			const id = toast.loading('Removing favorites…')
			try {
				const data = await clearFavorites()
				toast.success(
					`Removed ${data.total} ${data.total === 1 ? 'recipe' : 'recipes'}`,
					{ id },
				)
			} catch {
				toast.error('Failed to remove favorites. Please try again.', { id })
			}

			setIsFavoritesLoading(false)

			setOpen(false)
		} catch (error) {
			console.error('Error removing favorites:', error)
			toast.error('Failed to delete favorites. Please try again later.')
			setIsFavoritesLoading(false)
		}
	}

	return (
		<Dialog open={open} onOpenChange={setOpen}>
			<DialogTrigger asChild>{children}</DialogTrigger>
			<DialogContent>
				<DialogHeader>
					<DialogTitle>Are you absolutely sure?</DialogTitle>
					<DialogDescription>
						This action cannot be undone. This will permanently delete all your images stored with your account.
					</DialogDescription>
				</DialogHeader>
				<DialogFooter className="gap-3">
					<Button variant="outline" onClick={() => setOpen(false)}>
						Cancel
					</Button>
					<Button variant="destructive" onClick={handleDeleteAll}>
						Continue
					</Button>
				</DialogFooter>
			</DialogContent>
		</Dialog>
	)
}

export default DeleteAllAlert
