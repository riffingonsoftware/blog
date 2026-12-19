import fs from "node:fs";
import { expect, test } from "@playwright/test";
import sharp from "sharp";

// Unreferenced images leak drafts: dist/og/ is public even when no page links to it.
test("ships exactly the social images that pages reference, in the advertised format", async () => {
  const pages = fs.globSync("dist/**/*.html");
  const referenced = new Set(
    pages.flatMap((page) =>
      [...fs.readFileSync(page, "utf8").matchAll(/https:\/\/riffingonsoftware\.com\/og\/([^"\s>]+)/g)].map(([, name]) =>
        decodeURIComponent(name),
      ),
    ),
  );

  expect(fs.readdirSync("dist/og").sort()).toEqual([...referenced].sort());
  for (const name of referenced) {
    const file = `dist/og/${name}`;
    expect(fs.statSync(file).size, file).toBeLessThanOrEqual(5_000_000);
    expect(await sharp(file).metadata(), file).toMatchObject({ format: "jpeg", width: 1200, height: 627 });
  }
});
