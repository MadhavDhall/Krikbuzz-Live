import bcrypt from 'bcryptjs';
import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();
const LEGACY_TEAM_SHORT_NAMES = ['IND', 'AUS'];
const DEMO_MATCH_TITLE = 'Mumbai Mariners vs Delhi Dynamos · T20 League';
const DEMO_MATCH_VENUE = 'Marine Drive Arena, Mumbai';

const teamDefinitions = [
  {
    name: 'Mumbai Mariners',
    shortName: 'MM',
    primaryColor: '#0057B8',
    players: [
      ['Aarav Mehta', 'batter', true, false],
      ['Rohan Kulkarni', 'batter', false, false],
      ['Vikramaditya Rao', 'batter', false, false],
      ['Devansh Nair', 'batter', false, false],
      ['Karan Deshmukh', 'all_rounder', false, false],
      ['Siddharth Joshi', 'all_rounder', false, false],
      ['Pranav Sawant', 'wicket_keeper', false, true],
      ['Neeraj Chauhan', 'all_rounder', false, false],
      ['Harshvardhan Patil', 'bowler', false, false],
      ['Tanmay Gokhale', 'bowler', false, false],
      ['Arjun Shetty', 'bowler', false, false],
    ],
  },
  {
    name: 'Delhi Dynamos',
    shortName: 'DD',
    primaryColor: '#D62828',
    players: [
      ['Kabir Sandhu', 'batter', true, false],
      ['Vihaan Malhotra', 'batter', false, false],
      ['Raghav Khanna', 'batter', false, false],
      ['Anirudh Bedi', 'batter', false, false],
      ['Yashwant Dhillon', 'all_rounder', false, false],
      ['Kunal Sethi', 'all_rounder', false, false],
      ['Dhruv Bansal', 'wicket_keeper', false, true],
      ['Nikhil Kapoor', 'all_rounder', false, false],
      ['Samarth Arora', 'bowler', false, false],
      ['Tushar Ahlawat', 'bowler', false, false],
      ['Ritik Bajwa', 'bowler', false, false],
    ],
  },
  {
    name: 'Bengaluru Blazers',
    shortName: 'BB',
    primaryColor: '#5B21B6',
    players: [
      ['Reyansh Hegde', 'batter', true, false],
      ['Advaith Kamath', 'batter', false, false],
      ['Tejas Gowda', 'batter', false, false],
      ['Sharath Pai', 'batter', false, false],
      ['Abhinav Bhat', 'all_rounder', false, false],
      ['Varun Shenoy', 'all_rounder', false, false],
      ['Darshan Alva', 'wicket_keeper', false, true],
      ['Sujay Holla', 'all_rounder', false, false],
      ['Nandan Murthy', 'bowler', false, false],
      ['Kiran Acharya', 'bowler', false, false],
      ['Prateek Poojary', 'bowler', false, false],
    ],
  },
  {
    name: 'Chennai Comets',
    shortName: 'CC',
    primaryColor: '#EAB308',
    players: [
      ['Ananya Subramanian', 'batter', true, false],
      ['Kavya Krishnan', 'batter', false, false],
      ['Meenakshi Sundaram', 'batter', false, false],
      ['Divya Raghavan', 'batter', false, false],
      ['Aishwarya Venkatesh', 'all_rounder', false, false],
      ['Nandini Raman', 'all_rounder', false, false],
      ['Lavanya Balasubramanian', 'wicket_keeper', false, true],
      ['Priyadharshini Narayanan', 'all_rounder', false, false],
      ['Revathi Murugan', 'bowler', false, false],
      ['Shruti Pillai', 'bowler', false, false],
      ['Bhavani Iyer', 'bowler', false, false],
    ],
  },
  {
    name: 'Kolkata Falcons',
    shortName: 'KF',
    primaryColor: '#0F766E',
    players: [
      ['Riya Banerjee', 'batter', true, false],
      ['Tanushree Chatterjee', 'batter', false, false],
      ['Ishita Mukherjee', 'batter', false, false],
      ['Srabani Roy', 'batter', false, false],
      ['Ankita Das', 'all_rounder', false, false],
      ['Madhumita Ghosh', 'all_rounder', false, false],
      ['Sayantani Bhattacharya', 'wicket_keeper', false, true],
      ['Poulomi Sen', 'all_rounder', false, false],
      ['Debopriya Dutta', 'bowler', false, false],
      ['Mousumi Bose', 'bowler', false, false],
      ['Rituparna Saha', 'bowler', false, false],
    ],
  },
  {
    name: 'Jaipur Jaguars',
    shortName: 'JJ',
    primaryColor: '#EA580C',
    players: [
      ['Meera Rathore', 'batter', true, false],
      ['Aarohi Shekhawat', 'batter', false, false],
      ['Niharika Solanki', 'batter', false, false],
      ['Vanshika Chouhan', 'batter', false, false],
      ['Simran Pareek', 'all_rounder', false, false],
      ['Palak Agarwal', 'all_rounder', false, false],
      ['Ishani Kothari', 'wicket_keeper', false, true],
      ['Roshni Sisodia', 'all_rounder', false, false],
      ['Charu Paliwal', 'bowler', false, false],
      ['Diya Sharma', 'bowler', false, false],
      ['Nisha Tiwari', 'bowler', false, false],
    ],
  },
];

