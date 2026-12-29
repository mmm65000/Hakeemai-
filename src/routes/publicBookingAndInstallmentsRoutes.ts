import { randomBytes } from 'node:crypto';
import { Router, type Request, type Response } from 'express';
import { z } from 'zod';
import { and, asc, desc, eq, isNull, ne } from 'drizzle-orm';
import { db } from '../db/index.ts';
import {
  appointmentServices,
  appointments,
  branches,
  doctorSchedules,
  doctors,
  invoiceInstallments,
  invoices,
  notifications,
  onlineBookingRequests,
  patients,
  payments,
  specialties,
  tenants,
} from '../db/schema.ts';
import { checkRateLimit } from '../lib/cryptoAuth.ts';
import { ensurePlatformAndDemoSeed } from '../db/seedDemo.ts';
import {
  requireAuth,
  requirePermission,
  requireTenant,
  type AuthRequest,
} from '../middleware/auth.ts';
import {
  parsePositiveInt,
  rejectCrossTenantPayload,
} from '../utils/tenantGuard.ts';
import { hasAppointmentOverlap } from '../utils/clinicalLogic.ts';
import {
  computeAvailablePublicSlots,
  computeSmartQueueEstimate,
  extractPhoneDigits,
  formatQueueTicketCode,
  generateInstallmentSchedule,
  matchesTrackingPhone,
  resolveInstallmentDisplayStatus,
} from '../utils/bookingAndInstallmentsLogic.ts';
import { recordAuditLog } from '../services/auditService.ts';

export const publicBookingRouter = Router();
export const tenantBookingAndInstallmentsRouter = Router();

function clientIpKey(req: Request, prefix: string): string {
  return `${prefix}:${req.ip || 'unknown'}`;
}

function generateTrackingCode(): string {
  const part1 = randomBytes(2).toString('hex').toUpperCase();
  const part2 = randomBytes(2).toString('hex').toUpperCase();
  return `HKM-${part1}-${part2}`;
}

const slugSchema = z
  .string()
  .trim()
  .toLowerCase()
  .regex(/^[a-z0-9-]{2,80}$/, 'معرف رابط العيادة غير صالح.');

const isoDateSchema = z
  .string()
  .trim()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'صيغة التاريخ يجب أن تكون YYYY-MM-DD.');

const timeSchema = z
  .string()
  .trim()
  .regex(/^([01]\d|2[0-3]):([0-5]\d)$/, 'صيغة الوقت يجب أن تكون HH:mm.');

// ============================================================================
// 1. PUBLIC ONLINE PATIENT BOOKING & SMART DAILY QUEUE ENDPOINTS
//    (Unauthenticated, rate-limited, strictly scoped, zero patient PII leakage)
// ============================================================================

publicBookingRouter.get('/clinics', async (req: Request, res: Response) => {
  if (!checkRateLimit(clientIpKey(req, 'pub_clinics'), 60, 60_000)) {
    res.status(429).json({ error: 'تم تجاوز الحد المسموح للطلبات. يرجى المحاولة بعد قليل.' });
    return;
  }

  try {
    await ensurePlatformAndDemoSeed();
    const activeClinics = await db
      .select({
        slug: tenants.slug,
        nameAr: tenants.nameAr,
        nameEn: tenants.nameEn,
        phone: tenants.phone,
        address: tenants.address,
        currency: tenants.currency,
        isDemo: tenants.isDemo,
      })
      .from(tenants)
      .where(and(eq(tenants.isActive, true), isNull(tenants.deletedAt)))
      .orderBy(asc(tenants.id))
      .limit(30);

    res.json({ clinics: activeClinics });
  } catch (err) {
    console.error('GET /api/public/clinics failed:', err);
    res.status(500).json({ error: 'تعذر تحميل قائمة العيادات المتاحة للحجز.' });
  }
});

publicBookingRouter.get('/clinics/:slug', async (req: Request, res: Response) => {
  if (!checkRateLimit(clientIpKey(req, 'pub_clinic_detail'), 60, 60_000)) {
    res.status(429).json({ error: 'تم تجاوز الحد المسموح للطلبات. يرجى المحاولة بعد قليل.' });
    return;
  }

  const parsedSlug = slugSchema.safeParse(req.params.slug);
  if (!parsedSlug.success) {
    res.status(400).json({ error: 'رابط العيادة غير صالح.' });
    return;
  }

  try {
    await ensurePlatformAndDemoSeed();
    const [clinic] = await db
      .select({
        id: tenants.id,
        slug: tenants.slug,
        nameAr: tenants.nameAr,
        nameEn: tenants.nameEn,
        phone: tenants.phone,
        address: tenants.address,
        currency: tenants.currency,
        workingHoursJson: tenants.workingHoursJson,
        isDemo: tenants.isDemo,
      })
      .from(tenants)
      .where(
        and(
          eq(tenants.slug, parsedSlug.data),
          eq(tenants.isActive, true),
          isNull(tenants.deletedAt),
        ),
      )
      .limit(1);

    if (!clinic) {
      res.status(404).json({ error: 'العيادة المطلوبة غير متاحة حالياً للحجز الإلكتروني.' });
      return;
    }

    const [clinicBranches, clinicSpecs, clinicDoctors, clinicServices] = await Promise.all([
      db
        .select({
          id: branches.id,
          nameAr: branches.nameAr,
          nameEn: branches.nameEn,
          address: branches.address,
          phone: branches.phone,
          isMain: branches.isMain,
        })
        .from(branches)
        .where(
          and(
            eq(branches.tenantId, clinic.id),
            eq(branches.isActive, true),
            isNull(branches.deletedAt),
          ),
        )
        .orderBy(desc(branches.isMain), asc(branches.id)),
      db
        .select({
          id: specialties.id,
          nameAr: specialties.nameAr,
          nameEn: specialties.nameEn,
          defaultDurationMin: specialties.defaultDurationMin,
        })
        .from(specialties)
        .where(and(eq(specialties.tenantId, clinic.id), eq(specialties.isActive, true))),
      db
        .select({
          id: doctors.id,
          fullName: doctors.fullName,
          qualification: doctors.qualification,
          experienceYears: doctors.experienceYears,
          consultationFee: doctors.consultationFee,
          branchId: doctors.branchId,
          specialtyId: doctors.specialtyId,
          avatarUrl: doctors.avatarUrl,
        })
        .from(doctors)
        .where(
          and(
            eq(doctors.tenantId, clinic.id),
            eq(doctors.isActive, true),
            isNull(doctors.deletedAt),
          ),
        )
        .orderBy(asc(doctors.id)),
      db
        .select({
          id: appointmentServices.id,
          specialtyId: appointmentServices.specialtyId,
          nameAr: appointmentServices.nameAr,
          nameEn: appointmentServices.nameEn,
          price: appointmentServices.price,
          durationMin: appointmentServices.durationMin,
        })
        .from(appointmentServices)
        .where(
          and(
            eq(appointmentServices.tenantId, clinic.id),
            eq(appointmentServices.isCatalogItem, true),
          ),
        )
        .orderBy(asc(appointmentServices.id)),
    ]);

    const specMap = new Map(clinicSpecs.map((s) => [s.id, s]));

    res.json({
      clinic: {
        slug: clinic.slug,
        nameAr: clinic.nameAr,
        nameEn: clinic.nameEn,
        phone: clinic.phone,
        address: clinic.address,
        currency: clinic.currency,
        workingHours: clinic.workingHoursJson,
        isDemo: clinic.isDemo,
      },
      branches: clinicBranches,
      specialties: clinicSpecs,
      doctors: clinicDoctors.map((d) => ({
        ...d,
        specialtyNameAr: d.specialtyId ? specMap.get(d.specialtyId)?.nameAr ?? 'طب عام' : 'طب عام',
        specialtyNameEn: d.specialtyId
          ? specMap.get(d.specialtyId)?.nameEn ?? 'General Medicine'
          : 'General Medicine',
      })),
      services: clinicServices,
    });
  } catch (err) {
    console.error('GET /api/public/clinics/:slug failed:', err);
    res.status(500).json({ error: 'تعذر تحميل بيانات بوابة حجز العيادة.' });
  }
});

