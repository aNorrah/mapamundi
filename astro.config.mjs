import { execSync } from 'node:child_process';
import { defineConfig } from 'astro/config';

/**
 * Published on GitHub Pages at https://<owner>.github.io/<repo>/. The owner and repo come from
 * GitHub Actions (GITHUB_REPOSITORY) or the local git remote, so a fork or copy of the project
 * builds for its own address without editing anything. SITE and BASE override both.
 */
function repo() {
  if (process.env.GITHUB_REPOSITORY) return process.env.GITHUB_REPOSITORY;
  try {
    const url = execSync('git remote get-url origin', { stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim();
    return url.match(/github\.com[:/]([^/]+\/[^/.]+?)(?:\.git)?$/)?.[1];
  } catch {
    return undefined;
  }
}
const [owner, name] = (repo() ?? '').split('/');
const userSite = name && name.toLowerCase() === `${owner}.github.io`.toLowerCase(); // served at the root

export default defineConfig({
  output: 'static',
  site: process.env.SITE ?? (owner ? `https://${owner.toLowerCase()}.github.io` : undefined),
  base: process.env.BASE ?? (name && !userSite ? `/${name}` : '/'),
  vite: {
    // Where the source code lives, linked from every page (the AGPL asks that people using the
    // site can get its source). A copy of the project links to its own repository.
    define: { __SOURCE_URL__: JSON.stringify(process.env.SOURCE_URL ?? (owner ? `https://github.com/${owner}/${name}` : '')) },
  },
});
