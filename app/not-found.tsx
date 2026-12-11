import Link from "next/link";

export default function NotFound() {
  return (
    <main className="relative flex min-h-[70vh] flex-col items-center justify-center overflow-hidden px-4 py-16 text-center">
      <style>{`
        @keyframes float404 {
          0%, 100% {
            transform: translateY(0px) scale(1);
          }
          50% {
            transform: translateY(-8px) scale(1.02);
          }
        }

        @keyframes pulseGlow404 {
          0%, 100% {
            opacity: 0.45;
            transform: scale(0.96);
          }
          50% {
            opacity: 0.8;
            transform: scale(1.06);
          }
        }

        .animate-404-float {
          animation: float404 4s ease-in-out infinite;
        }

        .animate-404-glow {
          animation: pulseGlow404 4s ease-in-out infinite;
        }

        @media (prefers-reduced-motion: reduce) {
          .animate-404-float,
          .animate-404-glow {
            animation: none !important;
          }
        }
      `}</style>

      {/* Soft ambient aura behind 404 */}
      <div
        aria-hidden="true"
        className="animate-404-glow pointer-events-none absolute h-52 w-52 rounded-full bg-indigo-500/20 blur-3xl sm:h-72 sm:w-72"
      />

      <div className="animate-404-float relative select-none">
        <p className="bg-gradient-to-br from-indigo-600 via-violet-600 to-sky-500 bg-clip-text text-8xl font-black leading-none tracking-tighter text-transparent drop-shadow-sm sm:text-9xl md:text-[10rem]">
          404
        </p>
      </div>

      <h1 className="relative mt-4 text-2xl font-extrabold tracking-tight text-slate-900 sm:text-3xl">
        Page not found
      </h1>

      <p className="relative mt-2.5 max-w-md text-sm leading-relaxed text-slate-600 sm:text-base">
        The page or audit you are looking for does not exist or may have moved.
      </p>

      <div className="relative mt-8 flex flex-wrap items-center justify-center gap-3">
        <Link href="/dashboard" className="btn-stripe btn-stripe-primary">
          Back to dashboard
        </Link>
        <Link href="/" className="btn-stripe btn-stripe-secondary">
          Home
        </Link>
      </div>
    </main>
  );
}