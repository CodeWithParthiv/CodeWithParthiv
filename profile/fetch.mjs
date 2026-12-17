// Reads public GitHub data with the GraphQL API and saves it to profile/data/github.json.
import { mkdir, readFile, writeFile } from 'node:fs/promises';

const token = process.env.GITHUB_TOKEN;
if (!token) {
  console.log('GITHUB_TOKEN is not set, so no data was fetched. render.mjs will use sample data.');
  process.exit(0);
}

const cfg = JSON.parse(await readFile(new URL('./config.json', import.meta.url), 'utf8'));
const login = cfg.username;

async function gql(query, variables) {
  const res = await fetch('https://api.github.com/graphql', {
    method: 'POST',
    headers: { Authorization: `bearer ${token}`, 'Content-Type': 'application/json', 'User-Agent': 'profile-cards' },
    body: JSON.stringify({ query, variables }),
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok || json.errors) throw new Error(`GitHub API error (${res.status}): ${JSON.stringify(json.errors ?? json)}`);
  return json.data;
}

const MAIN = `query($login:String!, $after:String) {
  user(login:$login) {
    login name createdAt
    followers { totalCount }
    pullRequests { totalCount }
    issues { totalCount }
    repositories(first:100, after:$after, ownerAffiliations:OWNER, privacy:PUBLIC) {
      totalCount
      pageInfo { hasNextPage endCursor }
      nodes {
        name isFork stargazerCount
        languages(first:20, orderBy:{field:SIZE, direction:DESC}) { edges { size node { name color } } }
      }
    }
    contributionsCollection {
      contributionCalendar {
        totalContributions
        weeks { contributionDays { date contributionCount contributionLevel } }
      }
    }
  }
}`;

const YEAR = `query($login:String!, $from:DateTime!, $to:DateTime!) {
  user(login:$login) {
    contributionsCollection(from:$from, to:$to) {
      totalCommitContributions
      contributionCalendar { totalContributions weeks { contributionDays { date contributionCount } } }
    }
  }
}`;

let after = null;
let user;
const repos = [];
do {
  const d = await gql(MAIN, { login, after });
  if (!d.user) throw new Error(`User ${login} not found`);
  user ??= d.user;
  repos.push(...d.user.repositories.nodes);
  after = d.user.repositories.pageInfo.hasNextPage ? d.user.repositories.pageInfo.endCursor : null;
} while (after);

// Every year since the account was created, for all-time totals and streaks.
const now = new Date();
const days = new Map();
let commits = 0;
let total = 0;
for (let y = new Date(user.createdAt).getUTCFullYear(); y <= now.getUTCFullYear(); y++) {
  const from = new Date(Math.max(Date.UTC(y, 0, 1), new Date(user.createdAt).getTime()));
  const to = new Date(Math.min(Date.UTC(y, 11, 31, 23, 59, 59), now.getTime()));
  const c = (await gql(YEAR, { login, from: from.toISOString(), to: to.toISOString() })).user.contributionsCollection;
  commits += c.totalCommitContributions;
  total += c.contributionCalendar.totalContributions;
  for (const w of c.contributionCalendar.weeks) for (const dd of w.contributionDays) days.set(dd.date, dd.contributionCount);
}

const langs = new Map();
for (const r of repos.filter((r) => !r.isFork)) {
  for (const e of r.languages.edges) {
    const l = langs.get(e.node.name) ?? { name: e.node.name, color: e.node.color, size: 0 };
    l.size += e.size;
    langs.set(e.node.name, l);
  }
}

const LEVEL = { NONE: 0, FIRST_QUARTILE: 1, SECOND_QUARTILE: 2, THIRD_QUARTILE: 3, FOURTH_QUARTILE: 4 };
const data = {
  fetchedAt: now.toISOString(),
  login: user.login,
  name: user.name,
  createdAt: user.createdAt,
  followers: user.followers.totalCount,
  stats: {
    commits,
    prs: user.pullRequests.totalCount,
    issues: user.issues.totalCount,
    stars: repos.filter((r) => !r.isFork).reduce((a, r) => a + r.stargazerCount, 0),
    repos: user.repositories.totalCount,
  },
  repoStars: Object.fromEntries(repos.map((r) => [r.name, r.stargazerCount])),
  languages: [...langs.values()].sort((a, b) => b.size - a.size),
  totalContributions: total,
  calendar: user.contributionsCollection.contributionCalendar.weeks.map((w) =>
    w.contributionDays.map((d) => ({ date: d.date, count: d.contributionCount, level: LEVEL[d.contributionLevel] ?? 0 }))),
  days: [...days].sort(([a], [b]) => a.localeCompare(b)).map(([date, count]) => ({ date, count })),
};

await mkdir(new URL('./data/', import.meta.url), { recursive: true });
await writeFile(new URL('./data/github.json', import.meta.url), JSON.stringify(data, null, 2));
console.log(`Saved profile/data/github.json: ${data.stats.commits} commits, ${data.stats.repos} repos, ${total} contributions since ${user.createdAt.slice(0, 10)}.`);
