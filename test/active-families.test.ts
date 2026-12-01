import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it, vi } from "vitest";
import { buildSnapshot, type Inputs } from "@/services/protocol";
import { lendingTerms } from "@/services/lending";
import { buildAssessment } from "@/services/assessments";
import * as collaterals from "@/services/collaterals";
import { toRow } from "@/lib/rows";
import { GET } from "@/pages/api/collateral/[slug].json";
import { GET as listGET } from "@/pages/api/collaterals.json";
import positionsBlock from "@/blocks/system/positions";
import type { ApiPosition } from "@/upstream/frankencoin";

const fixture = (name: string) => JSON.parse(readFileSync(new URL(`./fixtures/active-families/${name}.json`, import.meta.url), "utf8"));
const metadata = fixture("metadata");
const inputs: Inputs = { positions: fixture("positions").list, stats: fixture("stats").map, collaterals: [], prices: [], challenges: [], now: Date.parse(metadata.fetchedAt) / 1000 };
const independent = fixture("independent-totals");
const BOSS = "0x2e880962a9609aa3eab4def919fe9e917e99073b";
const excluded = "0x88349ccd4d45d00e8aaab64259fa3f798da51680";
const unit = (n: number) => (BigInt(n) * 10n ** 18n).toString();
const base = inputs.positions.find((p) => p.collateral.toLowerCase() === BOSS && p.isOriginal && !p.closed)!;
const root = (overrides: Partial<ApiPosition> = {}): ApiPosition => ({ ...base, position: "0xaaa", original: "0xaaa", start: 1, expiration: 1000, minted: unit(100), limitForClones: unit(1000), reserveContribution: 200000, ...overrides });
const clone = (overrides: Partial<ApiPosition> = {}): ApiPosition => ({ ...root(), position: "0xbbb", isOriginal: false, isClone: true, minted: unit(200), reserveContribution: 400000, ...overrides });
const snapshot = (positions: ApiPosition[]) => buildSnapshot({ ...inputs, positions, stats: null, now: 500 }).get(BOSS)!;
afterEach(() => vi.restoreAllMocks());

describe("active original families — captured live indexer regression", () => {
  it("matches independent exact-decimal calculations for every captured asset", () => {
    const snap = buildSnapshot(inputs);
    expect(inputs.positions).toHaveLength(fixture("positions").num);
    for (const [address, expected] of Object.entries(independent) as [string, { limit: string; gross: string; remaining: string; reserve: string; withdrawable: string; activePositions: string[] }][]) {
      const live = snap.get(address)!;
      expect(live.totalLimitZchf, address).toBeCloseTo(Number(expected.limit), 2);
      expect(live.totalMintedZchf, address).toBeCloseTo(Number(expected.gross), 2);
      expect(live.remainingLimitZchf, address).toBeCloseTo(Number(expected.remaining), 2);
      expect(live.positions.list.filter((p) => p.status === "active").map((p) => p.address.toLowerCase()).sort()).toEqual([...expected.activePositions].sort());
      // Reserve splits require a complete feed; the separate exact fixture still records all calculations.
      if (!live.reconciliation.divergent) {
        expect(lendingTerms(live).reserveRequired, address).toBeCloseTo(Number(expected.reserve), 2);
        expect(lendingTerms(live).outsideReserve, address).toBeCloseTo(Number(expected.withdrawable), 2);
      }
    }
  });

  it("includes every open position: no outstanding debt is hidden behind a closed original", () => {
    const snap = buildSnapshot(inputs);
    const DQTS = inputs.positions.find((p) => p.collateralSymbol === "DQTS")!.collateral.toLowerCase();
    expect(snap.get(DQTS)).toMatchObject({ totalMintedZchf: 3_520_000, totalLimitZchf: 5_000_000, remainingLimitZchf: 1_480_000 });
    expect(collaterals.deriveLifecycle(snap.get(DQTS)!)).toBe("live");
    const open = inputs.positions.filter((p) => !p.closed && !p.denied && p.start <= inputs.now! && inputs.now! < p.expiration);
    const total = [...snap.values()].filter((l) => l.positions.total > 0).reduce((n, l) => n + l.totalMintedZchf, 0);
    expect(total).toBeCloseTo(open.reduce((n, p) => n + Number(p.minted) / 1e18, 0), 0);
  });

  it("counts BOSS's three live original limits once, including original and clone debt", () => {
    const live = buildSnapshot(inputs).get(BOSS)!;
    expect(live).toMatchObject({ totalLimitZchf: 7_500_000, totalMintedZchf: 3_981_969, remainingLimitZchf: 3_518_031 });
    expect(lendingTerms(live)).toMatchObject({ reserveRequired: 1_592_787.6, outsideReserve: 2_389_181.4 });
    expect(live.positions.active).toBe(4);
    const closedClone = live.positions.list.find((p) => p.address.toLowerCase() === excluded)!;
    expect(closedClone).toMatchObject({ isOriginal: false, status: "closed", original: "0x44bfc2a260f091f8365ba8b240cd9491903467b9" });
    expect(live.positions.list.find((p) => p.address.toLowerCase() === closedClone.original)!.status).not.toBe("active");
    expect(inputs.stats![BOSS]!.totalLimit).toBe(9_500_000); // historical aggregate must not win
  });

  it("does not use assessment frontmatter limits for monitoring, even when live data is absent", () => {
    const assessment = buildAssessment(readFileSync(new URL("./fixtures/current-schema/BOSS.md", import.meta.url), "utf8"), "assessments/draft/BOSS.md", "draft", "BOSS", null, metadata.fetchedAt.slice(0, 10));
    assessment.data.params.globalMintingLimit = 123;
    const record = collaterals.join([assessment], buildSnapshot(inputs)).find((r) => r.assessment)!;
    expect(toRow(record).totalLimitZchf).toBe(7_500_000);
    expect(toRow({ ...record, live: null }).totalLimitZchf).toBeNull();
  });

  it("uses the same figures in the detail API, overview rows and active/history table", async () => {
    const records = collaterals.join([], buildSnapshot(inputs));
    const record = records.find((r) => r.address === BOSS)!;
    vi.spyOn(collaterals, "bySlug").mockResolvedValue(record);
    const response = await GET({ params: { slug: record.slug } } as never);
    const payload = await response.json();
    expect(payload.collateral).toEqual(JSON.parse(JSON.stringify(toRow(record))));
    expect(payload.collateral).toMatchObject({ totalLimitZchf: 7_500_000, mintedZchf: 3_981_969, reserveRequiredZchf: 1_592_787.6, outsideReserveZchf: 2_389_181.4, remainingLimitZchf: 3_518_031, positionsOpen: 4 });
    expect(payload.live.totalLimitZchf).toBe(payload.collateral.totalLimitZchf);
    vi.spyOn(collaterals, "all").mockResolvedValue({ records: [record], assessmentsHead: null, assessmentsFetchedAt: null, assessmentFailures: [], protocolFetchedAt: metadata.fetchedAt, protocolDegraded: [], unattributedActiveChallenges: 0, warnings: [] });
    const overview = await (await listGET({} as never)).json();
    expect(overview.collaterals[0]).toMatchObject({ totalLimitZchf: 7_500_000, mintedZchf: 3_981_969, reserveRequiredZchf: 1_592_787.6, outsideReserveZchf: 2_389_181.4, remainingLimitZchf: 3_518_031 });
    const table = (await positionsBlock.load({ record } as never))!;
    expect(table.active).toHaveLength(4);
    expect(table.active.some((p) => p.address.toLowerCase() === excluded)).toBe(false);
    expect(table.inactive.some((p) => p.address.toLowerCase() === excluded)).toBe(true);
  });
});

