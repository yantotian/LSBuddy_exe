import React from 'react';
import type { CaseDigest, Profile, TemplateType } from '@/types/database';

interface DigestDocumentViewProps {
  digest: Partial<CaseDigest>;
  profilePreferences?: Partial<Profile> | null;
  templateOverride?: TemplateType;
  customId?: string;
  className?: string;
}

export const DigestDocumentView: React.FC<DigestDocumentViewProps> = ({
  digest,
  profilePreferences,
  customId = 'digest-printable-document',
  className = '',
}) => {
  const hideEmpty = profilePreferences?.hide_empty_sections ?? false;
  const includePersonal = profilePreferences?.include_personal_notes ?? true;

  // Resolve issues and authorities from both model structures (client preview vs supabase joins)
  const resolvedIssues =
    digest.issues ||
    (digest as any).case_digest_issues ||
    [];

  const resolvedAuthorities =
    digest.authorities ||
    (digest as any).case_digest_authorities ||
    [];

  const fontStyle = {
    fontFamily:
      profilePreferences?.preferred_font === 'Times New Roman'
        ? '"Times New Roman", Times, serif'
        : profilePreferences?.preferred_font === 'Georgia'
        ? 'Georgia, serif'
        : profilePreferences?.preferred_font === 'Garamond'
        ? 'Garamond, serif'
        : profilePreferences?.preferred_font === 'Arial'
        ? 'Arial, sans-serif'
        : '"PlayfairDisplay", Georgia, "Times New Roman", serif',
    fontSize: profilePreferences?.preferred_font_size || '14px',
    lineHeight: profilePreferences?.preferred_line_spacing || '1.6',
  };

  const hasContent = (val?: string | null) => !!val && val.trim().length > 0;

  // Render Section Helper
  const renderSection = (
    title: string,
    content?: string | null,
    isSerif = false
  ) => {
    if (hideEmpty && !hasContent(content)) return null;

    return (
      <div className="mb-6" data-pdf-avoid-break>
        <h3 className="font-serif font-bold text-base uppercase tracking-wider text-black border-b border-black/40 pb-1 mb-2">
          {title}
        </h3>
        {hasContent(content) ? (
          <div
            className={`text-black/90 whitespace-pre-line text-justify leading-relaxed ${
              isSerif ? 'italic' : ''
            }`}
          >
            {content}
          </div>
        ) : (
          <p className="text-gray-400 italic text-xs">[Section unpopulated]</p>
        )}
      </div>
    );
  };

  return (
    <div
      id={customId}
      className={`bg-white text-black p-8 sm:p-12 shadow-sm max-w-4xl mx-auto rounded-none print:shadow-none print:p-0 print:m-0 print:w-full print:max-w-none ${className}`}
      style={fontStyle}
    >
      {/* Document Academic Masthead - NO Deciding Court/Tribunal and NO Division/En Banc per Philippine law student specifications */}
      <div className="text-center border-b-2 border-black pb-4 mb-6">
        <div className="text-[10px] font-mono uppercase tracking-widest text-black/60 mb-1">
          CASE DIGEST &bull; PHILIPPINE JURISPRUDENCE
        </div>
        <h1 className="text-2xl sm:text-3xl font-serif font-bold tracking-tight text-black mb-2">
          {digest.case_title || 'Untitled Case Digest'}
        </h1>
        <div className="text-xs font-mono text-black/80 flex flex-wrap items-center justify-center gap-x-4 gap-y-1">
          {digest.gr_number && <span className="font-bold">{digest.gr_number}</span>}
          {digest.decision_date && (
            <span>
              &bull; Promulgated:{' '}
              {new Date(digest.decision_date).toLocaleDateString(undefined, {
                month: 'long',
                day: 'numeric',
                year: 'numeric',
              })}
            </span>
          )}
          {digest.ponente && <span>&bull; Ponente: {digest.ponente}</span>}
        </div>
      </div>

      {/* Parties / Area of Law Bar */}
      {(digest.petitioner || digest.respondent || digest.area_of_law || digest.related_subject) && (
        <div
          className="bg-gray-50 border border-gray-200 p-3 mb-6 rounded text-xs space-y-1 print:bg-white print:border-black/30"
          data-pdf-avoid-break
        >
          {digest.petitioner && (
            <div>
              <strong className="text-black">Petitioner / Plaintiff:</strong> {digest.petitioner}
            </div>
          )}
          {digest.respondent && (
            <div>
              <strong className="text-black">Respondent / Defendant:</strong> {digest.respondent}
            </div>
          )}
          {(digest.area_of_law || digest.related_subject) && (
            <div>
              <strong className="text-black">Subject / Area of Law:</strong> {digest.area_of_law || 'General Law'}
              {digest.related_subject && ` (${digest.related_subject})`}
            </div>
          )}
        </div>
      )}

      {/* 1. FACTS (Always rendered if populated or hideEmpty=false) */}
      {renderSection('I. Statement of Facts', digest.facts)}

      {/* 2. PROCEDURAL HISTORY */}
      {hasContent(digest.procedural_history) &&
        renderSection('II. Procedural History', digest.procedural_history)}

      {/* 3. ISSUES AND RULINGS - Fixed to always render all issues and rulings */}
      {(!hideEmpty || resolvedIssues.length > 0) && (
        <div className="mb-6">
          <h3 className="font-serif font-bold text-base uppercase tracking-wider text-black border-b border-black/40 pb-1 mb-3">
            {hasContent(digest.procedural_history) ? 'III. Issues & Ruling' : 'II. Issues & Ruling'}
          </h3>

          {resolvedIssues.length > 0 ? (
            <div className="space-y-4">
              {resolvedIssues.map((issue: any, index: number) => (
                <div key={issue.id || index} className="space-y-2">
                  <div
                    className="flex items-start gap-2 font-semibold text-black leading-relaxed"
                    data-pdf-keep-with-next
                  >
                    <span className="shrink-0 border-l-2 border-black pl-2 font-mono text-xs font-bold uppercase leading-relaxed text-black">
                      Issue {index + 1}:
                    </span>
                    <span className="flex-1">{issue.issue_text}</span>
                  </div>
                  <div className="pl-4 border-l-2 border-black/40 py-1 ml-1">
                    <div className="text-xs uppercase font-mono font-bold text-black/80 mb-1">
                      Ruling:
                    </div>
                    <div className="text-black/90 whitespace-pre-line text-justify leading-relaxed">
                      {issue.ruling_text}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <p className="text-gray-400 italic text-xs">[No legal issues specified]</p>
          )}
        </div>
      )}

      {/* 4. RATIO DECIDENDI */}
      {hasContent(digest.ratio_decidendi) &&
        renderSection('Ratio Decidendi (Legal Reasoning)', digest.ratio_decidendi)}

      {/* 5. DOCTRINE */}
      {hasContent(digest.doctrine) &&
        renderSection('Legal Doctrine / Syllabi', digest.doctrine, true)}

      {/* 6. APPLICATION & ANALYSIS */}
      {hasContent(digest.application_analysis) &&
        renderSection('Application & Legal Analysis', digest.application_analysis)}

      {/* 7. DISPOSITION */}
      {hasContent(digest.disposition) &&
        renderSection('Final Court Disposition', digest.disposition)}

      {/* 8. LEGAL AUTHORITIES / CITATIONS */}
      {(!hideEmpty || resolvedAuthorities.length > 0) && (
        <div className="mb-6">
          <h3 className="font-serif font-bold text-base uppercase tracking-wider text-black border-b border-black/40 pb-1 mb-2">
            Legal Basis & Statutory Authorities
          </h3>
          {resolvedAuthorities.length > 0 ? (
            <ul className="space-y-2.5 pl-4 list-disc text-xs text-black/90">
              {resolvedAuthorities.map((auth: any, idx: number) => (
                <li key={auth.id || idx} data-pdf-avoid-break>
                  <strong className="text-black">{auth.authority_title}</strong>
                  {auth.citation && <span className="font-mono"> &mdash; {auth.citation}</span>}
                  <span className="capitalize text-black/70"> ({auth.authority_type})</span>
                  {auth.relevant_provision && (
                    <div className="italic text-black/80 mt-1 pl-2 border-l border-gray-300">
                      &ldquo;{auth.relevant_provision}&rdquo;
                    </div>
                  )}
                  {auth.notes && <div className="text-black/70 text-[11px] mt-0.5">Note: {auth.notes}</div>}
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-gray-400 italic text-xs">[No statutory authorities recorded]</p>
          )}
        </div>
      )}

      {/* 9. PERSONAL RECITATION NOTES */}
      {includePersonal && hasContent(digest.personal_notes) && (
        <div
          className="mt-8 p-4 bg-amber-50/60 border border-amber-200/80 rounded text-xs text-black print:bg-white print:border-black/40"
          data-pdf-avoid-break
        >
          <h4 className="font-serif font-bold uppercase tracking-wider text-amber-900 print:text-black mb-1">
            Personal Recitation & Bar Exam Reminders
          </h4>
          <div className="whitespace-pre-line leading-relaxed text-black/90">
            {digest.personal_notes}
          </div>
        </div>
      )}

      {/* Footer / Metadata */}
      <div
        className="mt-10 pt-4 border-t border-black/20 flex flex-col sm:flex-row items-center justify-between text-[10px] font-mono text-black/60 print:flex"
        data-pdf-footer
      >
        <span>LexStudious PH &bull; Academic Law Briefing Tool</span>
        <span>
          Date Assembled: {new Date().toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' })}
        </span>
      </div>
    </div>
  );
};
