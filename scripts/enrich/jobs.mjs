// Hiring, keyless: public job-board APIs of the common applicant-tracking systems.
// The board slug is guessed from the website domain and the company name, and only accepted when
// the board's own company name matches ours (or, for boards without a name, the board links our domain).
import { cache, get, nameKey, pool, registrable } from "./lib.mjs";
import { slug } from "../lib/util.mjs";

const strip = (h) => String(h ?? "").replace(/<[^>]+>/g, " ");

const PROVIDERS = {
  greenhouse: async (k) => {
    const b = await get(`https://boards-api.greenhouse.io/v1/boards/${k}`);
    if (b?.status !== 200) return null;
    const j = await get(`https://boards-api.greenhouse.io/v1/boards/${k}/jobs`);
    return { name: b.body?.name, jobs: (j?.body?.jobs ?? []).map((x) => ({ title: x.title, location: x.location?.name ?? null, url: x.absolute_url, updated: x.updated_at?.slice(0, 10) })) };
  },
  lever: async (k) => {
    const r = await get(`https://api.lever.co/v0/postings/${k}?mode=json`);
    if (r?.status !== 200 || !Array.isArray(r.body) || !r.body.length) return null;
    return { name: null, domainHint: r.body.map((x) => x.hostedUrl).join(" "), text: r.body.map((x) => strip(x.descriptionPlain ?? x.description)).join(" ").slice(0, 20000),
      jobs: r.body.map((x) => ({ title: x.text, location: x.categories?.location ?? null, url: x.hostedUrl, updated: x.createdAt ? new Date(x.createdAt).toISOString().slice(0, 10) : null })) };
  },
  ashby: async (k) => {
    const r = await get(`https://api.ashbyhq.com/posting-api/job-board/${k}`);
    if (r?.status !== 200 || !r.body?.jobs) return null;
    return { name: null, text: r.body.jobs.map((x) => strip(x.descriptionHtml)).join(" ").slice(0, 20000),
      jobs: r.body.jobs.map((x) => ({ title: x.title, location: x.location ?? null, url: x.jobUrl, updated: x.publishedAt?.slice(0, 10) })) };
  },
  workable: async (k) => {
    const r = await get(`https://apply.workable.com/api/v1/widget/accounts/${k}`);
    if (r?.status !== 200 || !r.body?.name) return null;
    return { name: r.body.name, jobs: (r.body.jobs ?? []).map((x) => ({ title: x.title, location: [x.city, x.country].filter(Boolean).join(", ") || null, url: x.url, updated: x.published_on ?? null })) };
  },
  recruitee: async (k) => {
    const r = await get(`https://${k}.recruitee.com/api/offers/`);
    if (r?.status !== 200 || !r.body?.offers) return null;
    return { name: r.body.offers[0]?.company_name ?? null, jobs: r.body.offers.map((x) => ({ title: x.title, location: x.location ?? null, url: x.careers_url, updated: x.published_at?.slice(0, 10) })) };
  },
};

export async function jobs(startups) {
  const c = await cache("jobs");
  const todo = startups.filter((s) => s.website && !c.fresh(s.id, 14)).sort((a, b) => (c.data[a.id]?.at ?? "").localeCompare(c.data[b.id]?.at ?? "")); // oldest first
  console.log(`  ${todo.length} companies to check (${startups.length - todo.length} cached)`);
  await pool(todo, 16, async (s) => {
    const dom = registrable(s.website);
    const keys = [...new Set([dom?.split(".")[0], slug(s.name).replace(/-/g, "")].filter((k) => k && k.length >= 3))];
    // Every board/provider combination at once; take the first (in provider order) that the company owns.
    const tries = keys.flatMap((k) => Object.entries(PROVIDERS).map(([prov, fn]) => fn(k).then((b) => ({ k, prov, b }), () => ({ k, prov, b: null }))));
    for (const { k, prov, b } of await Promise.all(tries)) {
      if (!b) continue;
      // Ownership: the board's company name equals ours, or (boards without a name) our domain appears in the postings.
      const owns = b.name ? nameKey(b.name) === nameKey(s.name) || (s.legalName && nameKey(b.name) === nameKey(s.legalName))
        : dom && `${b.domainHint ?? ""} ${b.text ?? ""}`.toLowerCase().includes(dom);
      if (!owns) continue;
      await c.set(s.id, { provider: prov, board: k, open: b.jobs.length, jobs: b.jobs.slice(0, 40) });
      return;
    }
    await c.set(s.id, { none: true });
  }, "jobs");
  await c.save();
  return new Map(Object.entries(c.data).filter(([, v]) => !v.none));
}
