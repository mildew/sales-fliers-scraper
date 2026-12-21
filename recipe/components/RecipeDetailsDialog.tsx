import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/recipe/components/ui/dialog'
import { ScrollArea } from '@/recipe/components/ui/scroll-area'
import { Badge } from '@/recipe/components/ui/badge'
import { Button } from '@/recipe/components/ui/button'
import {
  Clock,
  ExternalLink,
  Gauge,
  Users,
  Scale,
  Copy,
  Minus,
  Plus,
  ShoppingCart,
  Download,
} from 'lucide-react'
import Link from 'next/link'
import { useState, useEffect, useMemo } from 'react'
import { toast } from '@/recipe/lib/toast'
import { formatRecipeForDownload } from '@/recipe/utils/recipeFormatter'
import {
  addShoppingItems,
  getStoreLabel,
  SHOPPING_PREFS_KEYS,
  SHOPPING_STORES,
  type ShoppingStore,
} from '@/lib/shopping-list'
import RecipeImage from './RecipeImage'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/recipe/components/ui/dropdown-menu'
import { VisuallyHidden } from '@radix-ui/react-visually-hidden'

interface RecipeDetailsDialogProps {
  isOpen: boolean
  setIsOpen: (open: boolean) => void
  recipe: any // We can type this more strictly if needed
}

const VULGAR_FRACTIONS: Record<string, number> = {
  '¼': 0.25,
  '½': 0.5,
  '¾': 0.75,
  '⅓': 1 / 3,
  '⅔': 2 / 3,
  '⅛': 0.125,
  '⅜': 0.375,
  '⅝': 0.625,
  '⅞': 0.875,
}

// Parse a fraction string (e.g., '1 1/2', '1 ½', '1/2') to a number
const parseFraction = (fractionString: string): number => {
  if (!fractionString) return 0

  const trimmed = fractionString.trim()
  if (trimmed in VULGAR_FRACTIONS) return VULGAR_FRACTIONS[trimmed]

  const parts = trimmed.split(/\s+/)
  if (parts.length === 2) {
    // Mixed number like '1 1/2' or '1 ½'
    return (Number(parts[0]) || 0) + parseFraction(parts[1])
  }

  if (trimmed.includes('/')) {
    const [numerator, denominator] = trimmed.split('/').map(Number)
    return denominator ? numerator / denominator : 0
  }

  return Number(trimmed) || 0
}

// Format a number back to a fraction string
const formatFraction = (num: number): string => {
  if (!num) return ''

  const whole = Math.floor(num)
  const decimal = num - whole

  // Common fractions and their decimal equivalents (we round to eighths)
  const fractions: Record<number, string> = {
    0.125: '⅛',
    0.25: '¼',
    0.333: '⅓',
    0.375: '⅜',
    0.5: '½',
    0.625: '⅝',
    0.666: '⅔',
    0.75: '¾',
    0.875: '⅞',
  }

  const fraction = fractions[Math.round(decimal * 1000) / 1000]

  if (whole && fraction) {
    return `${whole} ${fraction}`
  } else if (fraction) {
    return fraction
  } else if (decimal > 0) {
    // If no common fraction matches, show 2 decimal places
    return num.toFixed(2)
  }

  return whole.toString()
}

