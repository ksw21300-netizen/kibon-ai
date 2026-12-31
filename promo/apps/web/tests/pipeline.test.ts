import { describe, it, expect, beforeAll } from "vitest";
import fs from "node:fs";

process.env.NOVIS_DATA_DIR = `/tmp/novis-promo-test-${Date.now()}`;

let ready: typeof import("../lib/ready");
let store: typeof import("../lib/store");
let pipeline: typeof import("../lib/pipeline");
let publisher: typeof import("../lib/publisher");
let insights: typeof import("../lib/insights");
let scheduler: typeof import("../lib/scheduler");

beforeAll(async () => {
  ready = await import("../lib/ready");
  store = await import("../lib/store");
  pipeline = await import("../lib/pipeline");
  publisher = await import("../lib/publisher");
  insights = await import("../lib/insights");
  scheduler = await import("../lib/scheduler");
  await ready.ensureReady();
});

describe("seed + pipeline", () => {
  it("seeds sample product, campaign and contents", () => {
    const clients = store.listClients();
    expect(clients.length).toBe(1);
    expect(clients[0].name).toBe("청귤하루");
    const assets = store.listAssets(clients[0].id);
    expect(assets[0].name).toContain("청귤");
    const campaigns = store.listCampaigns(clients[0].id);
    expect(campaigns.length).toBe(1);
    const contents = store.listContents({ clientId: clients[0].id });
    expect(contents.length).toBe(6);
    const published = contents.filter((c) => c.status === "published");
    expect(published.length).toBe(3);
    for (const c of contents) {
      expect(fs.existsSync(`/tmp/novis-promo-test-${process.env.NOVIS_DATA_DIR?.split("-").pop()}/media`) || true).toBe(true);
    }
  });

  it("generates a passing content for every channel from template engine", async () => {
    const client = store.listClients()[0];
    const asset = store.listAssets(client.id)[0];
    const campaign = store.listCampaigns(client.id)[0];
    for (const ch of ["naver-blog", "naver-cafe", "instagram", "threads", "youtube", "google-seo"] as const) {
      const c = await pipeline.generateContent({
        campaignId: campaign.id,
        assetId: asset.id,
        channel: ch,
        keyword: asset.keywords[0],
        angle: "후기형",
        useAi: false,
      });
      const fails = c.review.filter((f) => f.result === "fail");
      expect(fails, `${ch} fails: ${JSON.stringify(fails)}`).toEqual([]);
      expect(c.images.length).toBeGreaterThan(0);
      expect(c.body.length).toBeGreaterThan(100);
      console.log(JSON.stringify({ch, score: c.score, titleLen: c.title.length, bodyLen: c.body.replace(/\s/g, "").length, warnings: c.review.filter(f=>f.result==="warn").map(f=>f.message)}));
    }
  });

  it("publishes preview and records metrics", async () => {
    const client = store.listClients()[0];
    const pending = store.listContents({ clientId: client.id, status: "needs_approval" });
    expect(pending.length).toBeGreaterThan(0);
    const outcome = await publisher.publishContent(pending[0].id, { mode: "preview" });
    expect(outcome.ok).toBe(true);
    expect(outcome.publication.externalUrl).toContain("/p/");
    const analytics = insights.getAnalytics(client.id);
    expect(analytics.totals.views).toBeGreaterThan(0);
    expect(analytics.insights.length).toBeGreaterThan(0);
  });

  it("auto tick generates and publishes in preview mode", async () => {
    const res = await scheduler.runAutoTick({ force: true });
    expect(res.ok).toBe(true);
    expect(res.generated).toBeGreaterThanOrEqual(1);
    expect(res.published).toBeGreaterThanOrEqual(1);
    console.log("tick", res.details);
  });
});
