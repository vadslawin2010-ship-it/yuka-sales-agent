import { config } from "../config.js";
import type { VideoSpec } from "../pricing/quote.js";

export interface Trend {
  slug: string;
  title: string;
  teaser: string;
  priceRub: number; // base price, cheapest option
  durationS: number;
  photos: { id: string; label: string; hint: string }[];
  categories: string[];
  exampleUrl: string | null;
}

export interface VideoJob {
  id: string;
  status: "queued" | "generating" | "done" | "failed";
  videoUrl?: string;
  error?: string;
}

/** What Yuka needs from a shop. Rilka is the first implementation. */
export interface ShopBackend {
  listTrends(): Promise<Trend[]>;
  startVideo(input: { orderId: string; paymentId: string; trend?: string; spec?: VideoSpec; photoPaths: string[] }): Promise<VideoJob>;
  videoStatus(jobId: string): Promise<VideoJob>;
}

type RilkaTemplate = {
  slug: string;
  title: string;
  teaser?: string;
  description: string;
  price_rub: number;
  price_from_rub?: number;
  duration_s: number;
  inputs: { id: string; label: string; hint: string }[];
  status: string;
  categories?: string[];
  has_example?: boolean;
};

let cache: { at: number; trends: Trend[] } | null = null;

export async function fetchRilkaTrends(): Promise<Trend[]> {
  if (cache && Date.now() - cache.at < 10 * 60_000) return cache.trends;
  const res = await fetch(`${config.RILKA_BASE_URL}/api/templates`, { signal: AbortSignal.timeout(10_000) });
  if (!res.ok) throw new Error(`Рилка /api/templates: ${res.status}`);
  const list = (await res.json()) as RilkaTemplate[];
  const trends = list
    .filter((t) => t.status === "live")
    .map<Trend>((t) => ({
      slug: t.slug,
      title: t.title,
      teaser: t.teaser ?? t.description,
      priceRub: t.price_from_rub ?? t.price_rub,
      durationS: t.duration_s,
      photos: t.inputs,
      categories: t.categories ?? [],
      exampleUrl: t.has_example ? `${config.RILKA_BASE_URL}/api/templates/${t.slug}/example` : null,
    }));
  cache = { at: Date.now(), trends };
  return trends;
}

/**
 * Fake video provider for development: pretends to generate and after ~10 s returns
 * an existing example video of a Rilka trend. No money, no waiting.
 */
export class FakeVideoBackend implements ShopBackend {
  private jobs = new Map<string, { startedAt: number; videoUrl: string }>();

  listTrends() {
    return fetchRilkaTrends();
  }

  async startVideo(input: { orderId: string; trend?: string }): Promise<VideoJob> {
    const trends = await fetchRilkaTrends();
    const t = trends.find((x) => x.slug === input.trend) ?? trends.find((x) => x.exampleUrl);
    const id = `fake-${input.orderId}`;
    this.jobs.set(id, { startedAt: Date.now(), videoUrl: t?.exampleUrl ?? `${config.RILKA_BASE_URL}` });
    return { id, status: "queued" };
  }

  async videoStatus(jobId: string): Promise<VideoJob> {
    const j = this.jobs.get(jobId);
    if (!j) return { id: jobId, status: "failed", error: "job not found" };
    const age = Date.now() - j.startedAt;
    if (age < 3_000) return { id: jobId, status: "queued" };
    if (age < 10_000) return { id: jobId, status: "generating" };
    return { id: jobId, status: "done", videoUrl: j.videoUrl };
  }
}

export function makeShopBackend(): ShopBackend {
  // RilkaBackend (real orders via Rilka service endpoints) is added once those endpoints exist.
  return new FakeVideoBackend();
}
