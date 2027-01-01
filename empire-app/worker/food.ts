import type { Product } from '../src/data/types'

const num = (x: unknown) => (Number.isFinite(Number(x)) && x !== '' && x !== null && x !== undefined ? Number(x) : undefined)
const r1 = (x: number) => Math.round(x * 10) / 10

/** Turns an Open Food Facts entry into numbers per 100 g. Null when it has no usable calories. */
export function toProduct(code: string, p: any): Product | null {
  const n = p?.nutriments ?? {}
  const kj = num(n['energy-kj_100g']) ?? num(n['energy_100g'])
  const kcal = num(n['energy-kcal_100g']) ?? (kj === undefined ? undefined : kj / 4.184)
  const name = String(p?.product_name || p?.product_name_en || p?.generic_name || '').trim().slice(0, 80)
  if (!name || kcal === undefined || kcal < 0 || kcal > 950) return null
  const g = (k: string) => r1(Math.min(100, Math.max(0, num(n[`${k}_100g`]) ?? 0)))
  const serving = num(p.serving_quantity)
  return {
    code,
    name,
    ...(p.brands ? { brand: String(p.brands).split(',')[0].trim().slice(0, 40) } : {}),
    per100: { kcal: r1(kcal), protein: g('proteins'), carbs: g('carbohydrates'), fat: g('fat'), sugar: g('sugars') },
    ...(serving && serving > 0 && serving < 2000 ? { serving: r1(serving), servingText: String(p.serving_size ?? '').slice(0, 40) || undefined } : {}),
  }
}

export async function lookUp(code: string): Promise<Product | null | 'down'> {
  const url = `https://world.openfoodfacts.org/api/v2/product/${code}.json?fields=product_name,product_name_en,generic_name,brands,serving_size,serving_quantity,nutriments`
  try {
    const r = await fetch(url, { headers: { 'user-agent': 'EmpireFoodLog/1.0' }, signal: AbortSignal.timeout(8000), cf: { cacheTtl: 86_400, cacheEverything: true } } as RequestInit)
    if (r.status === 404) return null
    if (!r.ok) return 'down'
    return toProduct(code, ((await r.json()) as any).product)
  } catch {
    return 'down'
  }
}