publicBookingRouter.get('/clinics/:slug/availability', async (req: Request, res: Response) => {
  if (!checkRateLimit(clientIpKey(req, 'pub_avail'), 90, 60_000)) {
    res.status(429).json({ error: 'تم تجاوز الحد المسموح للطلبات. يرجى المحاولة بعد قليل.' });
    return;
  }

  const parsedSlug = slugSchema.safeParse(req.params.slug);
  const doctorId = parsePositiveInt(req.query.doctorId);
  const parsedDate = isoDateSchema.safeParse(req.query.date);

  if (!parsedSlug.success || !doctorId || !parsedDate.success) {
    res.status(400).json({ error: 'يرجى تحديد الطبيب والتاريخ بصيغة صحيحة لعرض المواعيد المتاحة.' });
    return;
  }

  try {
    const [clinic] = await db
      .select({
        id: tenants.id,
        workingHoursJson: tenants.workingHoursJson,
      })
      .from(tenants)
      .where(
        and(
          eq(tenants.slug, parsedSlug.data),
          eq(tenants.isActive, true),
          isNull(tenants.deletedAt),
        ),
      )
      .limit(1);

    if (!clinic) {
      res.status(404).json({ error: 'العيادة غير موجودة.' });
      return;
    }

    const [doc] = await db
      .select({ id: doctors.id })
      .from(doctors)
      .where(
        and(
          eq(doctors.id, doctorId),
          eq(doctors.tenantId, clinic.id),
          eq(doctors.isActive, true),
          isNull(doctors.deletedAt),
        ),
      )
      .limit(1);

    if (!doc) {
      res.status(404).json({ error: 'الطبيب المحدد غير متاح في هذه العيادة.' });
      return;
    }

    const dateStr = parsedDate.data;
    const dayOfWeek = new Date(`${dateStr}T00:00:00Z`).getUTCDay();

    const [schedRows, existingAppts, existingOnlineReqs] = await Promise.all([
      db
        .select({
          startTime: doctorSchedules.startTime,
          endTime: doctorSchedules.endTime,
          slotDurationMin: doctorSchedules.slotDurationMin,
          isLeaveDay: doctorSchedules.isLeaveDay,
        })
        .from(doctorSchedules)
        .where(
          and(
            eq(doctorSchedules.tenantId, clinic.id),
            eq(doctorSchedules.doctorId, doctorId),
            eq(doctorSchedules.dayOfWeek, dayOfWeek),
          ),
        )
        .limit(1),
      db
        .select({
          startTime: appointments.startTime,
          durationMin: appointments.durationMin,
          status: appointments.status,
        })
        .from(appointments)
        .where(
          and(
            eq(appointments.tenantId, clinic.id),
            eq(appointments.doctorId, doctorId),
            eq(appointments.appointmentDate, dateStr),
            ne(appointments.status, 'CANCELLED'),
          ),
        ),
      db
        .select({
          startTime: onlineBookingRequests.startTime,
          durationMin: onlineBookingRequests.durationMin,
          status: onlineBookingRequests.status,
          queueNumber: onlineBookingRequests.queueNumber,
        })
        .from(onlineBookingRequests)
        .where(
          and(
            eq(onlineBookingRequests.tenantId, clinic.id),
            eq(onlineBookingRequests.doctorId, doctorId),
            eq(onlineBookingRequests.appointmentDate, dateStr),
          ),
        ),
    ]);

    const schedule = schedRows[0] ?? {
      startTime: clinic.workingHoursJson?.start || '09:00',
      endTime: clinic.workingHoursJson?.end || '21:00',
      slotDurationMin: 20,
      isLeaveDay: dayOfWeek === 5,
    };

    // Pending online requests (not yet converted to official appointments) also reserve their slot
    const pendingOnlineOccupied = existingOnlineReqs
      .filter((r) => r.status === 'PENDING_RECEPTION')
      .map((r) => ({ startTime: r.startTime, durationMin: r.durationMin }));

    const occupied = [
      ...existingAppts.map((a) => ({ startTime: a.startTime, durationMin: a.durationMin })),
      ...pendingOnlineOccupied,
    ];

    const availableSlots = computeAvailablePublicSlots({
      schedule,
      occupied,
      requestedDurationMin: schedule.slotDurationMin,
    });

    const activeApptWaiting = existingAppts.filter(
      (a) => a.status !== 'COMPLETED' && a.status !== 'NO_SHOW',
    ).length;
    const activeOnlineWaiting = pendingOnlineOccupied.length;
    const activeQueueDepth = activeApptWaiting + activeOnlineWaiting;

    const maxOnlineQueue = existingOnlineReqs.reduce(
      (mx, r) => Math.max(mx, r.queueNumber),
      existingAppts.length,
    );
    const nextQueueNumber = maxOnlineQueue + 1;

    res.json({
      date: dateStr,
      doctorId,
      isLeaveDay: schedule.isLeaveDay,
      slotDurationMin: schedule.slotDurationMin,
      availableSlots,
      activeQueueDepth,
      nextQueueCode: formatQueueTicketCode(nextQueueNumber),
      estimatedWaitMinutes: activeQueueDepth * (schedule.slotDurationMin || 20),
    });
  } catch (err) {
    console.error('GET /api/public/clinics/:slug/availability failed:', err);
    res.status(500).json({ error: 'تعذر حساب الفترات الزمنية المتاحة.' });
  }
});

