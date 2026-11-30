const { execSync } = require('child_process');
const path = require('path');

const rootDir = path.resolve(__dirname, '..');
const args = process.argv.slice(2);

const TARGET_MAP = {
  auth: ['packages/isa-auth'],
  server: ['packages/server'],
  mcp: ['packages/mcp'],
  all: ['packages/isa-auth', 'packages/server', 'packages/mcp'],
};

const targetArg = args.find((arg) => !arg.startsWith('-')) || 'all';
const extraFlags = args.filter((arg) => arg.startsWith('-'));

const packagesToPublish = TARGET_MAP[targetArg];
if (!packagesToPublish) {
  console.error(
    `[ISA-AUTH PUBLISH] Unknown target "${targetArg}". Use one of: auth, server, mcp, all.`
  );
  process.exit(1);
}

console.log(`🚀 Preparing publish for target: ${targetArg}`);
if (extraFlags.length > 0) {
  console.log(`   Extra npm flags: ${extraFlags.join(' ')}`);
}

// 1. Build entire monorepo and run full test suite once
execSync('yarn build', { cwd: rootDir, stdio: 'inherit' });
execSync('yarn test', { cwd: rootDir, stdio: 'inherit' });

// 2. Strip Yarn-injected npm_config_* env vars (like registry=https://registry.yarnpkg.com)
const npmEnv = { ...process.env };
for (const key of Object.keys(npmEnv)) {
  if (key.toLowerCase().startsWith('npm_config_')) {
    delete npmEnv[key];
  }
}

const registryFlag = extraFlags.find((flag) => flag.startsWith('--registry='));
const registryUrl = registryFlag
  ? registryFlag.slice('--registry='.length)
  : 'https://registry.npmjs.org/';
const isDryRun = extraFlags.includes('--dry-run');

const publishCmd = [
  'npm',
  'publish',
  '--access',
  'public',
  ...(registryFlag ? [] : [`--registry=${registryUrl}`]),
  ...extraFlags,
].join(' ');

function isVersionPublished(name, version) {
  try {
    const out = execSync(`npm view ${name}@${version} version --registry=${registryUrl}`, {
      env: npmEnv,
      stdio: 'pipe',
    })
      .toString()
      .trim();
    return out === version;
  } catch {
    return false;
  }
}

// 3. Publish each selected public package from its own directory
for (const pkgRelPath of packagesToPublish) {
  const pkgCwd = path.join(rootDir, pkgRelPath);
  const pkgJson = require(path.join(pkgCwd, 'package.json'));
  console.log(`\n📦 Publishing ${pkgJson.name}@${pkgJson.version} (${pkgRelPath})...`);

  if (isVersionPublished(pkgJson.name, pkgJson.version)) {
    if (isDryRun) {
      console.log(
        `ℹ️ ${pkgJson.name}@${pkgJson.version} is already published on npm; verifying tarball via npm pack --dry-run...`
      );
      execSync('npm pack --dry-run', { cwd: pkgCwd, env: npmEnv, stdio: 'inherit' });
    } else {
      console.log(
        `⏭️ Skipping ${pkgJson.name}@${pkgJson.version} (already published on ${registryUrl})`
      );
    }
    continue;
  }

  execSync(publishCmd, { cwd: pkgCwd, env: npmEnv, stdio: 'inherit' });
}

console.log('\n✅ Publish workflow completed cleanly!');
