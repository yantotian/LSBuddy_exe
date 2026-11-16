import { zodResolver } from '@hookform/resolvers/zod';
import { ArrowRight, CheckCircle2, Eye, EyeOff, FileText, Loader2, Printer, Scale } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useForm } from 'react-hook-form';
import { useLocation, useNavigate } from 'react-router-dom';
import { toast } from 'sonner';
import * as z from 'zod';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardFooter } from '@/components/ui/card';
import { Form, FormControl, FormField, FormItem, FormLabel, FormMessage } from '@/components/ui/form';
import { Input } from '@/components/ui/input';
import { useAuth } from '@/contexts/AuthContext';
import { supabase } from '@/db/client';

const signInSchema = z.object({
  username: z.string().min(3, 'Username must be at least 3 characters'),
  password: z.string().min(6, 'Password must be at least 6 characters'),
});

export default function AuthPage() {
  const navigate = useNavigate();
  const location = useLocation();
  const { user, loading: authLoading } = useAuth();
  const rawFrom =
    typeof (location.state as any)?.from === 'string'
      ? ((location.state as any).from as string)
      : typeof (location.state as any)?.from?.pathname === 'string'
        ? ((location.state as any).from.pathname as string)
        : '/';
  // Only allow same-origin relative paths (blocks //evil.com open redirects).
  const from = rawFrom.startsWith('/') && !rawFrom.startsWith('//') && !rawFrom.startsWith('/\\') ? rawFrom : '/';

  const searchParams = new URLSearchParams(location.search);
  const defaultLogin = searchParams.get('default') === '1';

  const [loading, setLoading] = useState(false);
  const [showPassword, setShowPassword] = useState(false);

  useEffect(() => {
    if (!authLoading && user) navigate(from, { replace: true });
  }, [user, authLoading, from, navigate]);

  const signInForm = useForm<z.infer<typeof signInSchema>>({
    resolver: zodResolver(signInSchema),
    defaultValues: { username: defaultLogin ? 'student' : '', password: defaultLogin ? 'student123' : '' },
  });

  const onSubmit = async (values: any) => {
    setLoading(true);
    try {
      const { data: signInData, error: signInErr } = await supabase.auth.signInWithPassword({
        email: values.username,
        password: values.password,
      });
      if (signInErr) {
        toast.error(signInErr.message || 'Login failed');
        return;
      }
      if (signInData.user) {
        toast.success('Welcome back to LexStudious');
        navigate(from, { replace: true });
      }
    } catch (err: any) {
      toast.error(err.message || 'Authentication error');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-dvh bg-background flex flex-col">
      {/* Top Navbar */}
      <header className="px-4 sm:px-6 py-4 pt-safe flex items-center justify-between border-b border-border">
        <div className="flex items-center gap-2">
          <div className="h-8 w-8 rounded-lg bg-primary text-primary-foreground flex items-center justify-center">
            <Scale className="h-4 w-4" />
          </div>
          <span className="font-serif font-bold text-lg tracking-tight">LexStudious PH</span>
          <span className="hidden sm:inline-block text-[11px] uppercase tracking-widest text-muted-foreground ml-2 font-medium">
            Philippine Jurisprudence Study Assistant
          </span>
        </div>
        <div className="text-[11px] text-muted-foreground font-medium">
          Non-AI Academic Study Tool
        </div>
      </header>

      <main className="flex-1 grid grid-cols-1 lg:grid-cols-2">
        {/* Left Column: Marketing */}
        <div className="hidden lg:flex flex-col justify-center px-12 py-20 space-y-10 bg-muted/30">
          <div className="space-y-6 max-w-xl">
            <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-card border border-border text-xs font-medium text-muted-foreground shadow-sm">
              <CheckCircle2 className="h-3 w-3 text-green-500" />
              100% User-Authored • Strict Non-AI Policy
            </div>

            <h1 className="text-5xl font-serif font-bold leading-[1.1] tracking-tight text-foreground">
              Rigorous Legal Study,<br />
              Structured for<br />
              Recitations and Bar Prep.
            </h1>

            <p className="text-lg text-muted-foreground leading-relaxed">
              Craft structured Philippine case digests, manage course syllabi, organize legal authorities, and prepare for daily law school recitations with zero automated hallucination.
            </p>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-4">
              <div className="p-4 rounded-2xl border border-border bg-card shadow-sm space-y-2">
                <div className="h-8 w-8 rounded-lg bg-accent/10 text-accent flex items-center justify-center">
                  <FileText className="h-4 w-4" />
                </div>
                <h3 className="font-semibold text-sm">Multi-Issue Digests</h3>
                <p className="text-xs text-muted-foreground leading-normal">
                  Pair each legal issue with its exact ruling, ratio decidendi, and statutory basis.
                </p>
              </div>
              <div className="p-4 rounded-2xl border border-border bg-card shadow-sm space-y-2">
                <div className="h-8 w-8 rounded-lg bg-accent/10 text-accent flex items-center justify-center">
                  <Printer className="h-4 w-4" />
                </div>
                <h3 className="font-semibold text-sm">Print & PDF Assembly</h3>
                <p className="text-xs text-muted-foreground leading-normal">
                  Format into clean A4 briefs and print-ready sheets formatted for court-grade clarity.
                </p>
              </div>
            </div>
          </div>

          <footer className="text-xs text-muted-foreground font-medium">
            © 2026 LexStudious PH • Academic Study Assistant for Philippine Jurisprudence
          </footer>
        </div>

        {/* Right Column: Auth Form */}
        <div className="flex items-center justify-center p-6 sm:p-12 lg:p-20">
          <div className="w-full max-w-md space-y-8">
            <div className="text-center space-y-2">
              <h2 className="text-2xl font-serif font-bold tracking-tight">Law Student Access</h2>
              <p className="text-sm text-muted-foreground">
                Enter your credentials to sign in
              </p>
            </div>

            <Card className="border-border shadow-xl bg-card">
              <CardContent className="pt-6">
                <Form {...signInForm}>
                  <form onSubmit={signInForm.handleSubmit(onSubmit)} className="space-y-4">
                    <FormField
                      control={signInForm.control}
                      name="username"
                      render={({ field }) => (
                        <FormItem>
                          <FormLabel className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">Username</FormLabel>
                          <FormControl>
                            <Input placeholder="Your Username" {...field} className="h-11" />
                          </FormControl>
                          <FormMessage />
                        </FormItem>
                      )}
                    />

                    <FormField
                      control={signInForm.control}
                      name="password"
                      render={({ field }) => (
                        <FormItem>
                          <FormLabel className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">Password</FormLabel>
                          <FormControl>
                            <div className="relative">
                              <Input
                                type={showPassword ? 'text' : 'password'}
                                placeholder="••••••••"
                                {...field}
                                className="pr-10 h-11"
                              />
                              <Button
                                type="button"
                                variant="ghost"
                                size="icon"
                                aria-label={showPassword ? 'Hide password' : 'Show password'}
                                className="absolute right-1 top-1/2 -translate-y-1/2 h-8 w-8 text-muted-foreground hover:text-foreground"
                                onClick={() => setShowPassword((v) => !v)}
                              >
                                {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                              </Button>
                            </div>
                          </FormControl>
                          <FormMessage />
                        </FormItem>
                      )}
                    />
                    {defaultLogin && <p className="text-xs text-muted-foreground text-center">Default account: student / student123</p>}
                    <Button type="submit" className="w-full h-11 mt-2 font-bold bg-foreground text-background hover:bg-foreground/90" disabled={loading}>
                      {loading ? <Loader2 className="h-4 w-4 mr-2 animate-spin" /> : <>Sign In to LexStudious PH <ArrowRight className="h-4 w-4 ml-2" /></>}
                    </Button>
                  </form>
                </Form>
              </CardContent>
              <CardFooter className="pb-6 px-6 text-center">
                <p className="text-[11px] text-muted-foreground leading-relaxed italic">
                  In compliance with Philippine RA 10173 (Data Privacy Act of 2012). Your digests and study records belong solely to you.
                </p>
              </CardFooter>
            </Card>
          </div>
        </div>
      </main>
    </div>
  );
}
