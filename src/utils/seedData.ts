import { invalidateSubjectsCache, supabase } from '@/db/client';
import type { Subject } from '@/types/database';

export async function seedSampleDataForUser(userId: string) {
  try {
    // 1. Check if user already has subjects
    const { count, error: countErr } = await supabase
      .from('subjects')
      .select('*', { count: 'exact', head: true })
      .eq('user_id', userId);

    if (countErr) {
      console.error('Error checking existing data:', countErr);
      return false;
    }

    if (count && count > 0) {
      return false; // User already has data
    }

    // 2. Insert Subjects
    const { data: insertedSubjects, error: subErr } = await supabase
      .from('subjects')
      .insert([
        {
          user_id: userId,
          subject_name: 'Constitutional Law I',
          course_code: 'CONSTI-101',
          professor_name: 'Atty. Maria Elena Santos',
          academic_year: '2026-2027',
          semester: '1st Semester',
          description: 'Structure, powers, and duties of government branches, constitutional philosophy, and judicial review.',
          color_tag: '#8B1E1E', // Editorial deep red
        },
        {
          user_id: userId,
          subject_name: 'Obligations and Contracts',
          course_code: 'CIVIL-102',
          professor_name: 'Dean Jose C. Hernandez',
          academic_year: '2026-2027',
          semester: '1st Semester',
          description: 'General principles of obligations, sources of obligation, modes of extinguishment, and essential requisites of contracts.',
          color_tag: '#2A52BE', // Royal blue
        },
        {
          user_id: userId,
          subject_name: 'Criminal Law I',
          course_code: 'CRIM-103',
          professor_name: 'Judge Ricardo Mendoza',
          academic_year: '2026-2027',
          semester: '1st Semester',
          description: 'Revised Penal Code Book I: principles of criminal liability, justifying, exempting, mitigating, and aggravating circumstances.',
          color_tag: '#2E6F40', // Forest green
        },
      ])
      .select();

    if (subErr || !insertedSubjects) {
      console.error('Failed to seed subjects:', subErr);
      return false;
    }
    invalidateSubjectsCache();

    const constiSub = insertedSubjects.find((s: Subject) => s.subject_name.includes('Constitutional'));
    const civilSub = insertedSubjects.find((s: Subject) => s.subject_name.includes('Obligations'));
    const crimSub = insertedSubjects.find((s: Subject) => s.subject_name.includes('Criminal'));

    // 3. Insert Landmark Philippine Case Digest: Oposa v. Factoran
    if (constiSub) {
      const { data: oposaDigest } = await supabase
        .from('case_digests')
        .insert({
          user_id: userId,
          subject_id: constiSub.id,
          case_title: 'Oposa v. Factoran, Jr.',
          petitioner: 'Juan Antonio Oposa, et al. (minors represented by their parents)',
          respondent: 'The Honorable Fulgencio S. Factoran, Jr. (Secretary of DENR)',
          gr_number: 'G.R. No. 101083',
          decision_date: '1993-07-30',
          court: 'Supreme Court of the Philippines',
          division: 'En Banc',
          ponente: 'Davide, Jr., J.',
          area_of_law: 'Constitutional Law / Environmental Law',
          related_subject: 'Civil Procedure (Class Suits & Legal Standing)',
          facts: `The principal petitioners, all minors represented by their respective parents, filed a class suit against the Secretary of the Department of Environment and Natural Resources (DENR). They prayed that the respondent be ordered to cancel all existing Timber License Agreements (TLAs) in the country and cease accepting or approving new applications.
Petitioners asserted that they represent their generation as well as generations yet unborn. They alleged that the continued deforestation would result in water shortage, soil erosion, extinction of wildlife, and environmental degradation, impairing their constitutional right to a balanced and healthful ecology.
Respondent filed a Motion to Dismiss alleging that petitioners had no cause of action and that the issue involved was a non-justiciable political question.`,
          procedural_history: 'The Regional Trial Court (RTC) of Makati dismissed the complaint for failure to state a cause of action. Petitioners elevated the case directly to the Supreme Court via a Petition for Certiorari under Rule 65.',
          ratio_decidendi: `The Supreme Court recognized intergenerational responsibility as an actionable legal basis. The Court ruled that the right to a balanced and healthful ecology under Section 16, Article II of the 1987 Constitution is self-executing and does not need implementing legislation to be enforceable in court. Every generation has a responsibility to the next to preserve the rhythm and harmony of nature.
Furthermore, timber license agreements are not contracts, properties, or property rights protected by the non-impairment clause. They are merely privileges granted by the State that can be revoked or rescinded when the public interest so demands.`,
          doctrine: 'Intergenerational Responsibility: Minors have the legal standing to sue in their own behalf and in behalf of generations yet unborn to protect and advance their constitutional right to a balanced and healthful ecology under Section 16, Article II of the 1987 Philippine Constitution.',
          application_analysis: 'The Court connected Section 16, Article II with Section 15 (Right to Health), holding that environmental rights are fundamental rights preceding constitutions. The minors demonstrated personality to sue as a class suit under Section 12, Rule 3 of the Rules of Court.',
          disposition: 'Petition was GRANTED. The order of the RTC dismissing the complaint was reversed and set aside, and the trial court was directed to proceed with hearing the case.',
          personal_notes: 'Key recitation pointer: Be ready for the question on whether TLAs are protected by the non-impairment of contracts clause. (Answer: No, they are licenses revocable under the police power). Also memorize the exact wording of Art. II Sec. 16.',
          source_url: 'https://elibrary.judiciary.gov.ph/thebookshelf/showdocs/1/30898',
          template_type: 'standard',
          status: 'completed',
          is_favorite: true,
          tags: ['Landmark Case', 'Ecology', 'Class Suit', 'Intergenerational Responsibility'],
        })
        .select()
        .single();

      if (oposaDigest) {
        // Issues and Rulings
        await supabase.from('case_digest_issues').insert([
          {
            case_digest_id: oposaDigest.id,
            issue_text: 'Whether the petitioner minors have the legal standing (locus standi) to file the class action for themselves and on behalf of generations yet unborn.',
            ruling_text: 'YES. The minors have legal standing. The case is a valid class suit. Their personality to sue in behalf of the succeeding generations can only be based on the concept of intergenerational responsibility insofar as the right to a balanced and healthful ecology is concerned.',
            sort_order: 1,
          },
          {
            case_digest_id: oposaDigest.id,
            issue_text: 'Whether the complaint states a cause of action founded on Section 16, Article II of the 1987 Constitution.',
            ruling_text: 'YES. While the right to a balanced and healthful ecology is situated under the Declaration of Principles and State Policies and not in the Bill of Rights, it is no less important. Such right is self-executing and judicially enforceable.',
            sort_order: 2,
          },
          {
            case_digest_id: oposaDigest.id,
            issue_text: 'Whether the cancellation of timber license agreements violates the constitutional non-impairment of contracts clause.',
            ruling_text: 'NO. All licenses permit conduct that would otherwise be unlawful. A timber license is not a contract, property, or property right. Being a mere privilege, it may be revoked when public welfare so requires, pursuant to the police power of the State.',
            sort_order: 3,
          },
        ]);

        // Legal Authorities
        const oposaAuth = [
          {
            case_digest_id: oposaDigest.id,
            authority_title: '1987 Philippine Constitution',
            authority_type: 'constitution',
            citation: 'Art. II, Sec. 16',
            relevant_provision: 'The State shall protect and advance the right of the people to a balanced and healthful ecology in accord with the rhythm and harmony of nature.',
            notes: 'Enforceable independently without enabling legislation.',
            sort_order: 1,
          },
          {
            case_digest_id: oposaDigest.id,
            authority_title: '1997 Rules of Civil Procedure',
            authority_type: 'procedural_rule',
            citation: 'Rule 3, Section 12',
            relevant_provision: 'Class Suit requirements: subject matter of common or general interest to many persons so numerous that it is impracticable to bring them all before court.',
            notes: 'Basis for locus standi of minors representing current and unborn generations.',
            sort_order: 2,
          },
        ];
        const oposaAuthRows: any[] = [];
        for (const a of oposaAuth) {
          let legal_citation_id: string | null = null;
          try {
            const { ensureCanonicalLegalCitation } = await import('@/utils/legalCitationSync');
            const canon = await ensureCanonicalLegalCitation(supabase as any, userId, { ...a, subject_id: constiSub.id, provision: a.relevant_provision });
            legal_citation_id = canon?.id || null;
          } catch { /* ignore */ }
          oposaAuthRows.push({ ...a, legal_citation_id });
        }
        const { error: oposaAuthErr } = await supabase.from('case_digest_authorities').insert(oposaAuthRows);
        if (oposaAuthErr) {
          const msg = String((oposaAuthErr as any)?.message || '').toLowerCase();
          await supabase.from('case_digest_authorities').insert(msg.includes('legal_citation_id') ? oposaAuthRows.map(({ legal_citation_id, ...r }) => r) : oposaAuthRows);
        }
      }
    }

    // 4. Insert Second Digest: Chi Ming Tsoi v. CA (ObliCon / Persons & Family)
    if (civilSub) {
      const { data: tsoiDigest } = await supabase
        .from('case_digests')
        .insert({
          user_id: userId,
          subject_id: civilSub.id,
          case_title: 'Chi Ming Tsoi v. Court of Appeals and Gina Lao-Tsoi',
          petitioner: 'Chi Ming Tsoi',
          respondent: 'Court of Appeals and Gina Lao-Tsoi',
          gr_number: 'G.R. No. 119190',
          decision_date: '1997-01-16',
          court: 'Supreme Court of the Philippines',
          division: 'Second Division',
          ponente: 'Torres, Jr., J.',
          area_of_law: 'Civil Law / Persons & Family Relations',
          related_subject: 'Obligations and Contracts',
          facts: 'Petitioner and private respondent were married in May 1991. From the night of their wedding until their separation in March 1992 (roughly ten months), they never had sexual intercourse despite sleeping in the same bed. Private respondent submitted to a medical exam revealing she was still a virgin. Petitioner underwent examination showing he was physically capable of erection. When private respondent invited him to copulate, petitioner turned his back and slept.',
          procedural_history: 'Gina filed an action for annulment of marriage under Article 36 of the Family Code on the ground of psychological incapacity. The trial court declared the marriage void ab initio. The Court of Appeals affirmed.',
          ratio_decidendi: 'One of the essential marital obligations under the Family Code is procreation through sexual cooperation. Senseless and constant refusal by one spouse to have sexual intercourse with the other without justifiable reason constitutes psychological incapacity.',
          doctrine: 'The prolonged, constant, and unjustified refusal of a spouse to fulfill the marital obligation of sexual intercourse is an evident demonstration of psychological incapacity under Article 36 of the Family Code.',
          application_analysis: 'Love is useless without sexual embrace in marriage; marriage is an institution founded on mutual consortium and procreation.',
          disposition: 'Petition DENIED. The decision of the Court of Appeals declaring the marriage void ab initio is AFFIRMED.',
          personal_notes: 'Remember: Art. 68 outlines mutual love, respect, and fidelity, and consortium.',
          template_type: 'fir',
          status: 'completed',
          is_favorite: true,
          tags: ['Family Code', 'Art. 36', 'Psychological Incapacity', 'Marital Obligations'],
        })
        .select()
        .single();

      if (tsoiDigest) {
        await supabase.from('case_digest_issues').insert([
          {
            case_digest_id: tsoiDigest.id,
            issue_text: 'Whether the continuous refusal of the husband to have sexual intercourse with his wife constitutes psychological incapacity under Article 36 of the Family Code.',
            ruling_text: 'YES. If a spouse, although physically capable, persistently and unjustifiably refuses to engage in sexual intercourse with his wife for an extended period, such refusal shows an unwillingness or inability to comprehend the essential obligations of marriage.',
            sort_order: 1,
          },
        ]);
      }
    }

    // 5. Insert Study Tasks
    await supabase.from('study_tasks').insert([
      {
        user_id: userId,
        subject_id: constiSub?.id || null,
        title: 'Draft Case Digest: Oposa v. Factoran',
        description: 'Focus on locus standi, Article II Section 16 self-executing nature, and non-impairment clause.',
        due_date: new Date(Date.now() + 2 * 24 * 60 * 60 * 1000).toISOString(),
        priority: 'high',
        status: 'completed',
        estimated_duration: 90,
      },
      {
        user_id: userId,
        subject_id: civilSub?.id || null,
        title: 'Outline Articles 1156 to 1192: Obligations (Requisites & Extinguishment)',
        description: 'Prepare comparison matrix between fortutious event and negligence (dolo vs culpa).',
        due_date: new Date(Date.now() + 4 * 24 * 60 * 60 * 1000).toISOString(),
        priority: 'urgent',
        status: 'in_progress',
        estimated_duration: 120,
      },
      {
        user_id: userId,
        subject_id: crimSub?.id || null,
        title: 'Memorize Elements of Justifying vs. Exempting Circumstances',
        description: 'Articles 11 and 12 of the Revised Penal Code. Focus on self-defense elements.',
        due_date: new Date(Date.now() + 6 * 24 * 60 * 60 * 1000).toISOString(),
        priority: 'medium',
        status: 'pending',
        estimated_duration: 60,
      },
    ]);

    // 6. Insert Examinations
    await supabase.from('examinations').insert([
      {
        user_id: userId,
        subject_id: constiSub?.id || null,
        examination_type: 'midterm',
        examination_date: new Date(Date.now() + 14 * 24 * 60 * 60 * 1000).toISOString(),
        topics_covered: 'Preamble, National Territory, Declaration of Principles (Art II), Citizenship, Suffrage, and Bill of Rights (Sec 1-4).',
        notes: 'Bring blue/black Pilot G-tech pen, 2 legal pads. Professor asks strict doctrine questions.',
        status: 'scheduled',
      },
      {
        user_id: userId,
        subject_id: civilSub?.id || null,
        examination_type: 'finals',
        examination_date: new Date(Date.now() + 35 * 24 * 60 * 60 * 1000).toISOString(),
        topics_covered: 'Comprehensive coverage: Obligations (Articles 1156-1304) and Contracts (Articles 1305-1430).',
        notes: 'Dean Hernandez emphasizes rescissible vs voidable contracts distinctions.',
        status: 'scheduled',
      },
    ]);

    // 7. Insert Legal Citations (canonical; avoid duplicates on reruns)
    const seedCitations = [
      {
        user_id: userId,
        subject_id: constiSub?.id || null,
        authority_type: 'constitution',
        authority_title: '1987 Constitution of the Republic of the Philippines',
        provision: 'Article II, Section 16',
        citation: 'Const. (1987), art. II, § 16',
        notes: 'Right to a balanced and healthful ecology in accord with the rhythm and harmony of nature.',
        source_url: 'https://www.officialgazette.gov.ph/constitutions/1987-constitution/',
      },
      {
        user_id: userId,
        subject_id: civilSub?.id || null,
        authority_type: 'statute',
        authority_title: 'Civil Code of the Philippines (Republic Act No. 386)',
        provision: 'Article 1157',
        citation: 'Civil Code, art. 1157',
        notes: 'Five sources of obligations: Law, Contracts, Quasi-contracts, Delicts (Acts or omissions punished by law), and Quasi-delicts.',
        source_url: 'https://elibrary.judiciary.gov.ph/thebookshelf/showdocs/2/1899',
      },
      {
        user_id: userId,
        subject_id: crimSub?.id || null,
        authority_type: 'statute',
        authority_title: 'Revised Penal Code (Act No. 3815)',
        provision: 'Article 11, Paragraph 1 (Self-Defense)',
        citation: 'Act No. 3815, art. 11(1)',
        notes: 'Elements: 1. Unlawful aggression (indispensable); 2. Reasonable necessity of the means employed; 3. Lack of sufficient provocation on the part of the person defending himself.',
        source_url: 'https://elibrary.judiciary.gov.ph/thebookshelf/showdocs/2/1908',
      },
    ];
    try {
      const { ensureCanonicalLegalCitation } = await import('@/utils/legalCitationSync');
      for (const c of seedCitations) await ensureCanonicalLegalCitation(supabase as any, userId, c as any);
    } catch {
      await supabase.from('legal_citations').insert(seedCitations as any);
    }

    // 8. Insert Study Notes
    await supabase.from('study_notes').insert([
      {
        user_id: userId,
        subject_id: constiSub?.id || null,
        title: 'Requisites of Judicial Review (Constitutional Law)',
        content: `To invoke the power of judicial review, four essential requisites must concur:
1. Actual Case or Controversy — There must be an actual legal controversy involving a conflict of legal rights susceptible of judicial resolution, not conjectural or moot.
2. Proper Party (Locus Standi) — The party assailing must have sustained or is in immediate danger of sustaining an injury as a result of the act complained of. Exceptions: Taxpayers, Voters, Concerned Citizens, Legislators, Class Suits (e.g., Oposa v. Factoran).
3. Earliest Opportunity — The constitutional question must be raised at the earliest possible stage in the pleadings.
4. Lis Mota — The resolution of the constitutional issue is unavoidable and indispensable to the determination of the controversy itself.`,
        tags: ['Judicial Review', 'Constitutional Law', 'Bar Review'],
      },
      {
        user_id: userId,
        subject_id: civilSub?.id || null,
        title: 'Mora (Default) under Article 1169',
        content: `General Rule: Demand is necessary for a debtor to incur in delay ("No demand, no delay").
Exceptions where demand is not necessary:
1. When the obligation or law expressly so declares;
2. When from the nature and circumstances it appears that the designation of time was a controlling motive for establishing the contract (time is of the essence);
3. When demand would be useless, as when the obligor has rendered it beyond his power to perform;
4. In reciprocal obligations, neither party incurs in delay if the other does not comply or is not ready to comply in a proper manner. From the moment one of the parties fulfills his obligation, delay by the other begins.`,
        tags: ['Civil Law', 'Obligations', 'Mora'],
      },
    ]);

    return true;
  } catch (err) {
    console.error('Error during sample data seeding:', err);
    return false;
  }
}
