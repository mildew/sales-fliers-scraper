'use client'

import { StarIcon } from 'lucide-react'
import { useState } from 'react'

import RecipeDetailsDialog from './RecipeDetailsDialog'
import RecipeImage from './RecipeImage'

/**
 * Edamam's SMALL/REGULAR/LARGE entries all point at the SAME file (checked
 * 2026-11-27: identical URLs, real assets 72x72 up to 600x600), so prefer the
 * largest declared variant and let next/image downsize it once.
 */
const cardImageUrl = (recipe) =>
  recipe.images?.LARGE?.url ??
  recipe.images?.REGULAR?.url ??
  recipe.images?.SMALL?.url ??
  recipe.image

const StarButton = ({ label, isFavorite, index, handleClick, handleHover, hoveredIndex }) => {
  const highlighted = isFavorite || hoveredIndex === index

  return (
    <button
      onClick={(e) => {
        e.preventDefault()
        e.stopPropagation()
        handleClick(index)(e)
      }}
      onMouseEnter={() => handleHover(index)}
      onMouseLeave={() => handleHover(null)}
      // A scrim chip so the star stays legible over any photo.
      className="absolute right-1.5 top-1.5 z-20 grid size-9 place-items-center rounded-full bg-black/55 ring-1 ring-inset ring-white/20 backdrop-blur-sm transition-transform duration-200 hover:scale-110"
      aria-label={`${isFavorite ? 'Remove' : 'Save'} ${label} ${isFavorite ? 'from' : 'to'} favourites`}
      aria-pressed={Boolean(isFavorite)}
    >
      <StarIcon
        className="size-5 transition-colors duration-200"
        fill={isFavorite ? '#FFD700' : 'transparent'}
        color={highlighted ? '#FFD700' : '#ffffff'}
        strokeWidth={2}
      />
    </button>
  )
}

const RecipeCard = ({ recipe, index }) => {
  const item = recipe.recipe

  return (
    <article className="group flex h-full flex-col overflow-hidden rounded-lg border border-border bg-card transition-colors duration-200 hover:border-primary/40">
      <div className="relative aspect-square w-full overflow-hidden bg-muted">
        <RecipeImage
          url={cardImageUrl(item)}
          alt={item.label}
          loading={index < 4 ? 'eager' : 'lazy'}
          className="absolute inset-0 size-full object-cover transition-transform duration-300 group-hover:scale-[1.04]"
        />
      </div>
      {/* The clamp is applied by `-webkit-line-clamp`, but Chromium computes
          `display: -webkit-box` as `flow-root` now, so it ellipsises line 2 and
          still paints the tail of line 3 into the element's own padding. The
          fixed-height, overflow-hidden wrapper is what actually clips it. */}
      <div className="flex h-[3.625rem] items-start overflow-hidden px-2.5 py-2">
        <h3
          title={item.label}
          className="line-clamp-2 text-[0.95rem] font-semibold leading-snug text-foreground"
        >
          {item.label}
        </h3>
      </div>
    </article>
  )
}

export const RecipeCards = ({
  searchResults,
  favorites,
  handleStarIconClick,
  hoveredRecipeIndex,
  handleStarIconHover,
}) => {
  const [selectedRecipe, setSelectedRecipe] = useState(null)
  const [isDetailsOpen, setIsDetailsOpen] = useState(false)

  const handleCardClick = (hit) => {
    setSelectedRecipe(hit.recipe)
    setIsDetailsOpen(true)
  }

  return (
    <>
      <div className="mt-2.5 grid w-full grid-cols-2 gap-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 2xl:grid-cols-7">
        {searchResults.hits.map((hit, index) => {
          const isFavorite = Boolean(favorites[hit.recipe.shareAs])

          return (
            <div
              key={hit.recipe.shareAs}
              role="button"
              tabIndex={0}
              aria-label={`Open ${hit.recipe.label}`}
              className="relative h-full rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background"
              onClick={() => handleCardClick(hit)}
              onKeyDown={(event) => {
                // A div with onClick is invisible to the keyboard: Enter/Space
                // must do what a tap does.
                if (event.key === 'Enter' || event.key === ' ') {
                  event.preventDefault()
                  handleCardClick(hit)
                }
              }}
            >
              <RecipeCard recipe={hit} index={index} />
              <StarButton
                label={hit.recipe.label}
                isFavorite={isFavorite}
                index={index}
                handleClick={handleStarIconClick}
                handleHover={handleStarIconHover}
                hoveredIndex={hoveredRecipeIndex}
              />
            </div>
          )
        })}
      </div>

      <RecipeDetailsDialog
        isOpen={isDetailsOpen}
        setIsOpen={setIsDetailsOpen}
        recipe={selectedRecipe}
      />
    </>
  )
}

export default RecipeCards