const publicBookBodySchema = z.object({
  doctorId: z.number().int().positive(),
  branchId: z.number().int().positive().nullable().optional(),
  patientFullName: z.string().trim().min(3, 'يرجى إدخال الاسم الثلاثي للمريض.').max(120),
  patientPhone: z
    .string()
    .trim()
    .min(8, 'يرجى إدخال رقم هاتف صحيح للتواصل وتأكيد الدور.')
    .max(24),
  patientGender: z.enum(['male', 'female']).default('male'),
  patientDateOfBirth: z
    .string()
    .trim()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .optional(),
  serviceName: z.string().trim().min(2).max(140).optional(),
  appointmentDate: isoDateSchema,
  startTime: timeSchema,
  reason: z.string().trim().max(400).optional(),
});

publicBookingRouter.post('/clinics/:slug/book', async (req: Request, res: Response) => {
  if (!checkRateLimit(clientIpKey(req, 'pub_book_submit'), 15, 10 * 60_000)) {
    res.status(429).json({
      error: 'تم إرسال عدد كبير من طلبات الحجز من هذا الجهاز. يرجى الانتظار دقائق والمحاولة مجدداً.',
    });
    return;
  }

  const parsedSlug = slugSchema.safeParse(req.params.slug);
  const parsedBody = publicBookBodySchema.safeParse(req.body);

  if (!parsedSlug.success) {
    res.status(400).json({ error: 'رابط العيادة غير صالح.' });
    return;
  }
  if (!parsedBody.success) {
    res.status(400).json({
      error: parsedBody.error.issues[0]?.message ?? 'يرجى التحقق من بيانات الحجز المدخلة.',
    });
    return;
  }

  const input = parsedBody.data;
  const phoneDigits = extractPhoneDigits(input.patientPhone);
  if (phoneDigits.length < 8 || phoneDigits.length > 16) {
    res.status(400).json({ error: 'رقم الهاتف المدخل غير مكتمل.' });
    return;
  }

  const todayIso = new Date().toISOString().slice(0, 10);
  if (input.appointmentDate < todayIso) {
    res.status(400).json({ error: 'لا يمكن حجز موعد في تاريخ سابق لليوم.' });
    return;
  }

  try {
    const [clinic] = await db
      .select()
      .from(tenants)
      .where(
        and(
          eq(tenants.slug, parsedSlug.data),
          eq(tenants.isActive, true),
          isNull(tenants.deletedAt),
        ),
      )
      .limit(1);

    if (!clinic) {
      res.status(404).json({ error: 'العيادة غير متاحة حالياً لاستقبال الحجوزات.' });
      return;
    }

    const [doc] = await db
      .select()
      .from(doctors)
      .where(
        and(
          eq(doctors.id, input.doctorId),
          eq(doctors.tenantId, clinic.id),
          eq(doctors.isActive, true),
          isNull(doctors.deletedAt),
        ),
      )
      .limit(1);

    if (!doc) {
      res.status(404).json({ error: 'الطبيب المختار غير متاح.' });
      return;
    }

    let resolvedBranchId = input.branchId ?? doc.branchId ?? null;
    if (resolvedBranchId) {
      const [br] = await db
        .select({ id: branches.id })
        .from(branches)
        .where(
          and(
            eq(branches.id, resolvedBranchId),
            eq(branches.tenantId, clinic.id),
            isNull(branches.deletedAt),
          ),
        )
        .limit(1);
      if (!br) resolvedBranchId = doc.branchId ?? null;
    }

    // Lookup matching service fee/duration if available
    const [matchedService] = input.serviceName
      ? await db
          .select()
          .from(appointmentServices)
          .where(
            and(
              eq(appointmentServices.tenantId, clinic.id),
              eq(appointmentServices.nameAr, input.serviceName),
            ),
          )
          .limit(1)
      : [];

    const durationMin = matchedService?.durationMin ?? 20;
    const estimatedFee = matchedService?.price ?? doc.consultationFee ?? '500';
    const serviceName = input.serviceName || matchedService?.nameAr || 'كشف طبي استشاري';

    const createdTicket = await db.transaction(async (tx) => {
      const [dayAppts, dayReqs] = await Promise.all([
        tx
          .select({
            id: appointments.id,
            startTime: appointments.startTime,
            durationMin: appointments.durationMin,
            status: appointments.status,
          })
          .from(appointments)
          .where(
            and(
              eq(appointments.tenantId, clinic.id),
              eq(appointments.doctorId, doc.id),
              eq(appointments.appointmentDate, input.appointmentDate),
              ne(appointments.status, 'CANCELLED'),
            ),
          ),
        tx
          .select({
            id: onlineBookingRequests.id,
            startTime: onlineBookingRequests.startTime,
            durationMin: onlineBookingRequests.durationMin,
            status: onlineBookingRequests.status,
            queueNumber: onlineBookingRequests.queueNumber,
          })
          .from(onlineBookingRequests)
          .where(
            and(
              eq(onlineBookingRequests.tenantId, clinic.id),
              eq(onlineBookingRequests.doctorId, doc.id),
              eq(onlineBookingRequests.appointmentDate, input.appointmentDate),
            ),
          ),
      ]);

      const activeIntervals = [
        ...dayAppts.map((a) => ({
          id: a.id,
          startTime: a.startTime,
          durationMin: a.durationMin,
          status: a.status,
        })),
        ...dayReqs
          .filter((r) => r.status === 'PENDING_RECEPTION')
          .map((r) => ({
            id: 1_000_000 + r.id,
            startTime: r.startTime,
            durationMin: r.durationMin,
            status: 'PENDING',
          })),
      ];

      if (hasAppointmentOverlap(activeIntervals, input.startTime, durationMin)) {
        throw new Error('SLOT_TAKEN');
      }

      const maxQueue = dayReqs.reduce(
        (mx, r) => Math.max(mx, r.queueNumber),
        dayAppts.length,
      );
      const nextQueueNumber = maxQueue + 1;
      const queueCode = formatQueueTicketCode(nextQueueNumber);
      const trackingCode = generateTrackingCode();

      const [inserted] = await tx
        .insert(onlineBookingRequests)
        .values({
          tenantId: clinic.id,
          branchId: resolvedBranchId,
          doctorId: doc.id,
          specialtyId: doc.specialtyId,
          trackingCode,
          queueNumber: nextQueueNumber,
          queueCode,
          patientFullName: input.patientFullName,
          patientPhone: input.patientPhone,
          patientPhoneDigits: phoneDigits,
          patientGender: input.patientGender,
          patientDateOfBirth: input.patientDateOfBirth || '1990-01-01',
          serviceName,
          estimatedFee: String(estimatedFee),
          appointmentDate: input.appointmentDate,
          startTime: input.startTime,
          durationMin,
          reason: input.reason || null,
          status: 'PENDING_RECEPTION',
        })
        .returning();

      await tx.insert(notifications).values({
        tenantId: clinic.id,
        type: 'APPOINTMENT',
        title: `حجز إلكتروني جديد — دور ${queueCode}`,
        message: `طلب حجز أونلاين للمريض ${input.patientFullName} مع ${doc.fullName} بتاريخ ${input.appointmentDate} (${input.startTime}) بانتظار تأكيد الاستقبال.`,
      });

      const completedBefore = dayAppts.filter(
        (a) => a.status === 'COMPLETED' || a.status === 'NO_SHOW',
      ).length;
      const estimate = computeSmartQueueEstimate({
        queueNumber: nextQueueNumber,
        completedOrCancelledBeforeCount: completedBefore,
        avgSlotDurationMin: durationMin,
      });

      return { inserted, estimate };
    });

    res.status(201).json({
      ticket: {
        trackingCode: createdTicket.inserted.trackingCode,
        queueNumber: createdTicket.inserted.queueNumber,
        queueCode: createdTicket.inserted.queueCode,
        status: createdTicket.inserted.status,
        clinicNameAr: clinic.nameAr,
        clinicSlug: clinic.slug,
        currency: clinic.currency,
        doctorName: doc.fullName,
        patientFullName: createdTicket.inserted.patientFullName,
        serviceName: createdTicket.inserted.serviceName,
        estimatedFee: createdTicket.inserted.estimatedFee,
        appointmentDate: createdTicket.inserted.appointmentDate,
        startTime: createdTicket.inserted.startTime,
        patientsAhead: createdTicket.estimate.patientsAhead,
        estimatedWaitMinutes: createdTicket.estimate.estimatedWaitMinutes,
      },
    });
  } catch (err) {
    if (err instanceof Error && err.message === 'SLOT_TAKEN') {
      res.status(409).json({
        error: 'الفترة الزمنية المختارة تم حجزها للتو. يرجى اختيار وقت آخر من المواعيد المتاحة.',
      });
      return;
    }
    console.error('POST /api/public/clinics/:slug/book failed:', err);
    res.status(500).json({ error: 'تعذر إتمام طلب الحجز الإلكتروني.' });
  }
});

