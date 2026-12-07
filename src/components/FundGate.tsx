import { useMemo, useState } from "react";
import { Button, InputGroup, Icon } from "@blueprintjs/core";
import type { FundView } from "../funds";

interface Props {
  funds: FundView[];
  loading: boolean;
  onChoose: (id: string | null) => void; // null = general view
}

/** First-visit screen: "Which fund do you represent?" */
export default function FundGate({ funds, loading, onChoose }: Props) {
  const [q, setQ] = useState("");
  const list = useMemo(() => {
    const s = q.trim().toLowerCase();
    return funds.filter((f) => !s || [f.name, ...f.aliases].some((n) => n.toLowerCase().includes(s)));
  }, [funds, q]);

  return (
    <div className="fund-gate">
      <div className="fund-gate-card">
        <div className="atlas-logo gate-logo"><span className="atlas-logo-mark">◆</span> ATLAS</div>
        <div className="gate-kicker mono">EUROPEAN STARTUP INTELLIGENCE</div>
        <h1>Which fund do you represent?</h1>
        <p className="dim">Pick your fund to open the view curated for you: your focus, hand-picked companies and the signals that matter to your thesis.</p>
        {funds.length > 6 && (
          <InputGroup leftIcon="search" placeholder="Search funds…" value={q} onChange={(e) => setQ(e.target.value)} autoFocus className="gate-search" />
        )}
        <div className="gate-list">
          {loading && <div className="dim">Loading…</div>}
          {!loading && list.map((f) => (
            <button key={f.id} className="gate-fund" onClick={() => onChoose(f.id)}>
              <span className="gate-fund-mark">{f.name.slice(0, 1).toUpperCase()}</span>
              <span className="gate-fund-text">
                <b>{f.name}</b>
                {f.tagline && <span className="dim">{f.tagline}</span>}
              </span>
              <Icon icon="arrow-right" />
            </button>
          ))}
          {!loading && funds.length === 0 && <div className="dim gate-empty">No fund views have been published yet.</div>}
          {!loading && funds.length > 0 && list.length === 0 && <div className="dim gate-empty">No fund matches “{q}”.</div>}
        </div>
        <Button minimal className="gate-skip" rightIcon="chevron-right" text="Continue without a fund" onClick={() => onChoose(null)} />
      </div>
    </div>
  );
}
