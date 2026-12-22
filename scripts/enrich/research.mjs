// Research footprint and UK grants, keyless:
//  - OpenAlex: companies as research institutions (papers, citations, top research topics).
//  - UKRI Gateway to Research: UK public R&D grants (Innovate UK, research councils) per organisation.
import { cache, get, nameKey, pool, sameName, sleep } from "./lib.mjs";

const ISO = (s) => (s.countryCode === "GB" ? "GB" : s.countryCode);

export async function openalex(startups) {
  const isos = [...new Set(startups.map(ISO))];
  const byCountry = new Map();
  for (const iso of isos) {
    const list = [];
    let cursor = "*";
    while (cursor) {
      const r = await get(`https://api.openalex.org/institutions?filter=type:company,country_code:${iso}&per-page=200&cursor=${encodeURIComponent(cursor)}&select=id,display_name,display_name_alternatives,homepage_url,works_count,cited_by_count,topics,counts_by_year`);
      if (!r?.body) break;
      list.push(...r.body.results);
      cursor = r.body.meta?.next_cursor && r.body.results.length ? r.body.meta.next_cursor : null;
      await sleep(120);
    }
    byCountry.set(iso, list);
  }
  console.log(`  ${[...byCountry.values()].reduce((a, l) => a + l.length, 0)} company institutions in OpenAlex`);
  const out = new Map(), claimed = new Map();
  for (const s of startups) {
    const list = byCountry.get(ISO(s)) ?? [];
    const dom = s.website ? s.website.replace(/^https?:\/\/(www\.)?/, "").split("/")[0].toLowerCase() : null;
    const hit = list.find((i) => dom && (i.homepage_url ?? "").toLowerCase().includes(dom)) ??
      list.find((i) => [i.display_name, ...(i.display_name_alternatives ?? [])].some((n) => nameKey(n).length >= 4 && (nameKey(n) === nameKey(s.name) || (s.legalName && nameKey(n) === nameKey(s.legalName)))));
    if (!hit || !hit.works_count) continue;
    claimed.set(hit.id, [...(claimed.get(hit.id) ?? []), s.id]);
    const recent = (hit.counts_by_year ?? []).filter((y) => y.year >= new Date().getFullYear() - 2).reduce((a, y) => a + y.works_count, 0);
    out.set(s.id, { _inst: hit.id, id: hit.id.split("/").pop(), url: hit.id, works: hit.works_count, citations: hit.cited_by_count, worksLast3y: recent, topics: (hit.topics ?? []).slice(0, 5).map((t) => t.display_name) });
  }
  // One institution can only be one company: drop ambiguous matches.
  for (const [id, v] of out) { if (claimed.get(v._inst).length > 1) out.delete(id); else delete v._inst; }
  return out;
}

export async function ukri(startups) {
  const c = await cache("ukri");
  const gb = startups.filter((s) => s.countryCode === "GB" && !c.fresh(s.id, 30));
  console.log(`  ${gb.length} UK companies to look up`);
  await pool(gb, 3, async (s) => {
    const r = await get(`https://gtr.ukri.org/gtr/api/organisations?q=${encodeURIComponent(s.name)}&s=10`, { headers: { Accept: "application/vnd.rcuk.gtr.json-v7" } });
    if (r?.status !== 200) return; // API down or retired: keep what is cached instead of recording "none"
    // Exact name (legal suffixes ignored): "Broad" must not match "Broads Authority".
    const org = (r.body?.organisation ?? []).find((o) => nameKey(o.name) === nameKey(s.name) || (s.legalName && nameKey(o.name) === nameKey(s.legalName)));
    if (!org) return c.set(s.id, { none: true });
    const p = await get(`https://gtr.ukri.org/gtr/api/organisations/${org.id}/projects?s=100`, { headers: { Accept: "application/vnd.rcuk.gtr.json-v7" } });
    const projects = (p?.body?.project ?? []).map((x) => ({ title: x.title, funder: x.leadFunder ?? null, start: (x.start ? new Date(x.start).toISOString().slice(0, 10) : null), category: x.grantCategory ?? null, url: `https://gtr.ukri.org/projects?ref=${x.grantReference ?? x.id}` }));
    await c.set(s.id, { org: org.name, orgId: org.id, projects: projects.slice(0, 30), count: projects.length });
  }, "ukri");
  await c.save();
  return new Map(Object.entries(c.data).filter(([, v]) => !v.none && v.count));
}
