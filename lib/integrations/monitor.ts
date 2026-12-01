import { prisma } from "@/lib/db/client";
import { requireScope, type ServiceContext } from "./auth";

const DAY = 86_400_000;

export async function getOverview(context: ServiceContext) {
  requireScope(context, "campaigns:read");
  const w = context.workspaceId, since = new Date(Date.now() - 7 * DAY);
  const [campaigns, active, sent, failed, skipped, clicks, recent] = await Promise.all([
    prisma.automation.count({ where: { workspaceId: w } }),
    prisma.automation.count({ where: { workspaceId: w, isActive: true } }),
    prisma.dmLog.count({ where: { workspaceId: w, status: "SENT" } }),
    prisma.dmLog.count({ where: { workspaceId: w, status: "FAILED" } }),
    prisma.dmLog.count({ where: { workspaceId: w, status: { in: ["SKIPPED_DEDUP", "SKIPPED_RATE_LIMIT", "SKIPPED_PLAN_LIMIT", "SKIPPED_NO_MATCH"] } } }),
    prisma.linkClick.count({ where: { workspaceId: w } }),
    prisma.dmLog.findMany({ where: { workspaceId: w, createdAt: { gte: since } }, select: { createdAt: true, status: true } }),
  ]);
  const days: Record<string, { sent: number; failed: number }> = {};
  for (let i = 6; i >= 0; i--) days[new Date(Date.now() - i * DAY).toISOString().slice(0, 10)] = { sent: 0, failed: 0 };
  for (const r of recent) {
    const d = days[r.createdAt.toISOString().slice(0, 10)];
    if (d && r.status === "SENT") d.sent++; else if (d && r.status === "FAILED") d.failed++;
  }
  return { campaigns, active, sent, failed, skipped, clicks, ctr: sent ? Math.round((clicks / sent) * 1000) / 10 : 0, last7: days };
}

export async function listLogs(context: ServiceContext, status?: string, limit = 50) {
  requireScope(context, "campaigns:read");
  const ok = ["PENDING", "SENT", "FAILED", "SKIPPED_DEDUP", "SKIPPED_RATE_LIMIT", "SKIPPED_PLAN_LIMIT", "SKIPPED_NO_MATCH"];
  return prisma.dmLog.findMany({
    where: { workspaceId: context.workspaceId, ...(status && ok.includes(status) ? { status: status as "SENT" } : {}) },
    select: { id: true, commenterName: true, commentText: true, matchedKeyword: true, status: true, errorMessage: true,
      publicReplyError: true, dmSentAt: true, createdAt: true, automation: { select: { id: true, name: true } } },
    orderBy: { createdAt: "desc" }, take: Math.min(Math.max(limit, 1), 200),
  });
}

// CRM view: one row per person who commented, built from the DM log.
export async function listContacts(context: ServiceContext) {
  requireScope(context, "campaigns:read");
  const rows = await prisma.dmLog.findMany({
    where: { workspaceId: context.workspaceId },
    select: { commenterId: true, commenterName: true, status: true, matchedKeyword: true, createdAt: true, automation: { select: { name: true } } },
    orderBy: { createdAt: "desc" }, take: 5000,
  });
  const map = new Map<string, { id: string; name: string | null; comments: number; dmsSent: number; failed: number; keywords: Set<string>; campaigns: Set<string>; lastSeen: Date; firstSeen: Date }>();
  for (const r of rows) {
    const c = map.get(r.commenterId) ?? { id: r.commenterId, name: r.commenterName, comments: 0, dmsSent: 0, failed: 0, keywords: new Set(), campaigns: new Set(), lastSeen: r.createdAt, firstSeen: r.createdAt };
    c.comments++; if (r.status === "SENT") c.dmsSent++; if (r.status === "FAILED") c.failed++;
    if (r.matchedKeyword) c.keywords.add(r.matchedKeyword); if (r.automation?.name) c.campaigns.add(r.automation.name);
    if (r.createdAt < c.firstSeen) c.firstSeen = r.createdAt; c.name ??= r.commenterName;
    map.set(r.commenterId, c);
  }
  return [...map.values()].map(c => ({ ...c, keywords: [...c.keywords], campaigns: [...c.campaigns] })).sort((a, b) => +b.lastSeen - +a.lastSeen);
}
