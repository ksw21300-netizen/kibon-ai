import { getDb } from "./db";
import { jsonParse, kstDate, newId, nowIso } from "./utils";
import type {
  Activity,
  Asset,
  Campaign,
  ChannelAccount,
  ChannelId,
  Client,
  ContentItem,
  ContentMeta,
  KeywordItem,
  MetricSnapshot,
  PlanItem,
  Publication,
  ReviewFinding,
} from "./types";

type Row = Record<string, unknown>;

/* ---------------- settings ---------------- */

export function getSetting(key: string, fallback = ""): string {
  const row = getDb().prepare("SELECT value FROM settings WHERE key = ?").get(key) as { value: string } | undefined;
  return row?.value ?? fallback;
}

export function setSetting(key: string, value: string): void {
  getDb()
    .prepare("INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value")
    .run(key, value);
}

export function getAllSettings(): Record<string, string> {
  const rows = getDb().prepare("SELECT key, value FROM settings").all() as { key: string; value: string }[];
  return Object.fromEntries(rows.map((r) => [r.key, r.value]));
}

export function setSettings(obj: Record<string, string>): void {
  const db = getDb();
  const stmt = db.prepare(
    "INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
  );
  const tx = db.transaction((entries: [string, string][]) => {
    for (const [k, v] of entries) stmt.run(k, v);
  });
  tx(Object.entries(obj));
}

/* ---------------- activity ---------------- */

export function addActivity(clientId: string, type: string, message: string, detail: Record<string, unknown> = {}): void {
  getDb()
    .prepare("INSERT INTO activity (id, client_id, type, message, detail, created_at) VALUES (?, ?, ?, ?, ?, ?)")
    .run(newId("act"), clientId, type, message, JSON.stringify(detail), nowIso());
}

export function listActivity(clientId: string, limit = 20): Activity[] {
  const rows = getDb()
    .prepare("SELECT * FROM activity WHERE client_id = ? ORDER BY created_at DESC LIMIT ?")
    .all(clientId, limit) as Row[];
  return rows.map((r) => ({
    id: r.id as string,
    clientId: r.client_id as string,
    type: r.type as string,
    message: r.message as string,
    createdAt: r.created_at as string,
  }));
}

/* ---------------- clients ---------------- */

function mapClient(r: Row): Client {
  return {
    id: r.id as string,
    name: r.name as string,
    industry: (r.industry as string) || "",
    region: (r.region as string) || "",
    website: (r.website as string) || "",
    description: (r.description as string) || "",
    brandTone: (r.brand_tone as string) || "",
    targetAudience: (r.target_audience as string) || "",
    createdAt: r.created_at as string,
  };
}

export function listClients(): Client[] {
  const rows = getDb().prepare("SELECT * FROM clients ORDER BY created_at ASC").all() as Row[];
  return rows.map(mapClient);
}

export function getClient(id: string): Client | null {
  const row = getDb().prepare("SELECT * FROM clients WHERE id = ?").get(id) as Row | undefined;
  return row ? mapClient(row) : null;
}

