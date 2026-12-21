import { globSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { defineCollection, type SchemaContext } from "astro:content";
import { glob, type Loader } from "astro/loaders";
import { parseFrontmatter } from "astro/markdown";
import { z } from "astro/zod";
import { getSlug, PAGE_SIZE } from "../../lib/slug";

const postDate = z
  .string()
  .regex(/^\d{4}([.-])\d{2}\1\d{2}$/, "Expected YYYY.MM.DD or YYYY-MM-DD")
  .transform((date) => date.replaceAll(".", "-"))
  .pipe(z.iso.date())
  .transform((date) => new Date(date));

const postSchema = ({ image }: SchemaContext) =>
  z
    .object({
      author: z.string().optional(),
      description: z.string(),
      draft: z.boolean().optional(),
      heroImage: image().optional(),
      heroImageAlt: z.string().optional(),
      pubDate: postDate,
      tags: z.array(z.string()),
      title: z.string(),
      updatedDate: postDate.optional(),
      canonicalUrl: z.url().optional(),
    })
    .superRefine((data, ctx) => {
      if (data.heroImage && (!data.heroImageAlt || data.heroImageAlt.trim().length === 0)) {
        ctx.addIssue({
          code: "custom",
          message: "heroImageAlt is required when heroImage is set",
          path: ["heroImageAlt"],
        });
      }
    });

const base = "src/content/posts";
const pattern = "**/[^_]*.md";
const markdown = glob({ base, pattern: import.meta.env.DEV ? pattern : [pattern, "!drafts/**"] });

const loader: Loader = {
  name: "posts",
  async load(context) {
    // A production sync must not retain entries from dev or an emptied collection.
    if (!import.meta.env.DEV) context.store.clear();
    await markdown.load({
      ...context,
      parseData(entry) {
        // Read bare ISO dates as dotted strings before YAML can roll February 29 into March.
        const dates = ["pubDate", "updatedDate"].filter((key) => entry.data[key] instanceof Date);
        if (dates.length && entry.filePath) {
          const source = readFileSync(entry.filePath, "utf8");
          const { frontmatter } = parseFrontmatter(source.replaceAll(/\b(\d{4})-(\d{2})-(\d{2})\b/g, "$1.$2.$3"));
          for (const key of dates) entry.data = { ...entry.data, [key]: frontmatter[key] };
        }
        return context.parseData(entry);
      },
    });
    if (import.meta.env.DEV) return;

    const posts = context.store.values();
    const loaded = new Set(posts.map((post) => post.filePath));
    for (const file of globSync("**/[^_]*.{md,mdx}", {
      cwd: new URL(base, context.config.root),
      exclude: ["drafts/**"],
    })) {
      if (file.endsWith(".mdx")) throw new Error(`Unsupported MDX post: ${file}. Use Markdown instead.`);
      if (!loaded.has(`${base}/${file}`)) throw new Error(`Missing post: ${file}. Check for duplicate collection IDs.`);
    }

    const owners = new Map([["default", "the default social image"]]);
    const images = posts.map(({ id, filePath, data }) => {
      if (data.draft === true) throw new Error(`Move draft ${filePath} into ${base}/drafts/ before publishing.`);
      const slug = getSlug(id);
      if (!/^[\p{L}\p{N}\p{M}_-]+$/u.test(slug)) throw new Error(`Invalid post slug in ${filePath}: ${slug}`);
      const output = slug.normalize("NFC").toUpperCase().toLowerCase();
      const owner = owners.get(output);
      if (owner) throw new Error(`Conflicting slug "${slug}" for ${owner} and ${filePath}`);
      owners.set(output, filePath ?? id);
      const { title, description, tags, heroImage } = data;
      return { slug, filePath, title, description, tags, heroImage };
    });
    for (let page = 2; page <= Math.ceil(images.length / PAGE_SIZE); page++) {
      const owner = owners.get(String(page));
      if (owner) throw new Error(`${owner} conflicts with archive page /posts/${page}/`);
    }
    const cache = new URL(".astro/", context.config.root);
    mkdirSync(cache, { recursive: true });
    writeFileSync(new URL("social-images.json", cache), JSON.stringify(images));
  },
};

const postCollection = defineCollection({
  loader,
  schema: postSchema,
});

export const collections = {
  posts: postCollection,
};
