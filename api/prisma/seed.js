import bcrypt from 'bcryptjs';
import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();
const teamDefinitions = [
  {
    name: 'India',
    shortName: 'IND',
    primaryColor: '#0057B8',
    players: [
      ['Rohit Sharma', 'batter', true, false],
      ['Shubman Gill', 'batter', false, false],
      ['Virat Kohli', 'batter', false, false],
      ['Suryakumar Yadav', 'batter', false, false],
      ['Hardik Pandya', 'all_rounder', false, false],
      ['Ravindra Jadeja', 'all_rounder', false, false],
      ['Rishabh Pant', 'wicket_keeper', false, true],
      ['Axar Patel', 'all_rounder', false, false],
      ['Kuldeep Yadav', 'bowler', false, false],
      ['Jasprit Bumrah', 'bowler', false, false],
      ['Mohammed Siraj', 'bowler', false, false],
    ],
  },
  {
    name: 'Australia',
    shortName: 'AUS',
    primaryColor: '#F4C430',
    players: [
      ['David Warner', 'batter', false, false],
      ['Travis Head', 'batter', false, false],
      ['Mitchell Marsh', 'all_rounder', false, false],
      ['Steve Smith', 'batter', false, false],
      ['Glenn Maxwell', 'all_rounder', false, false],
      ['Josh Inglis', 'wicket_keeper', false, true],
      ['Marcus Stoinis', 'all_rounder', false, false],
      ['Pat Cummins', 'bowler', true, false],
      ['Mitchell Starc', 'bowler', false, false],
      ['Adam Zampa', 'bowler', false, false],
      ['Josh Hazlewood', 'bowler', false, false],
    ],
  },
];

function initials(name) {
  return name.split(' ').map((part) => part[0]).join('. ');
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
  }

  await prisma.match.upsert({
    where: { id: 'demo' },
    update: {
      title: 'India vs Australia · T20 International',
      venue: 'Wankhede Stadium, Mumbai',
      formatOvers: 20,
      teamAId: teams.IND.id,
      teamBId: teams.AUS.id,
    },
    create: {
      id: 'demo',
      title: 'India vs Australia · T20 International',
      venue: 'Wankhede Stadium, Mumbai',
      status: 'scheduled',
      teamAId: teams.IND.id,
      teamBId: teams.AUS.id,
      battingTeamId: teams.IND.id,
      bowlingTeamId: teams.AUS.id,
    },
  });

  for (const definition of teamDefinitions) {
    for (const squad of squads[definition.shortName]) {
      await prisma.matchSquad.upsert({
        where: { matchId_playerId: { matchId: 'demo', playerId: squad.playerId } },
        update: { teamId: teams[definition.shortName].id, ...squad },
        create: { matchId: 'demo', teamId: teams[definition.shortName].id, ...squad },
      });
    }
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

  console.log('Seeded the demo match, India and Australia squads, and optional fan account.');
}

seed()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