publicBookingRouter.get('/bookings/track/:trackingCode', async (req: Request, res: Response) => {
  if (!checkRateLimit(clientIpKey(req, 'pub_track'), 40, 60_000)) {
    res.status(429).json({ error: 'تم تجاوز الحد المسموح للطلبات. يرجى المحاولة بعد قليل.' });
    return;
  }

  const rawCode = String(req.params.trackingCode || '')
    .trim()
    .toUpperCase();
  const rawPhone = String(req.query.phone || '').trim();

  if (!/^[A-Z0-9-]{6,24}$/.test(rawCode) || extractPhoneDigits(rawPhone).length < 4) {
    res.status(400).json({
      error: 'يرجى إدخال كود متابعة الحجز وآخر 4 أرقام على الأقل من رقم الهاتف المسجل.',
    });
    return;
  }

  try {
    const [booking] = await db
      .select()
      .from(onlineBookingRequests)
      .where(eq(onlineBookingRequests.trackingCode, rawCode))
      .limit(1);

    if (!booking || !matchesTrackingPhone(booking.patientPhoneDigits, rawPhone)) {
      res.status(404).json({
        error: 'لم يتم العثور على حجز مطابق لكود المتابعة ورقم الهاتف المدخل.',
      });
      return;
    }

    const [[clinic], [doc], linkedApptRows, sameDayAppts] = await Promise.all([
      db.select().from(tenants).where(eq(tenants.id, booking.tenantId)).limit(1),
      db.select().from(doctors).where(eq(doctors.id, booking.doctorId)).limit(1),
      booking.appointmentId
        ? db
            .select({ status: appointments.status })
            .from(appointments)
            .where(eq(appointments.id, booking.appointmentId))
            .limit(1)
        : Promise.resolve([]),
      db
        .select({ status: appointments.status })
        .from(appointments)
        .where(
          and(
            eq(appointments.tenantId, booking.tenantId),
            eq(appointments.doctorId, booking.doctorId),
            eq(appointments.appointmentDate, booking.appointmentDate),
          ),
        ),
    ]);

    const completedCount = sameDayAppts.filter(
      (a) => a.status === 'COMPLETED' || a.status === 'CANCELLED' || a.status === 'NO_SHOW',
    ).length;

    const estimate = computeSmartQueueEstimate({
      queueNumber: booking.queueNumber,
      completedOrCancelledBeforeCount: completedCount,
      avgSlotDurationMin: booking.durationMin,
    });

    const effectiveStatus = linkedApptRows[0]?.status ?? booking.status;
    const maskedPhone =
      booking.patientPhoneDigits.length >= 4
        ? `***${booking.patientPhoneDigits.slice(-4)}`
        : '****';

    res.json({
      tracking: {
        trackingCode: booking.trackingCode,
        queueNumber: booking.queueNumber,
        queueCode: booking.queueCode,
        status: effectiveStatus,
        receptionConfirmed: booking.status === 'CONFIRMED',
        receptionNotes: booking.receptionNotes,
        clinicNameAr: clinic?.nameAr ?? 'عيادة حكيم',
        clinicSlug: clinic?.slug ?? '',
        doctorName: doc?.fullName ?? 'الطبيب المعالج',
        patientFirstName: booking.patientFullName.split(' ')[0] ?? booking.patientFullName,
        maskedPhone,
        serviceName: booking.serviceName,
        appointmentDate: booking.appointmentDate,
        startTime: booking.startTime,
        patientsAhead:
          effectiveStatus === 'COMPLETED' ||
          effectiveStatus === 'CANCELLED' ||
          effectiveStatus === 'REJECTED'
            ? 0
            : estimate.patientsAhead,
        estimatedWaitMinutes:
          effectiveStatus === 'COMPLETED' ||
          effectiveStatus === 'CANCELLED' ||
          effectiveStatus === 'REJECTED'
            ? 0
            : estimate.estimatedWaitMinutes,
      },
    });
  } catch (err) {
    console.error('GET /api/public/bookings/track/:trackingCode failed:', err);
    res.status(500).json({ error: 'تعذر الاستعلام عن حالة الدور.' });
  }
});

