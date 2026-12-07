import { defineCollection } from 'astro:content';
import { glob } from 'astro/loaders';
import { z } from 'astro/zod';

const localized = z.object({ en: z.string(), 'fa-AF': z.string().optional() });

const stories = defineCollection({
  loader: glob({ pattern: '**/*.md', base: './src/content/stories' }),
  schema: z
    .object({
      title: localized,
      sample: z.boolean().default(false), // placeholder content, shown with a "Sample" badge
      narrator: z.object({
        display_name: z.string(),
        anonymous: z.boolean(),
      }),
      location: z.object({
        area: z.enum(['ENG', 'AFG']),
        region: z.string().optional(),
        point: z.tuple([z.number(), z.number()]), // [lng, lat] – deliberately approximate
        precision: z.enum(['country', 'region', 'city']),
      }),
      language: z.string(),
      media: z
        .array(
          z.object({
            type: z.enum(['video', 'audio', 'text']),
            src: z.string().optional(),
            voice_altered: z.boolean().default(false),
          }),
        )
        .default([]),
      topics: z.array(z.string()).default([]),
      // The years the story is about (not when it was recorded); `to` left out = still ongoing.
      // Used by the timeline: a story shows while its period overlaps the selected years.
      period: z.object({ from: z.number().int(), to: z.number().int().optional() }).optional(),
      consent_ref: z.string().optional(), // ID only; consent records live outside this repo
      license: z.string().default('CC BY-NC-ND 4.0'),
      status: z.enum(['draft', 'review', 'published']),
      recorded: z.string().optional(),
    })
    .refine(s => !(s.narrator.anonymous && s.location.precision === 'city'), {
      message: 'Safety rule: anonymous narrators cannot have city-level locations. Use region or country.',
      path: ['location', 'precision'],
    })
    .refine(s => s.sample || s.status !== 'published' || !!s.consent_ref, {
      message: 'A published real story needs a consent_ref.',
      path: ['consent_ref'],
    }),
});

export const collections = { stories };
