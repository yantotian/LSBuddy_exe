export type AuthorityType = 
  | 'statute'
  | 'constitution'
  | 'procedural_rule'
  | 'jurisprudence'
  | 'administrative_issuance'
  | 'treaty'
  | 'other';

export type TemplateType = 
  | 'standard' 
  | 'fir' 
  | 'fird' 
  | 'recitation' 
  | 'law_student'
  | 'custom';

export type DigestStatus = 'draft' | 'completed';

export type TaskPriority = 'low' | 'medium' | 'high' | 'urgent';
export type TaskStatus = 'pending' | 'in_progress' | 'completed' | 'overdue';

export type ExamType = 'prelim' | 'midterm' | 'finals' | 'quiz' | 'mock_bar' | 'comprehensive';
export type ExamStatus = 'scheduled' | 'in_progress' | 'completed' | 'cancelled';

export interface Profile {
  id: string;
  full_name: string | null;
  email: string | null;
  law_school: string | null;
  year_level: string | null;
  preferred_font: string;
  preferred_font_size: string;
  preferred_paper_size: string;
  preferred_line_spacing: string;
  default_template: TemplateType;
  hide_empty_sections: boolean;
  include_personal_notes: boolean;
  created_at: string;
  updated_at: string;
}

export type WeekDay = 'Monday' | 'Tuesday' | 'Wednesday' | 'Thursday' | 'Friday' | 'Saturday' | 'Sunday';

export interface SubjectSchedule {
  day: WeekDay;
  start: string; // HH:MM 24h
  end: string; // HH:MM 24h
}

export interface Subject {
  id: string;
  user_id: string;
  subject_name: string;
  course_code: string | null;
  professor_name: string | null;
  academic_year: string | null;
  semester: string | null;
  description: string | null;
  color_tag: string;
  schedule?: SubjectSchedule[] | null;
  created_at: string;
  updated_at: string;
}

export interface CustomSectionConfig {
  id: string;
  name: string;
  key: string;
  enabled: boolean;
  sort_order: number;
}

export interface CaseDigest {
  id: string;
  user_id: string;
  subject_id: string | null;
  case_title: string;
  petitioner: string | null;
  respondent: string | null;
  gr_number: string | null;
  decision_date: string | null;
  court: string | null;
  division: string | null;
  ponente: string | null;
  area_of_law: string | null;
  related_subject: string | null;
  facts: string | null;
  procedural_history: string | null;
  arguments_contentions: string | null;
  ratio_decidendi: string | null;
  doctrine: string | null;
  application_analysis: string | null;
  disposition: string | null;
  personal_notes: string | null;
  source_url: string | null;
  pdf_path: string | null;
  template_type: TemplateType;
  custom_sections?: CustomSectionConfig[] | null;
  status: DigestStatus;
  is_favorite: boolean;
  tags: string[];
  created_at: string;
  updated_at: string;
  // Joins
  subjects?: Subject | null;
  issues?: CaseDigestIssue[];
  authorities?: CaseDigestAuthority[];
}

export interface CaseDigestIssue {
  id: string;
  case_digest_id: string;
  issue_text: string;
  ruling_text: string;
  sort_order: number;
  created_at?: string;
}

export interface CaseDigestAuthority {
  id: string;
  case_digest_id: string;
  authority_title: string;
  authority_type: AuthorityType;
  citation: string | null;
  relevant_provision: string | null;
  notes: string | null;
  sort_order: number;
  legal_citation_id?: string | null;
  created_at?: string;
}

export interface StudyNote {
  id: string;
  user_id: string;
  subject_id: string | null;
  case_digest_id: string | null;
  title: string;
  content: string;
  tags: string[];
  sort_order: number;
  created_at: string;
  updated_at: string;
  subjects?: Subject | null;
  case_digests?: { case_title: string; gr_number: string | null } | null;
}

export interface StudyTask {
  id: string;
  user_id: string;
  subject_id: string | null;
  title: string;
  description: string | null;
  due_date: string | null;
  priority: TaskPriority;
  status: TaskStatus;
  estimated_duration: number; // in minutes
  completed_at: string | null;
  created_at: string;
  updated_at: string;
  subjects?: Subject | null;
}

export interface Examination {
  id: string;
  user_id: string;
  subject_id: string | null;
  examination_type: ExamType;
  examination_date: string;
  topics_covered: string | null;
  notes: string | null;
  status: ExamStatus;
  created_at: string;
  updated_at: string;
  subjects?: Subject | null;
}

export interface LegalCitation {
  id: string;
  user_id: string;
  subject_id: string | null;
  authority_type: string;
  authority_title: string;
  citation: string | null;
  gr_number: string | null;
  decision_date: string | null;
  provision: string | null;
  source_url: string | null;
  notes: string | null;
  citation_key?: string | null;
  created_at: string;
  updated_at: string;
  subjects?: Subject | null;
}

export interface LegalMaxim {
  id: string;
  user_id: string;
  subject_id: string | null;
  maxim: string;
  meaning: string | null;
  source: string | null;
  notes: string | null;
  created_at: string;
  updated_at: string;
  subjects?: Subject | null;
}

export type BarQuestionType = 'essay' | 'multiple_choice' | 'problem' | 'recall';
export type BarDifficulty = 'easy' | 'medium' | 'hard';

export interface BarQuestion {
  id: string;
  user_id: string;
  subject_id: string | null;
  question_text: string;
  preferred_answer: string;
  question_type: BarQuestionType;
  difficulty: BarDifficulty;
  notes: string | null;
  created_at: string;
  updated_at: string;
  subjects?: Subject | null;
}

export interface StudyDocument {
  id: string;
  user_id: string;
  subject_id: string | null;
  title: string;
  document_type: 'outline' | 'syllabus' | 'case_compilation' | 'reviewer' | 'link' | 'other';
  file_path: string | null;
  external_url: string | null;
  file_type: string | null;
  file_size: number | null;
  notes: string | null;
  created_at: string;
  updated_at: string;
  subjects?: Subject | null;
}

export type FlashcardConfidence = 'new' | 'again' | 'hard' | 'good' | 'easy';

export interface Flashcard {
  id: string;
  user_id: string;
  subject_id: string | null;
  deck_name: string;
  category: string;
  front_text: string;
  back_text: string;
  confidence_level: FlashcardConfidence;
  leitner_box?: number;
  review_count: number;
  last_reviewed_at: string | null;
  next_review_at: string;
  created_at: string;
  updated_at: string;
  subjects?: Subject | null;
}
