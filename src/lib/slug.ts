import { hash } from "node:crypto";

export const PAGE_SIZE = 10;

/** Extract the last segment of a content collection id (e.g. "2025/20250115" → "20250115"). */
export function getSlug(id: string): string {
  return id.split("/").pop() || id;
}

export function postPath(id: string): string {
  return `/posts/${getSlug(id)}/`;
}

export function tagSegment(tag: string): string {
  // Keep existing URLs and give other labels a single case-insensitive filesystem segment.
  return /^[a-z0-9_ -]{1,255}$/.test(tag) ? tag : "~" + hash("sha256", tag);
}

export function tagPath(tag: string): string {
  return `/posts/${encodeURIComponent(tagSegment(tag))}/1/`;
}
