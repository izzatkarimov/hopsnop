type PolicyOptions = {
  nonce: string;
  apiUrl: string | undefined;
  development: boolean;
};

export function contentSecurityPolicy({
  nonce,
  apiUrl,
  development,
}: PolicyOptions): string {
  const api = originOf(apiUrl);
  const local = api === null || api.startsWith("http:");

  const directives: [string, ...string[]][] = [
    ["default-src", "'self'"],
    [
      "script-src",
      "'self'",
      `'nonce-${nonce}'`,
      "'strict-dynamic'",
      // React needs eval in development to rebuild server error stacks.
      ...(development ? ["'unsafe-eval'"] : []),
    ],
    // `next dev` injects styles from scripts without a nonce.
    ["style-src", "'self'", development ? "'unsafe-inline'" : `'nonce-${nonce}'`],
    ["img-src", "'self'", "data:", "blob:", ...(api ? [api] : [])],
    ["font-src", "'self'"],
    ["connect-src", "'self'", ...(api ? [api] : [])],
    ["object-src", "'none'"],
    ["base-uri", "'none'"],
    ["form-action", "'self'"],
    ["frame-ancestors", "'none'"],
  ];
  if (!local) {
    // Locally it would break the API, which is plain HTTP there.
    directives.push(["upgrade-insecure-requests"]);
  }
  return directives.map((parts) => parts.join(" ")).join("; ");
}

export function generateNonce(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  return btoa(String.fromCharCode(...bytes));
}

export const staticSecurityHeaders: { key: string; value: string }[] = [
  { key: "X-Content-Type-Options", value: "nosniff" },
  // Reset and verify links carry tokens, and the CSRF check reads Origin instead.
  { key: "Referrer-Policy", value: "no-referrer" },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "Cross-Origin-Opener-Policy", value: "same-origin" },
  {
    key: "Permissions-Policy",
    value: "camera=(), microphone=(), geolocation=(), payment=(), usb=()",
  },
];

function originOf(url: string | undefined): string | null {
  if (!url) return null;
  try {
    const { origin, protocol } = new URL(url);
    return protocol === "http:" || protocol === "https:" ? origin : null;
  } catch {
    return null;
  }
}