describe("family lifecycle and recursive ancestry", () => {
  it.each([
    { denied: true }, { archived: true }, { expiration: 500 }, { start: 501 },
  ])("excludes a whole inactive original family: %j", (state) => {
    const live = snapshot([root(state), clone(), clone({ position: "0xccc", original: "0xbbb" })]);
    expect(live.totalLimitZchf).toBe(0);
    expect(live.totalMintedZchf).toBe(0);
    expect(live.totalCollateral).toBe(0);
    expect(live.positions.active).toBe(0);
    expect(live.safety).toBeNull();
    expect(lendingTerms(live)).toMatchObject({ reserveRequired: 0, outsideReserve: 0 });
  });
  it("keeps open clones of a closed original, with the family limit counted once", () => {
    const live = snapshot([root({ closed: true, minted: "0" }), clone(), clone({ position: "0xccc", original: "0xbbb", minted: unit(50) })]);
    expect(live).toMatchObject({ totalLimitZchf: 1000, totalMintedZchf: 250, remainingLimitZchf: 750 });
    expect(live.positions.active).toBe(2);
    expect(live.positions.list.find((p) => p.address === "0xaaa")!.status).toBe("closed");
    expect(lendingTerms(live)).toMatchObject({ reserveRequired: 100, outsideReserve: 150 });
  });
  it("drops a closed original's limit once its last clone is closed", () => {
    const live = snapshot([root({ closed: true }), clone({ closed: true })]);
    expect(live).toMatchObject({ totalLimitZchf: 0, totalMintedZchf: 0 });
    expect(live.positions.active).toBe(0);
  });
  it("resolves nested/mixed-case ancestry, ignores repeated clone capacity and weighs each reserve", () => {
    const live = snapshot([clone({ position: "0xccc", original: "0xBbB", minted: unit(50) }), clone(), root()]);
    expect(live.totalLimitZchf).toBe(1000);
    expect(live.totalMintedZchf).toBe(350);
    expect(live.remainingLimitZchf).toBe(650);
    expect(lendingTerms(live)).toMatchObject({ reserveRequired: 120, outsideReserve: 230 });
    expect(live.positions.list.every((p) => p.original === "0xaaa")).toBe(true);
  });
  it.each([{ closed: true }, { denied: true }, { archived: true }, { expiration: 500 }])("excludes inactive clones but retains their active root: %j", (state) => {
    const live = snapshot([root(), clone(state)]);
    expect(live).toMatchObject({ totalLimitZchf: 1000, totalMintedZchf: 100, remainingLimitZchf: 900 });
    expect(lendingTerms(live)).toMatchObject({ reserveRequired: 20, outsideReserve: 80 });
  });
  it("fails closed for missing/cyclic roots and never substitutes assessment or stats limits", () => {
    const orphan = clone({ original: "0xmissing" });
    const cycle = clone({ position: "0xccc", original: "0xbbb" });
    const unresolved = snapshot([orphan, cycle]);
    expect(unresolved.positions.active).toBe(0);
    expect(unresolved.reconciliation.divergent).toBe(true);
    expect(unresolved.reconciliation.note).toContain("ancestry");
    expect(snapshot([clone({ original: "0xccc" }), cycle]).reconciliation.divergent).toBe(true);
    const live = buildSnapshot({ ...inputs, positions: [root(), clone()], now: 500 }).get(BOSS)!;
    expect(live.totalLimitZchf).toBe(1000);
    expect(live.totalMintedZchf).toBe(300);
  });
  it("does not clamp negative remaining capacity or treat temporary cooldown as closure", () => {
    const live = snapshot([root({ minted: unit(1100), cooldown: 900 })]);
    expect(live.remainingLimitZchf).toBe(-100);
    expect(live.positions.active).toBe(1);
  });
});
