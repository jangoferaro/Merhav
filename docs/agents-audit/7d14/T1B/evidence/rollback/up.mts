const { openDb } = await import(process.argv[2] + "/server/db.ts");
const d = openDb(process.argv[3]);
console.log("upgraded; legacy:", JSON.stringify(d.prepare("SELECT name, legacy_agents FROM workspaces").all()));
d.close();
