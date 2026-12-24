import "server-only";
import { notFound } from "next/navigation";
import { requireUser } from "@/lib/auth";
import { withAdmin } from "@/lib/db";

export type LogDetails = {
  until?: string | null;
  reason?: string;
  from?: string;
  to?: string;
  amount?: number;
  balance?: number;
  status?: string;
};
export type LogRow = {
  id: number;
  admin_name: string;
  target_id: string | null;
  target_name: string;
  action: string;
  details: LogDetails;
  created_at: string;
};
export type ReportRow = {
  id: string;
  target_id: string;
  target_username: string;
  current_username: string;
  reporter_id: string | null;
  reporter: string | null;
  reason: string;
  details: string;
  status: string;
  created_at: string;
};
export type PlayerRow = {
  id: string;
  username: string;
  email: string;
  coins: number;
  suspended: boolean;
  open_reports: number;
};

/** Réservé aux administrateurs. Pour les autres, la page n'existe pas. */
export async function requireAdmin() {
  const { user } = await requireUser();
  if (!user.is_admin) notFound();
  return { user };
}

const ACTIVE = "(s.until is null or s.until > now())";
const REPORTS = `select r.id, r.target_id, r.target_username, p.username as current_username, r.reporter_id,
                        rp.username as reporter, r.reason, r.details, r.status, r.created_at
                   from player_reports r
                   join profiles p on p.id = r.target_id
                   left join profiles rp on rp.id = r.reporter_id`;
const LOG = "select id, admin_name, target_id, target_name, action, details, created_at from admin_log";

export async function getAdminHome(search: string) {
  const like = `%${search.replace(/[\\%_]/g, (m) => `\\${m}`)}%`;
  return withAdmin(async (c) => {
    const players = search
      ? (
          await c.query<PlayerRow>(
            `select p.id, p.username, u.email, p.coins,
                    exists (select 1 from suspensions s where s.user_id = p.id and ${ACTIVE}) as suspended,
                    (select count(*) from player_reports r where r.target_id = p.id and r.status = 'open') as open_reports
               from profiles p join users u on u.id = p.id
              where p.username ilike $1 escape '\\' or u.email ilike $1 escape '\\'
              order by (lower(p.username) = lower($2)) desc, lower(p.username)
              limit 30`,
            [like, search],
          )
        ).rows
      : [];
    const reports = (await c.query<ReportRow>(`${REPORTS} where r.status = 'open' order by r.created_at limit 50`)).rows;
    const openReports = (
      await c.query<{ n: number }>("select count(*) as n from player_reports where status = 'open'")
    ).rows[0].n;
    const suspended = (
      await c.query<{ id: string; username: string; until: string | null; reason: string }>(
        `select p.id, p.username, s.until, s.reason from suspensions s join profiles p on p.id = s.user_id
          where ${ACTIVE} order by s.created_at desc limit 50`,
      )
    ).rows;
    const log = (await c.query<LogRow>(`${LOG} order by created_at desc, id desc limit 30`)).rows;
    return { players, reports, openReports, suspended, log };
  });
}

export async function getAdminPlayer(id: string) {
  return withAdmin(async (c) => {
    const player = (
      await c.query<{
        id: string;
        username: string;
        email: string;
        email_verified: boolean;
        coins: number;
        xp_total: number;
        created_at: string;
        last_login: string | null;
        is_admin: boolean;
        suspension: { until: string | null; reason: string } | null;
      }>(
        `select p.id, p.username, u.email, u.email_verified, p.coins, p.xp_total, u.created_at,
                (select max(x.created_at) from sessions x where x.user_id = p.id) as last_login,
                exists (select 1 from admins a where a.user_id = p.id) as is_admin,
                (select jsonb_build_object('until', s.until, 'reason', s.reason)
                   from suspensions s where s.user_id = p.id and ${ACTIVE}) as suspension
           from profiles p join users u on u.id = p.id where p.id = $1::uuid`,
        [id],
      )
    ).rows[0];
    if (!player) return null;
    const coins = (
      await c.query<{ id: string; amount: number; reason: string; created_at: string }>(
        "select id, amount, reason, created_at from coin_transactions where user_id = $1 order by created_at desc limit 20",
        [id],
      )
    ).rows;
    const reports = (
      await c.query<ReportRow>(`${REPORTS} where r.target_id = $1 order by r.created_at desc limit 20`, [id])
    ).rows;
    const log = (
      await c.query<LogRow>(`${LOG} where target_id = $1 order by created_at desc, id desc limit 20`, [id])
    ).rows;
    return { player, coins, reports, log };
  });
}
