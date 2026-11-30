import { PILOT_DAYS, type PilotSearchStats, type PilotStatus } from "@minerador/core";
import type { Db } from "./client";
import { createRun, finishRun, insertCandidates, knownChannelIds, type CandidateRow } from "./discovery-repo";

export const PILOT_PENDING_REASON = "aprovado na triagem inicial do piloto";
const PILOT_SIMILAR_SOURCE = "Triagem de semelhantes";

export async function startDiscoveryPilot(db: Db, day: string) {
  await db.query("insert into discovery_pilot (id, started_day) values (1, $1) on conflict do nothing", [day]);
}

export async function claimPilotDay(db: Db, day: string, now: Date) {
  const { rows } = await db.query(`
    insert into discovery_pilot_rounds (day, started_at)
    select $1::date, $2 from discovery_pilot
    where id = 1 and $1::date >= started_day and $1::date < started_day + $3::int
    on conflict do nothing returning day`, [day, now.toISOString(), PILOT_DAYS]);
  return rows.length > 0;
}

export async function readDiscoveryPilot(db: Db, today: string, scheduled: boolean, now: Date): Promise<PilotStatus> {
  const { rows: [settings] } = await db.query<{ started_day: string; ends_before: string }>(
    "select started_day::text, (started_day + $1::int)::text as ends_before from discovery_pilot where id = 1", [PILOT_DAYS]);
  if (!settings) return { startedDay: null, endsBefore: null, today, scheduled, rounds: [], segments: [], queue: [] };
  const [rounds, summaries, queue] = await Promise.all([
    db.query<{ day: string; status: "running" | "done" | "partial"; classified: number; classifying: boolean; classificationNote: string | null; error: string | null }>(`
      select day::text, classified, classification_note as "classificationNote",
        coalesce(classification_started_at >= $1::timestamptz - interval '5 minutes', false) as classifying,
        case when finished_at is null and started_at >= $1::timestamptz - interval '5 minutes' then 'running'
          when error is not null or finished_at is null then 'partial' else 'done' end as status,
        case when finished_at is null and started_at < $1::timestamptz - interval '5 minutes'
          then 'A rodada foi interrompida. A próxima coleta pode continuar no próximo dia.' else error end as error
      from discovery_pilot_rounds order by day desc`, [now.toISOString()]),
    db.query<PilotSearchStats & { day: string | null; language: string | null; topic: string | null }>(`
      with pilot_runs as (
        select id, pilot_day, pilot_language, pilot_topic, coalesce(search_calls_used, 0) as searches
        from discovery_runs where pilot_day is not null
      ), rows as (
        select r.*, c.channel_id, c.decision, c.reason,
          (c.decision = 'added' or (c.decision = 'skipped' and c.reason = $1)) as approved,
          coalesce(c.decision = 'known' or exists (
            select 1 from discovery_candidates earlier
            join discovery_runs er on er.id = earlier.run_id
            where earlier.channel_id = c.channel_id and earlier.run_id < r.id
              and not er.dry_run and er.started_at >= pr.started_at - interval '30 days'
          ), false) as duplicate
        from pilot_runs r join discovery_runs pr on pr.id = r.id
        left join discovery_candidates c on c.run_id = r.id
      ), ranked_rows as (
        select *, row_number() over (partition by pilot_day, channel_id order by
          approved desc nulls last, (decision = 'added') desc nulls last, id) as approval_rank
        from rows
      ), per_run as (
        select id, pilot_day, pilot_language, pilot_topic, searches,
          count(channel_id) filter (where not duplicate) as candidates,
          count(channel_id) filter (where duplicate) as duplicates,
          count(channel_id) filter (where approved and approval_rank = 1) as approved,
          count(channel_id) filter (where decision = 'added') as added
        from ranked_rows group by id, pilot_day, pilot_language, pilot_topic, searches
      )
      select pilot_day::text as day, pilot_language as language, pilot_topic as topic,
        sum(searches)::int as searches, sum(candidates)::int as candidates, sum(duplicates)::int as duplicates,
        sum(approved)::int as approved, sum(added)::int as added
      from per_run group by grouping sets ((pilot_day), (pilot_language, pilot_topic))
      order by pilot_day desc nulls last, pilot_language, pilot_topic`, [PILOT_PENDING_REASON]),
    db.query<PilotStatus["queue"][number]>(`
      select * from (
        select distinct on (c.channel_id) c.channel_id as "channelId", c.channel_title as title,
          r.source, r.started_at,
          case when c.decision = 'skipped' or r.source like $2 || '%' then 'Aguardando triagem'
            else 'Reavaliável' end as status, c.reason
        from discovery_candidates c join discovery_runs r on r.id = c.run_id
        left join channels ch using (channel_id)
        where (r.pilot_day is not null or r.source like $2 || '%')
          and r.started_at >= $1::timestamptz - interval '30 days'
          and c.decision <> 'known' and ch.channel_id is null
        order by c.channel_id, r.started_at desc, r.id desc
      ) q order by started_at desc, "channelId" limit 12`, [now.toISOString(), PILOT_SIMILAR_SOURCE]),
  ]);
  const totals = new Map(summaries.rows.map(({ day, searches, candidates, duplicates, approved, added }) =>
    [day, { searches, candidates, duplicates, approved, added }]));
  return {
    startedDay: settings.started_day, endsBefore: settings.ends_before, today, scheduled,
    rounds: rounds.rows.map(round => ({
      ...round, ...(totals.get(round.day) ?? { searches: 0, candidates: 0, duplicates: 0, approved: 0, added: 0 }),
    })),
    segments: summaries.rows.flatMap(({ day, language, topic, ...stats }) =>
      !day && language && topic ? [{ language, topic, ...stats }] : []),
    queue: queue.rows,
  };
}

export async function recordPilotSimilar(db: Db, today: string, now: Date, seedId: string, candidates: CandidateRow[]) {
  if (!candidates.length) return;
  const active = await db.query(`select 1 from discovery_pilot where id = 1
    and $1::date >= started_day and $1::date < started_day + $2::int`, [today, PILOT_DAYS]);
  if (!active.rows.length) return;
  const known = await knownChannelIds(db, candidates.map(c => c.channel_id));
  const fresh = candidates.filter(c => !known.has(c.channel_id));
  if (!fresh.length) return;
  const runId = await createRun(db, { kind: "similar", source: `${PILOT_SIMILAR_SOURCE} · ${seedId}`, dryRun: false, startedAt: now });
  await insertCandidates(db, runId, fresh);
  await finishRun(db, runId, now, { channelsAdded: 0, channelsSeen: fresh.length, videosSeen: 0, unitsUsed: 0, searchCallsUsed: 0 });
}
