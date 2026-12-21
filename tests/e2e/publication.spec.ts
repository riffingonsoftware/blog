import { expect, test as base } from "@playwright/test";
import { preview } from "astro";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import sharp from "sharp";

const labels = ["ai", "AI", "C#", "~4323", "dev/ops", "中".repeat(43), "two words"];
const article = `---
title: Example
description: "Use </script> here"
pubDate: 2024.02.29
"updatedDate": 2024-03-01
tags:
${labels.map((label) => `  - ${label}`).join("\n")}
---
\`\`\`js
const data = [${"1, ".repeat(70)}];
\`\`\`
`;

const test = base.extend<{ site: ReturnType<typeof fixture> }>({
  site: async ({}, use) => {
    // Astro resolves imported components relative to the site when the dependency and site share only the filesystem root.
    const dir = fs.mkdtempSync(path.resolve("..", ".blog-test-"));
    try {
      await use(fixture(dir));
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  },
});

function fixture(dir: string) {
  for (const file of [
    "package.json",
    "astro.config.mjs",
    "tsconfig.json",
    "scripts/generate-og.mjs",
    "src/content.config.ts",
    "src/config.ts",
    "src/components",
    "src/layouts",
    "src/lib",
    "src/pages",
    "src/styles",
  ]) {
    fs.cpSync(file, path.join(dir, file), { recursive: true });
  }
  const posts = path.join(dir, "src/content/posts");
  fs.mkdirSync(path.join(posts, "2024"), { recursive: true });
  fs.copyFileSync("src/content/posts/config.ts", path.join(posts, "config.ts"));
  fs.mkdirSync(path.join(dir, "src/images"));
  fs.copyFileSync("src/images/profile.png", path.join(dir, "src/images/profile.png"));
  fs.mkdirSync(path.join(dir, "node_modules"));
  for (const dep of ["astro", "sharp", "tailwindcss", "@tailwindcss"]) {
    fs.symlinkSync(path.resolve("node_modules", dep), path.join(dir, "node_modules", dep), "dir");
  }
  for (let i = 0; i < 11; i++) fs.writeFileSync(path.join(posts, "2024", `post${i}.md`), article);
  const astro = (command: string) =>
    execFileSync(path.resolve("node_modules/.bin/astro"), [command], { cwd: dir, stdio: "pipe" });
  return { dir, posts, astro };
}

test("publishes only visible images and keeps tagged articles readable on mobile", async ({ page, site }) => {
  const { dir, posts, astro } = site;
  const dist = path.join(dir, "dist");
  const image = path.join(dist, "og/post0.jpg");
  astro("build");
  const original = fs.readFileSync(image);
  const drafts = path.join(posts, "drafts");
  fs.mkdirSync(drafts);
  const hero = await sharp({ create: { width: 13, height: 17, channels: 3, background: "red" } })
    .png()
    .toBuffer();
  fs.writeFileSync(path.join(drafts, "hero.png"), hero);
  const marker = "EXCLUDED_DRAFT_MARKER";
  fs.writeFileSync(
    path.join(drafts, "post0.md"),
    article
      .replace("Example", "Private")
      .replace("  - two words", "  - two words\ndraft: true\nheroImage: ./hero.png\nheroImageAlt: Private") +
      `\n<span class="before:content-['${marker}']"></span>`,
  );
  astro("build");
  expect(fs.readFileSync(image).equals(original)).toBe(true);
  for (const file of fs.globSync("**/*", { cwd: dist, withFileTypes: true })) {
    if (!file.isFile()) continue;
    const bytes = fs.readFileSync(path.join(file.parentPath, file.name));
    expect(bytes.includes(hero) || bytes.includes(marker), file.name).toBe(false);
  }

  const server = await preview({ root: dir, server: { host: "127.0.0.1", port: 0 }, logLevel: "error" });
  try {
    const origin = `http://127.0.0.1:${server.port}`;
    await page.route("https://giscus.app/**", (route) => route.abort());
    await page.setViewportSize({ width: 390, height: 844 });
    const rss = await page.request.get(origin + "/rss.xml");
    const ids = [...(await rss.text()).matchAll(/<guid[^>]*>([^<]+)<\/guid>/g)].map((match) => match[1]);
    expect(new Set(ids).size).toBe(11);
    await page.goto(origin + "/posts/");
    await page.getByText("Older posts →").click();
    await expect(page.locator(".card")).toHaveCount(1);
    await page.goto(origin + "/posts/post0/");
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
    expect(await page.locator("pre").evaluate((pre) => pre.scrollWidth > pre.clientWidth)).toBe(true);
    const json = await page.locator('script[type="application/ld+json"]').innerText();
    expect(JSON.parse(json)).toMatchObject({
      description: "Use </script> here",
      datePublished: "2024-02-29T00:00:00.000Z",
      dateModified: "2024-03-01T00:00:00.000Z",
    });
    await expect(page.locator("body")).not.toContainText("datePublished");
    for (const label of labels) {
      await page.getByRole("link", { name: label, exact: true }).click();
      await expect(page).toHaveTitle(`Posts tagged ${label}`);
      await page.getByText("Older posts →").click();
      await expect(page).toHaveTitle(`Posts tagged ${label}`);
      await expect(page.locator(".card")).toHaveCount(1);
      await page.goto(origin + "/posts/post0/");
    }
  } finally {
    await server.stop();
  }
});

test("rejects misplaced drafts, unsupported formats, collisions and invalid dates", ({ site }) => {
  const { posts, astro } = site;
  fs.writeFileSync(path.join(posts, "sigma.md"), article.replace("title:", "slug: σ\ntitle:"));
  for (const [name, source, reason] of [
    ["final.md", article.replace("title:", "slug: ς\ntitle:"), /Conflicting slug/],
    ["flag.md", article.replace("title:", "draft: true\ntitle:"), /drafts\//],
    ["other.mdx", article, /MDX/],
    ["post0.md", article, /Conflicting slug/],
    ["case.md", article.replace("title:", "slug: POST0\ntitle:"), /Conflicting slug/],
    ["2.md", article, /archive page/],
    ["default.md", article, /default social image/],
    ["date.md", article.replace("2024.02.29", ""), /pubDate/],
    ["date.md", article.replace("2024.02.29", "2025.02.29"), /pubDate/],
    [
      "date.md",
      "---\ntitle: Test\ndescription: |\n  pubDate: 2025-03-01\npubDate: 2025-02-29\ntags: []\n---\n",
      /pubDate/,
    ],
    ["date.md", article.replace("2024.02.29", "2024-01.02"), /pubDate/],
    ["date.md", article.replace("2024-03-01", "2024.04.31"), /updatedDate/],
  ] as const) {
    const file = path.join(posts, name);
    fs.writeFileSync(file, source);
    expect(() => astro("sync"), name).toThrow(reason);
    fs.unlinkSync(file);
  }
});
