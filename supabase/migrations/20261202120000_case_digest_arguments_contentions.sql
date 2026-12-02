-- Add law-student template support fields for case digests
alter table if exists public.case_digests
  add column if not exists arguments_contentions text;

comment on column public.case_digests.arguments_contentions is 'Arguments/contentions of the parties for law-student case brief template';
