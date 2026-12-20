/* eslint-disable react-hooks/exhaustive-deps */
import { useCallback, useEffect, useRef, useState } from 'react'
import { useRouter, useSearchParams } from 'next/navigation'
import { extractRecipeName } from '@/recipe/utils/helper'
import debounce from 'lodash/debounce'
// Import debounce from lodash
import { toast } from '@/recipe/lib/toast'

import { MAX_FAVORITES } from '@/recipe/utils/consts'
import { deleteFavorites, loadFavorites, putFavorites } from '@/recipe/utils/favorites'
import { getImagesBase64 } from '@/recipe/lib/images'
import { imageCache, imageKey } from '@/recipe/utils/indexedDB'

function normalizeList(value) {
  if (!value) return []
  if (Array.isArray(value)) return value.flatMap((item) => normalizeList(item))
  return String(value)
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean)
}

function parseRecipeSearchParams(params) {
  return {
    q: params?.get('q')?.trim() || '',
    health: params ? normalizeList(params.getAll('health')) : [],
    excluded: params ? normalizeList(params.getAll('excluded')) : [],
    mealType: params?.get('mealType')?.trim() || '',
  }
}

function makeSearchKey(q, health, excluded, mealType) {
  return JSON.stringify([
    (q || '').trim(),
    normalizeList(health),
    normalizeList(excluded),
    typeof mealType === 'string' ? mealType.trim() : '',
  ])
}

