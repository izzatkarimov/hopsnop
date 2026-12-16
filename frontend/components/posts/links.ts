export function postHref(postId: string): string {
  return `/posts/${encodeURIComponent(postId)}`;
}

export function profileHref(username: string): string {
  return `/users/${encodeURIComponent(username)}`;
}

export function postUrl(postId: string): string {
  return new URL(postHref(postId), window.location.origin).href;
}

export function profileUrl(username: string): string {
  return new URL(profileHref(username), window.location.origin).href;
}

export async function copyToClipboard(text: string): Promise<boolean> {
  try {
    if (typeof navigator.clipboard?.writeText !== "function") return false;
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}

export type ShareResult = "shared" | "copied" | "cancelled" | "failed";

export async function sharePost(postId: string, authorName: string): Promise<ShareResult> {
  const url = postUrl(postId);
  if (typeof navigator.share === "function") {
    try {
      await navigator.share({ title: `Post by ${authorName} on Hopsnop`, url });
      return "shared";
    } catch (error) {
      if (error instanceof DOMException && error.name === "AbortError") return "cancelled";
    }
  }
  return (await copyToClipboard(url)) ? "copied" : "failed";
}
