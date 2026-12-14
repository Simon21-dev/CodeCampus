import { CalendarClock, Swords, Users } from "lucide-react";
import { useState } from "react";
import { Link } from "react-router-dom";
import { get } from "../lib/api";
import { dateTime, duration } from "../lib/format";
import { useAsync, useNow } from "../lib/hooks";
import type { ContestListItem, ContestStatus, Paged } from "../lib/types";
import { Badge, Empty, ErrorBox, Loading, PageHeader } from "../components/ui";

export const statusBadge = (s: ContestStatus) =>
  s === "RUNNING" ? <Badge tone="ok"><span className="h-1.5 w-1.5 animate-pulse rounded-full bg-ok" /> Live</Badge> : s === "UPCOMING" ? <Badge tone="info">Upcoming</Badge> : <Badge>Ended</Badge>;

export default function Contests() {
  const [filter, setFilter] = useState<"" | ContestStatus>("");
  const now = useNow(1000);
  const list = useAsync(() => get<Paged<ContestListItem>>(`/contests?limit=50${filter ? `&status=${filter}` : ""}`), [filter]);

  return (
    <>
      <PageHeader eyebrow="Compete" title="Contests & Assessments" subtitle="Timed contests created by faculty. Register, solve during the window, and climb the live standings." />
      <div className="mb-4 flex gap-2">
        {(["", "RUNNING", "UPCOMING", "ENDED"] as const).map((f) => (
          <button key={f} onClick={() => setFilter(f)} className={filter === f ? "btn-primary" : "btn-secondary"}>{f === "" ? "All" : f === "RUNNING" ? "Live" : f[0] + f.slice(1).toLowerCase()}</button>
        ))}
      </div>
      {list.loading ? <Loading /> : list.error ? <ErrorBox message={list.error} onRetry={list.reload} /> : !list.data?.rows.length ? (
        <div className="card"><Empty icon={Swords} title="No contests here" hint="Faculty-created contests will appear here." /></div>
      ) : (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {list.data.rows.map((c) => {
            const startsIn = new Date(c.startTime).getTime() - now;
            const endsIn = new Date(c.endTime).getTime() - now;
            return (
              <Link key={c.id} to={`/contests/${c.id}`} className="card group flex flex-col p-5 transition hover:border-brand/50">
                <div className="flex items-center justify-between">{statusBadge(c.status)}{c.registered && <Badge tone="brand">Registered</Badge>}</div>
                <h3 className="mt-3 font-display text-lg font-bold group-hover:text-brand">{c.title}</h3>
                <p className="mt-1 line-clamp-2 text-sm text-muted">{c.description || "Coding contest"}</p>
                <div className="mt-auto space-y-1.5 pt-4 text-xs text-muted">
                  <div className="flex items-center gap-1.5"><CalendarClock className="h-3.5 w-3.5" /> {dateTime(c.startTime)} → {dateTime(c.endTime)}</div>
                  <div className="flex items-center gap-1.5"><Users className="h-3.5 w-3.5" /> {c.participantCount} registered · {c.problemCount} problems</div>
                  {c.status === "UPCOMING" && <div className="font-semibold text-info">Starts in {duration(startsIn)}</div>}
                  {c.status === "RUNNING" && <div className="font-semibold text-ok">Ends in {duration(endsIn)}</div>}
                </div>
              </Link>
            );
          })}
        </div>
      )}
    </>
  );
}
