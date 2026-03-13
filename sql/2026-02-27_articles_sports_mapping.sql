-- Map editorial articles to football entities from API-Football
alter table articles add column if not exists league_id integer;
alter table articles add column if not exists fixture_id integer;
alter table articles add column if not exists team_id integer;
alter table articles add column if not exists article_type text;

create index if not exists idx_articles_league_id on articles(league_id);
create index if not exists idx_articles_fixture_id on articles(fixture_id);
create index if not exists idx_articles_team_id on articles(team_id);
create index if not exists idx_articles_type on articles(article_type);

-- Optional: limit allowed types
alter table articles drop constraint if exists chk_articles_type;
alter table articles
  add constraint chk_articles_type
  check (article_type is null or article_type in ('news','match_preview','match_report','analysis'));
