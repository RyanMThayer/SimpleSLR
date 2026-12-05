import type { OpMemberRow } from "@/lib/openproject/stages";
import type { ProjectMember } from "@/lib/types";

const sub = "text-xs font-semibold uppercase tracking-wide text-zinc-500 dark:text-zinc-400";
const secondary =
  "rounded-md border border-zinc-300 px-3 py-1.5 text-sm text-zinc-700 transition-colors hover:bg-zinc-100 disabled:opacity-50 dark:border-zinc-700 dark:text-zinc-300 dark:hover:bg-zinc-800";
const selectCls =
  "rounded-md border border-zinc-300 bg-white px-2 py-1 text-sm text-zinc-900 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-50";

/**
 * The "Team mapping" part of the OpenProject card: each SimpleSLR
 * member and the OpenProject user they are linked to. Presentational
 * only, so the public guide renders the same markup with sample data.
 * `people` is null until the OpenProject user list has loaded (or for
 * non-owners); the pairs then show as plain text.
 */
export default function TeamMapping({
  members,
  pairs,
  userId,
  isOwner,
  people,
  busy = false,
  automatching = false,
  onAutoMatch,
  onPair,
}: {
  members: ProjectMember[];
  pairs: OpMemberRow[];
  userId: string;
  isOwner: boolean;
  people: { id: number; name: string }[] | null;
  busy?: boolean;
  automatching?: boolean;
  onAutoMatch?: () => void;
  onPair?: (userId: string, opUserId: string) => void;
}) {
  return (
    <div className="flex flex-col gap-2 border-t border-zinc-100 pt-4 dark:border-zinc-800">
      <div className="flex items-center justify-between">
        <p className={sub}>Team mapping (optional)</p>
        {isOwner && (
          <button onClick={onAutoMatch} disabled={busy} className={secondary}>
            {automatching ? "Matching..." : "Match by email"}
          </button>
        )}
      </div>
      <p className="text-xs text-zinc-500 dark:text-zinc-400">
        Links teammates who exist in both tools, so an assignee set in OpenProject shows as that teammate here and
        everyone sees their own deadlines. It never adds or removes anyone on either side.
      </p>
      <div className="flex flex-col divide-y divide-zinc-100 rounded-lg border border-zinc-200 dark:divide-zinc-800 dark:border-zinc-800">
        {members.map((m) => {
          const p = pairs.find((x) => x.user_id === m.user_id);
          const taken = new Set(pairs.filter((x) => x.user_id !== m.user_id).map((x) => x.op_user_id));
          return (
            <div key={m.user_id} className="flex flex-wrap items-center gap-3 px-3 py-2">
              <span className="w-56 truncate text-sm text-zinc-800 dark:text-zinc-200">
                {m.profiles?.display_name ?? m.profiles?.email ?? "member"}
                {m.user_id === userId && " (you)"}
              </span>
              {isOwner && people ? (
                <select
                  className={selectCls}
                  value={p ? String(p.op_user_id) : ""}
                  disabled={busy}
                  onChange={(e) => onPair?.(m.user_id, e.target.value)}
                >
                  <option value="">Not linked</option>
                  {p && !people.some((x) => x.id === p.op_user_id) && (
                    <option value={String(p.op_user_id)}>{p.op_name ?? `User ${p.op_user_id}`}</option>
                  )}
                  {people
                    .filter((x) => !taken.has(x.id))
                    .map((x) => (
                      <option key={x.id} value={String(x.id)}>
                        {x.name}
                      </option>
                    ))}
                </select>
              ) : (
                <span className="text-sm text-zinc-600 dark:text-zinc-400">
                  {p ? (p.op_name ?? `User ${p.op_user_id}`) : "Not linked"}
                </span>
              )}
              {p?.matched_by === "email" && (
                <span className="text-xs text-zinc-400 dark:text-zinc-500">matched by email</span>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
