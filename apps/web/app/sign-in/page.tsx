'use client';

import { Button, Card, Field } from '@slate/ui';
import { useRouter } from 'next/navigation';
import { useState, type FormEvent } from 'react';
import { api, problem } from '../api.ts';

export default function SignIn() {
  const router = useRouter();
  const [step, setStep] = useState<'password' | 'code'>('password');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setBusy(true);
    setError('');
    const { status, data } = step === 'password'
      ? await api<{ twoFactorRedirect?: boolean }>('/auth/sign-in/email', { email: form.get('email'), password: form.get('password') })
      : await api<{ twoFactorRedirect?: boolean }>('/auth/two-factor/verify-totp', { code: String(form.get('code')).replace(/\s/g, '') });
    setBusy(false);
    if (status !== 200) {
      setError(problem(status) ?? (step === 'password' ? 'That email and password do not match.' : 'That code did not work. Try the newest one.'));
    } else if (data.twoFactorRedirect) {
      setStep('code');
    } else {
      router.push('/account');
    }
  }

  return (
    <main className="mx-auto grid min-h-dvh w-full max-w-sm content-center gap-5 p-4">
      <h1>{step === 'password' ? 'Sign in' : 'One more step'}</h1>
      <Card className="p-5">
        {/* method=post, so a password never lands in the address bar if the script has not loaded */}
        <form method="post" onSubmit={submit} className="grid gap-4">
          {step === 'password' ? (
            <>
              <Field key="email" label="Email" name="email" type="email" autoComplete="username" required />
              <Field key="password" label="Password" name="password" type="password" autoComplete="current-password" required error={error || undefined} />
            </>
          ) : (
            <Field key="code" label="Code from your authenticator app" name="code" inputMode="numeric" autoComplete="one-time-code"
              required autoFocus error={error || undefined} />
          )}
          <Button type="submit" variant="primary" block disabled={busy}>{step === 'password' ? 'Sign in' : 'Check code'}</Button>
        </form>
      </Card>
    </main>
  );
}
