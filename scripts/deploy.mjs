// Copies the built plugin into the Obsidian vault so it can be enabled/tested.
// Set the destination vault with the BULLETBASE_VAULT env var.
import { mkdirSync, copyFileSync, existsSync } from "fs";
import { join, dirname } from "path";
import { fileURLToPath } from "url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const vault = process.env.BULLETBASE_VAULT;
if (!vault) {
  console.error('! BULLETBASE_VAULT is not set — e.g. BULLETBASE_VAULT="$HOME/MyVault" npm run deploy');
  process.exit(1);
}
const dest = join(vault, ".obsidian", "plugins", "bullet-base");

mkdirSync(dest, { recursive: true });

for (const file of ["main.js", "manifest.json", "styles.css"]) {
  const src = join(root, file);
  if (!existsSync(src)) {
    console.error(`! missing ${file} — run "npm run build" first`);
    process.exit(1);
  }
  copyFileSync(src, join(dest, file));
  console.log(`✓ ${file} → ${dest}`);
}
console.log("Deployed. Enable/reload Bullet-base in Obsidian (Settings → Community plugins).");
