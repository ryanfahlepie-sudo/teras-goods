// The sample store's data. Everything here is made up. Prices are in rupiah and weights in grams.

export const CATEGORIES = ['mugs', 'coffee', 'brewing'] as const;
export type Category = (typeof CATEGORIES)[number];

export interface Product {
  id: string;
  name: string;
  category: Category;
  price: number;
  weightG: number;
  stock: number;
  art: 'mug' | 'box' | 'bag' | 'cone' | 'filter' | 'grinder';
  color: string;
}

export const PRODUCTS: readonly Product[] = [
  { id: 'enamel-mug', name: 'Enamel mug, 350 ml', category: 'mugs', price: 65_000, weightG: 300, stock: 24, art: 'mug', color: '#dfe6e4' },
  { id: 'stoneware-mug', name: 'Stoneware mug, 300 ml', category: 'mugs', price: 89_000, weightG: 450, stock: 8, art: 'mug', color: '#e8dfd2' },
  { id: 'mug-gift-box', name: 'Gift box, two mugs', category: 'mugs', price: 185_000, weightG: 1_100, stock: 5, art: 'box', color: '#ead9d3' },
  { id: 'gayo-beans', name: 'Gayo coffee beans, 250 g', category: 'coffee', price: 95_000, weightG: 300, stock: 30, art: 'bag', color: '#dcd8cf' },
  { id: 'toraja-beans', name: 'Toraja coffee beans, 250 g', category: 'coffee', price: 110_000, weightG: 300, stock: 0, art: 'bag', color: '#e2dccb' },
  { id: 'dripper', name: 'Pour over dripper', category: 'brewing', price: 120_000, weightG: 400, stock: 12, art: 'cone', color: '#dbe2e8' },
  { id: 'filters', name: 'Paper filters, pack of 100', category: 'brewing', price: 35_000, weightG: 200, stock: 40, art: 'filter', color: '#e9e6df' },
  { id: 'grinder', name: 'Hand grinder', category: 'brewing', price: 245_000, weightG: 800, stock: 6, art: 'grinder', color: '#d9dcd6' },
];

export const SHIPPING_PER_KG: ReadonlyMap<string, number> = new Map([
  ['Jakarta', 10_000], ['Bandung', 12_000], ['Yogyakarta', 18_000], ['Surabaya', 20_000],
  ['Denpasar', 28_000], ['Makassar', 38_000], ['Medan', 42_000], ['Jayapura', 95_000],
]);

const CITY_ALIASES = new Map([['jogja', 'Yogyakarta'], ['jogjakarta', 'Yogyakarta'], ['yogya', 'Yogyakarta']]);

export function findCity(name: string): string | undefined {
  const wanted = name.trim().toLowerCase();
  return CITY_ALIASES.get(wanted) ?? [...SHIPPING_PER_KG.keys()].find((city) => city.toLowerCase() === wanted);
}

export interface Search {
  query?: string;
  category?: Category;
  maxPrice?: number;
}

// Every word of the query must appear in the name or the category, and "mugs" finds "mug".
// A model can guess the wrong category for a product it names, so a category that leaves nothing is dropped.
export function searchProducts({ query = '', category, maxPrice = Infinity }: Search): Product[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean).map((word) => word.replace(/s$/, ''));
  const found = PRODUCTS.filter((product) => {
    const text = `${product.name} ${product.category}`.toLowerCase();
    return product.price <= maxPrice && words.every((word) => text.includes(word));
  });
  const inCategory = found.filter((product) => !category || product.category === category);
  return inCategory.length > 0 || words.length === 0 ? inCategory : found;
}
