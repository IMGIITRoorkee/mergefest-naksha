import { CATEGORIES, isCategory, type Category } from './categories.ts';

const STORAGE_KEY = 'naksha.category-filters.v1';

type CategoryFilterStorage = Pick<Storage, 'getItem' | 'setItem'>;

export interface CategoryFilters {
  /** Returns all currently enabled categories. */
  enabled(): Category[];

  /** Checks whether a category is enabled. */
  isEnabled(category: Category): boolean;

  /** Enables or disables a category. */
  setEnabled(category: Category, enabled: boolean): void;

  /** Reverses the enabled state of a category. */
  toggle(category: Category): void;

  /** Enables all categories and saves the preference. */
  showAll(): void;
}

/**
 * Category visibility preferences, saved in this browser.
 * Filtering continues to work even when localStorage is unavailable.
 */
export function openCategoryFilters(
  storage: () => CategoryFilterStorage = () => localStorage,
): CategoryFilters {
  const allCategories = Object.keys(CATEGORIES) as Category[];

  let enabledCategories = new Set<Category>(allCategories);

  // Restore previously saved preferences when possible.
  try {
    const saved = storage().getItem(STORAGE_KEY);

    if (saved !== null) {
      const parsed: unknown = JSON.parse(saved);

      if (Array.isArray(parsed)) {
        enabledCategories = new Set(
          parsed.filter((value): value is Category => isCategory(value)),
        );
      }
    }
  } catch {
    // Storage may be blocked or contain invalid data.
    // All categories remain enabled by default.
  }

  function save(): void {
    try {
      storage().setItem(STORAGE_KEY, JSON.stringify([...enabledCategories]));
    } catch {
      // Saving may fail, but filtering must continue to work.
    }
  }

  return {
    enabled() {
      return allCategories.filter((category) =>
        enabledCategories.has(category),
      );
    },

    isEnabled(category) {
      return enabledCategories.has(category);
    },

    setEnabled(category, enabled) {
      if (enabled) {
        enabledCategories.add(category);
      } else {
        enabledCategories.delete(category);
      }

      save();
    },

    toggle(category) {
      this.setEnabled(category, !this.isEnabled(category));
    },

    showAll() {
      enabledCategories = new Set(allCategories);
      save();
    },
  };
}
