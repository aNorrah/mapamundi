import type { APIRoute } from 'astro';
import { getCollection } from 'astro:content';

/** Published stories as JSON for the globe (built at compile time). */
export const GET: APIRoute = async () => {
  const entries = await getCollection('stories', s => s.data.status === 'published');
  const stories = entries.map(e => ({
    id: e.id,
    ...e.data,
    html: e.rendered?.html ?? '',
  }));
  return new Response(JSON.stringify(stories), { headers: { 'Content-Type': 'application/json' } });
};
