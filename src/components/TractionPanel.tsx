import { NonIdealState, Tag } from "@blueprintjs/core";
import type { Startup } from "../types";

const eur = (n: number | null | undefined) => (n == null ? "—" : `€${n >= 1e6 ? `${(n / 1e6).toFixed(1)}M` : n >= 1e3 ? `${Math.round(n / 1e3)}k` : n}`);
const Row = ({ k, children }: { k: string; children: React.ReactNode }) => (
  <div className="kv-row"><span className="dim">{k}</span><span>{children}</span></div>
);
const Src = ({ href, children }: { href: string; children: React.ReactNode }) => <a href={href} target="_blank" rel="noreferrer">{children}</a>;

/** Keyless open-data enrichment (scripts/enrich.mjs): web, hiring, register, research, UK grants. */
// Which detail sections belong to each traction layer.
const SECTION: Record<string, string[]> = { hiring: ["jobs"], web: ["web", "seen"], "web-age": ["seen", "web"], research: ["research"], grants: ["grants"], registered: ["register"] };

export default function TractionPanel({ s, only }: { s: Startup; only?: string }) {
  const raw = s.tractionDetail;
  const keep = only ? SECTION[only] ?? [] : null;
  const d = raw && keep ? Object.fromEntries(Object.entries(raw).map(([k, v]) => [k, keep.includes(k) ? v : null])) as typeof raw : raw;
  if (!d || !(d.web || d.seen || d.jobs || d.register || d.research || d.grants)) {
    return <NonIdealState icon="timeline-line-chart" title="No open-data traction yet"
      description="No web ranking, public job board, register record, research output or UK grant matched this company." />;
  }
  return (
    <div className="inspector-body traction">
      {(d.web || d.seen) && (
        <section>
          <h4>Web presence</h4>
          {d.web && <Row k="Tranco rank"><span className="mono">#{d.web.rank.toLocaleString("en-US")}</span> <span className="dim">of the top 1M sites ({d.web.domain})</span></Row>}
          {d.seen && <Row k="Website since"><Src href={`https://web.archive.org/web/*/${s.website}`}>{d.seen.firstSeen}</Src> <span className="dim">first archive capture</span></Row>}
        </section>
      )}
      {d.jobs && (
        <section>
          <h4>Hiring <Tag minimal round>{d.jobs.open}</Tag> <span className="dim small">open roles · {d.jobs.provider}</span></h4>
          {d.jobs.jobs.slice(0, 12).map((j) => (
            <div key={j.url} className="traction-item"><Src href={j.url}>{j.title}</Src>{j.location && <span className="dim"> · {j.location}</span>}</div>
          ))}
          {d.jobs.open > 12 && <div className="dim small">+{d.jobs.open - 12} more</div>}
        </section>
      )}
      {d.register && (
        <section>
          <h4>Register <span className="dim small">{d.register.register}</span></h4>
          <Row k="Company"><Src href={d.register.url}>{d.register.legalName}</Src> <span className="mono dim">{d.register.id}</span></Row>
          {d.register.created && <Row k="Incorporated">{d.register.created}</Row>}
          {d.register.status && <Row k="Status">{d.register.status}</Row>}
          {d.register.headcount && <Row k="Employees">{d.register.headcount}</Row>}
          {d.register.activity && <Row k="Activity">{d.register.activity}</Row>}
          {d.register.financials && <Row k={`Accounts ${d.register.financials.year}`}>revenue {eur(d.register.financials.revenue)} · net {eur(d.register.financials.netResult)}</Row>}
          {!!d.register.officers?.length && <Row k="Officers">{d.register.officers.map((o) => `${o.name}${o.role ? ` (${o.role})` : ""}`).join(", ")}</Row>}
          {d.register.ambiguous && <div className="dim small">Several register entries share this name; matched on city or most recent incorporation.</div>}
        </section>
      )}
      {d.research && (
        <section>
          <h4>Research <span className="dim small">OpenAlex</span></h4>
          <Row k="Publications"><Src href={`https://openalex.org/works?filter=institutions.id:${d.research.id}`}>{d.research.works.toLocaleString("en-US")}</Src> <span className="dim">· {d.research.worksLast3y} in the last 3 years</span></Row>
          <Row k="Citations">{d.research.citations.toLocaleString("en-US")}</Row>
          {!!d.research.topics.length && <div className="traction-tags">{d.research.topics.map((t) => <Tag key={t} minimal>{t}</Tag>)}</div>}
        </section>
      )}
      {d.grants && (
        <section>
          <h4>UK public R&amp;D grants <Tag minimal round>{d.grants.count}</Tag> <span className="dim small">UKRI</span></h4>
          {d.grants.projects.slice(0, 10).map((p) => (
            <div key={p.url} className="traction-item"><Src href={p.url}>{p.title}</Src><span className="dim"> · {[p.funder, p.start?.slice(0, 4)].filter(Boolean).join(" · ")}</span></div>
          ))}
        </section>
      )}
      <div className="dim small">From open data, matched automatically on domain and name; check the linked source before relying on it.</div>
    </div>
  );
}
