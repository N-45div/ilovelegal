// Adapter: United States Code annual editions on GovInfo (public domain).
// One page per section per edition; the statute is marked by <!-- field-start:statute --> comments.

export type Section = [subtitle: string, path: string, title: string];

export function urls(edition: number, s: Section, withoutSubtitle: number[] = []): string[] {
  const base = `https://www.govinfo.gov/content/pkg/USCODE-${edition}-title26/html/USCODE-${edition}-title26-`;
  // Some editions name pages with the subtitle, some without (see kb notes): try the known form first.
  const both = [`${base}subtitle${s[0]}-${s[1]}.htm`, `${base}${s[1]}.htm`];
  return withoutSubtitle.includes(edition) ? both.reverse() : both;
}

const ENT: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", sect: "§", mdash: "—", ndash: "–", para: "¶", rsquo: "’", lsquo: "‘", rdquo: "”", ldquo: "“" };
const decode = (s: string) =>
  s.replace(/&(#x?[0-9a-f]+|[a-z]+);/gi, (m, e: string) => {
    if (e[0] === "#") return String.fromCodePoint(e[1] === "x" || e[1] === "X" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10));
    return ENT[e.toLowerCase()] ?? m;
  });

function toText(html: string): string {
  return decode(
    html
      .replace(/<!--[\s\S]*?-->/g, "")
      .replace(/<(br|\/p|\/h[1-6]|\/div|\/li|\/tr)[^>]*>/gi, "\n")
      .replace(/<[^>]+>/g, ""),
  )
    .split("\n")
    .map((l) => l.replace(/\s+/g, " ").trim())
    .filter(Boolean)
    .join("\n");
}

const field = (html: string, name: string) => {
  const re = new RegExp(`<!-- ?field-start:${name} ?-->([\\s\\S]*?)<!-- ?field-end:${name} ?-->`, "g");
  return [...html.matchAll(re)].map((m) => m[1]).join("\n");
};

/** Statute text (heading + body + source credit), or null if the page is not a section page. */
export function extract(html: string): string | null {
  const head = field(html, "head"), statute = field(html, "statute"), credit = field(html, "sourcecredit");
  if (!statute && !head) return null;
  return [toText(head), toText(statute), toText(credit)].filter(Boolean).join("\n");
}

export type Fetched = { status: "ok" | "absent"; url: string; text: string };

/** Fetch one section of one edition. Missing pages mean the section did not exist then; network errors throw (the step retries). */
export async function fetchSection(edition: number, s: Section, withoutSubtitle: number[] = [], fetcher: typeof fetch = fetch): Promise<Fetched> {
  const tried = urls(edition, s, withoutSubtitle);
  for (const url of tried) {
    const res = await fetcher(url, { headers: { "User-Agent": "ilovelegal-agent (+https://ilovelegal.dev)" } });
    if (res.status === 404) continue;
    if (!res.ok) throw new Error(`GovInfo ${res.status} for ${url}`);
    const html = await res.text();
    if (html.slice(0, 4000).includes("Page Not Found")) continue;
    const text = extract(html);
    if (text) return { status: "ok", url, text };
  }
  return { status: "absent", url: tried[0], text: "" };
}