const useRecipeSearch = () => {
  const router = useRouter()
  const [loading, setLoading] = useState(false)
  const [loadingMore, setLoadingMore] = useState(false)
  const [searchResults, setSearchResults] = useState({
    hits: [],
    count: 0,
    nextPage: '',
  })
  const searchParams = useSearchParams()
  const [input, setInput] = useState(searchParams?.get('q') || '')
  const [lastInputSearched, setLastInputSearched] = useState(null)
  const [favorites, setFavorites] = useState({})
  const [hoveredRecipeIndex, setHoveredRecipeIndex] = useState(null)
  const [scrollProgress, setScrollProgress] = useState(0)
  const [currentCardIndex, setCurrentCardIndex] = useState(0)
  const [isMobile, setIsMobile] = useState(false)
  const [isFavoritesLoading, setIsFavoritesLoading] = useState(false)
  const pendingRemovals = useRef(new Set())
  const pendingAdditions = useRef(new Set())
  const activeSearchKeyRef = useRef(null)

  const [pendingRequests, setPendingRequests] = useState(new Set())

  const [showSuggestions, setShowSuggestions] = useState(false)

  const syncSearchUrl = useCallback(
    (qValue, health, excluded, mealType) => {
      const params = new URLSearchParams(window.location.search)
      const cleanQ = (qValue || '').trim()
      if (cleanQ) params.set('q', cleanQ)
      else params.delete('q')
      const healthList = normalizeList(health)
      if (healthList.length > 0) params.set('health', healthList.join(','))
      else params.delete('health')
      const excludedList = normalizeList(excluded)
      params.delete('excluded')
      excludedList.forEach((item) => params.append('excluded', item))
      const meal = typeof mealType === 'string' ? mealType.trim() : ''
      if (meal) params.set('mealType', meal)
      else params.delete('mealType')
      const query = params.toString()
      router.replace(query ? `?${query}` : '?', { scroll: false })
    },
    [router],
  )

  const searchRecipes = useCallback(
    async (e, q, selectedHealth, excludedIngredients, selectedMealType) => {
      const healthList = normalizeList(selectedHealth)
      const excludedList = normalizeList(excludedIngredients)
      const mealTypeValue =
        typeof selectedMealType === 'string' ? selectedMealType.trim() : ''
      if (q) activeSearchKeyRef.current = makeSearchKey(q, healthList, excludedList, mealTypeValue)
      if (setShowSuggestions) {
        setShowSuggestions(false)
      }
      setSearchResults({
        hits: [],
        count: 0,
        nextPage: '',
      })
      setLoading(true)
      if (q) {
        try {
          // Build the query URL with filters
          let queryUrl = `/api/search?q=${q}`
          if (healthList.length > 0) {
            queryUrl += `&health=${healthList.join(',')}`
          }
          excludedList.forEach((item) => {
            queryUrl += `&excluded=${encodeURIComponent(item)}`
          })
          if (mealTypeValue) {
            queryUrl += `&mealType=${mealTypeValue}`
          }
          const res = await fetch(queryUrl)

          const data = await res.json()
          if (data.success === false) {
            toast.error(data.message, { duration: 1000 })
            return
          }

          setSearchResults((prevSearchResults) => ({
            ...prevSearchResults,
            hits: data.data.hits,
            count: data.data.count,
            nextPage: data?.data?._links?.next?.href || '',
          }))
          setLastInputSearched(q)
          setLoading(false)

          // The default (rainbow) rim, not the green `success` one: a result count
          // is information, not a success state.
          toast(`Found ${data.data.count} recipes`, { duration: 1500 })

          return
        } catch (error) {
          setLoading(false)
          toast.error(error.message)
        } finally {
          setLoading(false)
          syncSearchUrl(q, healthList, excludedList, mealTypeValue)
        }
      }

      try {
        // Build the query URL with filters for the input case
        let queryUrl = `/api/search?q=${input}`
        if (healthList.length > 0) {
          queryUrl += `&health=${healthList.join(',')}`
        }
        excludedList.forEach((item) => {
          queryUrl += `&excluded=${encodeURIComponent(item)}`
        })
        if (mealTypeValue) {
          queryUrl += `&mealType=${mealTypeValue}`
        }

        const res = await fetch(queryUrl)
        const data = await res.json()
        if (data.success === false) {
          toast.error(data.message, { duration: 3000 })
          return
        } else {
          setSearchResults((prevSearchResults) => ({
            ...prevSearchResults,
            hits: data.data.hits,
            count: data.data.count,
            nextPage: data.data._links.next?.href || '',
          }))
          setLastInputSearched(input)
        }
      } catch (err) {
        console.log(err)
      } finally {
        setLoading(false)
        syncSearchUrl(input, healthList, excludedList, mealTypeValue)
      }
    },
    [input, syncSearchUrl],
  )

  // A shared /recipes?q=...&health=...&excluded=...&mealType=... link should
  // restore the filters and run the search, not just prefill the box.
  useEffect(() => {
    const parsed = parseRecipeSearchParams(searchParams)
    if (!parsed.q) return
    const key = makeSearchKey(parsed.q, parsed.health, parsed.excluded, parsed.mealType)
    if (activeSearchKeyRef.current === key) return
    activeSearchKeyRef.current = key
    setInput(parsed.q)
    void searchRecipes(null, parsed.q, parsed.health, parsed.excluded, parsed.mealType)
  }, [searchParams, searchRecipes])

  const debouncedAddItemsFirebase = debounce(async () => {
    if (pendingAdditions.current.size === 0) return

    const itemsToAdd = Array.from(pendingAdditions.current)
    pendingAdditions.current.clear()

    try {
      const response = await putFavorites(itemsToAdd)

      const failed = response.results.filter((result) => !result.success)
      if (failed.length > 0) {
        const failedLinks = new Set(failed.map((result) => result.link))
        setFavorites((prev) => {
          const updatedFavorites = { ...prev }
          failedLinks.forEach((link) => delete updatedFavorites[link])
          return updatedFavorites
        })
        toast.error(`Failed to add ${failed.length} favorites`)
      }
    } catch (error) {
      console.error('Batch addition failed:', error)
      toast.error('Failed to add some favorites')

      // Revert optimistic updates on complete failure
      setFavorites((prev) => {
        const newFavorites = { ...prev }
        itemsToAdd.forEach((item) => {
          delete newFavorites[item.link]
        })
        return newFavorites
      })
    }
  }, 800)

  const handleLoadNextPage = useCallback(async () => {
    const { nextPage } = searchResults
    if (nextPage) {
      setLoadingMore(true)
      try {
        // nextPage is a full URL: it must be encoded or the fetch truncates it at the
        // first `&`.
        const response = await fetch(`/api/search?nextPage=${encodeURIComponent(nextPage)}`)
        const payload = await response.json()
        if (payload.success === false) {
          toast.error(payload.message)
          return
        }

        setSearchResults((prevSearchResults) => {
          const page = payload.data ?? {}
          const newHits = Array.isArray(page.hits) ? page.hits : []

          return {
            ...prevSearchResults,
            hits: [...prevSearchResults.hits, ...newHits],
            count: page.count || prevSearchResults.count,
            nextPage: page._links?.next?.href || '',
          }
        })
        setLoadingMore(false)
      } catch (error) {
        toast.error(error.message)
        setLoadingMore(false)
      }
    }
  }, [searchResults])

  useEffect(() => {
    const checkIsMobile = () => {
      const isMobileDevice = /Mobi|Android/i.test(navigator.userAgent)
      setIsMobile(isMobileDevice)
    }

    checkIsMobile()

    window.addEventListener('resize', checkIsMobile)

    return () => window.removeEventListener('resize', checkIsMobile)
  }, [])

  useEffect(() => {
    setIsFavoritesLoading(true)
    loadFavorites()
      .then(setFavorites)
      .catch((error) => console.error('Error loading favorites:', error))
      .finally(() => setIsFavoritesLoading(false))
  }, [])

  useEffect(() => {
    const onScroll = () => {
      const scrollTop = document.documentElement.scrollTop
      const scrollHeight = document.documentElement.scrollHeight - window.innerHeight
      const progress = (scrollTop / scrollHeight) * 100
      setScrollProgress(progress)

      const totalCards = searchResults.hits.length
      const maxIndex = totalCards - 1
      const currentIndex = Math.min(Math.round((progress / 100) * maxIndex), maxIndex)
      setCurrentCardIndex(currentIndex + 1)
    }

    window.addEventListener('scroll', onScroll)

    return () => {
      window.removeEventListener('scroll', onScroll)
    }
  }, [searchResults])

  // Load the next page when the reader is *near* the bottom, not when they hit it:
  // 1200px of runway is roughly two screens of cards on a phone. An
  // IntersectionObserver on a card 8 rows up fired too late (the fetch only
  // started once everything was already visible) and had to be rebuilt on every
  // list change.
  useEffect(() => {
    if (!searchResults.nextPage) return

    const LOAD_AHEAD_PX = 1200

    const maybeLoadMore = () => {
      if (loadingMore) return
      const { scrollHeight } = document.documentElement
      const remaining = scrollHeight - window.scrollY - window.innerHeight
      if (remaining < LOAD_AHEAD_PX) handleLoadNextPage()
    }

    window.addEventListener('scroll', maybeLoadMore, { passive: true })
    window.addEventListener('resize', maybeLoadMore)
    // A short first page can already be within the runway without any scrolling.
    maybeLoadMore()

    return () => {
      window.removeEventListener('scroll', maybeLoadMore)
      window.removeEventListener('resize', maybeLoadMore)
    }
  }, [searchResults.nextPage, handleLoadNextPage, loadingMore])

  const handleStarIconHover = (index) => () => {
    setHoveredRecipeIndex(index) // Update hover state on enter/leave
  }

  const debouncedRemoveItemsFirebase = useCallback(
    debounce(async () => {
      if (pendingRemovals.current.size === 0) return

      const itemsToRemove = Array.from(pendingRemovals.current) // Convert Set to Array
      pendingRemovals.current.clear() // Clear the Set for future removals

      try {
        await deleteFavorites(itemsToRemove)
      } catch (error) {
        console.error('Batch removal failed:', error)
        toast.error(`Failed to remove ${itemsToRemove.length} favorites`)
      }
    }, 800),
    [],
  )

  const removeFromFavorites = async (link) => {
    // If this exact removal request is already pending, don't duplicate it
    if (pendingRequests.has(link)) return

    pendingRemovals.current.add(link)

    // Optimistically update the favorites state immediately
    setFavorites((prev) => {
      const updatedFavorites = { ...prev }
      delete updatedFavorites[link] // Remove the item from the new favorites state
      return updatedFavorites
    })

    try {
      // Add this request to pending set
      setPendingRequests((prev) => new Set(prev).add(link))

      // Trigger the debounced removal
      debouncedRemoveItemsFirebase(userEmail)
    } catch (error) {
      console.error('Error removing from favorites:', error)
      // Optionally, you can revert the state here if needed
      toast.error(error.message)
    } finally {
      // Remove this request from pending set
      setPendingRequests((prev) => {
        const newSet = new Set(prev)
        newSet.delete(link)
        return newSet
      })
    }
  }

  const handleStarIconClick = (index) => (e) => {
    e.preventDefault()

    const recipe = searchResults.hits[index].recipe
    const recipeLink = recipe.shareAs
    const recipeName = extractRecipeName(recipe.shareAs)
    const recipeImage = recipe.image
    const isFavorited = favorites[recipeLink] !== undefined

    // Check MAX_FAVORITES limit before adding
    if (!isFavorited && Object.keys(favorites).length >= MAX_FAVORITES) {
      toast.error(`Maximum of ${MAX_FAVORITES} favorites reached`)
      return
    }

    // Optimistically update UI immediately
    setFavorites((prev) => {
      const updatedFavorites = { ...prev }
      if (isFavorited) {
        delete updatedFavorites[recipeLink]
      } else {
        updatedFavorites[recipeLink] = {
          name: recipeName,
          link: recipeLink,
          url: recipeImage,
        }
      }
      return updatedFavorites
    })

    if (isFavorited) {
      pendingRemovals.current.add(recipeLink)
      debouncedRemoveItemsFirebase()
    } else {
      // Add to favorites queue
      pendingAdditions.current.add({
        name: recipeName,
        link: recipeLink,
        url: recipeImage,
      })

      // Trigger debounced batch upload
      debouncedAddItemsFirebase()

      // Keep the picture with the favourite. Edamam's image URL is a signed S3
      // link that expires within the hour (and the unsigned path 403s), so the
      // bytes have to be on the device while the URL still works — otherwise the
      // favourite's thumbnail and the PDF image are dead a day later.
      if (recipeImage) {
        void getImagesBase64([recipeImage]).then((images) => {
          const dataUrl = images[recipeImage]
          if (dataUrl) void imageCache.set(imageKey(recipeImage), dataUrl)
        })
      }
    }
  }

  return {
    handleStarIconHover,
    loading,
    setLoading,
    loadingMore,
    searchResults,
    input,
    setInput,
    favorites,
    setFavorites,
    searchRecipes,
    hoveredRecipeIndex,
    handleStarIconClick,
    removeFromFavorites,
    scrollProgress,
    currentCardIndex,
    isMobile,
    setSearchResults,
    lastInputSearched,
    isFavoritesLoading,
    setIsFavoritesLoading,
    showSuggestions,
    setShowSuggestions,
  }
}

export default useRecipeSearch
