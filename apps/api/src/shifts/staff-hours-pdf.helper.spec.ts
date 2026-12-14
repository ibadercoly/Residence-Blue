import {
  buildStaffHoursReport,
  generateStaffHoursPdfBuffer,
  getStaffRoleLabel,
  type StaffHoursEmployeeInput,
} from './staff-hours-pdf.helper';

function employee(
  id: string,
  fullName: string,
  role: string,
  shifts: StaffHoursEmployeeInput['shifts'],
): StaffHoursEmployeeInput {
  return { id, fullName, role, shifts };
}

describe('staff-hours-pdf.helper — agrégation des heures', () => {
  const employees: StaffHoursEmployeeInput[] = [
    employee('u1', 'Awa Ménage', 'HOUSEKEEPING', [
      {
        id: 's1',
        date: '2026-12-14',
        heureDebut: '08:00',
        heureFin: '16:00',
        statut: 'TERMINE',
      },
      {
        id: 's2',
        date: '2026-12-15',
        heureDebut: '23:00',
        heureFin: '07:00',
        statut: 'PLANIFIE',
      },
      {
        id: 's3',
        date: '2026-12-16',
        heureDebut: '08:00',
        heureFin: '16:00',
        statut: 'ABSENT',
      },
    ]),
    employee('u2', 'Moussa Cuisinier', 'CUISINE', [
      {
        id: 's4',
        date: '2026-12-14',
        heureDebut: '10:00',
        heureFin: '15:30',
        statut: 'EN_COURS',
      },
    ]),
    employee('u3', 'Fatou Direction', 'DIRECTION', [
      {
        id: 's5',
        date: '2026-12-14',
        heureDebut: '08:00',
        heureFin: '16:00',
        statut: 'REMPLACE',
      },
    ]),
  ];

  it('additionne les heures planifiées et effectuées, nuit et absences incluses', () => {
    const report = buildStaffHoursReport({ from: '2026-12-14', to: '2026-12-20', employees });

    expect(report.hasData).toBe(true);
    expect(report.employees).toHaveLength(2);
    expect(report.totals).toEqual({
      employeeCount: 2,
      shiftCount: 3,
      plannedMinutes: 480 + 480 + 330,
      completedMinutes: 480 + 330,
      absentCount: 1,
      replacedCount: 1,
    });

    const [await_, cook] = report.employees;
    expect(await_.fullName).toBe('Moussa Cuisinier');
    expect(await_.roleLabel).toBe('Cuisinier');
    expect(await_.completedMinutes).toBe(330);
    expect(cook.fullName).toBe('Awa Ménage');
    expect(cook.shiftCount).toBe(2);
    expect(cook.absentCount).toBe(1);
    expect(cook.details.map((d) => d.durationLabel)).toEqual(['8 h', '8 h']);
    expect(cook.details[1].statusLabel).toBe('Planifié');
  });

  it('trie les services par date puis heure de début', () => {
    const report = buildStaffHoursReport({
      from: '2026-12-14',
      to: '2026-12-20',
      employees: [
        employee('u1', 'Test', 'HOUSEKEEPING', [
          { id: 'b', date: '2026-12-16', heureDebut: '08:00', heureFin: '12:00', statut: 'TERMINE' },
          { id: 'a', date: '2026-12-14', heureDebut: '18:00', heureFin: '22:00', statut: 'TERMINE' },
        ]),
      ],
    });
    expect(report.employees[0].details.map((d) => d.date)).toEqual([
      '2026-12-14',
      '2026-12-16',
    ]);
  });

  it('ignore les employés sans aucun service et signale l\'absence de données', () => {
    const report = buildStaffHoursReport({
      from: '2026-12-14',
      to: '2026-12-20',
      employees: [employee('u1', 'Sans service', 'RECEPTION', [])],
    });
    expect(report.hasData).toBe(false);
    expect(report.employees).toHaveLength(0);
    expect(report.totals.shiftCount).toBe(0);
  });

  it('libellés de métier lisibles', () => {
    expect(getStaffRoleLabel('CUISINE')).toBe('Cuisinier');
    expect(getStaffRoleLabel('SERVEUR')).toBe('Serveur');
    expect(getStaffRoleLabel('housekeeping')).toBe('Ménage');
    expect(getStaffRoleLabel('')).toBe('Poste non précisé');
  });
});

describe('staff-hours-pdf.helper — rendu PDF', () => {
  it('produit un PDF valide avec en-tête, récapitulatif et détail', async () => {
    const report = buildStaffHoursReport({
      from: '2026-12-14',
      to: '2026-12-20',
      employees: [
        employee('u1', 'Awa Ménage', 'HOUSEKEEPING', [
          { id: 's1', date: '2026-12-14', heureDebut: '08:00', heureFin: '16:00', statut: 'TERMINE' },
          { id: 's2', date: '2026-12-15', heureDebut: '23:00', heureFin: '07:00', statut: 'PLANIFIE' },
        ]),
      ],
    });

    const pdf = await generateStaffHoursPdfBuffer({
      report,
      hotelName: 'Résidence Blue',
      generatedDateLabel: '2026-12-14 (Dakar)',
    });

    const raw = pdf.toString('latin1');
    expect(raw.startsWith('%PDF-')).toBe(true);
    expect(raw.trim().endsWith('%%EOF')).toBe(true);
    expect(pdf.length).toBeGreaterThan(1000);
    expect(raw).toContain('/Subtype /Image');
  });
});
