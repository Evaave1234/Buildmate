/**
 * Shown instantly when switching tabs, while the server loads the new page's data.
 * Lives inside the app layout, so the sidebar / bottom bar stay put.
 */
export default function Loading() {
  return (
    <div className="animate-pulse" aria-busy="true" aria-label="Loading">
      <div className="mb-6 space-y-2">
        <div className="h-7 w-48 rounded-lg bg-slate-200" />
        <div className="h-4 w-72 max-w-full rounded bg-slate-100" />
      </div>
      <div className="mb-6 grid grid-cols-2 gap-3 lg:grid-cols-4">
        {[0, 1, 2, 3].map((i) => (
          <div key={i} className="card space-y-3 p-4">
            <div className="h-3 w-20 rounded bg-slate-100" />
            <div className="h-6 w-28 rounded bg-slate-200" />
          </div>
        ))}
      </div>
      <div className="card divide-y divide-slate-100">
        {[0, 1, 2, 3, 4, 5].map((i) => (
          <div key={i} className="flex items-center justify-between gap-4 px-4 py-4">
            <div className="h-4 w-1/2 rounded bg-slate-100" />
            <div className="h-4 w-16 rounded bg-slate-200" />
          </div>
        ))}
      </div>
    </div>
  );
}