function initials(name) {
  return name.split(' ').map((part) => part[0]).join('. ');
}

async function upsertDemoSquads(client, teams, squads) {
  for (const shortName of ['MM', 'DD']) {
    for (const squad of squads[shortName]) {
      await client.matchSquad.upsert({
        where: { matchId_playerId: { matchId: 'demo', playerId: squad.playerId } },
        update: { teamId: teams[shortName].id, ...squad },
        create: { matchId: 'demo', teamId: teams[shortName].id, ...squad },
      });
    }
  }
}

async function seed() {
  const teams = {};
  const squads = {};
  for (const definition of teamDefinitions) {
    const team = await prisma.team.upsert({
      where: { shortName: definition.shortName },
      update: { name: definition.name, primaryColor: definition.primaryColor },
      create: {
        name: definition.name,
        shortName: definition.shortName,
        primaryColor: definition.primaryColor,
      },
    });
    teams[definition.shortName] = team;
    squads[definition.shortName] = [];

    for (const [name, role, isCaptain, isKeeper] of definition.players) {
      const player = await prisma.player.upsert({
        where: { teamId_name: { teamId: team.id, name } },
        update: { shortName: initials(name), role },
        create: { teamId: team.id, name, shortName: initials(name), role },
      });
      squads[definition.shortName].push({
        playerId: player.id,
        battingOrder: squads[definition.shortName].length + 1,
        isCaptain,
        isKeeper,
      });
    }

    // Remove unreferenced players no longer on the team's seeded roster so roster swaps stay clean.
    await prisma.player.deleteMany({
      where: {
        teamId: team.id,
        name: { notIn: definition.players.map(([name]) => name) },
        squads: { none: {} },
        ballsAsStriker: { none: {} },
        ballsAsNonStriker: { none: {} },
        ballsAsBowler: { none: {} },
        dismissals: { none: {} },
      },
    });
  }

  // Transition cleanly off legacy teams in a single transaction so reruns never reset live matches.
  const legacyTeams = await prisma.team.findMany({
    where: { shortName: { in: LEGACY_TEAM_SHORT_NAMES } },
    select: { id: true },
  });

  if (legacyTeams.length > 0) {
    const legacyTeamIds = legacyTeams.map((team) => team.id);
    await prisma.$transaction(async (tx) => {
      const legacyPlayers = await tx.player.findMany({
        where: { teamId: { in: legacyTeamIds } },
        select: { id: true },
      });
      const legacyPlayerIds = legacyPlayers.map((player) => player.id);

      await tx.match.deleteMany({
        where: {
          id: { not: 'demo' },
          OR: [
            { teamAId: { in: legacyTeamIds } },
            { teamBId: { in: legacyTeamIds } },
            { battingTeamId: { in: legacyTeamIds } },
            { bowlingTeamId: { in: legacyTeamIds } },
            { winnerTeamId: { in: legacyTeamIds } },
          ],
        },
      });

      const demoMatch = await tx.match.findUnique({ where: { id: 'demo' } });
      const demoUsesLegacy = demoMatch && [
        demoMatch.teamAId,
        demoMatch.teamBId,
        demoMatch.battingTeamId,
        demoMatch.bowlingTeamId,
        demoMatch.winnerTeamId,
      ].some((teamId) => teamId !== null && legacyTeamIds.includes(teamId));

      if (demoUsesLegacy) {
        await tx.ball.deleteMany({ where: { matchId: 'demo' } });
        await tx.matchSquad.deleteMany({ where: { matchId: 'demo' } });
        await tx.match.update({
          where: { id: 'demo' },
          data: {
            title: DEMO_MATCH_TITLE,
            venue: DEMO_MATCH_VENUE,
            formatOvers: 20,
            status: demoMatch.status === 'completed' ? 'scheduled' : demoMatch.status,
            teamAId: teams.MM.id,
            teamBId: teams.DD.id,
            battingTeamId: teams.MM.id,
            bowlingTeamId: teams.DD.id,
            winnerTeamId: null,
            currentInnings: 1,
            // Bump cycle so archived predictions, chat, and summaries never collide with the new match.
            cycle: demoMatch.cycle + 1,
            aiCommentaryEnabled: false,
            lastSeq: 0,
            targetRuns: null,
            resultText: null,
          },
        });
      } else {
        await tx.match.upsert({
          where: { id: 'demo' },
          update: {
            title: DEMO_MATCH_TITLE,
            venue: DEMO_MATCH_VENUE,
            formatOvers: 20,
            teamAId: teams.MM.id,
            teamBId: teams.DD.id,
          },
          create: {
            id: 'demo',
            title: DEMO_MATCH_TITLE,
            venue: DEMO_MATCH_VENUE,
            status: 'scheduled',
            teamAId: teams.MM.id,
            teamBId: teams.DD.id,
            battingTeamId: teams.MM.id,
            bowlingTeamId: teams.DD.id,
          },
        });
      }

      if (legacyPlayerIds.length > 0) {
        await tx.ball.deleteMany({
          where: {
            OR: [
              { strikerId: { in: legacyPlayerIds } },
              { nonStrikerId: { in: legacyPlayerIds } },
              { bowlerId: { in: legacyPlayerIds } },
              { dismissedPlayerId: { in: legacyPlayerIds } },
            ],
          },
        });
      }

      await tx.matchSquad.deleteMany({ where: { teamId: { in: legacyTeamIds } } });
      await tx.player.deleteMany({ where: { teamId: { in: legacyTeamIds } } });
      await tx.team.deleteMany({ where: { id: { in: legacyTeamIds } } });
      await upsertDemoSquads(tx, teams, squads);
    });
  } else {
    await prisma.match.upsert({
      where: { id: 'demo' },
      update: {
        title: DEMO_MATCH_TITLE,
        venue: DEMO_MATCH_VENUE,
        formatOvers: 20,
        teamAId: teams.MM.id,
        teamBId: teams.DD.id,
      },
      create: {
        id: 'demo',
        title: DEMO_MATCH_TITLE,
        venue: DEMO_MATCH_VENUE,
        status: 'scheduled',
        teamAId: teams.MM.id,
        teamBId: teams.DD.id,
        battingTeamId: teams.MM.id,
        bowlingTeamId: teams.DD.id,
      },
    });
    await upsertDemoSquads(prisma, teams, squads);
  }

  const email = process.env.DEMO_USER_EMAIL?.trim().toLowerCase();
  const password = process.env.DEMO_USER_PASSWORD;
  if (Boolean(email) !== Boolean(password)) {
    throw new Error('Set both DEMO_USER_EMAIL and DEMO_USER_PASSWORD to seed a demo fan account');
  }
  if (email && password) {
    const passwordHash = await bcrypt.hash(password, 12);
    await prisma.user.upsert({
      where: { email },
      update: { passwordHash, name: 'Demo Fan', isAdmin: false },
      create: { email, passwordHash, name: 'Demo Fan', isAdmin: false },
    });
  }

  console.log('Seeded 6 fictional teams (66 players), the Mumbai Mariners vs Delhi Dynamos demo match, and optional fan account.');
}

seed()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
