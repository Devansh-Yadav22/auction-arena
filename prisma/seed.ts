import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();

async function main() {
  const cricket = await prisma.sport.upsert({
    where: { code: "cricket" },
    update: {},
    create: { code: "cricket", name: "Cricket" },
  });

  const formats = [
    { code: "TEST", name: "Test Cricket", category: "INTERNATIONAL" },
    { code: "ODI", name: "One Day International", category: "INTERNATIONAL" },
    { code: "T20I", name: "Twenty20 International", category: "INTERNATIONAL" },
    { code: "FRANCHISE_T20", name: "Franchise T20", category: "FRANCHISE" },
  ];

  for (const fmt of formats) {
    await prisma.format.upsert({
      where: { sportId_code: { sportId: cricket.id, code: fmt.code } },
      update: { name: fmt.name, category: fmt.category },
      create: { sportId: cricket.id, ...fmt },
    });
  }

  const roles = [
    { code: "BATTER", name: "Batter", description: "Specialist batter" },
    { code: "BOWLER", name: "Bowler", description: "Specialist bowler" },
    { code: "ALL_ROUNDER", name: "All-rounder", description: "Dual batting & bowling contributor" },
    { code: "WICKETKEEPER", name: "Wicketkeeper", description: "Primary wicketkeeper" },
  ];

  const roleIdByCode = new Map<string, string>();
  for (const role of roles) {
    const upserted = await prisma.role.upsert({
      where: { sportId_code: { sportId: cricket.id, code: role.code } },
      update: { name: role.name, description: role.description },
      create: { sportId: cricket.id, ...role },
    });
    roleIdByCode.set(role.code, upserted.id);
  }

  const countries = [
    { code: "IND", name: "India" },
    { code: "AUS", name: "Australia" },
    { code: "ENG", name: "England" },
    { code: "SA", name: "South Africa" },
    { code: "NZ", name: "New Zealand" },
    { code: "PAK", name: "Pakistan" },
    { code: "SL", name: "Sri Lanka" },
    { code: "WI", name: "West Indies" },
    { code: "BAN", name: "Bangladesh" },
    { code: "AFG", name: "Afghanistan" },
    { code: "ZIM", name: "Zimbabwe" },
    { code: "IRE", name: "Ireland" },
  ];

  const countryIdByCode = new Map<string, string>();
  for (const country of countries) {
    const upserted = await prisma.country.upsert({
      where: { code: country.code },
      update: { name: country.name },
      create: country,
    });
    countryIdByCode.set(country.code, upserted.id);
  }

  await prisma.dataSource.upsert({
    where: { code: "cricsheet" },
    update: {},
    create: {
      code: "cricsheet",
      name: "Cricsheet",
      baseUrl: "https://cricsheet.org/",
      sourceType: "OPEN_MATCH_DATA",
      licenceName: "ODC-BY-1.0",
      licenceUrl: "https://opendatacommons.org/licenses/by/1-0/",
      attributionText: "Data sourced from Cricsheet (https://cricsheet.org/) under ODC-BY 1.0.",
      redistributionAllowed: "ALLOWED",
      commercialUseAllowed: "CONDITIONAL",
      lastReviewedAt: new Date(),
    },
  });

  const registerSource = await prisma.dataSource.upsert({
    where: { code: "cricsheet_register" },
    update: {},
    create: {
      code: "cricsheet_register",
      name: "Cricsheet People Register",
      baseUrl: "https://cricsheet.org/register/",
      sourceType: "REGISTER",
      licenceName: "ODC-BY-1.0",
      licenceUrl: "https://opendatacommons.org/licenses/by/1-0/",
      attributionText: "Identifier register sourced from Cricsheet under ODC-BY 1.0.",
      redistributionAllowed: "ALLOWED",
      commercialUseAllowed: "CONDITIONAL",
      lastReviewedAt: new Date(),
    },
  });

  // Curate verified primary roles & countries for fixture-loaded Cricsheet players if present.
  const curatedRoles: Array<{ cricsheetId: string; roleCode: string; countryCode: string }> = [
    { cricsheetId: "ba607b88", roleCode: "BATTER", countryCode: "IND" },
    { cricsheetId: "c07d1d11", roleCode: "BOWLER", countryCode: "IND" },
    { cricsheetId: "a1b2c3d4", roleCode: "WICKETKEEPER", countryCode: "IND" },
    { cricsheetId: "f9e8d7c6", roleCode: "BATTER", countryCode: "AUS" },
    { cricsheetId: "d5c4b3a2", roleCode: "BOWLER", countryCode: "AUS" },
  ];

  for (const item of curatedRoles) {
    const ext = await prisma.playerExternalId.findUnique({
      where: {
        sourceId_externalPlayerId: {
          sourceId: registerSource.id,
          externalPlayerId: item.cricsheetId,
        },
      },
    });
    const roleId = roleIdByCode.get(item.roleCode);
    const countryId = countryIdByCode.get(item.countryCode);
    if (ext && roleId && countryId) {
      await prisma.player.update({
        where: { id: ext.playerId },
        data: {
          primaryRoleId: roleId,
          countryId,
          roleReviewStatus: "VERIFIED",
        },
      });
    }
  }

  console.log("Seeded Auction Arena cricket taxonomy, data sources, and curated player roles.");
}

main()
  .catch((err) => {
    console.error(err);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
