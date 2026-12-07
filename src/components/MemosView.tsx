import { useMemo, useState } from "react";
import { Icon, InputGroup, NonIdealState, Tag } from "@blueprintjs/core";
import type { Startup } from "../types";
import { renderMarkdown, type Memo } from "../memos";

interface Props {
  memos: Memo[];
  startupsById: Map<string, Startup>;
  onOpenStartup: (id: string) => void;
  initialSlug?: string | null;
}

export function MemoArticle({ memo: m, startupsById, onOpenStartup }: { memo: Memo; startupsById: Map<string, Startup>; onOpenStartup?: (id: string) => void }) {
  return (
    <article className="memo-article">
      <div className="inspector-type"><Icon icon="document" size={12} /> MEMO · <span className="mono">{m.date}</span>{m.author && <> · {m.author}</>}</div>
      <h1>{m.title}</h1>
      {m.companies.length > 0 && (
        <div className="chips">
          {m.companies.map((id) => {
            const s = startupsById.get(id);
            return <Tag key={id} minimal interactive={Boolean(s && onOpenStartup)} intent="primary" icon="office"
              onClick={() => s && onOpenStartup?.(id)}>{s?.name ?? id}</Tag>;
          })}
        </div>
      )}
      <div className="memo-body" dangerouslySetInnerHTML={{ __html: renderMarkdown(m.body) }} />
    </article>
  );
}

export default function MemosView({ memos, startupsById, onOpenStartup, initialSlug }: Props) {
  const [q, setQ] = useState("");
  const [slug, setSlug] = useState<string | null>(initialSlug ?? memos[0]?.slug ?? null);
  const list = useMemo(() => {
    const s = q.trim().toLowerCase();
    return memos.filter((m) => !s || [m.title, m.body, m.author, ...m.companies.map((id) => startupsById.get(id)?.name ?? id)].some((x) => x.toLowerCase().includes(s)));
  }, [memos, q, startupsById]);
  const active = memos.find((m) => m.slug === slug) ?? list[0] ?? null;

  if (!memos.length) return <NonIdealState icon="document" title="No memos yet" description="Memos written in the admin appear here and on company profiles." />;
  return (
    <div className="memos-view">
      <div className="feed-filters memos-list">
        <div className="feed-pad"><InputGroup small leftIcon="search" placeholder="Search memos…" value={q} onChange={(e) => setQ(e.target.value)} /></div>
        {list.map((m) => (
          <div key={m.slug} className={`admin-item ${active?.slug === m.slug ? "selected" : ""}`} onClick={() => setSlug(m.slug)}>
            <b>{m.title}</b>
            <span className="mono dim">{m.date}{m.companies.length ? ` · ${m.companies.map((id) => startupsById.get(id)?.name ?? id).slice(0, 3).join(", ")}` : ""}</span>
          </div>
        ))}
      </div>
      <div className="memos-reader">
        {active && <MemoArticle memo={active} startupsById={startupsById} onOpenStartup={onOpenStartup} />}
      </div>
    </div>
  );
}