export function createClient(input: Partial<Client> & { name: string }): Client {
  const id = newId("cli");
  const createdAt = nowIso();
  getDb()
    .prepare(
      `INSERT INTO clients (id, name, industry, region, website, description, brand_tone, target_audience, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(
      id,
      input.name,
      input.industry ?? "",
      input.region ?? "",
      input.website ?? "",
      input.description ?? "",
      input.brandTone ?? "",
      input.targetAudience ?? "",
      createdAt,
    );
  return getClient(id)!;
}

export function updateClient(id: string, patch: Partial<Client>): Client | null {
  const current = getClient(id);
  if (!current) return null;
  const next = { ...current, ...patch };
  getDb()
    .prepare(
      `UPDATE clients SET name=?, industry=?, region=?, website=?, description=?, brand_tone=?, target_audience=? WHERE id=?`,
    )
    .run(next.name, next.industry, next.region, next.website, next.description, next.brandTone, next.targetAudience, id);
  return getClient(id);
}

/* ---------------- assets ---------------- */

function mapAsset(r: Row): Asset {
  return {
    id: r.id as string,
    clientId: r.client_id as string,
    type: (r.type as string) || "product",
    name: r.name as string,
    price: (r.price as string) || "",
    category: (r.category as string) || "",
    description: (r.description as string) || "",
    ingredients: (r.ingredients as string) || "",
    usps: jsonParse<string[]>(r.usps, []),
    facts: jsonParse<string[]>(r.facts, []),
    keywords: jsonParse<string[]>(r.keywords, []),
    forbidden: jsonParse<string[]>(r.forbidden, []),
    target: (r.target as string) || "",
    proof: jsonParse<string[]>(r.proof, []),
    links: jsonParse<string[]>(r.links, []),
    images: jsonParse<string[]>(r.images, []),
    createdAt: r.created_at as string,
  };
}

export function listAssets(clientId: string): Asset[] {
  const rows = getDb().prepare("SELECT * FROM assets WHERE client_id = ? ORDER BY created_at ASC").all(clientId) as Row[];
  return rows.map(mapAsset);
}

export function getAsset(id: string): Asset | null {
  const row = getDb().prepare("SELECT * FROM assets WHERE id = ?").get(id) as Row | undefined;
  return row ? mapAsset(row) : null;
}

export function createAsset(input: Partial<Asset> & { clientId: string; name: string }): Asset {
  const id = newId("ast");
  getDb()
    .prepare(
      `INSERT INTO assets (id, client_id, type, name, price, category, description, ingredients, usps, facts, keywords, forbidden, target, proof, links, images, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(
      id,
      input.clientId,
      input.type ?? "product",
      input.name,
      input.price ?? "",
      input.category ?? "",
      input.description ?? "",
      input.ingredients ?? "",
      JSON.stringify(input.usps ?? []),
      JSON.stringify(input.facts ?? []),
      JSON.stringify(input.keywords ?? []),
      JSON.stringify(input.forbidden ?? []),
      input.target ?? "",
      JSON.stringify(input.proof ?? []),
      JSON.stringify(input.links ?? []),
      JSON.stringify(input.images ?? []),
      nowIso(),
    );
  return getAsset(id)!;
}

export function updateAsset(id: string, patch: Partial<Asset>): Asset | null {
  const current = getAsset(id);
  if (!current) return null;
  const next = { ...current, ...patch };
  getDb()
    .prepare(
      `UPDATE assets SET type=?, name=?, price=?, category=?, description=?, ingredients=?, usps=?, facts=?, keywords=?, forbidden=?, target=?, proof=?, links=?, images=? WHERE id=?`,
    )
    .run(
      next.type,
      next.name,
      next.price,
      next.category,
      next.description,
      next.ingredients,
      JSON.stringify(next.usps),
      JSON.stringify(next.facts),
      JSON.stringify(next.keywords),
      JSON.stringify(next.forbidden),
      next.target,
      JSON.stringify(next.proof),
      JSON.stringify(next.links),
      JSON.stringify(next.images),
      id,
    );
  return getAsset(id);
}

/* ---------------- campaigns ---------------- */

function mapCampaign(r: Row): Campaign {
  return {
    id: r.id as string,
    clientId: r.client_id as string,
    assetId: r.asset_id as string,
    title: r.title as string,
    objective: (r.objective as Campaign["objective"]) || "awareness",
    status: (r.status as Campaign["status"]) || "active",
    keywords: jsonParse<KeywordItem[]>(r.keywords, []),
    channels: jsonParse<ChannelId[]>(r.channels, []),
    dailyTarget: Number(r.daily_target ?? 3),
    startDate: (r.start_date as string) || kstDate(),
    createdAt: r.created_at as string,
  };
}

export function listCampaigns(clientId: string): Campaign[] {
  const rows = getDb()
    .prepare("SELECT * FROM campaigns WHERE client_id = ? ORDER BY created_at DESC")
    .all(clientId) as Row[];
  return rows.map(mapCampaign);
}

export function getCampaign(id: string): Campaign | null {
  const row = getDb().prepare("SELECT * FROM campaigns WHERE id = ?").get(id) as Row | undefined;
  return row ? mapCampaign(row) : null;
}

export function createCampaign(
  input: Partial<Campaign> & { clientId: string; assetId: string; title: string },
): Campaign {
  const id = newId("cmp");
  getDb()
    .prepare(
      `INSERT INTO campaigns (id, client_id, asset_id, title, objective, status, keywords, channels, daily_target, start_date, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(
      id,
      input.clientId,
      input.assetId,
      input.title,
      input.objective ?? "awareness",
      input.status ?? "active",
      JSON.stringify(input.keywords ?? []),
      JSON.stringify(input.channels ?? []),
      input.dailyTarget ?? 3,
      input.startDate ?? kstDate(),
      nowIso(),
    );
  return getCampaign(id)!;
}

export function updateCampaign(id: string, patch: Partial<Campaign>): Campaign | null {
  const current = getCampaign(id);
  if (!current) return null;
  const next = { ...current, ...patch };
  getDb()
    .prepare(
      `UPDATE campaigns SET title=?, objective=?, status=?, keywords=?, channels=?, daily_target=?, start_date=? WHERE id=?`,
    )
    .run(
      next.title,
      next.objective,
      next.status,
      JSON.stringify(next.keywords),
      JSON.stringify(next.channels),
      next.dailyTarget,
      next.startDate,
      id,
    );
  return getCampaign(id);
}

/* ---------------- plans ---------------- */

function mapPlan(r: Row): PlanItem {
  return {
    id: r.id as string,
    campaignId: r.campaign_id as string,
    day: r.day as string,
    channel: r.channel as ChannelId,
    format: (r.format as string) || "",
    angle: (r.angle as string) || "",
    keyword: (r.keyword as string) || "",
    status: (r.status as PlanItem["status"]) || "planned",
    createdAt: r.created_at as string,
  };
}

export function listPlans(campaignId: string): PlanItem[] {
  const rows = getDb()
    .prepare("SELECT * FROM plans WHERE campaign_id = ? ORDER BY day ASC, created_at ASC")
    .all(campaignId) as Row[];
  return rows.map(mapPlan);
}

export function getPlan(id: string): PlanItem | null {
  const row = getDb().prepare("SELECT * FROM plans WHERE id = ?").get(id) as Row | undefined;
  return row ? mapPlan(row) : null;
}

export function createPlan(
  input: Pick<PlanItem, "campaignId" | "day" | "channel" | "format" | "angle" | "keyword">,
): PlanItem {
  const id = newId("pln");
  getDb()
    .prepare(
      `INSERT INTO plans (id, campaign_id, day, channel, format, angle, keyword, status, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, 'planned', ?)`,
    )
    .run(id, input.campaignId, input.day, input.channel, input.format, input.angle, input.keyword, nowIso());
  return getPlan(id)!;
}

export function updatePlan(id: string, patch: Partial<PlanItem>): void {
  const current = getPlan(id);
  if (!current) return;
  const next = { ...current, ...patch };
  getDb()
    .prepare("UPDATE plans SET status=?, angle=?, keyword=?, channel=? WHERE id=?")
    .run(next.status, next.angle, next.keyword, next.channel, id);
}

/* ---------------- contents ---------------- */

function mapContent(r: Row): ContentItem {
  return {
    id: r.id as string,
    campaignId: r.campaign_id as string,
    planId: (r.plan_id as string) || null,
    clientId: r.client_id as string,
    assetId: r.asset_id as string,
    channel: r.channel as ChannelId,
    format: (r.format as string) || "",
    title: (r.title as string) || "",
    body: (r.body as string) || "",
    hashtags: jsonParse<string[]>(r.hashtags, []),
    meta: jsonParse<ContentMeta>(r.meta, {}),
    images: jsonParse<string[]>(r.images, []),
    status: (r.status as ContentItem["status"]) || "draft",
    variant: (r.variant as string) || "A",
    score: Number(r.score ?? 0),
    review: jsonParse<ReviewFinding[]>(r.review, []),
    aiModel: (r.ai_model as string) || "",
    scheduledAt: (r.scheduled_at as string) || null,
    publishedAt: (r.published_at as string) || null,
    createdAt: r.created_at as string,
    updatedAt: r.updated_at as string,
  };
}

export interface ContentFilter {
  clientId?: string;
  campaignId?: string;
  channel?: string;
  status?: string;
  limit?: number;
}

export function listContents(filter: ContentFilter = {}): ContentItem[] {
  const where: string[] = [];
  const params: unknown[] = [];
  if (filter.clientId) {
    where.push("client_id = ?");
    params.push(filter.clientId);
  }
  if (filter.campaignId) {
    where.push("campaign_id = ?");
    params.push(filter.campaignId);
  }
  if (filter.channel) {
    where.push("channel = ?");
    params.push(filter.channel);
  }
  if (filter.status) {
    where.push("status = ?");
    params.push(filter.status);
  }
  const sql = `SELECT * FROM contents ${where.length ? "WHERE " + where.join(" AND ") : ""} ORDER BY created_at DESC ${
    filter.limit ? "LIMIT " + Number(filter.limit) : ""
  }`;
  const rows = getDb().prepare(sql).all(...params) as Row[];
  return rows.map(mapContent);
}

export function getContent(id: string): ContentItem | null {
  const row = getDb().prepare("SELECT * FROM contents WHERE id = ?").get(id) as Row | undefined;
  return row ? mapContent(row) : null;
}

export function insertContent(
  input: Pick<
    ContentItem,
    | "campaignId"
    | "planId"
    | "clientId"
    | "assetId"
    | "channel"
    | "format"
    | "title"
    | "body"
    | "hashtags"
    | "meta"
    | "images"
    | "status"
    | "variant"
    | "score"
    | "review"
    | "aiModel"
  > & { id?: string; createdAt?: string },
): ContentItem {
  const id = input.id ?? newId("cnt");
  const now = nowIso();
  getDb()
    .prepare(
      `INSERT INTO contents (id, campaign_id, plan_id, client_id, asset_id, channel, format, title, body, hashtags, meta, images, status, variant, score, review, ai_model, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(
      id,
      input.campaignId,
      input.planId,
      input.clientId,
      input.assetId,
      input.channel,
      input.format,
      input.title,
      input.body,
      JSON.stringify(input.hashtags),
      JSON.stringify(input.meta),
      JSON.stringify(input.images),
      input.status,
      input.variant,
      input.score,
      JSON.stringify(input.review),
      input.aiModel,
      input.createdAt ?? now,
      now,
    );
  return getContent(id)!;
}

export function updateContent(id: string, patch: Partial<ContentItem>): ContentItem | null {
  const current = getContent(id);
  if (!current) return null;
  const next = { ...current, ...patch, updatedAt: nowIso() };
  getDb()
    .prepare(
      `UPDATE contents SET title=?, body=?, hashtags=?, meta=?, images=?, status=?, variant=?, score=?, review=?, ai_model=?, scheduled_at=?, published_at=?, updated_at=? WHERE id=?`,
    )
    .run(
      next.title,
      next.body,
      JSON.stringify(next.hashtags),
      JSON.stringify(next.meta),
      JSON.stringify(next.images),
      next.status,
      next.variant,
      next.score,
      JSON.stringify(next.review),
      next.aiModel,
      next.scheduledAt,
      next.publishedAt,
      next.updatedAt,
      id,
    );
  return getContent(id);
}

export function deleteContent(id: string): void {
  const db = getDb();
  db.prepare("DELETE FROM metrics WHERE content_id = ?").run(id);
  db.prepare("DELETE FROM publications WHERE content_id = ?").run(id);
  db.prepare("DELETE FROM contents WHERE id = ?").run(id);
}

/* ---------------- publications ---------------- */

function mapPublication(r: Row): Publication {
  return {
    id: r.id as string,
    contentId: r.content_id as string,
    clientId: r.client_id as string,
    channel: r.channel as ChannelId,
    mode: (r.mode as Publication["mode"]) || "preview",
    status: (r.status as Publication["status"]) || "published",
    externalUrl: (r.external_url as string) || null,
    externalId: (r.external_id as string) || null,
    error: (r.error as string) || null,
    scheduledAt: (r.scheduled_at as string) || null,
    publishedAt: (r.published_at as string) || null,
    createdAt: r.created_at as string,
  };
}

export function listPublications(filter: { clientId?: string; contentId?: string; limit?: number } = {}): Publication[] {
  const where: string[] = [];
  const params: unknown[] = [];
  if (filter.clientId) {
    where.push("client_id = ?");
    params.push(filter.clientId);
  }
  if (filter.contentId) {
    where.push("content_id = ?");
    params.push(filter.contentId);
  }
  const sql = `SELECT * FROM publications ${where.length ? "WHERE " + where.join(" AND ") : ""} ORDER BY created_at DESC ${
    filter.limit ? "LIMIT " + Number(filter.limit) : ""
  }`;
  const rows = getDb().prepare(sql).all(...params) as Row[];
  return rows.map(mapPublication);
}

export function getPublication(id: string): Publication | null {
  const row = getDb().prepare("SELECT * FROM publications WHERE id = ?").get(id) as Row | undefined;
  return row ? mapPublication(row) : null;
}

export function insertPublication(
  input: Pick<Publication, "contentId" | "clientId" | "channel" | "mode" | "status"> &
    Partial<Pick<Publication, "externalUrl" | "externalId" | "error" | "scheduledAt" | "publishedAt">>,
): Publication {
  const id = newId("pub");
  getDb()
    .prepare(
      `INSERT INTO publications (id, content_id, client_id, channel, mode, status, external_url, external_id, error, scheduled_at, published_at, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(
      id,
      input.contentId,
      input.clientId,
      input.channel,
      input.mode,
      input.status,
      input.externalUrl ?? null,
      input.externalId ?? null,
      input.error ?? null,
      input.scheduledAt ?? null,
      input.publishedAt ?? null,
      nowIso(),
    );
  return getPublication(id)!;
}

export function updatePublication(id: string, patch: Partial<Publication>): Publication | null {
  const current = getPublication(id);
  if (!current) return null;
  const next = { ...current, ...patch };
  getDb()
    .prepare("UPDATE publications SET status=?, mode=?, external_url=?, external_id=?, error=?, published_at=? WHERE id=?")
    .run(next.status, next.mode, next.externalUrl, next.externalId, next.error, next.publishedAt, id);
  return getPublication(id);
}

/* ---------------- metrics ---------------- */

function mapMetric(r: Row): MetricSnapshot {
  return {
    id: r.id as string,
    publicationId: r.publication_id as string,
    contentId: r.content_id as string,
    channel: r.channel as ChannelId,
    views: Number(r.views ?? 0),
    likes: Number(r.likes ?? 0),
    saves: Number(r.saves ?? 0),
    comments: Number(r.comments ?? 0),
    shares: Number(r.shares ?? 0),
    clicks: Number(r.clicks ?? 0),
    conversions: Number(r.conversions ?? 0),
    rank: r.rank == null ? null : Number(r.rank),
    simulated: Number(r.simulated ?? 1),
    capturedAt: r.captured_at as string,
  };
}

export function insertMetric(input: Omit<MetricSnapshot, "id" | "capturedAt"> & { capturedAt?: string }): void {
  getDb()
    .prepare(
      `INSERT INTO metrics (id, publication_id, content_id, channel, views, likes, saves, comments, shares, clicks, conversions, rank, simulated, captured_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(
      newId("met"),
      input.publicationId,
      input.contentId,
      input.channel,
      input.views,
      input.likes,
      input.saves,
      input.comments,
      input.shares,
      input.clicks,
      input.conversions,
      input.rank,
      input.simulated,
      input.capturedAt ?? nowIso(),
    );
}

export function listLatestMetrics(clientId: string): MetricSnapshot[] {
  const rows = getDb()
    .prepare(
      `SELECT m.* FROM metrics m
       JOIN contents c ON c.id = m.content_id
       WHERE c.client_id = ?
         AND m.captured_at = (SELECT MAX(captured_at) FROM metrics m2 WHERE m2.publication_id = m.publication_id)
       ORDER BY m.captured_at DESC`,
    )
    .all(clientId) as Row[];
  return rows.map(mapMetric);
}

/* ---------------- channel accounts ---------------- */

function mapAccount(r: Row): ChannelAccount {
  return {
    id: r.id as string,
    clientId: r.client_id as string,
    channel: r.channel as ChannelId,
    handle: (r.handle as string) || "",
    status: (r.status as ChannelAccount["status"]) || "demo",
    config: jsonParse<Record<string, string>>(r.config, {}),
    updatedAt: r.updated_at as string,
  };
}

export function listAccounts(clientId: string): ChannelAccount[] {
  const rows = getDb().prepare("SELECT * FROM channel_accounts WHERE client_id = ?").all(clientId) as Row[];
  return rows.map(mapAccount);
}

export function getAccount(clientId: string, channel: ChannelId): ChannelAccount | null {
  const row = getDb()
    .prepare("SELECT * FROM channel_accounts WHERE client_id = ? AND channel = ?")
    .get(clientId, channel) as Row | undefined;
  return row ? mapAccount(row) : null;
}

export function upsertAccount(
  clientId: string,
  channel: ChannelId,
  input: { handle?: string; status?: ChannelAccount["status"]; config?: Record<string, string> },
): ChannelAccount {
  const current = getAccount(clientId, channel);
  const config = input.config ?? current?.config ?? {};
  const handle = input.handle ?? current?.handle ?? "";
  const status = input.status ?? current?.status ?? "demo";
  getDb()
    .prepare(
      `INSERT INTO channel_accounts (id, client_id, channel, handle, status, config, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(client_id, channel) DO UPDATE SET handle=excluded.handle, status=excluded.status, config=excluded.config, updated_at=excluded.updated_at`,
    )
    .run(current?.id ?? newId("acc"), clientId, channel, handle, status, JSON.stringify(config), nowIso());
  return getAccount(clientId, channel)!;
}