// ============================================================================
// 2. AUTHENTICATED RECEPTION ONLINE QUEUE & FINANCE INSTALLMENTS ENDPOINTS
// ============================================================================

tenantBookingAndInstallmentsRouter.get(
  '/appointments/online-requests',
  requireAuth,
  requireTenant,
  rejectCrossTenantPayload,
  requirePermission('appointments:read'),
  async (req: AuthRequest, res: Response) => {
    try {
      const tenantId = req.authContext!.tenantId!;
      const [reqs, allDocs, allBranches, tenantRows] = await Promise.all([
        db
          .select()
          .from(onlineBookingRequests)
          .where(eq(onlineBookingRequests.tenantId, tenantId))
          .orderBy(desc(onlineBookingRequests.createdAt))
          .limit(100),
        db
          .select({ id: doctors.id, fullName: doctors.fullName })
          .from(doctors)
          .where(eq(doctors.tenantId, tenantId)),
        db
          .select({ id: branches.id, nameAr: branches.nameAr })
          .from(branches)
          .where(eq(branches.tenantId, tenantId)),
        db
          .select({ slug: tenants.slug, nameAr: tenants.nameAr, currency: tenants.currency })
          .from(tenants)
          .where(eq(tenants.id, tenantId))
          .limit(1),
      ]);

      const docMap = new Map(allDocs.map((d) => [d.id, d.fullName]));
      const branchMap = new Map(allBranches.map((b) => [b.id, b.nameAr]));

      res.json({
        clinicSlug: tenantRows[0]?.slug ?? '',
        clinicNameAr: tenantRows[0]?.nameAr ?? '',
        currency: tenantRows[0]?.currency ?? 'EGP',
        requests: reqs.map((r) => ({
          ...r,
          doctorName: docMap.get(r.doctorId) ?? 'طبيب العيادة',
          branchName: r.branchId ? branchMap.get(r.branchId) ?? null : null,
        })),
      });
    } catch (err) {
      console.error('GET /api/appointments/online-requests failed:', err);
      res.status(500).json({ error: 'تعذر تحميل طلبات الحجز الإلكتروني.' });
    }
  },
);

const confirmOnlineReqSchema = z.object({
  receptionNotes: z.string().trim().max(300).optional(),
  isWaitlist: z.boolean().optional().default(false),
});

