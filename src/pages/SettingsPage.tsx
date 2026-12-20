import { Check, CheckCircle2, Download, FileJson, FileText, Loader2, Pencil, Plus, RotateCcw, Scale, ShieldAlert, Trash2, Upload, User, X } from 'lucide-react';
import React, { useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';
import SyncConflictsPanel from '@/components/sync/SyncConflictsPanel';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from '@/components/ui/card';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Switch } from '@/components/ui/switch';
import { useAuth } from '@/contexts/AuthContext';
import { supabase } from '@/db/client';
import type { TemplateType } from '@/types/database';
import { mergeBackup, type ParsedBackup, parseBackupFile, TABLE_LABELS } from '@/utils/backupImport';
import { loadLegalFields, saveLegalFields } from '@/utils/legalFields';
import { seedSampleDataForUser } from '@/utils/seedData';

export default function SettingsPage() {
  const { user, profile, updateProfile, updateAccount, signOut } = useAuth();

  // Profile fields state
  const [fullName, setFullName] = useState(profile?.full_name || '');
  const [lawSchool, setLawSchool] = useState(profile?.law_school || '');
  const [yearLevel, setYearLevel] = useState(profile?.year_level || '1L');

  // Formatting preferences state
  const [preferredFont, setPreferredFont] = useState(profile?.preferred_font || 'PlayfairDisplay');
  const [preferredFontSize, setPreferredFontSize] = useState(profile?.preferred_font_size || '14px');
  const [preferredPaperSize, setPreferredPaperSize] = useState(profile?.preferred_paper_size || 'A4');
  const [preferredLineSpacing, setPreferredLineSpacing] = useState(profile?.preferred_line_spacing || '1.5');
  const [defaultTemplate, setDefaultTemplate] = useState<TemplateType>(profile?.default_template || 'standard');
  const [hideEmptySections, setHideEmptySections] = useState(profile?.hide_empty_sections ?? true);
  const [includePersonalNotes, setIncludePersonalNotes] = useState(profile?.include_personal_notes ?? true);

  const [savingProfile, setSavingProfile] = useState(false);
  const [newUsername, setNewUsername] = useState(user?.email || 'student');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [savingAccount, setSavingAccount] = useState(false);
  const [savingPreferences, setSavingPreferences] = useState(false);
  const [exportingData, setExportingData] = useState(false);
  const [importingData, setImportingData] = useState(false);
  const [pendingBackup, setPendingBackup] = useState<ParsedBackup | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [reseeding, setReseeding] = useState(false);

  // Account deletion dialog state
  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);
  const [deleteConfirmationText, setDeleteConfirmationText] = useState('');
  const [deletingAccount, setDeletingAccount] = useState(false);

  // Legal Fields state
  const [legalFields, setLegalFields] = useState<string[]>(() => loadLegalFields(user?.id));
  const [newLegalField, setNewLegalField] = useState('');
  const [editingFieldIndex, setEditingFieldIndex] = useState<number | null>(null);
  const [editingFieldValue, setEditingFieldValue] = useState('');

  useEffect(() => {
    setLegalFields(loadLegalFields(user?.id));
  }, [user?.id]);

  const persistLegalFields = (next: string[]) => {
    setLegalFields(next);
    saveLegalFields(next, user?.id);
  };

  const handleAddLegalField = () => {
    const value = newLegalField.trim();
    if (!value) return;
    if (legalFields.some((f) => f.toLowerCase() === value.toLowerCase())) {
      toast.error('Legal field already exists');
      return;
    }
    persistLegalFields([...legalFields, value]);
    setNewLegalField('');
    toast.success('Legal field added');
  };

  const handleStartEditField = (index: number) => {
    setEditingFieldIndex(index);
    setEditingFieldValue(legalFields[index]);
  };

  const handleSaveEditField = () => {
    if (editingFieldIndex === null) return;
    const value = editingFieldValue.trim();
    if (!value) {
      toast.error('Legal field name cannot be empty');
      return;
    }
    if (legalFields.some((f, i) => i !== editingFieldIndex && f.toLowerCase() === value.toLowerCase())) {
      toast.error('Legal field already exists');
      return;
    }
    const next = [...legalFields];
    next[editingFieldIndex] = value;
    persistLegalFields(next);
    setEditingFieldIndex(null);
    setEditingFieldValue('');
    toast.success('Legal field updated');
  };

  const handleCancelEditField = () => {
    setEditingFieldIndex(null);
    setEditingFieldValue('');
  };

  const handleDeleteLegalField = (index: number) => {
    persistLegalFields(legalFields.filter((_, i) => i !== index));
    toast.success('Legal field removed');
  };

  // Sync state if profile loads later
  React.useEffect(() => {
    if (profile) {
      setFullName(profile.full_name || '');
      setLawSchool(profile.law_school || '');
      setYearLevel(profile.year_level || '1L');
      setPreferredFont(profile.preferred_font || 'PlayfairDisplay');
      setPreferredFontSize(profile.preferred_font_size || '14px');
      setPreferredPaperSize(profile.preferred_paper_size || 'A4');
      setPreferredLineSpacing(profile.preferred_line_spacing || '1.5');
      setDefaultTemplate(profile.default_template || 'standard');
      setHideEmptySections(profile.hide_empty_sections ?? true);
      setIncludePersonalNotes(profile.include_personal_notes ?? true);
    }
  }, [profile]);

  useEffect(() => {
    if (user?.email) setNewUsername(user.email);
  }, [user]);

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingProfile(true);
    const { error } = await updateProfile({
      full_name: fullName,
      law_school: lawSchool,
      year_level: yearLevel,
    });
    setSavingProfile(false);
    if (error) {
      toast.error('Failed to update profile: ' + error.message);
    } else {
      toast.success('Profile details saved successfully');
    }
  };

  const handleSaveAccount = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingAccount(true);
    try {
      const updates: { username?: string; password?: string } = {};
      if (newUsername && newUsername !== user?.email) updates.username = newUsername;
      if (newPassword) {
        if (newPassword !== confirmPassword) {
          toast.error('Passwords do not match');
          setSavingAccount(false);
          return;
        }
        updates.password = newPassword;
      }
      if (Object.keys(updates).length === 0) {
        toast.info('No changes to save');
        setSavingAccount(false);
        return;
      }
      const { error } = await updateAccount(updates);
      if (error) throw error;
      setNewPassword('');
      setConfirmPassword('');
      toast.success('Account credentials updated');
    } catch (err: any) {
      toast.error('Failed to update account: ' + (err?.message || err));
    } finally {
      setSavingAccount(false);
    }
  };

  const handleSavePreferences = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingPreferences(true);
    const { error } = await updateProfile({
      preferred_font: preferredFont,
      preferred_font_size: preferredFontSize,
      preferred_paper_size: preferredPaperSize,
      preferred_line_spacing: preferredLineSpacing,
      default_template: defaultTemplate,
      hide_empty_sections: hideEmptySections,
      include_personal_notes: includePersonalNotes,
    });
    setSavingPreferences(false);
    if (error) {
      toast.error('Failed to update preferences: ' + error.message);
    } else {
      toast.success('Document formatting preferences updated');
    }
  };

  const handleExportAllData = async () => {
    if (!user) return;
    setExportingData(true);
    try {
      // Fetch sequentially (one backend at a time) to avoid a memory spike
      // from seven concurrent full-table responses on the free-tier instance.
      const subjects = await supabase.from('subjects').select('*').eq('user_id', user.id);
      const digests = await supabase
        .from('case_digests')
        .select('*, case_digest_issues(*), case_digest_authorities(*)')
        .eq('user_id', user.id);
      const notes = await supabase.from('study_notes').select('*').eq('user_id', user.id);
      const tasks = await supabase.from('study_tasks').select('*').eq('user_id', user.id);
      const exams = await supabase.from('examinations').select('*').eq('user_id', user.id);
      const citations = await supabase.from('legal_citations').select('*').eq('user_id', user.id);
      const documents = await supabase.from('study_documents').select('*').eq('user_id', user.id);
      const barQuestions = await supabase.from('bar_questions').select('*').eq('user_id', user.id);

      const exportPayload = {
        exported_at: new Date().toISOString(),
        user_id: user.id,
        user_username: user.email,
        profile,
        data: {
          subjects: subjects.data || [],
          case_digests: digests.data || [],
          study_notes: notes.data || [],
          study_tasks: tasks.data || [],
          examinations: exams.data || [],
          legal_citations: citations.data || [],
          study_documents: documents.data || [],
          bar_questions: barQuestions.data || [],
        },
      };

      const blob = new Blob([JSON.stringify(exportPayload, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `LexStudious_PH_Backup_${new Date().toISOString().split('T')[0]}.json`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);

      toast.success('Data exported successfully! Keep your JSON backup in a secure place.');
    } catch (err: any) {
      toast.error('Failed to export data: ' + err.message);
    } finally {
      setExportingData(false);
    }
  };

  const handleBackupFileChange = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;

    try {
      const parsed = parseBackupFile(await file.text(), file.name);
      setPendingBackup(parsed);
      toast.success(`${parsed.preview.total} records found in ${file.name}. Review and merge below.`);
    } catch (err: any) {
      setPendingBackup(null);
      toast.error('Backup could not be loaded: ' + (err?.message || err));
    }
  };

  const handleImportBackup = async () => {
    if (!user || !pendingBackup) return;
    setImportingData(true);
    try {
      const result = await mergeBackup(pendingBackup, user.id);
      if (result.errors.length > 0) {
        toast.error(`Imported ${result.totalInserted} records with ${result.errors.length} issue(s): ${result.errors[0]}`);
      } else if (result.totalInserted === 0) {
        toast.info('No new records to import. Every record in this backup already exists.');
      } else {
        toast.success(`Merged ${result.totalInserted} records into your account.`);
      }
      setPendingBackup(null);
    } catch (err: any) {
      toast.error('Backup import failed: ' + (err?.message || err));
    } finally {
      setImportingData(false);
    }
  };

  const handleReseedSampleData = async () => {
    if (!user) return;
    setReseeding(true);
    try {
      const ok = await seedSampleDataForUser(user.id);
      if (ok) {
        toast.success('Sample Philippine cases and subjects loaded successfully!');
      } else {
        toast.info('You already have existing subjects or records. Sample data was not overwritten.');
      }
    } catch (err: any) {
      toast.error('Failed to seed sample data: ' + err.message);
    } finally {
      setReseeding(false);
    }
  };

  const handleDeleteAccount = async () => {
    if (deleteConfirmationText !== 'DELETE MY ACCOUNT') {
      toast.error('Please type "DELETE MY ACCOUNT" exactly to confirm.');
      return;
    }

    setDeletingAccount(true);
    try {
      if (user) {
        const steps = [
          ['subjects', 'user_id'],
          ['case_digests', 'user_id'],
          ['study_notes', 'user_id'],
          ['study_tasks', 'user_id'],
          ['examinations', 'user_id'],
          ['legal_citations', 'user_id'],
          ['study_documents', 'user_id'],
          ['bar_questions', 'user_id'],
          ['profiles', 'id'],
        ] as const;
        for (const [table, col] of steps) {
          const { error } = await supabase.from(table as never).delete().eq(col, user.id);
          if (error) throw error;
        }
        const { clearLocalData } = await import('@/offline/localDb');
        await clearLocalData();
      }
      toast.success('Account and associated study records have been deleted.');
      await signOut();
    } catch (err: any) {
      toast.error('Error during deletion: ' + err.message);
    } finally {
      setDeletingAccount(false);
      setDeleteDialogOpen(false);
    }
  };

  return (
    <div className="space-y-8 max-w-4xl mx-auto pb-12">
      {/* Header */}
      <div>
        <h1 className="text-2xl sm:text-3xl font-serif font-bold text-foreground tracking-tight">Student Settings & Preferences</h1>
        <p className="text-sm text-muted-foreground mt-1">
          Manage your law school profile, default document typography, export options, and data backup.
        </p>
      </div>

       <div className="grid grid-cols-1 gap-8">
        {/* Account Credentials Card */}
        <Card className="border-border shadow-sm">
          <CardHeader>
            <div className="flex items-center gap-2">
              <User className="h-5 w-5 text-accent" />
              <CardTitle className="text-xl font-serif">Account Credentials</CardTitle>
            </div>
            <CardDescription>
              Update your username and password for this LexStudious account.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleSaveAccount} className="space-y-4">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="space-y-2">
                  <Label htmlFor="newUsername">Username</Label>
                  <Input
                    id="newUsername"
                    value={newUsername}
                    onChange={(e) => setNewUsername(e.target.value)}
                    placeholder="student"
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="newPassword">New Password</Label>
                  <Input
                    id="newPassword"
                    type="password"
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                    placeholder="Leave blank to keep current"
                  />
                </div>
              </div>
              <div className="space-y-2 max-w-md">
                <Label htmlFor="confirmPassword">Confirm New Password</Label>
                <Input
                  id="confirmPassword"
                  type="password"
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  placeholder="••••••••"
                />
              </div>
              <Button type="submit" disabled={savingAccount}>
                {savingAccount ? 'Saving...' : 'Save Credentials'}
              </Button>
            </form>
          </CardContent>
        </Card>

        {/* Profile Card */}
        <Card className="border-border shadow-sm">
          <CardHeader>
            <div className="flex items-center gap-2">
              <User className="h-5 w-5 text-accent" />
              <CardTitle className="text-xl font-serif">Academic Profile</CardTitle>
            </div>
            <CardDescription>
              Your student identification for case digest headers and law school organization.
            </CardDescription>
          </CardHeader>
          <form onSubmit={handleSaveProfile}>
            <CardContent className="space-y-4">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="space-y-2">
                  <Label htmlFor="fullName">Full Name</Label>
                  <Input
                    id="fullName"
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    placeholder="e.g. Juan C. Dela Cruz"
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="email">Username</Label>
                  <Input
                    id="email"
                    value={user?.email || ''}
                    disabled
                    className="bg-muted text-muted-foreground cursor-not-allowed"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="space-y-2">
                  <Label htmlFor="lawSchool">Law School / College of Law</Label>
                  <Input
                    id="lawSchool"
                    value={lawSchool}
                    onChange={(e) => setLawSchool(e.target.value)}
                    placeholder="e.g. Ateneo de Manila Law School"
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="yearLevel">Year Level</Label>
                  <Select value={yearLevel} onValueChange={setYearLevel}>
                    <SelectTrigger id="yearLevel">
                      <SelectValue placeholder="Select year level" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="1L">First Year (1L)</SelectItem>
                      <SelectItem value="2L">Second Year (2L)</SelectItem>
                      <SelectItem value="3L">Third Year (3L)</SelectItem>
                      <SelectItem value="4L">Fourth Year / Senior (4L)</SelectItem>
                      <SelectItem value="Bar Reviewee">Bar Reviewee</SelectItem>
                      <SelectItem value="Faculty">Law Faculty / Researcher</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
              </div>
            </CardContent>
            <CardFooter className="border-t border-border pt-4 flex justify-end">
              <Button type="submit" disabled={savingProfile}>
                {savingProfile ? (
                  <>
                    <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                    Saving...
                  </>
                ) : (
                  <>
                    <CheckCircle2 className="h-4 w-4 mr-1.5" />
                    Save Profile
                  </>
                )}
              </Button>
            </CardFooter>
          </form>
        </Card>

        {/* Document Formatting Preferences */}
        <Card className="border-border shadow-sm">
          <CardHeader>
            <div className="flex items-center gap-2">
              <FileText className="h-5 w-5 text-accent" />
              <CardTitle className="text-xl font-serif">Document Formatting & Export Preferences</CardTitle>
            </div>
            <CardDescription>
              Configure the default typography and layout for case digest PDF exports and the on-screen digest preview. Other exports (codal compilations, notes, schedules) use fixed defaults.
            </CardDescription>
          </CardHeader>
          <form onSubmit={handleSavePreferences}>
            <CardContent className="space-y-6">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="space-y-2">
                  <Label htmlFor="fontFamily">Default Font Family</Label>
                  <Select value={preferredFont} onValueChange={setPreferredFont}>
                    <SelectTrigger id="fontFamily">
                      <SelectValue placeholder="Select font" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="PlayfairDisplay">Playfair Display (Editorial Serif)</SelectItem>
                      <SelectItem value="Times New Roman">Times New Roman (Traditional Legal)</SelectItem>
                      <SelectItem value="Georgia">Georgia (Classic Academic)</SelectItem>
                      <SelectItem value="Garamond">Garamond (Scholarly)</SelectItem>
                      <SelectItem value="Arial">Arial (Clean Sans-Serif)</SelectItem>
                    </SelectContent>
                  </Select>
                  <p className="text-[11px] text-muted-foreground">Bundled with the app and embedded in every generated PDF — identical in the preview, even offline.</p>
                </div>

                <div className="space-y-2">
                  <Label htmlFor="fontSize">Base Font Size</Label>
                  <Select value={preferredFontSize} onValueChange={setPreferredFontSize}>
                    <SelectTrigger id="fontSize">
                      <SelectValue placeholder="Select font size" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="12px">12px (Compact)</SelectItem>
                      <SelectItem value="13px">13px (Standard Legal)</SelectItem>
                      <SelectItem value="14px">14px (Recommended)</SelectItem>
                      <SelectItem value="16px">16px (Large Readability)</SelectItem>
                    </SelectContent>
                  </Select>
                  <p className="text-[11px] text-muted-foreground">Long digests are auto-tuned slightly smaller to fit page breaks cleanly.</p>
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <div className="space-y-2">
                  <Label htmlFor="paperSize">Default Paper Size</Label>
                  <Select value={preferredPaperSize} onValueChange={setPreferredPaperSize}>
                    <SelectTrigger id="paperSize">
                      <SelectValue placeholder="Select paper size" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="A4">A4 (210 × 297 mm - Standard)</SelectItem>
                      <SelectItem value="Letter">Letter (8.5 × 11 in - Short)</SelectItem>
                      <SelectItem value="Legal">Legal (8.5 × 14 in - Long)</SelectItem>
                    </SelectContent>
                  </Select>
                  <p className="text-[11px] text-muted-foreground">Applied to digest PDFs and the digest print view.</p>
                </div>

                <div className="space-y-2">
                  <Label htmlFor="lineSpacing">Line Spacing</Label>
                  <Select value={preferredLineSpacing} onValueChange={setPreferredLineSpacing}>
                    <SelectTrigger id="lineSpacing">
                      <SelectValue placeholder="Select spacing" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="1.15">1.15 (Tight)</SelectItem>
                      <SelectItem value="1.3">1.3 (Moderate)</SelectItem>
                      <SelectItem value="1.5">1.5 (Standard Academic)</SelectItem>
                      <SelectItem value="2.0">2.0 (Double Spaced)</SelectItem>
                    </SelectContent>
                  </Select>
                  <p className="text-[11px] text-muted-foreground">Controls leading in both the exported PDF and the preview.</p>
                </div>

                <div className="space-y-2">
                  <Label htmlFor="defaultTemplate">Default Case Digest Template</Label>
                  <Select value={defaultTemplate} onValueChange={(val: any) => setDefaultTemplate(val)}>
                    <SelectTrigger id="defaultTemplate">
                      <SelectValue placeholder="Select template" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="standard">Standard Digest (Comprehensive)</SelectItem>
                      <SelectItem value="fir">Facts-Issue-Ruling (FIR)</SelectItem>
                      <SelectItem value="fird">Facts-Issue-Ruling-Doctrine (FIRD)</SelectItem>
                      <SelectItem value="recitation">Recitation Quick Format</SelectItem>
                      <SelectItem value="law_student">Law Student Case Brief (Batiquin Format)</SelectItem>
                      <SelectItem value="custom">Custom Format</SelectItem>
                    </SelectContent>
                  </Select>
                  <p className="text-[11px] text-muted-foreground">Used when creating new digests; each digest keeps its own selected template.</p>
                </div>
              </div>

              <div className="space-y-4 pt-2 border-t border-border">
                <div className="flex items-center justify-between">
                  <div className="space-y-0.5">
                    <Label className="text-sm font-medium">Omit Empty Sections</Label>
                    <p className="text-xs text-muted-foreground">
                      When enabled, headings for unpopulated fields (e.g. Procedural History or Application) are excluded from the exported PDF and print view. When disabled, they appear with a placeholder entry.
                    </p>
                  </div>
                  <Switch
                    checked={hideEmptySections}
                    onCheckedChange={setHideEmptySections}
                  />
                </div>

                <div className="flex items-center justify-between">
                  <div className="space-y-0.5">
                    <Label className="text-sm font-medium">Include Personal Notes in Export</Label>
                    <p className="text-xs text-muted-foreground">
                      Whether the “Personal Notes / Exam Reminders” block (recitation pointers, professor quirks, mnemonics) appears in the exported digest.
                    </p>
                  </div>
                  <Switch
                    checked={includePersonalNotes}
                    onCheckedChange={setIncludePersonalNotes}
                  />
                </div>
              </div>
            </CardContent>
            <CardFooter className="border-t border-border pt-4 flex justify-end">
              <Button type="submit" disabled={savingPreferences}>
                {savingPreferences ? (
                  <>
                    <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                    Saving...
                  </>
                ) : (
                  <>
                    <CheckCircle2 className="h-4 w-4 mr-1.5" />
                    Save Formatting Preferences
                  </>
                )}
              </Button>
            </CardFooter>
          </form>
        </Card>

        <SyncConflictsPanel userId={user?.id} />

        {/* Data Management & Backup */}
        <Card className="border-border shadow-sm">
          <CardHeader>
            <div className="flex items-center gap-2">
              <Download className="h-5 w-5 text-accent" />
              <CardTitle className="text-xl font-serif">Data Backup & Sample Jurisprudence</CardTitle>
            </div>
            <CardDescription>
              Export your academic records to JSON, import a previous backup, or reseed sample Philippine jurisprudence.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="p-4 rounded-lg bg-muted/50 border border-border flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
              <div className="space-y-1">
                <div className="text-sm font-semibold text-foreground">Export All Study Records (JSON)</div>
                <p className="text-xs text-muted-foreground">
                  Download a complete backup containing all your subjects, digests, issues, statutory citations, notes, and tasks.
                </p>
              </div>
              <Button
                variant="outline"
                onClick={handleExportAllData}
                disabled={exportingData}
                className="shrink-0"
              >
                {exportingData ? (
                  <>
                    <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                    Exporting...
                  </>
                ) : (
                  <>
                    <Download className="h-4 w-4 mr-2" />
                    Download JSON Backup
                  </>
                )}
              </Button>
            </div>

            <div className="p-4 rounded-lg bg-muted/50 border border-border space-y-4">
              <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
                <div className="space-y-1">
                  <div className="text-sm font-semibold text-foreground">Import JSON Backup</div>
                  <p className="text-xs text-muted-foreground">
                    Upload a JSON backup downloaded from this application. Missing records are merged into your account.
                  </p>
                </div>
                <Button
                  variant="outline"
                  onClick={() => fileInputRef.current?.click()}
                  disabled={importingData}
                  className="shrink-0"
                >
                  <Upload className="h-4 w-4 mr-2" />
                  Choose JSON File
                </Button>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="application/json,.json"
                  className="hidden"
                  onChange={handleBackupFileChange}
                />
              </div>

              {pendingBackup && (
                <div className="rounded-md border border-border bg-card p-3 space-y-3">
                  <div className="flex items-start gap-2">
                    <FileJson className="h-4 w-4 mt-0.5 text-accent shrink-0" />
                    <div className="min-w-0 space-y-1">
                      <p className="text-sm font-medium text-foreground truncate">{pendingBackup.preview.fileName}</p>
                      <p className="text-xs text-muted-foreground">
                        {pendingBackup.preview.total} records found
                        {pendingBackup.preview.sourceUser ? ` from ${pendingBackup.preview.sourceUser}` : ''}
                        {pendingBackup.preview.exportedAt
                          ? ` · exported ${new Date(pendingBackup.preview.exportedAt).toLocaleString()}`
                          : ''}
                      </p>
                      <p className="text-xs text-muted-foreground">
                        {Object.entries(pendingBackup.preview.counts)
                          .map(([table, count]) => `${TABLE_LABELS[table as keyof typeof TABLE_LABELS]}: ${count}`)
                          .join(' · ')}
                      </p>
                    </div>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <Button onClick={handleImportBackup} disabled={importingData || !user}>
                      {importingData ? (
                        <>
                          <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                          Importing...
                        </>
                      ) : (
                        <>
                          <Upload className="h-4 w-4 mr-2" />
                          Merge into My Account
                        </>
                      )}
                    </Button>
                    <Button
                      variant="ghost"
                      onClick={() => setPendingBackup(null)}
                      disabled={importingData}
                    >
                      Cancel
                    </Button>
                  </div>
                </div>
              )}

              <p className="text-xs text-muted-foreground">
                Existing records are kept. Account credentials, profile preferences, and flashcards are not imported.
              </p>
            </div>

            <div className="p-4 rounded-lg bg-muted/50 border border-border flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
              <div className="space-y-1">
                <div className="text-sm font-semibold text-foreground">Load Landmark Philippine Cases</div>
                <p className="text-xs text-muted-foreground">
                  Populates benchmark cases like *Oposa v. Factoran* and *Chi Ming Tsoi* if your account is currently empty.
                </p>
              </div>
              <Button
                variant="outline"
                onClick={handleReseedSampleData}
                disabled={reseeding}
                className="shrink-0"
              >
                {reseeding ? (
                  <>
                    <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                    Loading...
                  </>
                ) : (
                  <>
                    <RotateCcw className="h-4 w-4 mr-2" />
                    Load Sample Cases
                  </>
                )}
              </Button>
            </div>
          </CardContent>
        </Card>

        {/* Legal Fields Management */}
        <Card className="border-border shadow-sm">
          <CardHeader>
            <div className="flex items-center gap-2">
              <Scale className="h-5 w-5 text-accent" />
              <CardTitle className="text-xl font-serif">Legal Fields</CardTitle>
            </div>
            <CardDescription>
              Add, edit, or delete Legal Fields used across the app (e.g. flashcard categories).
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="flex gap-2">
              <Input
                value={newLegalField}
                onChange={(e) => setNewLegalField(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    handleAddLegalField();
                  }
                }}
                placeholder="e.g. Taxation Law"
                className="flex-1"
              />
              <Button type="button" onClick={handleAddLegalField}>
                <Plus className="h-4 w-4 mr-1.5" />
                Add Field
              </Button>
            </div>

            {legalFields.length === 0 ? (
              <p className="text-sm text-muted-foreground italic">No legal fields defined.</p>
            ) : (
              <ul className="space-y-2">
                {legalFields.map((field, index) => (
                  <li
                    key={`${field}-${index}`}
                    className="flex items-center justify-between gap-2 rounded-md border border-border bg-muted/20 px-3 py-2"
                  >
                    {editingFieldIndex === index ? (
                      <div className="flex items-center gap-2 flex-1">
                        <Input
                          value={editingFieldValue}
                          onChange={(e) => setEditingFieldValue(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') {
                              e.preventDefault();
                              handleSaveEditField();
                            }
                            if (e.key === 'Escape') {
                              handleCancelEditField();
                            }
                          }}
                          className="flex-1"
                          autoFocus
                        />
                        <Button type="button" size="icon" variant="ghost" onClick={handleSaveEditField} title="Save">
                          <Check className="h-4 w-4 text-emerald-600" />
                        </Button>
                        <Button type="button" size="icon" variant="ghost" onClick={handleCancelEditField} title="Cancel">
                          <X className="h-4 w-4" />
                        </Button>
                      </div>
                    ) : (
                      <>
                        <span className="text-sm font-medium text-foreground">{field}</span>
                        <div className="flex items-center gap-1">
                          <Button
                            type="button"
                            size="icon"
                            variant="ghost"
                            className="h-8 w-8"
                            onClick={() => handleStartEditField(index)}
                            title="Edit"
                          >
                            <Pencil className="h-3.5 w-3.5" />
                          </Button>
                          <Button
                            type="button"
                            size="icon"
                            variant="ghost"
                            className="h-8 w-8 text-muted-foreground hover:text-destructive"
                            onClick={() => handleDeleteLegalField(index)}
                            title="Delete"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </Button>
                        </div>
                      </>
                    )}
                  </li>
                ))}
              </ul>
            )}

            <p className="text-xs text-muted-foreground">
              Changes apply to legal field selectors such as flashcard categories.
            </p>
          </CardContent>
        </Card>

        {/* Danger Zone: Account Deletion */}
        <Card className="border-destructive/30 shadow-sm bg-destructive/5">
          <CardHeader>
            <div className="flex items-center gap-2">
              <ShieldAlert className="h-5 w-5 text-destructive" />
              <CardTitle className="text-xl font-serif text-destructive">Account Management & Deletion</CardTitle>
            </div>
            <CardDescription className="text-destructive/80">
              Permanently delete your account and all associated study records.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <p className="text-xs text-muted-foreground">
              Once deleted, all your subjects, case digests, notes, task schedules, and legal citations will be irrevocably purged in compliance with the Philippine Data Privacy Act of 2012 (RA 10173).
            </p>
          </CardContent>
          <CardFooter className="border-t border-destructive/20 pt-4 flex justify-between items-center">
            <Button
              variant="outline"
              onClick={() => signOut()}
            >
              Sign Out
            </Button>

            <Dialog open={deleteDialogOpen} onOpenChange={setDeleteDialogOpen}>
              <DialogTrigger asChild>
                <Button variant="destructive">
                  <Trash2 className="h-4 w-4 mr-1.5" />
                  Delete Account
                </Button>
              </DialogTrigger>
              <DialogContent className="max-w-[calc(100%-2rem)] md:max-w-lg">
                <DialogHeader>
                  <DialogTitle className="text-destructive font-serif text-xl">
                    Confirm Permanent Account Deletion
                  </DialogTitle>
                  <DialogDescription className="text-sm pt-2">
                    This action cannot be undone. All your legal case digests, notes, tasks, and syllabi will be permanently wiped from the database.
                  </DialogDescription>
                </DialogHeader>

                <div className="space-y-3 py-4">
                  <Label className="text-xs">
                    Type <strong className="text-destructive font-mono">DELETE MY ACCOUNT</strong> to confirm:
                  </Label>
                  <Input
                    value={deleteConfirmationText}
                    onChange={(e) => setDeleteConfirmationText(e.target.value)}
                    placeholder="DELETE MY ACCOUNT"
                    className="font-mono text-sm"
                  />
                </div>

                <DialogFooter className="gap-2 sm:gap-0">
                  <Button
                    variant="outline"
                    onClick={() => {
                      setDeleteDialogOpen(false);
                      setDeleteConfirmationText('');
                    }}
                  >
                    Cancel
                  </Button>
                  <Button
                    variant="destructive"
                    onClick={handleDeleteAccount}
                    disabled={deleteConfirmationText !== 'DELETE MY ACCOUNT' || deletingAccount}
                  >
                    {deletingAccount ? (
                      <>
                        <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                        Deleting...
                      </>
                    ) : (
                      'Permanently Delete Everything'
                    )}
                  </Button>
                </DialogFooter>
              </DialogContent>
            </Dialog>
          </CardFooter>
        </Card>
      </div>
    </div>
  );
}
