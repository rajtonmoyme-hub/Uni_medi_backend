import bcrypt from 'bcryptjs';
import { PrismaClient } from '@prisma/client';
import { DEFAULT_WORKSPACE_ROLE_TEMPLATES } from '../config/permissions';

const DUMMY_PASSWORD = '12345678';

function createSvgAvatar(initials: string, bg: string): string {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="128" height="128"><rect width="128" height="128" rx="18" fill="${bg}"/><text x="50%" y="54%" dominant-baseline="middle" text-anchor="middle" fill="#ffffff" font-family="sans-serif" font-size="46" font-weight="700">${initials}</text></svg>`;
  return `data:image/svg+xml;base64,${Buffer.from(svg).toString('base64')}`;
}

export async function seedDummyLogins(prismaClient?: PrismaClient): Promise<void> {
  const prisma = prismaClient ?? new PrismaClient();
  const shouldDisconnect = !prismaClient;

  try {
    const passHash = await bcrypt.hash(DUMMY_PASSWORD, 10);

    const upsertPatient = async (spec: {
      uniqueId: string;
      name: string;
      email: string | null;
      phone: string | null;
      secondaryEmails?: string[];
      nationalId?: string | null;
      accountType?: 'NORMAL' | 'CHILD' | 'OLD';
      bloodGroup?: string;
      gender?: string;
      dateOfBirth?: string;
      address?: string;
      emergencyContact?: string;
      initials: string;
      bg: string;
    }) => {
      return prisma.patientUser.upsert({
        where: { uniqueId: spec.uniqueId },
        update: {
          name: spec.name,
          email: spec.email,
          phone: spec.phone,
          secondaryEmails: spec.secondaryEmails ?? [],
          passwordHash: passHash,
          accountType: spec.accountType ?? 'NORMAL',
          status: 'ACTIVE',
          isOtpVerified: true,
          otpCode: null,
          otpExpiresAt: null,
        },
        create: {
          uniqueId: spec.uniqueId,
          name: spec.name,
          email: spec.email,
          phone: spec.phone,
          secondaryEmails: spec.secondaryEmails ?? [],
          passwordHash: passHash,
          nationalId: spec.nationalId ?? null,
          profileAvatar: createSvgAvatar(spec.initials, spec.bg),
          accountType: spec.accountType ?? 'NORMAL',
          status: 'ACTIVE',
          isOtpVerified: true,
          bloodGroup: spec.bloodGroup ?? 'O+',
          gender: spec.gender ?? 'Male',
          dateOfBirth: spec.dateOfBirth ?? '1994-03-12',
          address: spec.address ?? 'Dhanmondi, Dhaka',
          emergencyContact: spec.emergencyContact ?? null,
        },
      });
    };

    // =========================================================================
    // 1. PATIENTS: MAINTAINERS + CHILDREN + SENIORS + STANDALONE
    // =========================================================================
    const patient1 = await upsertPatient({
      uniqueId: 'PAT-2026-810001',
      name: 'Rafiqul Islam',
      email: 'patient1@gmail.com',
      phone: '+8801811000001',
      nationalId: '1988269481001',
      accountType: 'NORMAL',
      bloodGroup: 'O+',
      gender: 'Male',
      dateOfBirth: '1988-04-15',
      address: 'House 12, Road 7, Dhanmondi, Dhaka',
      emergencyContact: '+8801811000099 (Spouse)',
      initials: 'RI',
      bg: '#005830',
    });

    const child1 = await upsertPatient({
      uniqueId: 'PAT-2026-810002',
      name: 'Ayan Islam (Child)',
      email: 'child1@gmail.com',
      phone: '+8801811000002',
      accountType: 'CHILD',
      bloodGroup: 'O+',
      gender: 'Male',
      dateOfBirth: '2018-09-10',
      address: 'House 12, Road 7, Dhanmondi, Dhaka',
      emergencyContact: '+8801811000001 (Father - Rafiqul Islam)',
      initials: 'AI',
      bg: '#17864e',
    });

    const senior1 = await upsertPatient({
      uniqueId: 'PAT-2026-810003',
      name: 'Md. Abdur Rahman (Senior)',
      email: 'senior1@gmail.com',
      phone: '+8801811000003',
      nationalId: '1952269481003',
      accountType: 'OLD',
      bloodGroup: 'B+',
      gender: 'Male',
      dateOfBirth: '1952-02-20',
      address: 'House 12, Road 7, Dhanmondi, Dhaka',
      emergencyContact: '+8801811000001 (Son - Rafiqul Islam)',
      initials: 'AR',
      bg: '#9a7220',
    });

    const patient2 = await upsertPatient({
      uniqueId: 'PAT-2026-810004',
      name: 'Farzana Akter',
      email: 'patient2@gmail.com',
      phone: '+8801811000004',
      nationalId: '1991269481004',
      accountType: 'NORMAL',
      bloodGroup: 'A+',
      gender: 'Female',
      dateOfBirth: '1991-07-22',
      address: 'Road 11, Sector 4, Uttara, Dhaka',
      emergencyContact: '+8801811000088 (Husband)',
      initials: 'FA',
      bg: '#0b6e3e',
    });

    const child2 = await upsertPatient({
      uniqueId: 'PAT-2026-810005',
      name: 'Zara Akter (Child)',
      email: 'child2@gmail.com',
      phone: '+8801811000005',
      accountType: 'CHILD',
      bloodGroup: 'A+',
      gender: 'Female',
      dateOfBirth: '2020-05-14',
      address: 'Road 11, Sector 4, Uttara, Dhaka',
      emergencyContact: '+8801811000004 (Mother - Farzana Akter)',
      initials: 'ZA',
      bg: '#2e9c64',
    });

    const senior2 = await upsertPatient({
      uniqueId: 'PAT-2026-810006',
      name: 'Begum Sufia Khatun (Senior)',
      email: 'senior2@gmail.com',
      phone: '+8801811000006',
      nationalId: '1955269481006',
      accountType: 'OLD',
      bloodGroup: 'AB+',
      gender: 'Female',
      dateOfBirth: '1955-11-05',
      address: 'Road 11, Sector 4, Uttara, Dhaka',
      emergencyContact: '+8801811000004 (Daughter - Farzana Akter)',
      initials: 'SK',
      bg: '#7d5a16',
    });

    // Child account with NO email and NO phone (logs in via Patient Unique ID PAT-2026-810007)
    const childNoContact = await upsertPatient({
      uniqueId: 'PAT-2026-810007',
      name: 'Zayan Akter (Child - No Email/Phone)',
      email: null,
      phone: null,
      accountType: 'CHILD',
      bloodGroup: 'A+',
      gender: 'Male',
      dateOfBirth: '2022-01-19',
      address: 'Road 11, Sector 4, Uttara, Dhaka',
      emergencyContact: '+8801811000004 (Mother - Farzana Akter)',
      initials: 'ZN',
      bg: '#1c7a49',
    });

    await upsertPatient({
      uniqueId: 'PAT-2026-810008',
      name: 'Mahmudul Hasan',
      email: 'patient3@gmail.com',
      phone: '+8801811000008',
      nationalId: '1995269481008',
      accountType: 'NORMAL',
      bloodGroup: 'B+',
      gender: 'Male',
      dateOfBirth: '1995-08-03',
      address: 'Banani, Dhaka',
      initials: 'MH',
      bg: '#00401f',
    });

    // Link Family Maintainers (Active Proxy Relationships)
    const familyLinks: {
      maintainerId: string;
      dependentId: string;
      relationshipType: 'CHILD' | 'OLD';
      relationshipLabel: string;
    }[] = [
      {
        maintainerId: patient1.id,
        dependentId: child1.id,
        relationshipType: 'CHILD',
        relationshipLabel: 'Son',
      },
      {
        maintainerId: patient1.id,
        dependentId: senior1.id,
        relationshipType: 'OLD',
        relationshipLabel: 'Father',
      },
      {
        maintainerId: patient2.id,
        dependentId: child2.id,
        relationshipType: 'CHILD',
        relationshipLabel: 'Daughter',
      },
      {
        maintainerId: patient2.id,
        dependentId: childNoContact.id,
        relationshipType: 'CHILD',
        relationshipLabel: 'Son (Managed ID Only)',
      },
      {
        maintainerId: patient2.id,
        dependentId: senior2.id,
        relationshipType: 'OLD',
        relationshipLabel: 'Mother',
      },
    ];

    for (const link of familyLinks) {
      await prisma.familyRelationship.upsert({
        where: {
          maintainerId_dependentId: {
            maintainerId: link.maintainerId,
            dependentId: link.dependentId,
          },
        },
        update: {
          relationshipType: link.relationshipType,
          relationshipLabel: link.relationshipLabel,
          status: 'ACTIVE',
        },
        create: {
          maintainerId: link.maintainerId,
          dependentId: link.dependentId,
          relationshipType: link.relationshipType,
          relationshipLabel: link.relationshipLabel,
          initiatedBy: 'MAINTAINER',
          status: 'ACTIVE',
        },
      });
    }

    // =========================================================================
    // 2. DOCTORS (Base Patient + DoctorProfile)
    // =========================================================================
    const doctorSpecs = [
      {
        uniqueId: 'PAT-2026-820001',
        doctorIdCode: 'DOC-2026-820001',
        name: 'Dr. Ashraful Alam',
        email: 'doc1@gmail.com',
        phone: '+8801822000001',
        nationalId: '1980269482001',
        doctorLicense: 'BMDC-A-82001',
        specialty: 'Cardiology',
        degrees: ['MBBS (DMC)', 'FCPS (Cardiology)', 'MD'],
        achievements: ['Fellow, American College of Cardiology', 'Senior Consultant'],
        bio: 'Consultant Interventional Cardiologist specializing in hypertension, heart failure, and preventive cardiology.',
        area: 'Dhanmondi, Dhaka',
        experienceYears: 14,
        defaultConsultationFee: 1500,
        approvalStatus: 'APPROVED' as const,
        initials: 'AA',
        bg: '#005830',
      },
      {
        uniqueId: 'PAT-2026-820002',
        doctorIdCode: 'DOC-2026-820002',
        name: 'Dr. Sabina Yasmin',
        email: 'doc2@gmail.com',
        phone: '+8801822000002',
        nationalId: '1983269482002',
        doctorLicense: 'BMDC-A-82002',
        specialty: 'Pediatrics',
        degrees: ['MBBS (SSMC)', 'MD (Pediatrics)'],
        achievements: ['Neonatal Care Specialist', 'Bangladesh Pediatric Association Member'],
        bio: 'Pediatrician focused on newborn care, childhood immunizations, nutrition, and developmental wellness.',
        area: 'Gulshan, Dhaka',
        experienceYears: 11,
        defaultConsultationFee: 1200,
        approvalStatus: 'APPROVED' as const,
        initials: 'SY',
        bg: '#0b6e3e',
      },
      {
        uniqueId: 'PAT-2026-820003',
        doctorIdCode: 'DOC-2026-820003',
        name: 'Dr. Rezaul Karim',
        email: 'doc3@gmail.com',
        phone: '+8801822000003',
        nationalId: '1981269482003',
        doctorLicense: 'BMDC-A-82003',
        specialty: 'Orthopedics',
        degrees: ['MBBS', 'MS (Orthopedics)'],
        achievements: ['Arthroscopy & Joint Replacement Fellowship'],
        bio: 'Orthopedic surgeon treating sports injuries, fractures, spine disorders, and geriatric joint care.',
        area: 'Uttara, Dhaka',
        experienceYears: 13,
        defaultConsultationFee: 1400,
        approvalStatus: 'APPROVED' as const,
        initials: 'RK',
        bg: '#17864e',
      },
      {
        uniqueId: 'PAT-2026-820004',
        doctorIdCode: 'DOC-2026-820004',
        name: 'Dr. Tasnim Chowdhury',
        email: 'doc4@gmail.com',
        phone: '+8801822000004',
        nationalId: '1989269482004',
        doctorLicense: 'BMDC-A-82004',
        specialty: 'Medicine & Diabetology',
        degrees: ['MBBS', 'FCPS (Medicine)'],
        achievements: ['BIRDEM Diabetology Certificate'],
        bio: 'Internal medicine specialist awaiting DGHS Central Registry approval.',
        area: 'Banani, Dhaka',
        experienceYears: 7,
        defaultConsultationFee: 1000,
        approvalStatus: 'PENDING' as const,
        initials: 'TC',
        bg: '#5c6b62',
      },
    ];

    const doctorsByCode: Record<string, { id: string; name: string }> = {};

    for (const d of doctorSpecs) {
      const basePatient = await upsertPatient({
        uniqueId: d.uniqueId,
        name: d.name,
        email: d.email,
        phone: d.phone,
        nationalId: d.nationalId,
        accountType: 'NORMAL',
        address: d.area,
        initials: d.initials,
        bg: d.bg,
      });

      const docProfile = await prisma.doctorProfile.upsert({
        where: { doctorIdCode: d.doctorIdCode },
        update: {
          specialty: d.specialty,
          degrees: d.degrees,
          achievements: d.achievements,
          bio: d.bio,
          area: d.area,
          experienceYears: d.experienceYears,
          defaultConsultationFee: d.defaultConsultationFee,
          approvalStatus: d.approvalStatus,
          approvedAt: d.approvalStatus === 'APPROVED' ? new Date() : null,
        },
        create: {
          doctorIdCode: d.doctorIdCode,
          patientUserId: basePatient.id,
          doctorLicense: d.doctorLicense,
          nationalId: d.nationalId,
          specialty: d.specialty,
          degrees: d.degrees,
          achievements: d.achievements,
          bio: d.bio,
          area: d.area,
          experienceYears: d.experienceYears,
          defaultConsultationFee: d.defaultConsultationFee,
          profileImage: createSvgAvatar(d.initials, d.bg),
          approvalStatus: d.approvalStatus,
          approvedAt: d.approvalStatus === 'APPROVED' ? new Date() : null,
        },
      });

      doctorsByCode[d.doctorIdCode] = { id: docProfile.id, name: d.name };
    }

    // =========================================================================
    // 3. HOSPITALS & CLINICS (Single Primary Owner per Facility + RBAC Roles)
    // =========================================================================
    const workspaceSpecs = [
      {
        ownerUniqueId: 'PAT-2026-830001',
        ownerName: 'Engr. Tariqul Islam (Hospital Owner)',
        ownerEmail: 'hospital1@gmail.com',
        ownerPhone: '+8801833000001',
        ownerNationalId: '1978269483001',
        workspaceCode: 'WSP-2026-830001',
        name: 'Dhaka Care Multidisciplinary Hospital',
        type: 'HOSPITAL' as const,
        registrationLicense: 'DGHS-HOSP-2026-8301',
        address: 'Plot 28, Road 4, Dhanmondi, Dhaka-1205',
        area: 'Dhanmondi, Dhaka',
        description:
          '250-bed multidisciplinary hospital with 24/7 emergency, cardiology, pediatrics, pathology lab, and imaging.',
        departments: ['Cardiology', 'Pediatrics', 'Medicine', 'Pathology & Lab', 'Emergency'],
        initials: 'DC',
        bg: '#005830',
      },
      {
        ownerUniqueId: 'PAT-2026-830002',
        ownerName: 'Mr. Shamsul Huda (Hospital Owner)',
        ownerEmail: 'hospital2@gmail.com',
        ownerPhone: '+8801833000002',
        ownerNationalId: '1976269483002',
        workspaceCode: 'WSP-2026-830002',
        name: 'Uttara Specialized Hospital',
        type: 'HOSPITAL' as const,
        registrationLicense: 'DGHS-HOSP-2026-8302',
        address: 'House 19, Gareeb-e-Newaz Ave, Sector 13, Uttara, Dhaka',
        area: 'Uttara, Dhaka',
        description:
          'Full-service orthopedic, trauma, and surgical care hospital serving North Dhaka.',
        departments: ['Orthopedics', 'Surgery', 'Diagnostics', 'Emergency'],
        initials: 'US',
        bg: '#0b6e3e',
      },
      {
        ownerUniqueId: 'PAT-2026-830003',
        ownerName: 'Dr. Nasreen Sultana (Clinic Owner)',
        ownerEmail: 'clinic1@gmail.com',
        ownerSecondaryEmails: ['clicnic1@gmail.com'],
        ownerPhone: '+8801833000003',
        ownerNationalId: '1982269483003',
        workspaceCode: 'WSP-2026-830003',
        name: 'Dhanmondi Family Care Clinic',
        type: 'CLINIC' as const,
        registrationLicense: 'DGHS-CLNC-2026-8303',
        address: 'House 44, Satmasjid Road, Dhanmondi, Dhaka',
        area: 'Dhanmondi, Dhaka',
        description:
          'Outpatient family medicine, cardiology, orthopedics, and preventive health checkup clinic.',
        departments: ['Family Medicine', 'Cardiology', 'Orthopedics', 'Vaccination'],
        initials: 'DF',
        bg: '#17864e',
      },
      {
        ownerUniqueId: 'PAT-2026-830004',
        ownerName: 'Mr. Ariful Haque (Clinic Owner)',
        ownerEmail: 'clinic2@gmail.com',
        ownerPhone: '+8801833000004',
        ownerNationalId: '1984269483004',
        workspaceCode: 'WSP-2026-830004',
        name: 'Gulshan Health & Diagnostic Clinic',
        type: 'CLINIC' as const,
        registrationLicense: 'DGHS-CLNC-2026-8304',
        address: 'House 10, Road 45, Gulshan-2, Dhaka',
        area: 'Gulshan, Dhaka',
        description:
          'Modern outpatient clinic & automated pathology center specializing in pediatric and executive wellness.',
        departments: ['Pediatrics', 'Pathology & Lab', 'Executive Checkups'],
        initials: 'GH',
        bg: '#2e9c64',
      },
    ];

    const workspacesByCode: Record<
      string,
      { id: string; name: string; rolesByName: Record<string, string>; ownerMemberId: string }
    > = {};

    for (const w of workspaceSpecs) {
      const ownerPatient = await upsertPatient({
        uniqueId: w.ownerUniqueId,
        name: w.ownerName,
        email: w.ownerEmail,
        secondaryEmails: w.ownerSecondaryEmails ?? [],
        phone: w.ownerPhone,
        nationalId: w.ownerNationalId,
        accountType: 'NORMAL',
        address: w.area,
        initials: w.initials,
        bg: w.bg,
      });

      const workspace = await prisma.workspace.upsert({
        where: { workspaceCode: w.workspaceCode },
        update: {
          name: w.name,
          type: w.type,
          email: w.ownerEmail,
          phone: w.ownerPhone,
          address: w.address,
          area: w.area,
          description: w.description,
          departments: w.departments,
          approvalStatus: 'APPROVED',
          approvedAt: new Date(),
        },
        create: {
          workspaceCode: w.workspaceCode,
          name: w.name,
          type: w.type,
          registrationLicense: w.registrationLicense,
          ownerPatientId: ownerPatient.id,
          email: w.ownerEmail,
          phone: w.ownerPhone,
          address: w.address,
          area: w.area,
          description: w.description,
          departments: w.departments,
          operatingHours: '8:00 AM - 10:00 PM (Emergency 24/7)',
          approvalStatus: 'APPROVED',
          approvedAt: new Date(),
        },
      });

      const rolesByName: Record<string, string> = {};
      for (const tpl of DEFAULT_WORKSPACE_ROLE_TEMPLATES) {
        const role = await prisma.workspaceRole.upsert({
          where: {
            workspaceId_name: {
              workspaceId: workspace.id,
              name: tpl.name,
            },
          },
          update: {
            description: tpl.description,
            isSystemRole: tpl.isSystemRole,
            permissions: tpl.permissions,
          },
          create: {
            workspaceId: workspace.id,
            name: tpl.name,
            description: tpl.description,
            isSystemRole: tpl.isSystemRole,
            permissions: tpl.permissions,
          },
        });
        rolesByName[tpl.name] = role.id;
      }

      const ownerMember = await prisma.workspaceMember.upsert({
        where: {
          workspaceId_patientUserId: {
            workspaceId: workspace.id,
            patientUserId: ownerPatient.id,
          },
        },
        update: {
          isOwner: true,
          isAdmin: true,
          invitationStatus: 'ACCEPTED',
        },
        create: {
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

      await prisma.workspaceMemberRole.upsert({
        where: {
          memberId_roleId: {
            memberId: ownerMember.id,
            roleId: rolesByName['Owner'],
          },
        },
        update: {},
        create: {
          memberId: ownerMember.id,
          roleId: rolesByName['Owner'],
        },
      });

      workspacesByCode[w.workspaceCode] = {
        id: workspace.id,
        name: workspace.name,
        rolesByName,
        ownerMemberId: ownerMember.id,
      };
    }

    // =========================================================================
    // 4. STAFF LOGINS (Assigned to Hospitals & Clinics with Active RBAC Roles)
    // =========================================================================
    const staffSpecs = [
      {
        uniqueId: 'PAT-2026-840001',
        name: 'Tahmina Sultana (Hospital Admin)',
        email: 'admin1@gmail.com',
        phone: '+8801844000001',
        workspaceCode: 'WSP-2026-830001',
        isAdmin: true,
        staffTitle: 'Hospital Operations Admin',
        department: 'Administration',
        roles: ['Admin'],
        initials: 'TS',
        bg: '#00401f',
      },
      {
        uniqueId: 'PAT-2026-840002',
        name: 'Rakibul Hasan (Front Desk & Billing)',
        email: 'staff1@gmail.com',
        phone: '+8801844000002',
        workspaceCode: 'WSP-2026-830001',
        isAdmin: false,
        staffTitle: 'Reception & Billing Officer',
        department: 'Front Desk & Billing',
        roles: ['Receptionist', 'Billing Officer'],
        initials: 'RH',
        bg: '#17864e',
      },
      {
        uniqueId: 'PAT-2026-840003',
        name: 'Tanvir Hossain (Lab Tech)',
        email: 'lab1@gmail.com',
        phone: '+8801844000003',
        workspaceCode: 'WSP-2026-830001',
        isAdmin: false,
        staffTitle: 'Senior Pathology Technician',
        department: 'Pathology & Lab',
        roles: ['Lab Technician'],
        initials: 'TH',
        bg: '#0b6e3e',
      },
      {
        uniqueId: 'PAT-2026-840004',
        name: 'Nusrat Jahan (Clinic Staff)',
        email: 'staff2@gmail.com',
        phone: '+8801844000004',
        workspaceCode: 'WSP-2026-830003',
        isAdmin: false,
        staffTitle: 'Clinic Coordinator & Billing',
        department: 'Outpatient Reception',
        roles: ['Receptionist', 'Billing Officer'],
        initials: 'NJ',
        bg: '#2e9c64',
      },
      {
        uniqueId: 'PAT-2026-840005',
        name: 'Imran Kabir (Clinic Lab Tech)',
        email: 'lab2@gmail.com',
        phone: '+8801844000005',
        workspaceCode: 'WSP-2026-830004',
        isAdmin: false,
        staffTitle: 'Diagnostic Lab Technologist',
        department: 'Pathology & Diagnostics',
        roles: ['Lab Technician'],
        initials: 'IK',
        bg: '#1c7a49',
      },
    ];

    for (const st of staffSpecs) {
      const staffPatient = await upsertPatient({
        uniqueId: st.uniqueId,
        name: st.name,
        email: st.email,
        phone: st.phone,
        accountType: 'NORMAL',
        address: 'Dhaka, Bangladesh',
        initials: st.initials,
        bg: st.bg,
      });

      const ws = workspacesByCode[st.workspaceCode];
      const member = await prisma.workspaceMember.upsert({
        where: {
          workspaceId_patientUserId: {
            workspaceId: ws.id,
            patientUserId: staffPatient.id,
          },
        },
        update: {
          isAdmin: st.isAdmin,
          staffTitle: st.staffTitle,
          department: st.department,
          invitationStatus: 'ACCEPTED',
        },
        create: {
          workspaceId: ws.id,
          patientUserId: staffPatient.id,
          isOwner: false,
          isAdmin: st.isAdmin,
          staffTitle: st.staffTitle,
          department: st.department,
          invitationStatus: 'ACCEPTED',
          joinedAt: new Date(),
        },
      });

      for (const roleName of st.roles) {
        const roleId = ws.rolesByName[roleName];
        if (roleId) {
          await prisma.workspaceMemberRole.upsert({
            where: {
              memberId_roleId: {
                memberId: member.id,
                roleId,
              },
            },
            update: {},
            create: {
              memberId: member.id,
              roleId,
            },
          });
        }
      }
    }

    // =========================================================================
    // 5. DOCTOR <-> HOSPITAL / CLINIC AFFILIATIONS
    // =========================================================================
    const affiliations = [
      {
        docCode: 'DOC-2026-820001',
        wsCode: 'WSP-2026-830001',
        fee: 1500,
        schedule: 'Sun, Tue, Thu: 5:00 PM - 9:00 PM',
        roomNumber: 'Room 402 (Cardiology Wing)',
        department: 'Cardiology',
      },
      {
        docCode: 'DOC-2026-820001',
        wsCode: 'WSP-2026-830003',
        fee: 1300,
        schedule: 'Sat, Mon, Wed: 6:00 PM - 9:00 PM',
        roomNumber: 'Chamber 2',
        department: 'Cardiology',
      },
      {
        docCode: 'DOC-2026-820002',
        wsCode: 'WSP-2026-830001',
        fee: 1200,
        schedule: 'Sat, Mon, Wed: 4:00 PM - 8:00 PM',
        roomNumber: 'Room 210 (Pediatric Suite)',
        department: 'Pediatrics',
      },
      {
        docCode: 'DOC-2026-820002',
        wsCode: 'WSP-2026-830004',
        fee: 1200,
        schedule: 'Sun, Tue, Thu: 10:00 AM - 1:00 PM',
        roomNumber: 'Suite 3B',
        department: 'Pediatrics',
      },
      {
        docCode: 'DOC-2026-820003',
        wsCode: 'WSP-2026-830002',
        fee: 1400,
        schedule: 'Sun, Tue, Thu: 6:00 PM - 9:30 PM',
        roomNumber: 'Ortho Unit 105',
        department: 'Orthopedics',
      },
      {
        docCode: 'DOC-2026-820003',
        wsCode: 'WSP-2026-830003',
        fee: 1300,
        schedule: 'Fri, Sat: 10:00 AM - 1:00 PM',
        roomNumber: 'Chamber 4',
        department: 'Orthopedics',
      },
    ];

    for (const aff of affiliations) {
      const doc = doctorsByCode[aff.docCode];
      const ws = workspacesByCode[aff.wsCode];
      await prisma.doctorWorkspaceAffiliation.upsert({
        where: {
          doctorId_workspaceId: {
            doctorId: doc.id,
            workspaceId: ws.id,
          },
        },
        update: {
          status: 'ACTIVE',
          consultationFee: aff.fee,
          schedule: aff.schedule,
          roomNumber: aff.roomNumber,
          department: aff.department,
        },
        create: {
          doctorId: doc.id,
          workspaceId: ws.id,
          initiatedBy: 'WORKSPACE',
          status: 'ACTIVE',
          consultationFee: aff.fee,
          schedule: aff.schedule,
          roomNumber: aff.roomNumber,
          department: aff.department,
        },
      });
    }

    // =========================================================================
    // 6. SAMPLE HEALTH PACKAGES, APPOINTMENT & VAULT DOCUMENT (FOR LIVE DEMO FEEL)
    // =========================================================================
    const h1 = workspacesByCode['WSP-2026-830001'];
    const c1 = workspacesByCode['WSP-2026-830003'];

    await prisma.healthPackage.upsert({
      where: { packageCode: 'PKG-2026-8301' },
      update: {},
      create: {
        packageCode: 'PKG-2026-8301',
        workspaceId: h1.id,
        title: 'Complete Cardiac & Diabetes Screening',
        tagline: 'Comprehensive heart & metabolic panel at Dhaka Care Hospital',
        description:
          'Includes ECG, Lipid Profile, HbA1c, CBC, Serum Creatinine, and Cardiology consultation.',
        price: 3800,
        originalPrice: 5200,
        includedTests: [
          '12-Lead ECG',
          'Fasting Lipid Profile',
          'HbA1c & Fasting Glucose',
          'Complete Blood Count (CBC)',
          'Serum Creatinine',
        ],
        durationLabel: 'Same Day Report',
        isFeatured: true,
        isActive: true,
        createdByMemberId: h1.ownerMemberId,
      },
    });

    await prisma.healthPackage.upsert({
      where: { packageCode: 'PKG-2026-8302' },
      update: {},
      create: {
        packageCode: 'PKG-2026-8302',
        workspaceId: c1.id,
        title: 'Family Wellness & Pediatric Checkup',
        tagline: 'Routine health checkup for parents, children & seniors',
        description:
          'Covers CBC, Vitamin D, Thyroid Panel, Urine R/E, and family physician review.',
        price: 2500,
        originalPrice: 3400,
        includedTests: [
          'Complete Blood Count (CBC)',
          'Vitamin D (25-OH)',
          'TSH',
          'Urine Routine Examination',
        ],
        durationLabel: 'Next Day Report',
        isFeatured: true,
        isActive: true,
        createdByMemberId: c1.ownerMemberId,
      },
    });

    await prisma.appointment.upsert({
      where: { appointmentCode: 'APT-2026-810001' },
      update: {},
      create: {
        appointmentCode: 'APT-2026-810001',
        patientId: patient1.id,
        doctorId: doctorsByCode['DOC-2026-820001'].id,
        workspaceId: h1.id,
        appointmentDate: '2026-12-10',
        timeSlot: '06:00 PM',
        reason: 'Routine blood pressure & cardiac follow-up',
        consultationFee: 1500,
        serialNumber: 3,
        status: 'APPROVED',
      },
    });

    await prisma.vaultDocument.upsert({
      where: { documentCode: 'RX-2026-810001' },
      update: {},
      create: {
        documentCode: 'RX-2026-810001',
        patientId: patient1.id,
        type: 'PRESCRIPTION',
        title: 'Cardiology Outpatient Prescription — Blood Pressure Management',
        summary: 'Mild essential hypertension; lifestyle modification and daily monotherapy.',
        doctorId: doctorsByCode['DOC-2026-820001'].id,
        doctorNameSnapshot: doctorsByCode['DOC-2026-820001'].name,
        workspaceId: h1.id,
        workspaceNameSnapshot: h1.name,
        isImmutable: true,
        structuredData: {
          diagnosis: 'Stage 1 Essential Hypertension',
          chiefComplaints: 'Occasional morning headache, routine BP check',
          vitals: { bp: '138/88 mmHg', pulse: '76 bpm', weight: '74 kg' },
          medications: [
            {
              name: 'Tab. Amlodipine 5mg',
              dosage: '1+0+0',
              duration: '30 days',
              instruction: 'After breakfast',
            },
          ],
          advice: 'Low-salt diet, 30 min brisk walking daily, follow up after 4 weeks.',
        },
      },
    });

    console.log('[DummyLogins] Seeded all dummy login accounts (password: 12345678).');
  } finally {
    if (shouldDisconnect) {
      await prisma.$disconnect();
    }
  }
}

if (require.main === module) {
  import('./ensure-postgres').then(async ({ ensureLocalPostgres }) => {
    await ensureLocalPostgres();
    await seedDummyLogins();
  });
}