tenantBookingAndInstallmentsRouter.post(
  '/appointments/online-requests/:id/confirm',
  requireAuth,
  requireTenant,
  rejectCrossTenantPayload,
  requirePermission('appointments:write'),
  async (req: AuthRequest, res: Response) => {
    const requestId = parsePositiveInt(req.params.id);
    if (!requestId) {
      res.status(400).json({ error: 'معرف طلب الحجز غير صالح.' });
      return;
    }

    const parsedBody = confirmOnlineReqSchema.safeParse(req.body ?? {});
    if (!parsedBody.success) {
      res.status(400).json({ error: 'بيانات تأكيد الحجز غير صالحة.' });
      return;
    }

    const ctx = req.authContext!;
    const tenantId = ctx.tenantId!;

    try {
      const result = await db.transaction(async (tx) => {
        const [bookingReq] = await tx
          .select()
          .from(onlineBookingRequests)
          .where(
            and(
              eq(onlineBookingRequests.id, requestId),
              eq(onlineBookingRequests.tenantId, tenantId),
            ),
          )
          .limit(1);

        if (!bookingReq) {
          throw new Error('NOT_FOUND');
        }
        if (bookingReq.status !== 'PENDING_RECEPTION') {
          throw new Error('ALREADY_PROCESSED');
        }

        if (!parsedBody.data.isWaitlist) {
          const existingDayAppts = await tx
            .select({
              id: appointments.id,
              startTime: appointments.startTime,
              durationMin: appointments.durationMin,
              status: appointments.status,
            })
            .from(appointments)
            .where(
              and(
                eq(appointments.tenantId, tenantId),
                eq(appointments.doctorId, bookingReq.doctorId),
                eq(appointments.appointmentDate, bookingReq.appointmentDate),
                ne(appointments.status, 'CANCELLED'),
              ),
            );

          if (
            hasAppointmentOverlap(
              existingDayAppts,
              bookingReq.startTime,
              bookingReq.durationMin,
            )
          ) {
            throw new Error('OVERLAP_CONFLICT');
          }
        }

        // Find existing patient by phone in this tenant or create a new MRN
        const existingPatients = await tx
          .select()
          .from(patients)
          .where(and(eq(patients.tenantId, tenantId), isNull(patients.deletedAt)));

        let matchedPatient = existingPatients.find(
          (p) => extractPhoneDigits(p.phone) === bookingReq.patientPhoneDigits,
        );

        if (!matchedPatient) {
          const year = new Date().getFullYear();
          const randSuffix = randomBytes(2).toString('hex').toUpperCase();
          const mrn = `MRN-${year}-${randSuffix}`;
          const [createdPat] = await tx
            .insert(patients)
            .values({
              tenantId,
              mrn,
              fullName: bookingReq.patientFullName,
              gender: bookingReq.patientGender,
              dateOfBirth: bookingReq.patientDateOfBirth,
              phone: bookingReq.patientPhone,
              notes: `تم إنشاء الملف تلقائياً من بوابة الحجز الإلكتروني (${bookingReq.trackingCode})`,
            })
            .returning();
          matchedPatient = createdPat;
        }

        const [createdAppt] = await tx
          .insert(appointments)
          .values({
            tenantId,
            branchId: bookingReq.branchId,
            patientId: matchedPatient.id,
            doctorId: bookingReq.doctorId,
            specialtyId: bookingReq.specialtyId,
            serviceName: bookingReq.serviceName,
            servicePrice: bookingReq.estimatedFee,
            appointmentDate: bookingReq.appointmentDate,
            startTime: bookingReq.startTime,
            durationMin: bookingReq.durationMin,
            status: parsedBody.data.isWaitlist ? 'WAITLIST' : 'CONFIRMED',
            isWaitlist: parsedBody.data.isWaitlist,
            reason:
              `[${bookingReq.queueCode} · ${bookingReq.trackingCode}] ` +
              (bookingReq.reason || 'حجز أونلاين مؤكد'),
            createdByUserId: ctx.userId,
          })
          .returning();

        const [updatedReq] = await tx
          .insert(onlineBookingRequests)
          .values({
            ...bookingReq,
          })
          .onConflictDoUpdate({
            target: onlineBookingRequests.id,
            set: {
              status: 'CONFIRMED',
              patientId: matchedPatient.id,
              appointmentId: createdAppt.id,
              receptionNotes: parsedBody.data.receptionNotes || null,
              confirmedByUserId: ctx.userId,
              confirmedAt: new Date(),
              updatedAt: new Date(),
            },
          })
          .returning();

        return { updatedReq, createdAppt, matchedPatient };
      });

      await recordAuditLog({
        tenantId,
        userId: ctx.userId,
        actorEmail: ctx.email,
        action: 'ONLINE_BOOKING_CONFIRMED',
        entityType: 'ONLINE_BOOKING_REQUEST',
        entityId: String(requestId),
        metadata: {
          trackingCode: result.updatedReq.trackingCode,
          queueCode: result.updatedReq.queueCode,
          appointmentId: result.createdAppt.id,
          patientId: result.matchedPatient.id,
        },
        ipAddress: req.ip ?? null,
      });

      res.json({
        request: result.updatedReq,
        appointment: result.createdAppt,
        patient: result.matchedPatient,
      });
    } catch (err) {
      if (err instanceof Error) {
        if (err.message === 'NOT_FOUND') {
          res.status(404).json({ error: 'طلب الحجز غير موجود.' });
          return;
        }
        if (err.message === 'ALREADY_PROCESSED') {
          res.status(400).json({ error: 'تمت مراجعة طلب الحجز هذا مسبقاً.' });
          return;
        }
        if (err.message === 'OVERLAP_CONFLICT') {
          res.status(409).json({
            error: 'توجد تعارض زمني مع موعد آخر للطبيب في نفس الوقت. يمكنك تأكيده كقائمة انتظار.',
          });
          return;
        }
      }
      console.error('POST /api/appointments/online-requests/:id/confirm failed:', err);
      res.status(500).json({ error: 'تعذر تأكيد طلب الحجز الإلكتروني.' });
    }
  },
);

tenantBookingAndInstallmentsRouter.post(
  '/appointments/online-requests/:id/reject',
  requireAuth,
  requireTenant,
  rejectCrossTenantPayload,
  requirePermission('appointments:write'),
  async (req: AuthRequest, res: Response) => {
    const requestId = parsePositiveInt(req.params.id);
    if (!requestId) {
      res.status(400).json({ error: 'معرف طلب الحجز غير صالح.' });
      return;
    }

    const notes =
      typeof req.body?.receptionNotes === 'string'
        ? req.body.receptionNotes.trim().slice(0, 300)
        : null;
    const ctx = req.authContext!;
    const tenantId = ctx.tenantId!;

    try {
      const [existing] = await db
        .select()
        .from(onlineBookingRequests)
        .where(
          and(
            eq(onlineBookingRequests.id, requestId),
            eq(onlineBookingRequests.tenantId, tenantId),
          ),
        )
        .limit(1);

      if (!existing) {
        res.status(404).json({ error: 'طلب الحجز غير موجود.' });
        return;
      }

      const [updated] = await db
        .update(onlineBookingRequests)
        .set({
          status: 'REJECTED',
          receptionNotes: notes || 'تم الاعتذار عن الموعد من قبل الاستقبال',
          updatedAt: new Date(),
        })
        .where(
          and(
            eq(onlineBookingRequests.id, requestId),
            eq(onlineBookingRequests.tenantId, tenantId),
          ),
        )
        .returning();

      await recordAuditLog({
        tenantId,
        userId: ctx.userId,
        actorEmail: ctx.email,
        action: 'ONLINE_BOOKING_REJECTED',
        entityType: 'ONLINE_BOOKING_REQUEST',
        entityId: String(requestId),
        metadata: { trackingCode: existing.trackingCode },
        ipAddress: req.ip ?? null,
      });

      res.json({ request: updated });
    } catch (err) {
      console.error('POST /api/appointments/online-requests/:id/reject failed:', err);
      res.status(500).json({ error: 'تعذر تحديث حالة طلب الحجز.' });
    }
  },
);

