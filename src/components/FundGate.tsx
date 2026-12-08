import { useState } from "react";
import { Button, Callout, InputGroup } from "@blueprintjs/core";
import type { FundView } from "../funds";

interface Props {
  funds: FundView[];
  loading: boolean;
  onChoose: (id: string | null) => void; // null = general view
}

// Loose comparison so "index ventures", "Index Ventures " and "index-ventures" all match.
const norm = (s: string) => s.toLowerCase().normalize("NFKD").replace(/[^\p{L}\p{N}]+/gu, "");

/** First-visit screen, styled as a sign-in: the visitor types their fund's name. */
export default function FundGate({ funds, loading, onChoose }: Props) {
  const [name, setName] = useState("");
  const [miss, setMiss] = useState<string | null>(null);

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    const q = norm(name);
    if (!q) return;
    const hit = funds.find((f) => [f.name, f.id, ...f.aliases].some((n) => norm(n) === q));
    if (hit) onChoose(hit.id);
    else setMiss(name.trim());
  };

  return (
    <div className="fund-gate">
      <form className="fund-gate-card" onSubmit={submit}>
        <div className="app-logo gate-logo"><span className="app-logo-mark">◆</span> STARTUP MAP</div>
        <div className="gate-kicker mono">EUROPEAN STARTUP INTELLIGENCE</div>
        <h1>Which fund do you represent?</h1>
        <p className="dim">Enter your fund's name to open the view curated for you.</p>
        <label className="gate-label mono" htmlFor="fund-name">FUND</label>
        <InputGroup
          id="fund-name"
          large
          autoFocus
          autoComplete="organization"
          leftIcon="bank-account"
          placeholder="Fund name"
          value={name}
          intent={miss ? "warning" : "none"}
          onChange={(e) => { setName(e.target.value); setMiss(null); }}
        />
        {miss && (
          <Callout intent="warning" compact className="gate-miss">
            We don't have a curated view for “{miss}” yet. Check the spelling, or continue to the general view.
          </Callout>
        )}
        <Button type="submit" large fill intent="primary" className="gate-submit" text="Continue" rightIcon="arrow-right"
          disabled={!name.trim() || loading} loading={loading} />
        <Button minimal small className="gate-skip" text="Continue without a fund" onClick={() => onChoose(null)} />
      </form>
    </div>
  );
}
