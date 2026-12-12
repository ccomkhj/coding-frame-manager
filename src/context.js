import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

/** Nearest ancestor that looks like a project root, so `frame` works from any subdirectory. */
function findProjectRoot(cwd, home) {
  for (let dir = cwd; ; dir = path.dirname(dir)) {
    if (dir !== home && (fs.existsSync(path.join(dir, '.git')) || fs.existsSync(path.join(dir, '.frame')))) return dir;
    if (dir === path.dirname(dir)) return cwd;
  }
}

export function makeContext({ cwd = process.cwd(), home = os.homedir(), env = process.env } = {}) {
  const claudeDir = env.CLAUDE_CONFIG_DIR || path.join(home, '.claude');
  const projectRoot = findProjectRoot(cwd, home);
  return {
    cwd,
    home,
    claudeDir,
    projectRoot,
    files: {
      userSettings: path.join(claudeDir, 'settings.json'),
      projectSettings: path.join(projectRoot, '.claude', 'settings.json'),
      localSettings: path.join(projectRoot, '.claude', 'settings.local.json'),
      state: path.join(claudeDir, 'frame', 'state.json'),
      userFrames: path.join(claudeDir, 'frame', 'frames'),
      pin: path.join(projectRoot, '.frame'),
      installedPlugins: path.join(claudeDir, 'plugins', 'installed_plugins.json'),
      userSkills: path.join(claudeDir, 'skills'),
      projectSkills: path.join(projectRoot, '.claude', 'skills'),
      userSkillLock: path.join(home, '.agents', '.skill-lock.json'),
      projectSkillLock: path.join(projectRoot, 'skills-lock.json'),
    },
  };
}
