type ApiSportsEnvelope = {
  response?: any[]
}

export function mapFixtures(envelope: ApiSportsEnvelope) {
  const rows = envelope?.response ?? []
  return rows.map((row: any) => ({
    fixtureId: row?.fixture?.id ?? null,
    date: row?.fixture?.date ?? null,
    timestamp: row?.fixture?.timestamp ?? null,
    timezone: row?.fixture?.timezone ?? null,
    status: {
      short: row?.fixture?.status?.short ?? null,
      long: row?.fixture?.status?.long ?? null,
      elapsed: row?.fixture?.status?.elapsed ?? null,
    },
    league: {
      id: row?.league?.id ?? null,
      name: row?.league?.name ?? null,
      country: row?.league?.country ?? null,
      logo: row?.league?.logo ?? null,
      season: row?.league?.season ?? null,
      round: row?.league?.round ?? null,
    },
    teams: {
      home: {
        id: row?.teams?.home?.id ?? null,
        name: row?.teams?.home?.name ?? null,
        logo: row?.teams?.home?.logo ?? null,
        winner: row?.teams?.home?.winner ?? null,
      },
      away: {
        id: row?.teams?.away?.id ?? null,
        name: row?.teams?.away?.name ?? null,
        logo: row?.teams?.away?.logo ?? null,
        winner: row?.teams?.away?.winner ?? null,
      },
    },
    goals: {
      home: row?.goals?.home ?? null,
      away: row?.goals?.away ?? null,
    },
    score: row?.score ?? null,
  }))
}

export function mapStandings(envelope: ApiSportsEnvelope) {
  const blocks = envelope?.response ?? []

  return blocks.map((block: any) => ({
    league: {
      id: block?.league?.id ?? null,
      name: block?.league?.name ?? null,
      country: block?.league?.country ?? null,
      logo: block?.league?.logo ?? null,
      season: block?.league?.season ?? null,
    },
    table: (block?.league?.standings?.[0] ?? []).map((t: any) => ({
      rank: t?.rank ?? null,
      team: {
        id: t?.team?.id ?? null,
        name: t?.team?.name ?? null,
        logo: t?.team?.logo ?? null,
      },
      points: t?.points ?? null,
      goalsDiff: t?.goalsDiff ?? null,
      form: t?.form ?? null,
      played: t?.all?.played ?? null,
      win: t?.all?.win ?? null,
      draw: t?.all?.draw ?? null,
      lose: t?.all?.lose ?? null,
      goalsFor: t?.all?.goals?.for ?? null,
      goalsAgainst: t?.all?.goals?.against ?? null,
    })),
  }))
}

export function mapTopScorers(envelope: ApiSportsEnvelope) {
  const rows = envelope?.response ?? []
  return rows.map((row: any, idx: number) => ({
    rank: idx + 1,
    player: {
      id: row?.player?.id ?? null,
      name: row?.player?.name ?? null,
      firstname: row?.player?.firstname ?? null,
      lastname: row?.player?.lastname ?? null,
      age: row?.player?.age ?? null,
      photo: row?.player?.photo ?? null,
    },
    team: {
      id: row?.statistics?.[0]?.team?.id ?? null,
      name: row?.statistics?.[0]?.team?.name ?? null,
      logo: row?.statistics?.[0]?.team?.logo ?? null,
    },
    league: {
      id: row?.statistics?.[0]?.league?.id ?? null,
      name: row?.statistics?.[0]?.league?.name ?? null,
      season: row?.statistics?.[0]?.league?.season ?? null,
    },
    goals: row?.statistics?.[0]?.goals?.total ?? 0,
    assists: row?.statistics?.[0]?.goals?.assists ?? 0,
    appearances: row?.statistics?.[0]?.games?.appearences ?? 0,
    minutes: row?.statistics?.[0]?.games?.minutes ?? 0,
    shotsTotal: row?.statistics?.[0]?.shots?.total ?? 0,
    shotsOn: row?.statistics?.[0]?.shots?.on ?? 0,
    passesTotal: row?.statistics?.[0]?.passes?.total ?? 0,
    passesKey: row?.statistics?.[0]?.passes?.key ?? 0,
    passesAccuracy: row?.statistics?.[0]?.passes?.accuracy ?? 0,
  }))
}
