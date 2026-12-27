import { useEffect, useState } from "react";

interface Run { at: string; kind: string; added?: number; removed?: number; newInvestors?: number; newLinks?: number; heldBack?: string[] }
interface Updates { at: string; runs: Run[] }

const load = () => fetch(`${import.meta.env.BASE_URL}data/updates.json?t=${Date.now()}`).then((r) => (r.ok ? (r.json() as Promise<Updates>) : null)).catch(() => null);

function ago(at: string, now: number): string {
  const min = Math.max(0, Math.round((now - Date.parse(at)) / 60e3));
  if (min < 60) return min < 2 ? "just now" : `${min} min ago`;
  const h = Math.round(min / 60);
  return h < 36 ? `${h} h ago` : `${Math.round(h / 24)} days ago`;
}

/** When the data was last updated. While the page stays open it checks for a newer update and offers to load it. */
export function Freshness({ generatedAt, sources }: { generatedAt: string; sources: string }) {
  const [first, setFirst] = useState<Updates | null>(null), [latest, setLatest] = useState<Updates | null>(null), [now, setNow] = useState(Date.now());
  useEffect(() => {
    let last = Date.now();
    const check = () => { last = Date.now(); setNow(last); load().then((u) => { if (u?.at) { setFirst((f) => f ?? u); setLatest(u); } }); };
    const back = () => { if (!document.hidden && Date.now() - last > 5 * 60e3) check(); };
    check();
    const t = setInterval(() => { if (!document.hidden) check(); }, 15 * 60e3);
    document.addEventListener("visibilitychange", back);
    return () => { clearInterval(t); document.removeEventListener("visibilitychange", back); };
  }, []);

  if (first && latest && latest.at > first.at) return <button className="fresh" onClick={() => location.reload()}>New data available, load it</button>;
  const run = first?.runs.find((r) => !r.heldBack), changes = run && [[run.added, "companies added"], [run.removed, "removed"], [run.newInvestors, "new investors"], [run.newLinks, "new investor links"]].filter(([n]) => n).map(([n, t]) => `${n} ${t}`).join(", ");
  return <span title={[changes && `Last update: ${changes}`, sources].filter(Boolean).join("\n")}>Updated {ago(first?.at ?? generatedAt, now)}</span>;
}
