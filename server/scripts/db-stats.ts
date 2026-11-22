import { Pool } from 'pg';
import { directDatabaseUrl } from './load-env';

async function main() {
  const pool = new Pool({ connectionString: directDatabaseUrl(), max: 1 });
  try {
    const totals = await pool.query(`
      select
        (select count(*) from users)::int as users,
        (select count(*) from users where email is null)::int as beta_accounts,
        (select count(*) from users where last_seen_at > now() - interval '7 days')::int as active_7d,
        (select count(*) from users where last_seen_at <= now() - interval '7 days')::int as inactive_7d,
        (select count(*) from users where email_verified_at is not null)::int as verified_emails,
        (select count(*) from heroes)::int as heroes,
        (select count(*) from user_heroes)::int as owned_cards,
        (select count(*) from deck_cards)::int as deck_cards,
        (select count(*) from pack_openings)::int as pack_openings,
        (select count(*) from matches)::int as matches,
        (select count(*) from token_ledger)::int as ledger_entries,
        (select count(*) from email_outbox)::int as email_outbox,
        (select count(*) from auth_tokens)::int as auth_tokens
    `);

    const latest = await pool.query(`
      select
        u.username,
        u.email,
        (u.email_verified_at is not null) as email_verified,
        u.last_seen_at,
        u.tokens,
        u.record_wins,
        u.record_losses,
        u.record_matches,
        (select count(*) from user_heroes uh where uh.user_id = u.id)::int as cards,
        (select count(*) from deck_cards dc join decks d on d.id = dc.deck_id where d.user_id = u.id)::int as deck
      from users u
      order by u.created_at desc
      limit 5
    `);

    console.log('Totales en Neon');
    console.log(totals.rows[0]);
    console.log('Últimas cuentas');
    console.table(latest.rows);
  } finally {
    await pool.end();
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
