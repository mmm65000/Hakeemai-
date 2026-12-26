import { db } from '../db/index.ts';
import { auditLogs } from '../db/schema.ts';

export async function recordAuditLog(params: {
  tenantId?: number | null;
  userId?: number | null;
  actorEmail?: string | null;
  action: string;
  entityType: string;
  entityId?: string | number | null;
  metadata?: Record<string, unknown>;
  ipAddress?: string | null;
}): Promise<void> {
  try {
    await db.insert(auditLogs).values({
      tenantId: params.tenantId ?? null,
      userId: params.userId ?? null,
      actorEmail: params.actorEmail ?? null,
      action: params.action,
      entityType: params.entityType,
      entityId: params.entityId !== undefined && params.entityId !== null ? String(params.entityId) : null,
      metadataJson: params.metadata ?? null,
      ipAddress: params.ipAddress ?? null,
    });
  } catch (err) {
    // Never log medical payload contents to stdout
    console.error('Audit log write failed for action:', params.action, err instanceof Error ? err.message : '');
  }
}