const RecipeDetailsDialog = ({ isOpen, setIsOpen, recipe }: RecipeDetailsDialogProps) => {
  const [servings, setServings] = useState(recipe?.yield || 1)

  // The dialog is mounted before a recipe is chosen, so the initial state is 1.
  // Reset to the recipe's own yield whenever a different one is opened, or every
  // quantity is scaled down to a single serving.
  useEffect(() => {
    if (recipe) setServings(recipe.yield || 1)
  }, [recipe])

  // Must stay above the handlers: the React Compiler reads their dependencies
  // (`recipe.ingredientLines`, `recipe.label`) during render, so a null recipe
  // dereferences there — not in the click handler where it would be harmless.
  if (!recipe) return null

  const handleCopyIngredients = async () => {
    const ingredientsList = recipe.ingredientLines.join('\n')
    await navigator.clipboard.writeText(ingredientsList)
    toast.success('Ingredients copied to clipboard!')
  }

  const handleAddToShoppingList = () => {
    let store: ShoppingStore = 'food-coop'
    try {
      const storedView = localStorage.getItem(SHOPPING_PREFS_KEYS.view)
      const storedAdd = localStorage.getItem(SHOPPING_PREFS_KEYS.addStore)
      const candidate = storedView && storedView !== 'all' ? storedView : storedAdd
      if (SHOPPING_STORES.some((s) => s.key === candidate)) {
        store = candidate as ShoppingStore
      }
    } catch {
      // Storage disabled: default list is Food Coop.
    }
    const lines = Array.isArray(recipe.ingredientLines)
      ? recipe.ingredientLines
      : []
    const result = addShoppingItems(store, lines, { dedupe: true })
    const label = getStoreLabel(store)
    if (result.added === 0 && result.skipped > 0) {
      toast(`Ingredients are already on your ${label} list`)
      return
    }
    if (result.added === 0) {
      toast.error('No ingredients to add')
      return
    }
    toast.success(
      `Added ${result.added} ingredient${result.added === 1 ? '' : 's'} to ${label} list${
        result.skipped ? ` · ${result.skipped} already there` : ''
      }`,
    )
  }

  const handleDownload = async (format: 'txt' | 'md') => {
    const content = formatRecipeForDownload(recipe, format)
    const blob = new Blob([content], { type: 'text/plain' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `${recipe.label.toLowerCase().replace(/\s+/g, '-')}.${format}`
    document.body.appendChild(a)
    a.click()
    document.body.removeChild(a)
    URL.revokeObjectURL(url)
    toast.success('Recipe downloaded!')
  }

  // Calculate scaled quantities
  const getScaledQuantity = (quantity: number) => {
    return Math.round(((quantity * servings) / recipe.yield) * 10) / 10
  }

  return (
    <Dialog open={isOpen} onOpenChange={setIsOpen}>
      <DialogContent className="flex max-h-[100dvh] w-full max-w-4xl flex-col overflow-hidden p-4 sm:max-h-[90dvh] sm:p-6">
        <DialogHeader>
          <VisuallyHidden>
            <DialogDescription>Recipe details, ingredients and nutrition.</DialogDescription>
          </VisuallyHidden>
          <div className="flex items-center gap-4">
            {/* Small image thumbnail */}
            <div className="relative h-24 w-24 shrink-0 overflow-hidden rounded-md">
              <RecipeImage
                url={recipe.image}
                alt={recipe.label}
                loading="eager"
                className="size-full object-cover"
              />
            </div>
            <div className="flex flex-col gap-2">
              <DialogTitle className="text-xl font-bold">{recipe.label}</DialogTitle>
              <div className="flex flex-wrap gap-1.5">
                <Badge variant="outline" className="flex items-center gap-1">
                  <Clock className="size-3" />
                  {recipe.totalTime ? `${recipe.totalTime} mins` : 'Time N/A'}
                </Badge>
                <Badge variant="outline" className="flex items-center gap-1">
                  <Users className="size-3" />
                  {recipe.yield} servings
                </Badge>
                <Badge variant="outline" className="flex items-center gap-1">
                  <Scale className="size-3" />
                  {Math.round(recipe.calories)} cal
                </Badge>
              </div>
            </div>
          </div>

          <div className="mt-4 flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap gap-1.5">
              {recipe.dietLabels.map((label: string) => (
                <Badge key={label} variant="secondary">
                  {label}
                </Badge>
              ))}
              {recipe.cuisineType && (
                <Badge variant="secondary" className="capitalize">
                  {recipe.cuisineType}
                </Badge>
              )}
              {recipe.mealType && (
                <Badge variant="secondary" className="capitalize">
                  {recipe.mealType}
                </Badge>
              )}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button variant="outline" size="sm" className="gap-2">
                    <Download className="size-4" />
                    Download
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent>
                  <DropdownMenuItem onClick={() => handleDownload('txt')}>
                    Download as TXT
                  </DropdownMenuItem>
                  <DropdownMenuItem onClick={() => handleDownload('md')}>
                    Download as Markdown
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
              <Button variant="outline" size="sm" onClick={handleCopyIngredients} className="gap-2">
                <Copy className="size-4" />
                Copy Ingredients
              </Button>
              <Button
                variant="outline"
                size="sm"
                onClick={handleAddToShoppingList}
                className="gap-2"
                title="Add recipe ingredients to your shopping list"
              >
                <ShoppingCart className="size-4" />
                Add to Shopping List
              </Button>
              <Link href={recipe.shareAs} target="_blank">
                <Button variant="outline" className="gap-2">
                  View Recipe <ExternalLink className="size-4" />
                </Button>
              </Link>
            </div>
            <div className="flex items-center gap-1">
              <Button
                variant="outline"
                size="icon"
                className="size-6"
                onClick={() => setServings(Math.max(1, servings - 1))}
                disabled={servings <= 1}
              >
                <Minus className="size-3" />
              </Button>
              <span className="w-8 text-center">{servings}</span>
              <Button
                variant="outline"
                size="icon"
                className="mr-1 size-6"
                onClick={() => setServings(servings + 1)}
              >
                <Plus className="size-3" />
              </Button>
              <span className="text-sm text-muted-foreground">servings</span>
            </div>
          </div>
        </DialogHeader>

        <ScrollArea className="recipe-dialog-scrollable min-h-0 w-full flex-1 overflow-y-auto pr-4">
          <div className="grid gap-4 pb-4">
            <div>
              <h3 className="mb-2 text-lg font-semibold">Ingredients</h3>

              <ul className="ml-4 list-disc space-y-2">
                {recipe.ingredients.map((ingredient: any, index: number) => (
                  <IngredientItem
                    key={`${ingredient.foodId}-${index}`}
                    ingredient={ingredient}
                    servings={servings}
                    recipeYield={recipe.yield}
                  />
                ))}
              </ul>
            </div>

            <div className="mb-2 flex flex-col gap-4">
              <h3 className="text-xl font-semibold">Nutrition (per serving)</h3>
              <div className="xs:grid-cols-2 grid grid-cols-1 gap-2 sm:grid-cols-3">
                {Object.entries(recipe.totalNutrients)
                  .filter(([_, value]: [string, any]) => value.quantity > 0)
                  .map(([key, value]: [string, any]) => (
                    <div
                      key={key}
                      className="flex items-center justify-between rounded-lg border p-2"
                    >
                      <div className="text-sm font-medium">{value.label}</div>
                      <div className="text-sm text-muted-foreground">
                        {Math.round(value.quantity / (recipe.yield || 1))}
                        {value.unit}
                      </div>
                    </div>
                  ))}
              </div>
            </div>

            {recipe.healthLabels?.length > 0 && (
              <div>
                <h3 className="mb-2 text-lg font-semibold">Health Labels</h3>
                <div className="flex flex-wrap gap-1">
                  {recipe.healthLabels.map((label: string) => (
                    <Badge key={label} variant="outline">
                      {label}
                    </Badge>
                  ))}
                </div>
              </div>
            )}

            {recipe.instructions && (
              <div>
                <h3 className="mb-2 text-lg font-semibold">Instructions</h3>
                <ol className="ml-4 list-decimal space-y-2">
                  {recipe.instructions.map((step: string, index: number) => (
                    <li key={index}>{step}</li>
                  ))}
                </ol>
              </div>
            )}
          </div>
        </ScrollArea>
      </DialogContent>
    </Dialog>
  )
}

// Separate component to handle ingredient text processing
const IngredientItem = ({
  ingredient,
  servings,
  recipeYield,
}: {
  ingredient: any
  servings: number
  recipeYield: number
}) => {
  const processedText = useMemo(() => {
    const text: string | undefined = ingredient.text
    if (!text) return text

    // Scale only the leading quantity and leave the rest of the string exactly as
    // Edamam wrote it. The previous version rewrote every number in the line,
    // which turned '(3 1/2.1 1/4 ounces each)' into nonsense.
    const match = text.match(/^(\d+\s+\d+\/\d+|\d+\/\d+|\d+(?:\.\d+)?|[¼½¾⅓⅔⅛⅜⅝⅞])/)
    if (!match) return text

    const originalQuantity = parseFraction(match[1])
    if (!originalQuantity) return text

    const scaledQuantity = (originalQuantity * servings) / (recipeYield || 1)
    const displayQuantity = formatFraction(Math.round(scaledQuantity * 8) / 8)

    return (
      <>
        <span className="font-medium">{displayQuantity}</span>
        {text.slice(match[0].length)}
      </>
    )
  }, [ingredient.text, servings, recipeYield])

  return <li>{processedText}</li>
}

export default RecipeDetailsDialog
