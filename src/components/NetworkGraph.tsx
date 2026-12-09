import { useMemo, useRef, useState } from "react";
import { forceCenter, forceCollide, forceLink, forceManyBody, forceSimulation, forceX, forceY, type SimulationLinkDatum, type SimulationNodeDatum } from "d3-force";
import type { Startup } from "../types";
import type { Investor } from "../investors";
import { SECTORS, sectorOf } from "../sectors";

/**
 * Portfolio network: firms, (optionally) their partners, and portfolio companies; firms that hold the
 * same company are linked through it. Scouted companies (linked from memos) are dropped in with
 * solid links to firms that already back them and dashed links to likely fits (firm thesis matches
 * the company's sector; same-sector portfolio companies).
 */

type Kind = "firm" | "partner" | "company" | "scouted";
interface GNode extends SimulationNodeDatum { id: string; kind: Kind; label: string; color: string; ref?: string; r: number; focus?: boolean }
interface GLink extends SimulationLinkDatum<GNode> { kind: "holds" | "leads" | "fit" | "similar" }

export interface NetworkProps {
  investors: Investor[];
  focus: Investor | null; // firm-centred view; null = all firms (co-investment network)
  showPartners: boolean;
  scouted: Startup[];
  startupsById: Map<string, Startup>;
  onOpenStartup: (id: string) => void;
  onSelectInvestor: (id: string) => void;
}

const FIRM = "#2D72D2", PARTNER = "#9D3F9D", SCOUT = "#FBB360", UNTRACKED = "#5F6B7C";
const firmText = (f: Investor) => [f.thesis, f.summary ?? "", ...f.sectors, ...f.lookingFor].join(" ");

function build({ investors, focus, showPartners, scouted, startupsById }: Omit<NetworkProps, "onOpenStartup" | "onSelectInvestor">) {
  const nodes = new Map<string, GNode>();
  const links: GLink[] = [];
  const add = (n: GNode) => { if (!nodes.has(n.id)) nodes.set(n.id, n); return nodes.get(n.id)!; };
  const firmNode = (f: Investor) => add({ id: `f:${f.id}`, kind: "firm", label: f.name, color: FIRM, ref: f.id, r: 9, focus: f.id === focus?.id });
  const companyKey = (c: { name: string; startupId: string | null }) => (c.startupId ? `c:${c.startupId}` : `u:${c.name.toLowerCase()}`);
  const companyNode = (c: { name: string; startupId: string | null }) => {
    const s = c.startupId ? startupsById.get(c.startupId) : null;
    return add({ id: companyKey(c), kind: "company", label: s?.name ?? c.name, color: s ? sectorOf(s.industry).color : UNTRACKED, ref: s?.id, r: s ? 4 : 3 });
  };

  // Which firms hold each company (by profile, else by name).
  const holders = new Map<string, Investor[]>();
  for (const f of investors) for (const c of f.portfolio) {
    const k = companyKey(c);
    holders.set(k, [...(holders.get(k) ?? []), f]);
  }

  if (focus) {
    const f = firmNode(focus);
    const viaPartner = new Map<string, string>(); // company key → partner node id
    if (showPartners) for (const p of focus.partners) {
      if (!p.companies.length) continue;
      const pn = add({ id: `p:${focus.id}:${p.name}`, kind: "partner", label: p.name, color: PARTNER, r: 6 });
      links.push({ source: f.id, target: pn.id, kind: "leads" });
      for (const c of p.companies) viaPartner.set(companyKey(c), pn.id);
    }
    for (const c of focus.portfolio) {
      const cn = companyNode(c);
      links.push({ source: viaPartner.get(cn.id) ?? f.id, target: cn.id, kind: viaPartner.has(cn.id) ? "leads" : "holds" });
      // Co-investors among the tracked firms.
      for (const o of holders.get(cn.id) ?? []) if (o.id !== focus.id) links.push({ source: firmNode(o).id, target: cn.id, kind: "holds" });
    }
  } else {
    for (const f of investors) firmNode(f);
    for (const [k, fs] of holders) {
      const uniq = [...new Set(fs)];
      if (uniq.length < 2) continue; // shared companies only: that is where firms connect
      const c = uniq[0].portfolio.find((x) => companyKey(x) === k)!;
      const cn = companyNode(c);
      for (const f of uniq) links.push({ source: `f:${f.id}`, target: cn.id, kind: "holds" });
    }
  }

  // Scouted companies: already backed → solid; thesis fit / same-sector neighbours → dashed.
  const firmsInGraph = investors.filter((f) => nodes.has(`f:${f.id}`));
  for (const s of scouted) {
    const id = `c:${s.id}`;
    const existing = nodes.get(id);
    const sn = existing ?? add({ id, kind: "scouted", label: s.name, color: SCOUT, ref: s.id, r: 6 });
    sn.kind = "scouted"; sn.color = SCOUT; sn.r = 6;
    for (const f of holders.get(id) ?? []) { firmNode(f); links.push({ source: `f:${f.id}`, target: id, kind: "holds" }); }
    const sec = sectorOf(s.industry);
    const rule = SECTORS.find((x) => x.key === sec.key)?.match;
    if (rule) for (const f of firmsInGraph) if (!(holders.get(id) ?? []).includes(f) && rule.test(firmText(f))) links.push({ source: `f:${f.id}`, target: id, kind: "fit" });
    const peers = [...nodes.values()].filter((n) => n.kind === "company" && n.ref && n.id !== id && sectorOf(startupsById.get(n.ref)?.industry ?? null).key === sec.key)
      .sort((a, b) => Number(startupsById.get(b.ref!)?.countryCode === s.countryCode) - Number(startupsById.get(a.ref!)?.countryCode === s.countryCode))
      .slice(0, 3);
    for (const p of peers) links.push({ source: p.id, target: id, kind: "similar" });
  }

  const list = [...nodes.values()];
  const sim = forceSimulation(list)
    .force("link", forceLink<GNode, GLink>(links).id((d) => d.id).distance((l) => (l.kind === "leads" ? 40 : l.kind === "holds" ? 60 : 90)).strength((l) => (l.kind === "fit" || l.kind === "similar" ? 0.05 : 0.5)))
    .force("charge", forceManyBody<GNode>().strength((d) => (d.kind === "firm" ? -260 : -40)))
    .force("collide", forceCollide<GNode>((d) => d.r + 2))
    .force("x", forceX(0).strength(0.04)).force("y", forceY(0).strength(0.04))
    .force("center", forceCenter(0, 0))
    .stop();
  for (let i = 0; i < 320; i++) sim.tick();
  return { nodes: list, links };
}

