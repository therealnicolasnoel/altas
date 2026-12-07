import { useMemo, useRef, useState } from "react";
import { Button, FormGroup, InputGroup, NonIdealState, Tag, TextArea } from "@blueprintjs/core";
import type { Startup } from "../types";
import { slugify, type FundView } from "../funds";
import { memoPath, parseMemo, renderMarkdown, serializeMemo, type Memo } from "../memos";
import { Chips, CompanyPicker } from "./FundsAdmin";
import type { AdminStore } from "./store";

const TEMPLATE = `## Summary

One-paragraph take.

## Why now

- …

## Risks

- …
`;

export default function MemosAdmin({ store, published, startups, funds }: {
  store: AdminStore; published: Memo[]; startups: Startup[]; funds: FundView[];
}) {
  const memos = store.memos;
  const [activeSlug, setActiveSlug] = useState<string | null>(memos[0]?.slug ?? null);
  const [mode, setMode] = useState<"split" | "write" | "preview">("split");
  const fileRef = useRef<HTMLInputElement>(null);
  const active = memos.find((m) => m.slug === activeSlug) ?? null;
  const byId = useMemo(() => new Map(startups.map((s) => [s.id, s])), [startups]);
  const isPublished = (slug: string) => published.some((m) => m.slug === slug);

  const uniqueSlug = (base: string, except?: string) => {
    let slug = slugify(base), n = 2;
    while (memos.some((m) => m.slug === slug && m.slug !== except)) slug = `${slugify(base)}-${n++}`;
    return slug;
  };
  const update = (patch: Partial<Memo>) => active && store.setMemos((l) => l.map((m) => (m.slug === active.slug ? { ...m, ...patch } : m)));
  const rename = (title: string) => {
    if (!active) return;
    // The slug is the file name: keep it once published so the file isn't duplicated.
    const slug = isPublished(active.slug) ? active.slug : uniqueSlug(title || "memo", active.slug);
    store.setMemos((l) => l.map((m) => (m.slug === active.slug ? { ...m, title, slug } : m)));
    setActiveSlug(slug);
  };
  const add = (m?: Partial<Memo>) => {
    const title = m?.title ?? "Untitled memo";
    const memo: Memo = { slug: uniqueSlug(m?.slug ?? title), title, date: new Date().toISOString().slice(0, 10), author: "", companies: [], funds: [], body: TEMPLATE, ...m };
    memo.slug = uniqueSlug(memo.slug);
    store.setMemos((l) => [memo, ...l]);
    setActiveSlug(memo.slug);
  };
  const importFiles = async (files: FileList | null) => {
    for (const f of Array.from(files ?? [])) add(parseMemo(await f.text(), f.name.replace(/\.md$/i, "")));
  };
  const download = () => {
    if (!active) return;
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([serializeMemo(active)], { type: "text/markdown" }));
    a.download = `${active.slug}.md`;
    a.click();
  };
  const remove = () => {
    if (!active || !confirm(`Delete “${active.title}”?${isPublished(active.slug) ? " Its .md file is removed from the repo when you publish." : ""}`)) return;
    const rest = memos.filter((m) => m.slug !== active.slug);
    store.setMemos(() => rest);
    setActiveSlug(rest[0]?.slug ?? null);
  };

  return (
    <div className="admin-section">
      <div className="admin-list">
        <div className="panel-header"><span>Memos <span className="mono dim">({memos.length})</span></span>
          <span>
            <Button small minimal icon="import" title="Import .md files" onClick={() => fileRef.current?.click()} />
            <Button small minimal icon="plus" text="New" onClick={() => add()} />
          </span>
        </div>
        <input ref={fileRef} type="file" accept=".md,text/markdown" multiple hidden onChange={(e) => { importFiles(e.target.files); e.target.value = ""; }} />
        <div className="admin-scroll">
          {memos.map((m) => (
            <div key={m.slug} className={`admin-item ${m.slug === activeSlug ? "selected" : ""}`} onClick={() => setActiveSlug(m.slug)}>
              <b>{m.title}</b>
              <span className="mono dim">{m.date}{m.companies.length ? ` · ${m.companies.map((id) => byId.get(id)?.name ?? id).join(", ")}` : ""}{isPublished(m.slug) ? "" : " · new"}</span>
            </div>
          ))}
          {!memos.length && <div className="dim admin-pad">No memos yet.</div>}
        </div>
      </div>

      <div className="admin-main">
        {!active ? (
          <NonIdealState icon="document" title="Write memos in Markdown"
            description={<>Each memo is a <span className="mono">.md</span> file in <span className="mono">content/memos/</span>, linked to companies and optionally addressed to specific funds. You can also import existing .md files.</>}
            action={<div className="admin-row"><Button intent="primary" icon="plus" text="New memo" onClick={() => add()} /><Button icon="import" text="Import .md" onClick={() => fileRef.current?.click()} /></div>} />
        ) : (
          <div className="admin-form wide">
            <div className="admin-form-head">
              <InputGroup large className="memo-title-input" value={active.title} onChange={(e) => rename(e.target.value)} placeholder="Memo title" />
              <div className="admin-row nowrap">
                <Button small icon="download" title="Download .md" onClick={download} />
                <Button small minimal intent="danger" icon="trash" onClick={remove} />
              </div>
            </div>
            <div className="dim admin-hint mono">{memoPath(active.slug)}</div>
            <div className="admin-cols three">
              <FormGroup label="Date"><InputGroup type="date" value={active.date} onChange={(e) => update({ date: e.target.value })} /></FormGroup>
              <FormGroup label="Author"><InputGroup value={active.author} onChange={(e) => update({ author: e.target.value })} /></FormGroup>
              <FormGroup label="Visible to" helperText={active.funds.length ? "Only these fund views" : "Everyone"}>
                {funds.length ? <Chips options={funds.map((f) => ({ key: f.id, label: f.name }))} value={active.funds} onChange={(v) => update({ funds: v })} />
                  : <span className="dim">Everyone (no fund views yet)</span>}
              </FormGroup>
            </div>
            <FormGroup label="Companies" helperText="The memo appears on these companies' profiles">
              <div className="chips memo-companies">
                {active.companies.map((id) => (
                  <Tag key={id} intent="primary" minimal icon="office" onRemove={() => update({ companies: active.companies.filter((x) => x !== id) })}>
                    {byId.get(id)?.name ?? `${id} (not in dataset)`}
                  </Tag>
                ))}
              </div>
              <CompanyPicker startups={startups} exclude={active.companies} placeholder="Link a company…"
                onAdd={(s) => update({ companies: [...active.companies, s.id] })} />
            </FormGroup>

            <div className="memo-toolbar">
              <span className="panel-header-label">Body (Markdown)</span>
              <span className="spacer" />
              {(["write", "split", "preview"] as const).map((m) => (
                <Button key={m} small minimal active={mode === m} text={m[0].toUpperCase() + m.slice(1)} onClick={() => setMode(m)} />
              ))}
            </div>
            <div className={`memo-editor ${mode}`}>
              {mode !== "preview" && (
                <TextArea className="memo-source mono" value={active.body} onChange={(e) => update({ body: e.target.value })} spellCheck />
              )}
              {mode !== "write" && <div className="memo-body memo-preview" dangerouslySetInnerHTML={{ __html: renderMarkdown(active.body) }} />}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
