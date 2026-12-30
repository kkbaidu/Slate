import Link from 'next/link';

export default function Home() {
  return (
    <main className="mx-auto grid min-h-dvh max-w-md content-center gap-4 p-6 text-center">
      <h1>Slate</h1>
      <p className="muted">Booking for salons and barbershops. The foundation is built; booking pages come next.</p>
      <Link href="/sign-in" className="btn btn-primary">Staff sign in</Link>
      <Link href="/components" className="btn">Component page</Link>
    </main>
  );
}
