import { Card } from "@/components/ui/card";
import { TextLink } from "@/components/ui/text-link";
import { LAST_UPDATED, SECTIONS } from "@/content/privacy/notice";
import type { Block, Inline } from "@/content/privacy/notice";

const longDate = new Intl.DateTimeFormat("en-GB", {
  day: "numeric",
  month: "long",
  year: "numeric",
  timeZone: "UTC",
});

export function lastUpdated(): string {
  return longDate.format(new Date(`${LAST_UPDATED}T00:00:00Z`));
}

function Text({ parts }: { parts: Inline[] }) {
  return parts.map((part, index) => {
    if (typeof part === "string") return part;
    if ("placeholder" in part) {
      // Marked, so an unfilled one can't pass for the real thing.
      return (
        <mark key={index} className="rounded-chip bg-warning/16 px-1 font-semibold text-warning">
          [{part.placeholder}]
        </mark>
      );
    }
    return (
      <TextLink key={index} href={part.href}>
        {part.text}
      </TextLink>
    );
  });
}

function NoticeBlock({ block }: { block: Block }) {
  switch (block.kind) {
    case "paragraph":
      return (
        <p className="text-body text-secondary">
          <Text parts={block.text} />
        </p>
      );
    case "list":
      return (
        <ul className="flex list-disc flex-col gap-2 pl-5 text-body text-secondary">
          {block.items.map((item, index) => (
            <li key={index}>
              <Text parts={item} />
            </li>
          ))}
        </ul>
      );
    case "table":
      return (
        <table className="w-full border-collapse text-left text-body">
          <caption className="sr-only">{block.caption}</caption>
          <thead>
            <tr className="border-b border-edge/6 text-meta font-semibold text-muted">
              {block.head.map((cell) => (
                <th key={cell} scope="col" className="py-2 pr-4 align-bottom">
                  {cell}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {block.rows.map(([what, kept]) => (
              <tr key={what} className="border-b border-edge/6 align-top last:border-b-0">
                <th scope="row" className="w-2/5 py-3 pr-4 font-semibold text-primary">
                  {what}
                </th>
                <td className="py-3 text-secondary">{kept}</td>
              </tr>
            ))}
          </tbody>
        </table>
      );
  }
}

/** The text is content/privacy/notice.ts, so the page and its tests read the same. */
export function PrivacyNotice() {
  return (
    <Card as="article" className="flex flex-col gap-8 p-6">
      {SECTIONS.map((section) => (
        <section key={section.id} aria-labelledby={`privacy-${section.id}`} className="flex flex-col gap-3">
          <h2 id={`privacy-${section.id}`} className="text-lead font-bold text-primary">
            {section.title}
          </h2>
          {section.blocks.map((block, index) => (
            <NoticeBlock key={index} block={block} />
          ))}
        </section>
      ))}
      <p className="text-meta text-muted">
        Last updated <time dateTime={LAST_UPDATED}>{lastUpdated()}</time>.
      </p>
    </Card>
  );
}
