import { Router, Request, Response } from 'express';
import bcrypt from 'bcryptjs';
import crypto from 'crypto';
import { prisma } from '../../config/prisma';
import { env } from '../../config/env';
import {
  DEFAULT_WORKSPACE_ROLE_TEMPLATES,
  ALL_PERMISSION_KEYS,
} from '../../config/permissions';
import {
  authenticateToken,
  authRateLimiter,
  issueTokenPair,
  verifyRefreshToken,
} from '../../middleware/security';
import { sendOtpEmail, sendPasswordResetEmail } from '../../utils/mailer';

export const authRouter = Router();

const PASSWORD_RESET_PREFIX = 'RESET:';

function generateRandomCode(prefix: string): string {
  const num = crypto.randomInt(100000, 1000000);
  return `${prefix}-2026-${num}`;
}

function generateSixDigitOtp(): string {
  return String(crypto.randomInt(100000, 1000000));
}

function hashPasswordResetCode(code: string): string {
  const digest = crypto.createHash('sha256').update(code).digest('hex');
  return `${PASSWORD_RESET_PREFIX}${digest}`;
}

function verifyHashedResetCode(stored: string | null, candidate: string): boolean {
  if (!stored || !stored.startsWith(PASSWORD_RESET_PREFIX)) return false;
  const expected = hashPasswordResetCode(candidate);
  const a = Buffer.from(stored, 'utf8');
  const b = Buffer.from(expected, 'utf8');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

function maskEmailAddress(email: string): string {
  const [local, domain] = email.split('@');
  if (!local || !domain) return '***';
  const visible = local.length <= 2 ? local.slice(0, 1) : local.slice(0, 2);
  return `${visible}***@${domain}`;
}

async function findAndValidateMaintainer(identifier: string): Promise<{
  maintainer?: {
    id: string;
    uniqueId: string;
    name: string;
    email: string | null;
    accountType: string;
    status: string;
    isOtpVerified: boolean;
  };
  error?: string;
  statusCode?: number;
  code?: string;
  accountType?: string;
}> {
  const cleanId = String(identifier || '').trim();
  if (!cleanId) {
    return {
      error: 'Maintainer Patient ID, email, or phone number is required.',
      statusCode: 400,
    };
  }

  const maintainer = await prisma.patientUser.findFirst({
    where: {
      OR: [
        { uniqueId: cleanId },
        { email: cleanId.toLowerCase() },
        { phone: cleanId },
        { secondaryEmails: { has: cleanId.toLowerCase() } },
        { secondaryPhones: { has: cleanId } },
      ],
    },
    select: {
      id: true,
      uniqueId: true,
      name: true,
      email: true,
      accountType: true,
      status: true,
      isOtpVerified: true,
    },
  });

  if (!maintainer) {
    return {
      error: `No registered Patient account found matching "${cleanId}". A Child or Senior Maintainer must already exist in the Patient Registry.`,
      statusCode: 404,
      code: 'MAINTAINER_NOT_FOUND',
    };
  }

  if (maintainer.status !== 'ACTIVE') {
    return {
      error: `Maintainer account (${maintainer.uniqueId}) is currently disabled and cannot manage dependent accounts.`,
      statusCode: 400,
      code: 'MAINTAINER_DISABLED',
    };
  }

  if (!maintainer.isOtpVerified) {
    return {
      error: `Maintainer account (${maintainer.uniqueId}) has not completed email verification yet.`,
      statusCode: 400,
      code: 'MAINTAINER_UNVERIFIED',
    };
  }

  if (maintainer.accountType === 'CHILD' || maintainer.accountType === 'OLD') {
    const roleLabel = maintainer.accountType === 'CHILD' ? 'Child' : 'Senior';
    return {
      error: `${maintainer.name} (${maintainer.uniqueId}) is a ${roleLabel} account and cannot be assigned as a Family Maintainer. Only Standard adult Patient accounts can be maintainers.`,
      statusCode: 400,
      code: 'MAINTAINER_NOT_ELIGIBLE',
      accountType: maintainer.accountType,
    };
  }

  if (!maintainer.email) {
    return {
      error: `Maintainer account (${maintainer.uniqueId}) does not have a registered email address to receive verification codes.`,
      statusCode: 400,
      code: 'MAINTAINER_NO_EMAIL',
    };
  }

  return { maintainer };
}

async function resolveDeliveryEmailForPatient(patient: {
  id: string;
  email: string | null;
}): Promise<{
  deliveryEmail: string;
  viaMaintainer: boolean;
  maintainerName?: string;
  maintainerUniqueId?: string;
} | null> {
  if (patient.email) {
    return {
      deliveryEmail: patient.email,
      viaMaintainer: false,
    };
  }

  const rel = await prisma.familyRelationship.findFirst({
    where: {
      dependentId: patient.id,
      status: { in: ['ACTIVE', 'PENDING'] },
    },
    orderBy: { createdAt: 'desc' },
    include: {
      maintainer: {
        select: { email: true, name: true, uniqueId: true },
      },
    },
  });

  if (rel?.maintainer?.email) {
    return {
      deliveryEmail: rel.maintainer.email,
      viaMaintainer: true,
      maintainerName: rel.maintainer.name,
      maintainerUniqueId: rel.maintainer.uniqueId,
    };
  }

  return null;
}

export async function buildFullUserContext(patientId: string) {
  const patient = await prisma.patientUser.findUnique({
    where: { id: patientId },
    include: {
      doctorProfile: {
        include: {
          workspaceAffiliations: {
            include: {
              workspace: {
                select: {
                  id: true,
                  workspaceCode: true,
                  name: true,
                  type: true,
                  area: true,
                  approvalStatus: true,
                },
              },
            },
          },
        },
      },
      workspaceMemberships: {
        where: {
          invitationStatus: { in: ['ACCEPTED', 'PENDING'] },
        },
        orderBy: { createdAt: 'asc' },
        include: {
          workspace: true,
          assignedRoles: {
            include: {
              role: true,
            },
          },
        },
      },
      maintainedDependents: {
        include: {
          dependent: {
            select: {
              id: true,
              uniqueId: true,
              name: true,
              email: true,
              phone: true,
              accountType: true,
              bloodGroup: true,
              gender: true,
              dateOfBirth: true,
              profileAvatar: true,
              status: true,
            },
          },
        },
      },
      managedByMaintainers: {
        include: {
          maintainer: {
            select: {
              id: true,
              uniqueId: true,
              name: true,
              email: true,
              phone: true,
            },
          },
        },
      },
    },
  });

  if (!patient) return null;

  const activeWorkspaces = patient.workspaceMemberships
    .filter((m) => m.invitationStatus === 'ACCEPTED')
    .map((m) => {
      const permSet = new Set<string>();
      const roleNames: string[] = [];
      if (m.isOwner) {
        roleNames.push('Owner');
        ALL_PERMISSION_KEYS.forEach((k) => permSet.add(k));
      }
      if (m.isAdmin && !roleNames.includes('Admin')) {
        roleNames.push('Admin');
        ALL_PERMISSION_KEYS.forEach((k) => permSet.add(k));
      }
      for (const ar of m.assignedRoles) {
        if (!roleNames.includes(ar.role.name)) {
          roleNames.push(ar.role.name);
        }
        ar.role.permissions.forEach((p) => permSet.add(p));
      }

      return {
        memberId: m.id,
        workspaceId: m.workspaceId,
        workspaceCode: m.workspace.workspaceCode,
        workspaceName: m.workspace.name,
        workspaceType: m.workspace.type,
        approvalStatus: m.workspace.approvalStatus,
        area: m.workspace.area,
        isOwner: m.isOwner,
        isAdmin: m.isAdmin,
        staffTitle: m.staffTitle,
        department: m.department,
        roles: m.assignedRoles.map((ar) => ({
          id: ar.role.id,
          name: ar.role.name,
          permissions: ar.role.permissions,
        })),
        roleNames,
        combinedPermissions: Array.from(permSet),
      };
    });

  const pendingStaffInvites = patient.workspaceMemberships
    .filter((m) => m.invitationStatus === 'PENDING')
    .map((m) => ({
      memberId: m.id,
      workspaceId: m.workspaceId,
      workspaceName: m.workspace.name,
      workspaceType: m.workspace.type,
      staffTitle: m.staffTitle,
      department: m.department,
      roles: m.assignedRoles.map((ar) => ar.role.name),
      createdAt: m.createdAt,
    }));

  const { passwordHash, otpCode, ...safePatient } = patient;

  return {
    isCentralRegistry: false,
    patient: safePatient,
    doctorProfile: patient.doctorProfile,
    workspaces: activeWorkspaces,
    pendingStaffInvites,
    maintainedDependents: patient.maintainedDependents,
    managedByMaintainers: patient.managedByMaintainers,
  };
}

// 0b. Validate Family Maintainer Against Existing Patient Registry (Before Child / Senior Registration)
authRouter.post(
  '/patient/validate-maintainer',
  authRateLimiter,
  async (req: Request, res: Response): Promise<void> => {
    try {
      const { identifier } = req.body || {};
      const result = await findAndValidateMaintainer(String(identifier || ''));
      if (result.error || !result.maintainer) {
        res.status(result.statusCode || 400).json({
          valid: false,
          error: result.error || 'Invalid maintainer account.',
          ...(result.code ? { code: result.code } : {}),
          ...(result.accountType ? { accountType: result.accountType } : {}),
        });
        return;
      }

      res.json({
        valid: true,
        maintainer: {
          uniqueId: result.maintainer.uniqueId,
          name: result.maintainer.name,
          maskedEmail: result.maintainer.email
            ? maskEmailAddress(result.maintainer.email)
            : null,
        },
      });
    } catch (err: any) {
      res.status(500).json({
        valid: false,
        error: 'Failed to validate maintainer account.',
      });
    }
  }
);

// 1. Patient Registration with OTP & Validated Child/Senior Family Link
authRouter.post(
  '/patient/register',
  authRateLimiter,
  async (req: Request, res: Response): Promise<void> => {
    try {
      const {
        name,
        email,
        phone,
        password,
        accountType = 'NORMAL',
        maintainerIdentifier,
        relationshipLabel,
        bloodGroup,
        gender,
        dateOfBirth,
        address,
        nationalId,
      } = req.body;

      const validAccountType = ['NORMAL', 'CHILD', 'OLD'].includes(accountType)
        ? (accountType as 'NORMAL' | 'CHILD' | 'OLD')
        : 'NORMAL';

      const cleanName = String(name || '').trim();
      const cleanPassword = String(password || '');
      const normalizedEmail = email ? String(email).trim().toLowerCase() : null;
      const normalizedPhone = phone ? String(phone).trim() : null;
      const cleanMaintainerId = maintainerIdentifier
        ? String(maintainerIdentifier).trim()
        : '';

      if (!cleanName || !cleanPassword) {
        res.status(400).json({
          error: 'Full name and password are required.',
        });
        return;
      }

      if (cleanPassword.length < 6) {
        res.status(400).json({
          error: 'Password must be at least 6 characters long.',
        });
        return;
      }

      if (validAccountType === 'NORMAL' && (!normalizedEmail || !normalizedPhone)) {
        res.status(400).json({
          error: 'Name, email, phone, and password are required for a Standard account.',
        });
        return;
      }

      // For CHILD or OLD accounts: email & phone are optional when a verified Maintainer is assigned.
      // Whenever a Maintainer is required OR supplied, validate it strictly BEFORE creating the patient!
      let validatedMaintainer: {
        id: string;
        uniqueId: string;
        name: string;
        email: string | null;
      } | null = null;

      if (validAccountType === 'CHILD' || validAccountType === 'OLD') {
        const missingOwnContact = !normalizedEmail || !normalizedPhone;
        if ((validAccountType === 'CHILD' || missingOwnContact) && !cleanMaintainerId) {
          res.status(400).json({
            error:
              validAccountType === 'CHILD'
                ? 'A registered Family Maintainer (parent/guardian Patient ID, email, or phone) is required to create a Child account.'
                : 'Provide either an email and phone number, or a valid registered Family Maintainer for a Senior account.',
          });
          return;
        }

        if (cleanMaintainerId) {
          const check = await findAndValidateMaintainer(cleanMaintainerId);
          if (check.error || !check.maintainer) {
            res.status(check.statusCode || 400).json({
              error:
                check.error ||
                'Maintainer account not found in the Patient Registry.',
              ...(check.code ? { code: check.code } : {}),
              ...(check.accountType ? { accountType: check.accountType } : {}),
            });
            return;
          }
          validatedMaintainer = check.maintainer;
        }
      }

      // Check duplicates only on provided (non-null) email / phone
      const duplicateChecks: any[] = [];
      if (normalizedEmail) duplicateChecks.push({ email: normalizedEmail });
      if (normalizedPhone) duplicateChecks.push({ phone: normalizedPhone });

      if (duplicateChecks.length > 0) {
        const existing = await prisma.patientUser.findFirst({
          where: { OR: duplicateChecks },
        });
        if (existing) {
          res.status(409).json({
            error:
              validAccountType === 'CHILD'
                ? 'This email or phone number is already registered. For a Child account, leave Email and Phone blank and assign the parent/guardian as Maintainer instead.'
                : 'An account with this email or phone number already exists.',
          });
          return;
        }
      }

      const otpRecipientEmail = normalizedEmail || validatedMaintainer?.email || null;
      if (!otpRecipientEmail) {
        res.status(400).json({
          error:
            'An email address (either the patient’s own or a verified Family Maintainer’s) is required for OTP verification.',
        });
        return;
      }

      const passwordHash = await bcrypt.hash(cleanPassword, 10);
      const uniqueId = generateRandomCode('PAT');
      const otpCode = generateSixDigitOtp();
      const otpExpiresAt = new Date(Date.now() + 15 * 60 * 1000);

      const createdPatient = await prisma.patientUser.create({
        data: {
          uniqueId,
          name: cleanName,
          email: normalizedEmail,
          phone: normalizedPhone,
          passwordHash,
          accountType: validAccountType as any,
          nationalId: nationalId ? String(nationalId).trim() : null,
          bloodGroup: bloodGroup || null,
          gender: gender || null,
          dateOfBirth: dateOfBirth || null,
          address: address || null,
          isOtpVerified: false,
          otpCode,
          otpExpiresAt,
        },
      });

      await prisma.patientActivityLog.create({
        data: {
          patientId: createdPatient.id,
          action: 'ACCOUNT_REGISTERED',
          description: `Patient account (${validAccountType}) created with ID ${uniqueId}`,
        },
      });

      let familyLinkCreated = null;
      if (validatedMaintainer && validatedMaintainer.id !== createdPatient.id) {
        familyLinkCreated = await prisma.familyRelationship.create({
          data: {
            maintainerId: validatedMaintainer.id,
            dependentId: createdPatient.id,
            relationshipType: validAccountType as any,
            relationshipLabel:
              relationshipLabel ||
              (validAccountType === 'CHILD' ? 'Child Dependent' : 'Senior Parent'),
            initiatedBy: 'DEPENDENT',
            status: 'PENDING',
          },
        });

        await prisma.notification.create({
          data: {
            recipientPatientId: validatedMaintainer.id,
            type: 'FAMILY_INVITATION',
            title: 'New Family Account Maintainer Request',
            message: `${createdPatient.name} (${createdPatient.uniqueId}) registered as a ${validAccountType} account and requested you as their Family Maintainer.`,
            metadata: { familyRelationshipId: familyLinkCreated.id },
          },
        });
      }

      const sentToMaintainerEmail = !normalizedEmail && Boolean(validatedMaintainer?.email);
      const mailResult = await sendOtpEmail(
        otpRecipientEmail,
        createdPatient.name,
        otpCode,
        uniqueId
      );

      const emailDeliveryWarning =
        !mailResult.sentViaSmtp && process.env.NODE_ENV !== 'test';

      const maskedTarget = maskEmailAddress(otpRecipientEmail);
      res.status(201).json({
        message: emailDeliveryWarning
          ? 'Patient account created, but the verification email could not be delivered right now. Please click Resend Code to try again.'
          : sentToMaintainerEmail
            ? `Child/Dependent account created (${createdPatient.uniqueId}). Verification code sent to Maintainer (${validatedMaintainer?.name}) at ${maskedTarget}.`
            : 'Patient registered successfully. Please check your email for the 6-digit verification code.',
        uniqueId: createdPatient.uniqueId,
        patientId: createdPatient.id,
        email: createdPatient.email,
        phone: createdPatient.phone,
        otpTargetEmailMasked: maskedTarget,
        sentToMaintainerEmail,
        maintainerSummary: validatedMaintainer
          ? {
              name: validatedMaintainer.name,
              uniqueId: validatedMaintainer.uniqueId,
            }
          : null,
        requiresOtp: true,
        sentViaSmtp: mailResult.sentViaSmtp,
        familyLinkCreated,
      });
    } catch (err: any) {
      res.status(500).json({
        error: 'Failed to register patient account',
        details: err?.message,
      });
    }
  }
);

// 2. Verify Patient OTP
authRouter.post(
  '/patient/verify-otp',
  authRateLimiter,
  async (req: Request, res: Response): Promise<void> => {
    try {
      const { identifier, otpCode } = req.body;
      if (!identifier || !otpCode) {
        res.status(400).json({ error: 'Identifier and OTP code are required.' });
        return;
      }

      const cleanId = String(identifier).trim();
      const patient = await prisma.patientUser.findFirst({
        where: {
          OR: [
            { email: cleanId.toLowerCase() },
            { phone: cleanId },
            { uniqueId: cleanId },
            { id: cleanId },
          ],
        },
      });

      if (!patient) {
        res.status(404).json({ error: 'Patient account not found.' });
        return;
      }

      if (patient.isOtpVerified) {
        const tokens = issueTokenPair({
          patientId: patient.id,
          uniqueId: patient.uniqueId,
          email: patient.email || '',
          name: patient.name,
          isCentralRegistry: false,
        });
        const context = await buildFullUserContext(patient.id);
        res.json({
          message: 'Account is already verified.',
          ...tokens,
          user: context,
        });
        return;
      }

      if (
        !patient.otpCode ||
        patient.otpCode !== String(otpCode).trim() ||
        (patient.otpExpiresAt && patient.otpExpiresAt < new Date())
      ) {
        res.status(400).json({
          error: 'Invalid or expired OTP code. Please check and try again.',
        });
        return;
      }

      await prisma.patientUser.update({
        where: { id: patient.id },
        data: {
          isOtpVerified: true,
          otpCode: null,
          otpExpiresAt: null,
        },
      });

      await prisma.patientActivityLog.create({
        data: {
          patientId: patient.id,
          action: 'OTP_VERIFIED',
          description: 'Patient verified their account via OTP',
        },
      });

      const tokens = issueTokenPair({
        patientId: patient.id,
        uniqueId: patient.uniqueId,
        email: patient.email || '',
        name: patient.name,
        isCentralRegistry: false,
      });

      const context = await buildFullUserContext(patient.id);

      res.json({
        message: 'OTP verified successfully. Welcome to the Centralized Health Platform!',
        ...tokens,
        user: context,
      });
    } catch (err: any) {
      res.status(500).json({
        error: 'Failed to verify OTP',
        details: err?.message,
      });
    }
  }
);

// 3. Resend OTP
authRouter.post(
  '/patient/resend-otp',
  authRateLimiter,
  async (req: Request, res: Response): Promise<void> => {
    try {
      const { identifier } = req.body;
      if (!identifier) {
        res.status(400).json({ error: 'Email, phone, or Unique ID is required.' });
        return;
      }

      const cleanId = String(identifier).trim();
      const patient = await prisma.patientUser.findFirst({
        where: {
          OR: [
            { email: cleanId.toLowerCase() },
            { phone: cleanId },
            { uniqueId: cleanId },
          ],
        },
      });

      if (!patient) {
        res.status(404).json({ error: 'Patient account not found.' });
        return;
      }

      const delivery = await resolveDeliveryEmailForPatient(patient);
      if (!delivery) {
        res.status(400).json({
          error:
            'No registered email or linked Family Maintainer email was found for this account.',
        });
        return;
      }

      const otpCode = generateSixDigitOtp();
      const otpExpiresAt = new Date(Date.now() + 15 * 60 * 1000);

      await prisma.patientUser.update({
        where: { id: patient.id },
        data: { otpCode, otpExpiresAt },
      });

      const mailResult = await sendOtpEmail(
        delivery.deliveryEmail,
        patient.name,
        otpCode,
        patient.uniqueId
      );

      if (!mailResult.sentViaSmtp && process.env.NODE_ENV !== 'test') {
        res.status(502).json({
          error:
            'Failed to deliver verification email via SMTP. Please try again shortly.',
          sentViaSmtp: false,
        });
        return;
      }

      const maskedTarget = maskEmailAddress(delivery.deliveryEmail);
      res.json({
        message: delivery.viaMaintainer
          ? `A new 6-digit verification code has been sent to Maintainer (${delivery.maintainerName}) at ${maskedTarget}.`
          : `A new 6-digit verification code has been sent to ${maskedTarget}.`,
        otpTargetEmailMasked: maskedTarget,
        sentToMaintainerEmail: delivery.viaMaintainer,
        maintainerSummary: delivery.viaMaintainer
          ? {
              name: delivery.maintainerName,
              uniqueId: delivery.maintainerUniqueId,
            }
          : null,
        sentViaSmtp: mailResult.sentViaSmtp,
      });
    } catch (err: any) {
      res.status(500).json({ error: 'Failed to resend OTP' });
    }
  }
);

// 4. Doctor Registration (Auto-creates or links mandatory Patient account + submits to DGHS)
authRouter.post(
  '/doctor/register',
  authRateLimiter,
  async (req: Request, res: Response): Promise<void> => {
    try {
      const {
        name,
        email,
        phone,
        password,
        doctorLicense,
        nationalId,
        specialty,
        degrees,
        achievements,
        bio,
        area,
        experienceYears,
        defaultConsultationFee,
        profileImage,
      } = req.body;

      if (
        !name ||
        !email ||
        !phone ||
        !password ||
        !doctorLicense ||
        !nationalId ||
        !specialty
      ) {
        res.status(400).json({
          error:
            'Name, email, phone, password, doctor_license, national_id, and specialty are required.',
        });
        return;
      }

      const normalizedEmail = String(email).trim().toLowerCase();
      const normalizedPhone = String(phone).trim();
      const normalizedLicense = String(doctorLicense).trim();
      const normalizedNid = String(nationalId).trim();

      const existingLicense = await prisma.doctorProfile.findUnique({
        where: { doctorLicense: normalizedLicense },
      });

      if (existingLicense) {
        res.status(409).json({
          error: 'A Doctor with this Medical License / BMDC ID already exists.',
        });
        return;
      }

      // Check if Patient account already exists or auto-create one
      let patient = await prisma.patientUser.findFirst({
        where: {
          OR: [{ email: normalizedEmail }, { phone: normalizedPhone }],
        },
        include: { doctorProfile: true },
      });

      if (patient) {
        if (patient.doctorProfile) {
          res.status(409).json({
            error: 'This account already has a registered Doctor profile.',
          });
          return;
        }
        if (!patient.nationalId) {
          patient = await prisma.patientUser.update({
            where: { id: patient.id },
            data: { nationalId: normalizedNid, isOtpVerified: true },
            include: { doctorProfile: true },
          });
        }
      } else {
        const passwordHash = await bcrypt.hash(String(password), 10);
        const uniqueId = generateRandomCode('PAT');
        patient = await prisma.patientUser.create({
          data: {
            uniqueId,
            name: String(name).trim(),
            email: normalizedEmail,
            phone: normalizedPhone,
            passwordHash,
            nationalId: normalizedNid,
            isOtpVerified: true,
            accountType: 'NORMAL',
          },
          include: { doctorProfile: true },
        });

        await prisma.patientActivityLog.create({
          data: {
            patientId: patient.id,
            action: 'ACCOUNT_AUTO_CREATED_FROM_DOCTOR',
            description: `Base Patient account (${uniqueId}) automatically created during Doctor registration`,
          },
        });
      }

      const doctorIdCode = generateRandomCode('DOC');
      const parsedDegrees = Array.isArray(degrees)
        ? degrees
        : typeof degrees === 'string' && degrees.trim()
          ? degrees.split(',').map((s: string) => s.trim())
          : ['MBBS'];

      const parsedAchievements = Array.isArray(achievements)
        ? achievements
        : typeof achievements === 'string' && achievements.trim()
          ? achievements.split(',').map((s: string) => s.trim())
          : [];

      const doctorProfile = await prisma.doctorProfile.create({
        data: {
          doctorIdCode,
          patientUserId: patient.id,
          doctorLicense: normalizedLicense,
          nationalId: normalizedNid,
          specialty: String(specialty).trim(),
          degrees: parsedDegrees,
          achievements: parsedAchievements,
          bio: bio || 'Committed to patient-centered evidence-based healthcare.',
          area: area || 'Dhaka, Bangladesh',
          experienceYears: Number(experienceYears) || 5,
          defaultConsultationFee: Number(defaultConsultationFee) || 1000,
          profileImage: profileImage || null,
          approvalStatus: 'PENDING',
        },
      });

      await prisma.notification.create({
        data: {
          recipientPatientId: patient.id,
          recipientDoctorId: doctorProfile.id,
          type: 'DGHS_STATUS_CHANGE',
          title: 'Doctor Application Submitted to Central Registry (DGHS)',
          message: `Your Doctor registration (${doctorIdCode}, License: ${normalizedLicense}) is pending DGHS verification. Meanwhile, your linked Patient account (${patient.uniqueId}) is active and accessible via the navbar switcher.`,
        },
      });

      await prisma.notification.create({
        data: {
          recipientCentralRegistry: true,
          type: 'DGHS_DOCTOR_APPLICATION',
          title: `New Doctor Registration: ${patient.name} (${doctorIdCode})`,
          message: `${patient.name} applied for DGHS verification as ${doctorProfile.specialty} (BMDC: ${normalizedLicense}, NID: ${normalizedNid}).`,
          metadata: {
            targetEntity: 'DOCTOR',
            targetId: doctorProfile.id,
            doctorIdCode,
          },
        },
      });

      const tokens = issueTokenPair({
        patientId: patient.id,
        uniqueId: patient.uniqueId,
        email: patient.email || '',
        name: patient.name,
        isCentralRegistry: false,
        doctorId: doctorProfile.id,
      });

      const context = await buildFullUserContext(patient.id);

      res.status(201).json({
        message:
          'Doctor registration submitted for Central Registry (DGHS) approval. Your linked Patient account has also been created automatically.',
        ...tokens,
        user: context,
      });
    } catch (err: any) {
      res.status(500).json({
        error: 'Failed to register Doctor application',
        details: err?.message,
      });
    }
  }
);

// 5. Workspace / Hospital Registration (Option A: Auto-creates or links Single Primary Owner's Patient account)
authRouter.post(
  '/workspace/register',
  authRateLimiter,
  async (req: Request, res: Response): Promise<void> => {
    try {
      const {
        workspaceName,
        type = 'HOSPITAL',
        registrationLicense,
        workspaceEmail,
        workspacePhone,
        address,
        area,
        description,
        departments,
        operatingHours,
        logoUrl,
        bannerUrl,
        // Owner details (Option A)
        ownerName,
        ownerEmail,
        ownerPhone,
        ownerPassword,
        ownerNationalId,
      } = req.body;

      if (
        !workspaceName ||
        !registrationLicense ||
        !address ||
        !area ||
        !ownerEmail ||
        !ownerPassword
      ) {
        res.status(400).json({
          error:
            'Workspace name, registration license, address, area, and Owner credentials are required.',
        });
        return;
      }

      const normalizedLicense = String(registrationLicense).trim();
      const existingWorkspace = await prisma.workspace.findUnique({
        where: { registrationLicense: normalizedLicense },
      });

      if (existingWorkspace) {
        res.status(409).json({
          error: 'A Hospital/Workspace with this Registration License already exists.',
        });
        return;
      }

      const normalizedOwnerEmail = String(ownerEmail).trim().toLowerCase();
      const normalizedOwnerPhone = String(ownerPhone || workspacePhone || '').trim();

      let ownerPatient = await prisma.patientUser.findFirst({
        where: {
          OR: [
            { email: normalizedOwnerEmail },
            ...(normalizedOwnerPhone ? [{ phone: normalizedOwnerPhone }] : []),
          ],
        },
      });

      if (ownerPatient) {
        const validPass = await bcrypt.compare(
          String(ownerPassword),
          ownerPatient.passwordHash
        );
        if (!validPass) {
          res.status(401).json({
            error:
              'An existing Patient account was found for the Owner email/phone, but the provided password did not match.',
          });
          return;
        }
        const existingOwnedWorkspace = await prisma.workspace.findFirst({
          where: { ownerPatientId: ownerPatient.id },
          select: { id: true, name: true, workspaceCode: true },
        });
        if (existingOwnedWorkspace) {
          res.status(409).json({
            error: `This account is already the Primary Owner of '${existingOwnedWorkspace.name}' (${existingOwnedWorkspace.workspaceCode}). Each hospital/workspace requires its own dedicated owner account.`,
          });
          return;
        }
      } else {
        if (!ownerName || !normalizedOwnerPhone) {
          res.status(400).json({
            error:
              'Owner Name and Phone are required to automatically create the Owner Patient account.',
          });
          return;
        }
        const passwordHash = await bcrypt.hash(String(ownerPassword), 10);
        const uniqueId = generateRandomCode('PAT');
        ownerPatient = await prisma.patientUser.create({
          data: {
            uniqueId,
            name: String(ownerName).trim(),
            email: normalizedOwnerEmail,
            phone: normalizedOwnerPhone,
            passwordHash,
            nationalId: ownerNationalId ? String(ownerNationalId).trim() : null,
            isOtpVerified: true,
            accountType: 'NORMAL',
          },
        });

        await prisma.patientActivityLog.create({
          data: {
            patientId: ownerPatient.id,
            action: 'ACCOUNT_AUTO_CREATED_FROM_WORKSPACE',
            description: `Base Patient account (${uniqueId}) automatically created during Workspace registration`,
          },
        });
      }

      const workspaceCode = generateRandomCode('WSP');
      const parsedDepartments = Array.isArray(departments)
        ? departments
        : typeof departments === 'string' && departments.trim()
          ? departments.split(',').map((d: string) => d.trim())
          : ['General Medicine', 'Pathology & Diagnostics', 'Outpatient Care'];

      const workspace = await prisma.workspace.create({
        data: {
          workspaceCode,
          name: String(workspaceName).trim(),
          type: ['HOSPITAL', 'CLINIC', 'DIAGNOSTIC_CENTER', 'CHAMBER'].includes(type)
            ? (type as any)
            : 'HOSPITAL',
          registrationLicense: normalizedLicense,
          ownerPatientId: ownerPatient.id,
          email: String(workspaceEmail || normalizedOwnerEmail).trim().toLowerCase(),
          phone: String(workspacePhone || normalizedOwnerPhone).trim(),
          address: String(address).trim(),
          area: String(area).trim(),
          description:
            description ||
            'Comprehensive multidisciplinary healthcare & diagnostic facility.',
          departments: parsedDepartments,
          operatingHours:
            operatingHours || '24/7 Emergency & Outpatient 8:00 AM - 10:00 PM',
          logoUrl: logoUrl || null,
          bannerUrl: bannerUrl || null,
          approvalStatus: 'PENDING',
        },
      });

      // Seed default system & operational roles for the new workspace
      const createdRoles = await Promise.all(
        DEFAULT_WORKSPACE_ROLE_TEMPLATES.map((tpl) =>
          prisma.workspaceRole.create({
            data: {
              workspaceId: workspace.id,
              name: tpl.name,
              description: tpl.description,
              isSystemRole: tpl.isSystemRole,
              permissions: tpl.permissions,
            },
          })
        )
      );

      const ownerRole = createdRoles.find((r) => r.name === 'Owner')!;

      const ownerMember = await prisma.workspaceMember.create({
        data: {
          workspaceId: workspace.id,
          patientUserId: ownerPatient.id,
          isOwner: true,
          isAdmin: true,
          staffTitle: 'Primary Founder & Owner',
          department: 'Executive Governance',
          invitationStatus: 'ACCEPTED',
          joinedAt: new Date(),
        },
      });

      await prisma.workspaceMemberRole.create({
        data: {
          memberId: ownerMember.id,
          roleId: ownerRole.id,
        },
      });

      await prisma.workspaceAuditLog.create({
        data: {
          workspaceId: workspace.id,
          actorMemberId: ownerMember.id,
          actorPatientId: ownerPatient.id,
          actorNameSnapshot: ownerPatient.name,
          actorRolesSnapshot: ['Owner'],
          action: 'WORKSPACE_REGISTERED',
          category: 'GOVERNANCE',
          targetType: 'WORKSPACE',
          targetId: workspace.id,
          description: `Workspace '${workspace.name}' (${workspace.workspaceCode}) registered by Single Owner ${ownerPatient.name} (${ownerPatient.uniqueId}) and submitted to DGHS.`,
        },
      });

      await prisma.notification.create({
        data: {
          recipientCentralRegistry: true,
          type: 'DGHS_WORKSPACE_APPLICATION',
          title: `New Facility Registration: ${workspace.name} (${workspace.workspaceCode})`,
          message: `${workspace.name} (${workspace.type}, License: ${normalizedLicense}) in ${workspace.area} applied for DGHS approval (Owner: ${ownerPatient.name}).`,
          metadata: {
            targetEntity: 'WORKSPACE',
            targetId: workspace.id,
            workspaceCode: workspace.workspaceCode,
          },
        },
      });

      const tokens = issueTokenPair({
        patientId: ownerPatient.id,
        uniqueId: ownerPatient.uniqueId,
        email: ownerPatient.email || '',
        name: ownerPatient.name,
        isCentralRegistry: false,
      });

      const context = await buildFullUserContext(ownerPatient.id);

      res.status(201).json({
        message:
          'Hospital/Workspace registration submitted for Central Registry (DGHS) approval.',
        ...tokens,
        workspace,
        user: context,
      });
    } catch (err: any) {
      res.status(500).json({
        error: 'Failed to register Workspace',
        details: err?.message,
      });
    }
  }
);

// 6. Unified Login (Supports Central Registry via .env + Patient / Doctor / Workspace via Email, Phone, or Unique ID)
authRouter.post(
  '/login',
  authRateLimiter,
  async (req: Request, res: Response): Promise<void> => {
    try {
      const { identifier, password } = req.body;
      if (!identifier || !password) {
        res.status(400).json({
          error: 'Email/Phone/ID and password are required.',
        });
        return;
      }

      const cleanId = String(identifier).trim();

      // Check Central Registry (.env configured credentials, plus legacy demo alias in DEMO_MODE)
      const isPrimaryCentralRegistry =
        (cleanId.toLowerCase() === env.CENTRAL_REGISTRY.EMAIL.toLowerCase() ||
          cleanId === env.CENTRAL_REGISTRY.CODE ||
          cleanId === env.CENTRAL_REGISTRY.PHONE) &&
        String(password) === env.CENTRAL_REGISTRY.PASSWORD;

      const isLegacyDemoCentralRegistry =
        env.DEMO_MODE &&
        cleanId.toLowerCase() === 'dghs@health.gov.bd' &&
        String(password) === 'DGHS@Admin2026!';

      if (isPrimaryCentralRegistry || isLegacyDemoCentralRegistry) {
        const tokens = issueTokenPair({
          email: env.CENTRAL_REGISTRY.EMAIL,
          name: env.CENTRAL_REGISTRY.NAME,
          isCentralRegistry: true,
        });

        res.json({
          message: 'Authenticated as Central Registry (DGHS).',
          ...tokens,
          user: {
            isCentralRegistry: true,
            centralRegistry: {
              name: env.CENTRAL_REGISTRY.NAME,
              email: env.CENTRAL_REGISTRY.EMAIL,
              code: env.CENTRAL_REGISTRY.CODE,
              phone: env.CENTRAL_REGISTRY.PHONE,
            },
          },
        });
        return;
      }

      // Lookup PatientUser by primary email, phone, uniqueId, or secondary emails/phones
      const patient = await prisma.patientUser.findFirst({
        where: {
          OR: [
            { email: cleanId.toLowerCase() },
            { phone: cleanId },
            { uniqueId: cleanId },
            { secondaryEmails: { has: cleanId.toLowerCase() } },
            { secondaryPhones: { has: cleanId } },
          ],
        },
      });

      if (!patient) {
        res.status(401).json({
          error: 'Invalid credentials. No account found matching that email or phone.',
        });
        return;
      }

      if (patient.status === 'DISABLED') {
        res.status(403).json({
          error:
            'Your account has been disabled by the Central Registry (DGHS). Please contact DGHS administration.',
          code: 'ACCOUNT_DISABLED',
        });
        return;
      }

      const validPassword = await bcrypt.compare(
        String(password),
        patient.passwordHash
      );

      if (!validPassword) {
        res.status(401).json({ error: 'Invalid password. Please try again.' });
        return;
      }

      if (!patient.isOtpVerified) {
        const delivery = await resolveDeliveryEmailForPatient(patient);
        const maskedTarget = delivery
          ? maskEmailAddress(delivery.deliveryEmail)
          : undefined;
        res.status(403).json({
          error: delivery?.viaMaintainer
            ? `Please verify this account with the 6-digit OTP sent to Maintainer (${delivery.maintainerName}) at ${maskedTarget} before logging in.`
            : 'Please verify your account with the 6-digit OTP sent to your email before logging in.',
          requiresOtp: true,
          email: patient.email,
          uniqueId: patient.uniqueId,
          otpTargetEmailMasked: maskedTarget,
          sentToMaintainerEmail: Boolean(delivery?.viaMaintainer),
          maintainerSummary: delivery?.viaMaintainer
            ? {
                name: delivery.maintainerName,
                uniqueId: delivery.maintainerUniqueId,
              }
            : null,
        });
        return;
      }

      const context = await buildFullUserContext(patient.id);
      const tokens = issueTokenPair({
        patientId: patient.id,
        uniqueId: patient.uniqueId,
        email: patient.email || '',
        name: patient.name,
        isCentralRegistry: false,
        doctorId: context?.doctorProfile?.id,
      });

      res.json({
        message: 'Login successful.',
        ...tokens,
        user: context,
      });
    } catch (err: any) {
      res.status(500).json({
        error: 'Login failed',
        details: err?.message,
      });
    }
  }
);

// 6b. Refresh Access Token using Valid Refresh Token (Controlled via ACCESS_TOKEN_EXPIRES_IN & REFRESH_TOKEN_EXPIRES_IN in .env)
authRouter.post(
  '/refresh',
  authRateLimiter,
  async (req: Request, res: Response): Promise<void> => {
    try {
      const { refreshToken } = req.body || {};
      if (!refreshToken || typeof refreshToken !== 'string') {
        res.status(400).json({
          error: 'refreshToken is required.',
          code: 'REFRESH_TOKEN_REQUIRED',
        });
        return;
      }

      let decoded;
      try {
        decoded = verifyRefreshToken(refreshToken.trim());
      } catch {
        res.status(401).json({
          error: 'Invalid or expired refresh token. Please sign in again.',
          code: 'INVALID_REFRESH_TOKEN',
        });
        return;
      }

      if (decoded.isCentralRegistry) {
        const tokens = issueTokenPair({
          email: env.CENTRAL_REGISTRY.EMAIL,
          name: env.CENTRAL_REGISTRY.NAME,
          isCentralRegistry: true,
        });
        res.json({
          message: 'Session refreshed.',
          ...tokens,
          user: {
            isCentralRegistry: true,
            centralRegistry: {
              name: env.CENTRAL_REGISTRY.NAME,
              email: env.CENTRAL_REGISTRY.EMAIL,
              code: env.CENTRAL_REGISTRY.CODE,
              phone: env.CENTRAL_REGISTRY.PHONE,
            },
          },
        });
        return;
      }

      if (!decoded.patientId) {
        res.status(401).json({
          error: 'Invalid refresh token payload.',
          code: 'INVALID_REFRESH_TOKEN',
        });
        return;
      }

      const patient = await prisma.patientUser.findUnique({
        where: { id: decoded.patientId },
      });

      if (!patient) {
        res.status(401).json({ error: 'Account no longer exists.' });
        return;
      }

      if (patient.status === 'DISABLED') {
        res.status(403).json({
          error:
            'Your account has been disabled by the Central Registry (DGHS). Please contact DGHS support.',
          code: 'ACCOUNT_DISABLED',
        });
        return;
      }

      const context = await buildFullUserContext(patient.id);
      const tokens = issueTokenPair({
        patientId: patient.id,
        uniqueId: patient.uniqueId,
        email: patient.email || '',
        name: patient.name,
        isCentralRegistry: false,
        doctorId: context?.doctorProfile?.id,
      });

      res.json({
        message: 'Session refreshed.',
        ...tokens,
        user: context,
      });
    } catch (err: any) {
      res.status(500).json({
        error: 'Failed to refresh session',
        details: err?.message,
      });
    }
  }
);

// 6c. Forgot Password — Request 6-Digit Email Reset Code (Patients, Doctors & Workspace Accounts)
authRouter.post(
  '/forgot-password',
  authRateLimiter,
  async (req: Request, res: Response): Promise<void> => {
    try {
      const { identifier } = req.body || {};
      if (!identifier || !String(identifier).trim()) {
        res.status(400).json({
          error: 'Email, phone number, or Patient/Doctor ID is required.',
        });
        return;
      }

      const cleanId = String(identifier).trim();

      if (
        cleanId.toLowerCase() === env.CENTRAL_REGISTRY.EMAIL.toLowerCase() ||
        cleanId === env.CENTRAL_REGISTRY.CODE ||
        cleanId === env.CENTRAL_REGISTRY.PHONE ||
        (env.DEMO_MODE && cleanId.toLowerCase() === 'dghs@health.gov.bd')
      ) {
        res.status(400).json({
          error:
            'Central Registry (DGHS) credentials are managed via server environment configuration (.env).',
        });
        return;
      }

      const patient = await prisma.patientUser.findFirst({
        where: {
          OR: [
            { email: cleanId.toLowerCase() },
            { phone: cleanId },
            { uniqueId: cleanId },
            { secondaryEmails: { has: cleanId.toLowerCase() } },
            { secondaryPhones: { has: cleanId } },
            { doctorProfile: { is: { doctorIdCode: cleanId } } },
          ],
        },
      });

      const genericSuccessMessage =
        'If an account matches that identifier, a 6-digit password reset code has been sent to its registered email.';

      if (!patient) {
        res.json({
          message: genericSuccessMessage,
          sentViaSmtp: false,
        });
        return;
      }

      if (patient.status === 'DISABLED') {
        res.status(403).json({
          error:
            'Your account has been disabled by the Central Registry (DGHS). Please contact DGHS administration.',
          code: 'ACCOUNT_DISABLED',
        });
        return;
      }

      const delivery = await resolveDeliveryEmailForPatient(patient);
      if (!delivery) {
        res.status(400).json({
          error:
            'No registered email or Family Maintainer email is linked to this account.',
        });
        return;
      }

      const resetCode = generateSixDigitOtp();
      const otpExpiresAt = new Date(Date.now() + 15 * 60 * 1000);

      await prisma.patientUser.update({
        where: { id: patient.id },
        data: {
          otpCode: hashPasswordResetCode(resetCode),
          otpExpiresAt,
        },
      });

      const mailResult = await sendPasswordResetEmail(
        delivery.deliveryEmail,
        patient.name,
        resetCode,
        patient.uniqueId
      );

      if (!mailResult.sentViaSmtp && process.env.NODE_ENV !== 'test') {
        res.status(502).json({
          error:
            'Failed to deliver password reset email via SMTP. Please try again shortly.',
          sentViaSmtp: false,
        });
        return;
      }

      const maskedTarget = maskEmailAddress(delivery.deliveryEmail);
      await prisma.patientActivityLog.create({
        data: {
          patientId: patient.id,
          action: 'PASSWORD_RESET_REQUESTED',
          description: delivery.viaMaintainer
            ? `Password reset verification code sent to Maintainer (${delivery.maintainerUniqueId})`
            : 'Password reset verification code sent to registered email',
        },
      });

      res.json({
        message: delivery.viaMaintainer
          ? `A 6-digit password reset code has been sent to Maintainer (${delivery.maintainerName}) at ${maskedTarget}.`
          : genericSuccessMessage,
        maskedEmail: maskedTarget,
        sentToMaintainerEmail: delivery.viaMaintainer,
        sentViaSmtp: mailResult.sentViaSmtp,
      });
    } catch (err: any) {
      res.status(500).json({
        error: 'Failed to process password reset request',
        details: err?.message,
      });
    }
  }
);

// 6d. Reset Password — Verify 6-Digit Email Code & Save New Password
authRouter.post(
  '/reset-password',
  authRateLimiter,
  async (req: Request, res: Response): Promise<void> => {
    try {
      const { identifier, resetCode, newPassword } = req.body || {};
      if (!identifier || !resetCode || !newPassword) {
        res.status(400).json({
          error: 'Identifier, 6-digit reset code, and new password are required.',
        });
        return;
      }

      const cleanId = String(identifier).trim();
      const cleanCode = String(resetCode).trim();
      const cleanPassword = String(newPassword);

      if (!/^\d{6}$/.test(cleanCode)) {
        res.status(400).json({
          error: 'Please enter the 6-digit verification code sent to your email.',
        });
        return;
      }

      if (cleanPassword.length < 6) {
        res.status(400).json({
          error: 'New password must be at least 6 characters long.',
        });
        return;
      }

      const patient = await prisma.patientUser.findFirst({
        where: {
          OR: [
            { email: cleanId.toLowerCase() },
            { phone: cleanId },
            { uniqueId: cleanId },
            { secondaryEmails: { has: cleanId.toLowerCase() } },
            { secondaryPhones: { has: cleanId } },
            { doctorProfile: { is: { doctorIdCode: cleanId } } },
          ],
        },
      });

      if (!patient) {
        res.status(400).json({
          error:
            'Invalid or expired password reset code. Please request a new code and try again.',
        });
        return;
      }

      if (patient.status === 'DISABLED') {
        res.status(403).json({
          error:
            'Your account has been disabled by the Central Registry (DGHS). Please contact DGHS administration.',
          code: 'ACCOUNT_DISABLED',
        });
        return;
      }

      const isExpired = !patient.otpExpiresAt || patient.otpExpiresAt < new Date();
      if (isExpired || !verifyHashedResetCode(patient.otpCode, cleanCode)) {
        res.status(400).json({
          error:
            'Invalid or expired password reset code. Please request a new code and try again.',
        });
        return;
      }

      const passwordHash = await bcrypt.hash(cleanPassword, 10);

      await prisma.patientUser.update({
        where: { id: patient.id },
        data: {
          passwordHash,
          isOtpVerified: true,
          otpCode: null,
          otpExpiresAt: null,
        },
      });

      await prisma.patientActivityLog.create({
        data: {
          patientId: patient.id,
          action: 'PASSWORD_RESET_COMPLETED',
          description: 'Account password reset completed via email verification code',
        },
      });

      res.json({
        message:
          'Your password has been reset successfully. You can now sign in with your new password.',
      });
    } catch (err: any) {
      res.status(500).json({
        error: 'Failed to reset password',
        details: err?.message,
      });
    }
  }
);

// 6e. Change Password — Authenticated User (Patient, Doctor, or Workspace Account)
authRouter.post(
  '/change-password',
  authenticateToken,
  authRateLimiter,
  async (req: Request, res: Response): Promise<void> => {
    try {
      if (req.user?.isCentralRegistry) {
        res.status(400).json({
          error:
            'Central Registry (DGHS) credentials are managed via server environment configuration (.env).',
        });
        return;
      }

      if (!req.user?.patientId) {
        res.status(401).json({ error: 'Authentication required.' });
        return;
      }

      const { currentPassword, newPassword } = req.body || {};
      if (
        typeof currentPassword !== 'string' ||
        !currentPassword ||
        typeof newPassword !== 'string' ||
        !newPassword
      ) {
        res.status(400).json({
          error: 'Both current password and new password are required.',
        });
        return;
      }

      if (newPassword.length < 6) {
        res.status(400).json({
          error: 'New password must be at least 6 characters long.',
        });
        return;
      }

      if (newPassword === currentPassword) {
        res.status(400).json({
          error: 'New password must be different from your current password.',
        });
        return;
      }

      const patient = await prisma.patientUser.findUnique({
        where: { id: req.user.patientId },
      });

      if (!patient) {
        res.status(404).json({ error: 'Account not found.' });
        return;
      }

      if (patient.status === 'DISABLED') {
        res.status(403).json({
          error:
            'Your account has been disabled by the Central Registry (DGHS). Please contact DGHS administration.',
          code: 'ACCOUNT_DISABLED',
        });
        return;
      }

      const isCurrentValid = await bcrypt.compare(
        currentPassword,
        patient.passwordHash
      );
      if (!isCurrentValid) {
        res.status(401).json({
          error: 'Current password is incorrect. Please check and try again.',
          code: 'INVALID_CURRENT_PASSWORD',
        });
        return;
      }

      const passwordHash = await bcrypt.hash(newPassword, 10);
      await prisma.patientUser.update({
        where: { id: patient.id },
        data: { passwordHash },
      });

      await prisma.patientActivityLog.create({
        data: {
          patientId: patient.id,
          action: 'PASSWORD_CHANGED',
          description: 'Account password updated from Profile security settings',
        },
      });

      res.json({
        message: 'Password changed successfully.',
      });
    } catch (err: any) {
      res.status(500).json({
        error: 'Failed to change password',
        details: err?.message,
      });
    }
  }
);

// 7. Get Current Authenticated User Context (For Navbar Account Switcher & Role Synchronization)
authRouter.get(
  '/me',
  authenticateToken,
  async (req: Request, res: Response): Promise<void> => {
    try {
      if (req.user?.isCentralRegistry) {
        res.json({
          user: {
            isCentralRegistry: true,
            centralRegistry: {
              name: env.CENTRAL_REGISTRY.NAME,
              email: env.CENTRAL_REGISTRY.EMAIL,
              code: env.CENTRAL_REGISTRY.CODE,
              phone: env.CENTRAL_REGISTRY.PHONE,
            },
          },
        });
        return;
      }

      if (!req.user?.patientId) {
        res.status(401).json({ error: 'Invalid session' });
        return;
      }

      const context = await buildFullUserContext(req.user.patientId);
      if (!context) {
        res.status(404).json({ error: 'User not found' });
        return;
      }

      res.json({ user: context });
    } catch (err: any) {
      res.status(500).json({ error: 'Failed to load user context' });
    }
  }
);
