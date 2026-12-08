import { useState } from "react";
import { Button, Callout, FormGroup, Icon, InputGroup, type Intent } from "@blueprintjs/core";
import type { Startup } from "../types";
import type { FundView } from "../funds";
import { commitFiles, loadGitHub, saveGitHub, type GitHubTarget } from "./github";
import type { AdminStore, Published } from "./store";
import FundsAdmin from "./FundsAdmin";
import CompaniesAdmin from "./CompaniesAdmin";
import MemosAdmin from "./MemosAdmin";
import CoverageAdmin from "./CoverageAdmin";

type Section = "funds" | "companies" | "memos" | "coverage";

interface Props {
  store: AdminStore;
  published: Published;
  scraped: Startup[]; // startups.json before overrides
  merged: Startup[]; // with draft overrides applied
  onPreview: (f: FundView) => void;
  onExit: () => void;
}

export default function AdminShell({ store, published, scraped, merged, onPreview, onExit }: Props) {
  const [section, setSection] = useState<Section>("funds");
  const [gh, setGh] = useState<GitHubTarget>(loadGitHub);
  const [showSettings, setShowSettings] = useState(() => !loadGitHub().token);
  const [status, setStatus] = useState<{ intent: Intent; text: string; link?: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const countries = [...new Map(scraped.map((s) => [s.country, s.countryCode])).entries()].sort().map(([name, iso]) => ({ name, iso }));

  const publish = async () => {
    setBusy(true);
    setStatus(null);
    try {
      const parts = [...new Set(store.changes.map((c) => c.label.split(":")[0]))].join(", ").toLowerCase();
      const link = await commitFiles(store.changes, `admin: update ${parts}`, gh);
      setStatus({ intent: "success", text: "Published in one commit. The site redeploys in about 2 minutes; drafts clear once it's live.", link });
    } catch (e) {
      setStatus({ intent: "danger", text: (e as Error).message });
    } finally {
      setBusy(false);
    }
  };
  const updateGh = (patch: Partial<GitHubTarget>) => { const n = { ...gh, ...patch }; setGh(n); saveGitHub(n); };
  const nav: { key: Section; icon: "bookmark" | "office" | "document" | "map"; label: string; count: number }[] = [
    { key: "funds", icon: "bookmark", label: "Fund views", count: store.funds.length },
    { key: "companies", icon: "office", label: "Companies", count: Object.keys(store.overrides.companies).length },
    { key: "memos", icon: "document", label: "Memos", count: store.memos.length },
    { key: "coverage", icon: "map", label: "Coverage", count: Object.values(store.coverage.countries).filter((c) => c.status === "active").length },
  ];

  return (
    <div className="admin">
      <div className="admin-side">
        <div className="admin-kicker mono">ADMIN</div>
        {nav.map((n) => (
          <div key={n.key} className={`admin-nav ${section === n.key ? "selected" : ""}`} onClick={() => setSection(n.key)}>
            <Icon icon={n.icon} size={14} /> <span>{n.label}</span> <span className="mono dim">{n.count}</span>
          </div>
        ))}
        <span className="spacer" />

        <div className="admin-publish">
          <div className={`mono admin-state ${store.hasDrafts ? "dirty" : ""}`}>
            {store.hasDrafts ? `● ${store.changes.length} unpublished change${store.changes.length > 1 ? "s" : ""}` : "✓ In sync with the live site"}
          </div>
          {store.hasDrafts && (
            <ul className="admin-changes">
              {store.changes.map((c) => <li key={c.path} title={c.path}>{c.content == null ? "− " : ""}{c.label}</li>)}
            </ul>
          )}
          <Button fill intent="primary" icon="cloud-upload" text="Publish to site" loading={busy} disabled={!store.hasDrafts} onClick={publish} />
          <Button small minimal icon="undo" text="Discard all drafts" disabled={!store.hasDrafts}
            onClick={() => confirm("Discard all unpublished changes in every section?") && store.discard()} />
          {status && (
            <Callout intent={status.intent} compact className="admin-status">
              {status.text} {status.link && <a href={status.link} target="_blank" rel="noreferrer">View commit</a>}
            </Callout>
          )}
          <Button small minimal icon="cog" text={showSettings ? "Hide publishing settings" : "Publishing settings"} onClick={() => setShowSettings((v) => !v)} />
          {showSettings && (
            <div className="admin-settings">
              <FormGroup label="Repository" helperText="owner/name"><InputGroup small value={gh.repo} onChange={(e) => updateGh({ repo: e.target.value.trim() })} /></FormGroup>
              <FormGroup label="Branch"><InputGroup small value={gh.branch} onChange={(e) => updateGh({ branch: e.target.value.trim() })} /></FormGroup>
              <FormGroup label="GitHub token" helperText={<>Fine-grained token with <b>Contents: read &amp; write</b> on this repo only. Stored in this browser; only sent to api.github.com.</>}>
                <InputGroup small type="password" value={gh.token} onChange={(e) => updateGh({ token: e.target.value.trim() })} />
              </FormGroup>
              <div className="dim admin-hint">Drafts live in this browser until published. Published files are public in the repo and on the site.</div>
            </div>
          )}
        </div>
        <Button minimal icon="arrow-left" text="Exit admin" className="admin-exit" onClick={onExit} />
      </div>

      {section === "funds" && <FundsAdmin store={store} published={published.funds} startups={merged} onPreview={onPreview} />}
      {section === "companies" && <CompaniesAdmin store={store} scraped={scraped} countries={countries} />}
      {section === "coverage" && <CoverageAdmin store={store} startups={merged} />}
      {section === "memos" && <MemosAdmin store={store} published={published.memos} startups={merged} funds={store.funds} />}
    </div>
  );
}
