export default function GlobalLoading() {
  return (
    <div className="mx-auto max-w-7xl px-4 py-10 sm:px-6 lg:px-8 animate-pulse">
      <div className="space-y-3 max-w-xl">
        <div className="h-5 w-36 rounded-full bg-slate-200 dark:bg-slate-800" />
        <div className="h-9 w-80 max-w-full rounded-lg bg-slate-200 dark:bg-slate-800" />
        <div className="h-4 w-96 max-w-full rounded bg-slate-200 dark:bg-slate-800" />
      </div>

      <div className="mt-8 grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-4">
        {Array.from({ length: 8 }).map((_, i) => (
          <div
            key={i}
            className="rounded-xl border border-[#E2E8F0] bg-white p-4 dark:border-slate-800 dark:bg-[#0F172A]"
          >
            <div className="h-56 w-full rounded-lg bg-slate-200 dark:bg-slate-800" />
            <div className="mt-4 flex gap-2">
              <div className="h-5 w-16 rounded-full bg-slate-200 dark:bg-slate-800" />
              <div className="h-5 w-16 rounded-full bg-slate-200 dark:bg-slate-800" />
            </div>
            <div className="mt-3 h-5 w-4/5 rounded bg-slate-200 dark:bg-slate-800" />
            <div className="mt-2 h-4 w-full rounded bg-slate-200 dark:bg-slate-800" />
            <div className="mt-5 h-10 w-full rounded-lg bg-slate-200 dark:bg-slate-800" />
          </div>
        ))}
      </div>
    </div>
  );
}