// ============================================================================
// 3. TREATMENT & DENTAL INSTALLMENT PAYMENT PLANS ENDPOINTS
// ============================================================================

tenantBookingAndInstallmentsRouter.get(
  '/finance/installments',
  requireAuth,
  requireTenant,
  rejectCrossTenantPayload,
  requirePermission('finance:read'),
  async (req: AuthRequest, res: Response) => {
    try {
      const tenantId = req.authContext!.tenantId!;
      const todayIso = new Date().toISOString().slice(0, 10);

      const [rows, invRows, patRows] = await Promise.all([
        db
          .select()
          .from(invoiceInstallments)
          .where(eq(invoiceInstallments.tenantId, tenantId))
          .orderBy(asc(invoiceInstallments.dueDate), asc(invoiceInstallments.installmentNumber)),
        db
          .select({
            id: invoices.id,
            invoiceNumber: invoices.invoiceNumber,
            totalAmount: invoices.totalAmount,
            paidAmount: invoices.paidAmount,
            remainingAmount: invoices.remainingAmount,
            status: invoices.status,
          })
          .from(invoices)
          .where(eq(invoices.tenantId, tenantId)),
        db
          .select({
            id: patients.id,
            fullName: patients.fullName,
            mrn: patients.mrn,
            phone: patients.phone,
          })
          .from(patients)
          .where(eq(patients.tenantId, tenantId)),
      ]);

      const invMap = new Map(invRows.map((i) => [i.id, i]));
      const patMap = new Map(patRows.map((p) => [p.id, p]));

      let totalScheduled = 0;
      let totalPaidViaInstallments = 0;
      let totalUpcoming = 0;
      let totalOverdue = 0;
      let overdueCount = 0;

      const enriched = rows.map((row) => {
        const displayStatus = resolveInstallmentDisplayStatus(row.status, row.dueDate, todayIso);
        const amt = Number(row.amount);
        const paid = Number(row.paidAmount);
        totalScheduled += amt;
        if (displayStatus === 'PAID') {
          totalPaidViaInstallments += paid || amt;
        } else if (displayStatus === 'OVERDUE') {
          totalOverdue += Math.max(0, amt - paid);
          overdueCount += 1;
        } else {
          totalUpcoming += Math.max(0, amt - paid);
        }

        const inv = invMap.get(row.invoiceId);
        const pat = patMap.get(row.patientId);

        return {
          ...row,
          displayStatus,
          invoiceNumber: inv?.invoiceNumber ?? `#${row.invoiceId}`,
          invoiceRemainingAmount: inv?.remainingAmount ?? '0',
          invoiceTotalAmount: inv?.totalAmount ?? '0',
          patientName: pat?.fullName ?? 'مريض',
          patientMrn: pat?.mrn ?? '',
          patientPhone: pat?.phone ?? '',
        };
      });

      res.json({
        summary: {
          totalScheduled: Number(totalScheduled.toFixed(2)),
          totalPaidViaInstallments: Number(totalPaidViaInstallments.toFixed(2)),
          totalUpcoming: Number(totalUpcoming.toFixed(2)),
          totalOverdue: Number(totalOverdue.toFixed(2)),
          overdueCount,
        },
        installments: enriched,
      });
    } catch (err) {
      console.error('GET /api/finance/installments failed:', err);
      res.status(500).json({ error: 'تعذر تحميل جداول الأقساط والاستحقاقات.' });
    }
  },
);

const createInstallmentsSchema = z.object({
  count: z.number().int().min(2).max(24),
  firstDueDate: isoDateSchema,
  intervalDays: z.number().int().min(1).max(365).default(30),
  titlePrefix: z.string().trim().min(2).max(100).optional(),
});

tenantBookingAndInstallmentsRouter.post(
  '/finance/invoices/:id/installments',
  requireAuth,
  requireTenant,
  rejectCrossTenantPayload,
  requirePermission('finance:write'),
  async (req: AuthRequest, res: Response) => {
    const invoiceId = parsePositiveInt(req.params.id);
    if (!invoiceId) {
      res.status(400).json({ error: 'معرف الفاتورة غير صالح.' });
      return;
    }

    const parsed = createInstallmentsSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        error: parsed.error.issues[0]?.message ?? 'بيانات خطة التقسيط غير صالحة.',
      });
      return;
    }

    const ctx = req.authContext!;
    const tenantId = ctx.tenantId!;

    try {
      const [inv] = await db
        .select()
        .from(invoices)
        .where(and(eq(invoices.id, invoiceId), eq(invoices.tenantId, tenantId)))
        .limit(1);

      if (!inv) {
        res.status(404).json({ error: 'الفاتورة المطلوبة غير موجودة.' });
        return;
      }

      const remaining = Number(inv.remainingAmount);
      if (remaining <= 0) {
        res.status(400).json({ error: 'هذه الفاتورة مسددة بالكامل ولا يوجد رصيد متبقٍ لتقسيطه.' });
        return;
      }

      const generated = generateInstallmentSchedule({
        remainingAmount: remaining,
        count: parsed.data.count,
        firstDueDate: parsed.data.firstDueDate,
        intervalDays: parsed.data.intervalDays,
        titlePrefix: parsed.data.titlePrefix || `خطة سداد ${inv.invoiceNumber}`,
      });

      const createdRows = await db.transaction(async (tx) => {
        // Remove any previous unpaid installments on this invoice so remainingAmount isn't double-scheduled
        await tx
          .delete(invoiceInstallments)
          .where(
            and(
              eq(invoiceInstallments.tenantId, tenantId),
              eq(invoiceInstallments.invoiceId, inv.id),
              ne(invoiceInstallments.status, 'PAID'),
            ),
          );

        return tx
          .insert(invoiceInstallments)
          .values(
            generated.map((g) => ({
              tenantId,
              invoiceId: inv.id,
              patientId: inv.patientId,
              installmentNumber: g.installmentNumber,
              title: g.title,
              dueDate: g.dueDate,
              amount: String(g.amount),
              paidAmount: '0',
              status: 'UPCOMING',
            })),
          )
          .returning();
      });

      await recordAuditLog({
        tenantId,
        userId: ctx.userId,
        actorEmail: ctx.email,
        action: 'INSTALLMENT_PLAN_CREATED',
        entityType: 'INVOICE',
        entityId: String(inv.id),
        metadata: {
          invoiceNumber: inv.invoiceNumber,
          remainingAmount: remaining,
          installmentsCount: parsed.data.count,
        },
        ipAddress: req.ip ?? null,
      });

      res.status(201).json({ installments: createdRows });
    } catch (err) {
      console.error('POST /api/finance/invoices/:id/installments failed:', err);
      res.status(400).json({
        error: err instanceof Error ? err.message : 'تعذر إنشاء جدول الأقساط.',
      });
    }
  },
);

