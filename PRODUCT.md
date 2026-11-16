# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

Primary users are Philippine law students (undergraduate coursework and bar review) who manage case digests, study notes, flashcards, tasks, examinations, legal citations, and study materials. A super-administrator role (registrar/office) manages users and reads all records.

## Product Purpose

LexStudious PH is a study assistant for Philippine law: it helps students digest cases, take notes, build flashcards, schedule tasks and exams, cite authorities, and organize a study library. Success means a student can complete a full study workflow (digest a case, extract issues/authorities, review via flashcards/drills) without leaving the app or needing cloud services.

## Positioning

Local-first and self-hosted: the app ships its own Express + SQLite backend and runs entirely on the user's machine (or a single deployed host), with no Supabase/external gateway dependency. Data stays under the user's control; exports are generated locally on the device.

## Operating Context

Students work on personal laptops/desktops, often offline or on unreliable connections, studying cases, statutes, and review materials. Super admins operate user directories and record audits. Notes, presentation decks, and library backups export as local files with no account or cloud connection required.

## Capabilities and Constraints

- Modules: subjects, case digests (with issues and authorities), study notes, study tasks, examinations, legal citations, knowledge search, study library, codal flashcards, timed recitation drill, settings, admin/role management.
- Auth: email+password (bcrypt + JWT) plus guest sessions; row-level scoping per user; super admins bypass scoping.
- Storage: local disk (study_attachments, avatars, documents); OCR via tesseract.js.
- Technical: Vite + React 18 + TypeScript frontend; Express 5 + better-sqlite3 backend; Tailwind 3 + shadcn/ui (Radix); PWA/offline support.
- No demo/guest login in production; accounts are created locally.

## Brand Commitments

Name: LexStudious PH. Incumbent visual identity is "Editorial" — near-white paper base, ink-black text, a single deep-red accent (#8B1E1E), Playfair Display for display type, thin dividers, restrained shadows/transitions. Dark mode shifts the accent to matte gold for readability.

## Evidence on Hand

- README.md (product + API documentation)
- src/index.css (design tokens and Editorial identity)
- tailwind.config.js (theme tokens)
- src/routes.tsx (module inventory)

## Product Principles

- Keep all study data local and user-owned; never require a cloud account for core study work.
- Preserve the editorial, paper-and-ink reading experience; optimize for long-form comprehension.
- Scope every record to its owner; super-admin access is explicit and audited.
- Offline-capable: core modules must work without network.

## Accessibility & Inclusion

Accessibility standard: WCAG 2.1 AA. Web defaults apply (keyboard navigation, screen-reader labels, reduced-motion respect, visible focus rings, 4.5:1 text contrast).