export default function NetworkGraph(props: NetworkProps) {
  const { investors, focus, showPartners, scouted, startupsById, onOpenStartup, onSelectInvestor } = props;
  const g = useMemo(() => build({ investors, focus, showPartners, scouted, startupsById }), [investors, focus, showPartners, scouted, startupsById]);
  const [hover, setHover] = useState<string | null>(null);
  const [view, setView] = useState({ x: 0, y: 0, k: 1 });
  const drag = useRef<{ x: number; y: number } | null>(null);

  const extent = useMemo(() => {
    const xs = g.nodes.map((n) => n.x ?? 0), ys = g.nodes.map((n) => n.y ?? 0);
    const pad = 40;
    return { x: Math.min(...xs, 0) - pad, y: Math.min(...ys, 0) - pad, w: Math.max(...xs, 0) - Math.min(...xs, 0) + 2 * pad, h: Math.max(...ys, 0) - Math.min(...ys, 0) + 2 * pad };
  }, [g]);
  const neighbours = useMemo(() => {
    if (!hover) return null;
    const s = new Set([hover]);
    for (const l of g.links) {
      const a = (l.source as GNode).id, b = (l.target as GNode).id;
      if (a === hover) s.add(b);
      if (b === hover) s.add(a);
    }
    return s;
  }, [hover, g]);
  const small = g.nodes.length < 90;
  const scale = Math.max(extent.w, extent.h) / 800; // keep strokes/labels readable at any graph size

  if (g.nodes.length <= 1) return <div className="net-empty dim">No connections to draw.</div>;
  return (
    <svg className="net-svg" viewBox={`${extent.x} ${extent.y} ${extent.w} ${extent.h}`}
      onWheel={(e) => setView((v) => ({ ...v, k: Math.min(8, Math.max(0.5, v.k * (e.deltaY < 0 ? 1.15 : 0.87))) }))}
      onPointerDown={(e) => { drag.current = { x: e.clientX, y: e.clientY }; }}
      onPointerMove={(e) => {
        if (!drag.current) return;
        const svg = e.currentTarget.getBoundingClientRect();
        const f = extent.w / svg.width / view.k;
        const dx = (e.clientX - drag.current.x) * f, dy = (e.clientY - drag.current.y) * f;
        drag.current = { x: e.clientX, y: e.clientY };
        setView((v) => ({ ...v, x: v.x + dx, y: v.y + dy }));
      }}
      onPointerUp={() => { drag.current = null; }} onPointerLeave={() => { drag.current = null; }} onPointerCancel={() => { drag.current = null; }}>
      <g transform={`translate(${extent.x + extent.w / 2} ${extent.y + extent.h / 2}) scale(${view.k}) translate(${-(extent.x + extent.w / 2) + view.x} ${-(extent.y + extent.h / 2) + view.y})`}>
        {g.links.map((l, i) => {
          const a = l.source as GNode, b = l.target as GNode;
          const on = !neighbours || (neighbours.has(a.id) && neighbours.has(b.id));
          return <line key={i} x1={a.x} y1={a.y} x2={b.x} y2={b.y} className={`net-link ${l.kind}`} strokeWidth={(l.kind === "leads" ? 1.4 : 0.8) * scale}
            strokeDasharray={l.kind === "fit" || l.kind === "similar" ? `${4 * scale} ${3 * scale}` : undefined} opacity={on ? (l.kind === "fit" ? 0.55 : 0.4) : 0.05} />;
        })}
        {g.nodes.map((n) => {
          const on = !neighbours || neighbours.has(n.id);
          const label = n.kind === "firm" || n.kind === "scouted" || n.kind === "partner" || n.id === hover || (small && neighbours?.has(n.id));
          return (
            <g key={n.id} transform={`translate(${n.x} ${n.y})`} opacity={on ? 1 : 0.15} className={`net-node ${n.kind} ${n.ref ? "clickable" : ""}`}
              onMouseEnter={() => setHover(n.id)} onMouseLeave={() => setHover(null)}
              onClick={() => { if (n.kind === "firm" && n.ref) onSelectInvestor(n.ref); else if (n.ref) onOpenStartup(n.ref); }}>
              <circle r={n.r * scale} fill={n.kind === "firm" ? "#111418" : n.color} stroke={n.kind === "firm" ? FIRM : n.kind === "scouted" ? "#fff" : "#111418"}
                strokeWidth={(n.kind === "firm" ? (n.focus ? 3.5 : 2.2) : n.kind === "scouted" ? 1.5 : 0.6) * scale} />
              {label && <text y={-(n.r + 4) * scale} fontSize={(n.kind === "firm" ? 11 : 9.5) * scale} textAnchor="middle" className="net-label">{n.label}</text>}
            </g>
          );
        })}
      </g>
    </svg>
  );
}