const payInstallmentSchema = z.object({
  paymentMethod: z
    .enum(['CASH', 'CARD', 'INSTAPAY', 'BANK_TRANSFER', 'WALLET'])
    .default('CASH'),
  idempotencyKey: z.string().trim().min(4).max(120).optional(),
  notes: z.string().trim().max(250).optional(),
});

tenantBookingAndInstallmentsRouter.post(
  '/finance/installments/:id/pay',
  requireAuth,
  requireTenant,
  rejectCrossTenantPayload,
  requirePermission('finance:write'),
  async (req: AuthRequest, res: Response) => {
    const installmentId = parsePositiveInt(req.params.id);
    if (!installmentId) {
      res.status(400).json({ error: 'معرف القسط غير صالح.' });
      return;
    }

    const parsed = payInstallmentSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({ error: 'بيانات تحصيل القسط غير صالحة.' });
      return;
    }

    const ctx = req.authContext!;
    const tenantId = ctx.tenantId!;

    try {
      const result = await db.transaction(async (tx) => {
        const [inst] = await tx
          .select()
          .from(invoiceInstallments)
          .where(
            and(
              eq(invoiceInstallments.id, installmentId),
              eq(invoiceInstallments.tenantId, tenantId),
            ),
          )
          .limit(1);

        if (!inst) {
          throw new Error('INST_NOT_FOUND');
        }
        if (inst.status === 'PAID') {
          throw new Error('INST_ALREADY_PAID');
        }

        const [inv] = await tx
          .select()
          .from(invoices)
          .where(and(eq(invoices.id, inst.invoiceId), eq(invoices.tenantId, tenantId)))
          .limit(1);

        if (!inv) {
          throw new Error('INV_NOT_FOUND');
        }

        const invRemaining = Number(inv.remainingAmount);
        if (invRemaining <= 0) {
          throw new Error('INV_ALREADY_PAID');
        }

        const instUnpaid = Math.max(0, Number(inst.amount) - Number(inst.paidAmount));
        const collectAmount = Number(Math.min(instUnpaid, invRemaining).toFixed(2));
        if (collectAmount <= 0) {
          throw new Error('INST_ALREADY_PAID');
        }

        const idemKey =
          parsed.data.idempotencyKey ||
          `inst-${inst.id}-${randomBytes(4).toString('hex')}`;

        const [paymentRow] = await tx
          .insert(payments)
          .values({
            tenantId,
            invoiceId: inv.id,
            amount: String(collectAmount),
            paymentMethod: parsed.data.paymentMethod,
            idempotencyKey: idemKey,
            referenceNumber: `INST-${inst.installmentNumber}`,
            receivedByUserId: ctx.userId,
          })
          .returning();

        const nextPaid = Number((Number(inv.paidAmount) + collectAmount).toFixed(2));
        const nextRemaining = Number(Math.max(0, Number(inv.totalAmount) - nextPaid).toFixed(2));
        const nextInvStatus = nextRemaining <= 0.005 ? 'PAID' : 'PARTIAL';

        const [updatedInvoice] = await tx
          .update(invoices)
          .set({
            paidAmount: String(nextPaid),
            remainingAmount: String(nextRemaining),
            status: nextInvStatus,
            updatedAt: new Date(),
          })
          .where(and(eq(invoices.id, inv.id), eq(invoices.tenantId, tenantId)))
          .returning();

        const [updatedInstallment] = await tx
          .update(invoiceInstallments)
          .set({
            paidAmount: String(Number((Number(inst.paidAmount) + collectAmount).toFixed(2))),
            status: 'PAID',
            paymentId: paymentRow.id,
            notes: parsed.data.notes || inst.notes,
            paidAt: new Date(),
            updatedAt: new Date(),
          })
          .where(
            and(
              eq(invoiceInstallments.id, inst.id),
              eq(invoiceInstallments.tenantId, tenantId),
            ),
          )
          .returning();

        return { paymentRow, updatedInvoice, updatedInstallment, collectAmount };
      });

      await recordAuditLog({
        tenantId,
        userId: ctx.userId,
        actorEmail: ctx.email,
        action: 'INSTALLMENT_PAID',
        entityType: 'INVOICE_INSTALLMENT',
        entityId: String(installmentId),
        metadata: {
          invoiceId: result.updatedInvoice.id,
          invoiceNumber: result.updatedInvoice.invoiceNumber,
          collectedAmount: result.collectAmount,
          paymentId: result.paymentRow.id,
        },
        ipAddress: req.ip ?? null,
      });

      res.json({
        installment: result.updatedInstallment,
        invoice: result.updatedInvoice,
        payment: result.paymentRow,
      });
    } catch (err) {
      if (err instanceof Error) {
        if (err.message === 'INST_NOT_FOUND' || err.message === 'INV_NOT_FOUND') {
          res.status(404).json({ error: 'القسط أو الفاتورة غير موجودة.' });
          return;
        }
        if (err.message === 'INST_ALREADY_PAID' || err.message === 'INV_ALREADY_PAID') {
          res.status(400).json({ error: 'تم سداد هذا القسط أو الفاتورة بالكامل مسبقاً.' });
          return;
        }
      }
      console.error('POST /api/finance/installments/:id/pay failed:', err);
      res.status(500).json({ error: 'تعذر تحصيل القسط المالي.' });
    }
  },
);
